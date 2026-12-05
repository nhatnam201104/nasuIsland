import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  decodeNdjsonLine,
  encodeNdjsonLine,
  IPC_PROTOCOL_VERSION,
  type DownloadItem,
  type IpcEvent,
  type IpcRequest,
  type IpcResponse,
  type StreamChannel,
} from '../../../protocol/ts/index.js';
import { DEFAULT_SETTINGS_SNAPSHOT, SimpleIslandStateBus } from '../../src/contracts.js';
import { LifecycleScope, type SignalTarget, type TimerDriver } from '../../src/core/lifecycle.js';
import type { OsdWindowManagerLike } from '../../src/hud/index.js';
import { EXTENSION_I18N_EN, EXTENSION_I18N_VI } from '../../src/i18n.js';
import {
  ALL_GSETTINGS_SCHEMA_KEYS,
  createGnomeRuntimeBridge,
  createGSettingsBridge,
  createIntegratedNasuIslandApp,
  GSETTINGS_SCHEMA_KEYS,
  readSettingsSnapshot,
  resolveGnomeMonitorConnector,
  type GnomeClutterEventLike,
  type GnomePanelLike,
  type GnomeRuntimeModules,
  type GSettingsLike,
} from '../../src/integration/index.js';
import { formatInputSourceShortCode } from '../../src/integration/gnome-runtime.js';
import {
  createIpcClientHandle,
  type IpcTransport,
  type IpcTransportCallbacks,
  type IpcTransportConnection,
  type NasuIpcClient,
} from '../../src/ipc/index.js';
import {
  createHeadlessShellSurfaceAdapter,
  DEFAULT_DUAL_MONITORS,
  downsampleFftBands,
  parseDroppedUriList,
  resolveCompactNookColumnIds,
  resolveFileTypeIconName,
  sanitizeLocalArtUrl,
  type GjsActorLike,
  type GjsCairoContextLike,
  type GjsShellRuntimeModules,
} from '../../src/shell/index.js';
import {
  CORE_WIDGET_IDS,
  snapMixerVolumePercent,
  type BluetoothWidgetHandle,
  type FileTrayWidgetHandle,
  type MediaWidgetHandle,
  type SystemPulseWidgetHandle,
  type TimerPomodoroWidgetHandle,
  type VolumeMixerWidgetHandle,
} from '../../src/widgets/index.js';

class ControlledTimerDriver implements TimerDriver {
  private nextId = 1;
  public readonly timeouts = new Map<number, { readonly delayMs: number; readonly cb: () => void }>();
  public readonly intervals = new Map<number, { readonly intervalMs: number; readonly cb: () => void }>();

  public scheduleTimeout(delayMs: number, callback: () => void): number {
    const id = this.nextId++;
    this.timeouts.set(id, { delayMs, cb: callback });
    return id;
  }

  public cancelTimeout(handleId: number): void {
    this.timeouts.delete(handleId);
  }

  public scheduleInterval(intervalMs: number, callback: () => void): number {
    const id = this.nextId++;
    this.intervals.set(id, { intervalMs, cb: callback });
    return id;
  }

  public cancelInterval(handleId: number): void {
    this.intervals.delete(handleId);
  }

  public fireNextTimeout(): number | null {
    const first = this.timeouts.entries().next();
    if (first.done) {
      return null;
    }
    const [id, entry] = first.value;
    this.timeouts.delete(id);
    entry.cb();
    return id;
  }

  public tickIntervals(times: number = 1): void {
    for (let step = 0; step < times; step += 1) {
      for (const entry of [...this.intervals.values()]) {
        entry.cb();
      }
    }
  }
}

class FakeSignalEmitter implements SignalTarget {
  private nextId = 1;
  private readonly handlers = new Map<
    number,
    { readonly signal: string; readonly handler: (...args: unknown[]) => unknown }
  >();

  public get activeSignalCount(): number {
    return this.handlers.size;
  }

  public connect(signalName: string, handler: (...args: unknown[]) => unknown): number {
    const id = this.nextId++;
    this.handlers.set(id, { signal: signalName, handler });
    return id;
  }

  public disconnect(connectionId: number): void {
    this.handlers.delete(connectionId);
  }

  public emit(signalName: string, ...args: unknown[]): unknown[] {
    const results: unknown[] = [];
    for (const entry of [...this.handlers.values()]) {
      if (entry.signal === signalName) {
        results.push(entry.handler(this, ...args));
      }
    }
    return results;
  }
}

class FakeGSettings extends FakeSignalEmitter implements GSettingsLike {
  private readonly store = new Map<string, string | number | boolean | string[]>([
    [GSETTINGS_SCHEMA_KEYS.material, DEFAULT_SETTINGS_SNAPSHOT.material],
    [GSETTINGS_SCHEMA_KEYS.topBarMode, DEFAULT_SETTINGS_SNAPSHOT.topBarMode],
    [GSETTINGS_SCHEMA_KEYS.enabledMonitors, [...DEFAULT_SETTINGS_SNAPSHOT.enabledMonitors]],
    [GSETTINGS_SCHEMA_KEYS.language, DEFAULT_SETTINGS_SNAPSHOT.language],
    [
      GSETTINGS_SCHEMA_KEYS.hoverCenterHalfWidthPx,
      DEFAULT_SETTINGS_SNAPSHOT.hoverCenterHalfWidthPx,
    ],
    [GSETTINGS_SCHEMA_KEYS.hoverDelayMs, DEFAULT_SETTINGS_SNAPSHOT.hoverDelayMs],
    [GSETTINGS_SCHEMA_KEYS.nookWidgets, [...DEFAULT_SETTINGS_SNAPSHOT.nookWidgets]],
    [GSETTINGS_SCHEMA_KEYS.liveActivitiesEnabled, DEFAULT_SETTINGS_SNAPSHOT.liveActivitiesEnabled],
    [GSETTINGS_SCHEMA_KEYS.pulseViewMode, DEFAULT_SETTINGS_SNAPSHOT.pulseViewMode],
    [GSETTINGS_SCHEMA_KEYS.toggleNookShortcut, [...DEFAULT_SETTINGS_SNAPSHOT.toggleNookShortcut]],
  ]);

  public setRaw(key: string, value: string | number | boolean | readonly string[]): void {
    const stored: string | number | boolean | string[] =
      typeof value === 'object' ? [...value] : value;
    this.store.set(key, stored);
    this.emit('changed', key);
  }

  public get_string(key: string): string {
    const val = this.store.get(key);
    if (typeof val !== 'string') {
      throw new Error(`Key ${key} is not a string`);
    }
    return val;
  }

  public get_int(key: string): number {
    const val = this.store.get(key);
    if (typeof val !== 'number') {
      throw new Error(`Key ${key} is not an int`);
    }
    return val;
  }

  public get_boolean(key: string): boolean {
    const val = this.store.get(key);
    if (typeof val !== 'boolean') {
      throw new Error(`Key ${key} is not a boolean`);
    }
    return val;
  }

  public get_strv(key: string): string[] {
    const val = this.store.get(key);
    if (!Array.isArray(val)) {
      throw new Error(`Key ${key} is not a strv`);
    }
    return [...val];
  }

  public set_strv(key: string, value: readonly string[]): boolean {
    this.store.set(key, [...value]);
    this.emit('changed', key);
    return true;
  }
}

class InMemoryDaemonTransport implements IpcTransport {
  public shouldFailConnect = false;
  public connectAttempts = 0;
  public readonly rpcLog: IpcRequest['method'][] = [];
  public readonly serverChannelCounts = new Map<StreamChannel, number>();
  private callbacks: IpcTransportCallbacks | null = null;
  private open = false;

  public async connect(
    _socketPath: string,
    callbacks: IpcTransportCallbacks,
  ): Promise<IpcTransportConnection> {
    this.connectAttempts += 1;
    if (this.shouldFailConnect) {
      throw new Error('ENOENT: nasu-daemon socket unavailable');
    }
    this.callbacks = callbacks;
    this.open = true;

    const handleWrite = (chunk: string): void => {
      if (!this.open) {
        throw new Error('Transport closed');
      }
      for (const line of chunk.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.length === 0) {
          continue;
        }
        const msg = decodeNdjsonLine(trimmed);
        if (msg.kind === 'request') {
          this.handleRpc(msg);
        }
      }
    };

    const handleClose = (): void => {
      if (!this.open) {
        return;
      }
      this.open = false;
      this.serverChannelCounts.clear();
      callbacks.onClose('client-disposed');
    };

    return {
      get isOpen(): boolean {
        return true;
      },
      write: handleWrite,
      dispose: handleClose,
    };
  }

  public pushEvent(event: IpcEvent): void {
    if (!this.open || !this.callbacks) {
      return;
    }
    this.callbacks.onData(encodeNdjsonLine(event));
  }

  private respond(response: IpcResponse): void {
    if (!this.open || !this.callbacks) {
      return;
    }
    this.callbacks.onData(encodeNdjsonLine(response));
  }

  private handleRpc(req: IpcRequest): void {
    this.rpcLog.push(req.method);
    const ok = (result: Record<string, unknown>): void => {
      this.respond({
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'response',
        id: req.id,
        ok: true,
        result,
      });
    };

    switch (req.method) {
      case 'stream.subscribe': {
        const channel = req.params.channel;
        const next = (this.serverChannelCounts.get(channel) ?? 0) + 1;
        this.serverChannelCounts.set(channel, next);
        ok({ channel, activeCount: next });
        return;
      }
      case 'stream.unsubscribe': {
        const channel = req.params.channel;
        const next = Math.max(0, (this.serverChannelCounts.get(channel) ?? 1) - 1);
        if (next === 0) {
          this.serverChannelCounts.delete(channel);
        } else {
          this.serverChannelCounts.set(channel, next);
        }
        ok({ channel, activeCount: next });
        return;
      }
      case 'media.listPlayers': {
        ok({
          players: [
            {
              playerId: 'org.mpris.MediaPlayer2.spotify',
              identity: 'Spotify',
              playbackStatus: 'playing',
              title: 'Nasu Nocturne',
              artist: 'Monochrome Ensemble',
              album: 'Glass v3',
              positionMs: 42_000,
              durationMs: 180_000,
              canControl: true,
            },
          ],
        });
        return;
      }
      case 'lyrics.get': {
        ok({
          source: 'cache',
          synced: [
            { timeMs: 0, text: 'Intro' },
            { timeMs: 30_000, text: 'Quiet glass skyline' },
          ],
          plain: null,
        });
        return;
      }
      case 'pulse.getSnapshot': {
        ok({
          timestampMs: 1_700_000_000_000,
          cpuPercent: 22.5,
          ramUsedMb: 6_144,
          ramTotalMb: 16_384,
          gpuPercent: 12,
          netRxBps: 512_000,
          netTxBps: 64_000,
          powerWatts: 9.4,
        });
        return;
      }
      case 'audio.listStreams': {
        ok({
          streams: [
            {
              id: 101,
              appName: 'Firefox',
              mediaName: 'Lo-Fi Radio',
              volume: 0.85,
              muted: false,
            },
          ],
        });
        return;
      }
      case 'audio.listOutputs': {
        ok({
          outputs: [
            {
              id: 40,
              name: 'alsa_output.pci',
              description: 'Built-in Speakers',
              isDefault: true,
              volume: 0.75,
              muted: false,
            },
          ],
        });
        return;
      }
      case 'downloads.list': {
        ok({
          items: [
            {
              id: 'dl-1',
              fileName: 'nasu-release.tar.gz',
              path: '/home/nhatnam/Downloads/nasu-release.tar.gz',
              bytesReceived: 5_000_000,
              bytesTotal: 10_000_000,
              status: 'active',
            },
          ],
        });
        return;
      }
      case 'bluetooth.listDevices': {
        ok({
          devices: [
            {
              address: 'AA:BB:CC:DD:EE:FF',
              name: 'Studio Buds',
              connected: true,
              batteryPercent: 84,
              icon: 'audio-headphones',
            },
          ],
        });
        return;
      }
      case 'battery.getState': {
        ok({
          percentage: 78,
          state: 'discharging',
          lowSticky: false,
        });
        return;
      }
      default: {
        ok({ status: 'ok' });
      }
    }
  }
}

class FakeStActor extends FakeSignalEmitter implements GjsActorLike {
  public style_class: string;
  public visible = true;
  public text: string;
  public reactive: boolean;
  public can_focus: boolean;
  public x = 0;
  public y = 0;
  public width = 0;
  public height = 0;
  public destroyed = false;
  public focusGrabCount = 0;
  public readonly initParams: Record<string, unknown> | undefined;
  public readonly children: FakeStActor[] = [];

  public constructor(params?: Record<string, unknown>) {
    super();
    this.initParams = params;
    this.style_class = typeof params?.['style_class'] === 'string' ? params['style_class'] : '';
    this.text =
      typeof params?.['text'] === 'string'
        ? params['text']
        : typeof params?.['label'] === 'string'
          ? params['label']
          : '';
    this.reactive = Boolean(params?.['reactive']);
    this.can_focus = Boolean(params?.['can_focus']);
  }

  public set_position(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  public set_size(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  public add_child(child: GjsActorLike): void {
    this.children.push(child as FakeStActor);
  }

  public remove_child(child: GjsActorLike): void {
    const idx = this.children.indexOf(child as FakeStActor);
    if (idx >= 0) {
      this.children.splice(idx, 1);
    }
  }

  public remove_all_children(): void {
    this.children.length = 0;
  }

  public get_children(): readonly GjsActorLike[] {
    return [...this.children];
  }

  public grab_key_focus(): void {
    this.focusGrabCount += 1;
  }

  public destroy(): void {
    this.destroyed = true;
  }
}

function collectStyleClasses(actor: FakeStActor): string[] {
  const result = [actor.style_class];
  for (const child of actor.children) {
    result.push(...collectStyleClasses(child));
  }
  return result;
}

function createFakeGnomeRuntimeHarness() {
  const chromeActors = new Map<FakeStActor, Record<string, boolean> | undefined>();
  const allCreatedActors: FakeStActor[] = [];
  const registeredKeybindings = new Map<string, () => void>();
  const layoutSignals = new FakeSignalEmitter();
  const stageSignals = new FakeSignalEmitter();
  const workspaceSignals = new FakeSignalEmitter();

  const panel: GnomePanelLike = { visible: true, opacity: 255, reactive: true, height: 32 };
  const panelBox: GnomePanelLike = { visible: true, opacity: 255, reactive: true, height: 32 };

  const osdPassthroughCalls: string[] = [];
  const originalShow = (
    _monitorIndex: number,
    icon: { get_names?(): readonly string[]; to_string?(): string | null } | string | null,
  ): void => {
    osdPassthroughCalls.push(typeof icon === 'string' ? icon : (icon?.to_string?.() ?? 'icon'));
  };
  const originalShowAll = (
    icon: { get_names?(): readonly string[]; to_string?(): string | null } | string | null,
  ): void => {
    osdPassthroughCalls.push(typeof icon === 'string' ? icon : (icon?.to_string?.() ?? 'icon'));
  };
  let osdHideAllCount = 0;
  const osdManager: OsdWindowManagerLike = {
    show: originalShow,
    showAll: originalShowAll,
    hideAll: () => {
      osdHideAllCount += 1;
    },
  };

  let monitorList: {
    index: number;
    connector: string;
    x: number;
    y: number;
    width: number;
    height: number;
    geometry_scale: number;
  }[] = [
    { index: 0, connector: 'eDP-1', x: 0, y: 0, width: 1920, height: 1080, geometry_scale: 1 },
    { index: 1, connector: 'DP-2', x: 1920, y: 0, width: 1920, height: 1080, geometry_scale: 1 },
  ];

  class TrackedActor extends FakeStActor {
    public constructor(params?: Record<string, unknown>) {
      super(params);
      allCreatedActors.push(this);
    }
  }

  const modules: GnomeRuntimeModules = {
    St: {
      BoxLayout: TrackedActor,
      Label: TrackedActor,
      Button: TrackedActor,
    },
    Main: {
      layoutManager: {
        get monitors() {
          return monitorList;
        },
        primaryIndex: 0,
        panelBox,
        addChrome(actor: GjsActorLike, params?: Record<string, boolean>): void {
          chromeActors.set(actor as FakeStActor, params);
        },
        removeChrome(actor: GjsActorLike): void {
          chromeActors.delete(actor as FakeStActor);
        },
        connect: (sig, fn) => layoutSignals.connect(sig, fn),
        disconnect: (id) => layoutSignals.disconnect(id),
      },
      osdWindowManager: osdManager,
      panel,
      wm: {
        addKeybinding(name, _settings, _flags, _modes, handler): void {
          registeredKeybindings.set(name, handler);
        },
        removeKeybinding(name): void {
          registeredKeybindings.delete(name);
        },
      },
    },
    Clutter: {
      EventType: { MOTION: 3, KEY_PRESS: 1, BUTTON_PRESS: 6 },
      Orientation: { HORIZONTAL: 0, VERTICAL: 1 },
      KEY_Escape: 0xff1b,
      EVENT_STOP: true,
      EVENT_PROPAGATE: false,
    },
    Meta: { KeyBindingFlags: { NONE: 0 } },
    Shell: {
      ActionMode: { NORMAL: 1, OVERVIEW: 2 },
      WindowTracker: {
        get_default: () => ({
          focus_app: { get_name: () => 'Firefox' },
        }),
      },
    },
    global: {
      stage: stageSignals,
      display: {
        get_monitor_name: (index: number) => monitorList[index]?.connector ?? null,
      },
      workspace_manager: {
        get_active_workspace_index: () => 0,
        connect: (sig, fn) => workspaceSignals.connect(sig, fn),
        disconnect: (id) => workspaceSignals.disconnect(id),
      },
    },
  };

  return {
    modules,
    chromeActors,
    allCreatedActors,
    registeredKeybindings,
    layoutSignals,
    stageSignals,
    workspaceSignals,
    panel,
    panelBox,
    osdManager,
    originalShow,
    originalShowAll,
    osdPassthroughCalls,
    getOsdHideAllCount: () => osdHideAllCount,
    setMonitors(next: typeof monitorList): void {
      monitorList = next;
      layoutSignals.emit('monitors-changed');
    },
    emitStageMotion(x: number, y: number): unknown[] {
      const event: GnomeClutterEventLike = {
        type: () => 3,
        get_coords: () => [x, y] as const,
      };
      return stageSignals.emit('captured-event', event);
    },
    emitStageKey(symbol: number): unknown[] {
      const event: GnomeClutterEventLike = {
        type: () => 1,
        get_key_symbol: () => symbol,
      };
      return stageSignals.emit('captured-event', event);
    },
    emitStageClick(x: number, y: number): unknown[] {
      const event: GnomeClutterEventLike = {
        type: () => 6,
        get_coords: () => [x, y] as const,
      };
      return stageSignals.emit('captured-event', event);
    },
  };
}

test('GSettingsBridge: validates/clamps all 11 schema keys, hot-reloads bus, and syncs nook-widgets cleanly', () => {
  assert.equal(ALL_GSETTINGS_SCHEMA_KEYS.length, 11);

  const scope = new LifecycleScope();
  const settings = new FakeGSettings();
  const bus = new SimpleIslandStateBus(DEFAULT_SETTINGS_SNAPSHOT);

  // Verify safe fallback/clamping on invalid or out-of-range inputs.
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.material, 'neon-invalid');
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.topBarMode, 'unknown-mode');
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.language, 'fr');
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.hoverCenterHalfWidthPx, 999);
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.hoverDelayMs, -20);
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.pulseViewMode, 'pie');
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.hudStyle, 'floating-invalid');

  const validated = readSettingsSnapshot(settings);
  assert.equal(validated.material, 'liquid-glass');
  assert.equal(validated.topBarMode, 'seamless-full-width');
  assert.equal(validated.language, 'vi');
  assert.equal(validated.hoverCenterHalfWidthPx, 320);
  assert.equal(validated.hoverDelayMs, 0);
  assert.equal(validated.pulseViewMode, 'cards');
  assert.equal(validated.hudStyle, 'classic');

  const bridge = createGSettingsBridge({ scope, settings, bus });
  assert.equal(settings.activeSignalCount, 1);

  // Update all 10 GSettings keys live and confirm immediate bus propagation.
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.material, 'classic');
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.topBarMode, 'auto-hide');
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.enabledMonitors, ['DP-2', 'DP-2', ' ']);
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.language, 'en');
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.hoverCenterHalfWidthPx, 180);
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.hoverDelayMs, 240);
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.nookWidgets, ['timer', 'media', 'pulse']);
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.liveActivitiesEnabled, false);
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.pulseViewMode, 'rings');
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.toggleNookShortcut, ['<Super><Shift>n']);

  const snap = bus.getSnapshot().settings;
  assert.equal(snap.material, 'classic');
  assert.equal(snap.topBarMode, 'auto-hide');
  assert.deepEqual(snap.enabledMonitors, ['DP-2']);
  assert.equal(snap.language, 'en');
  assert.equal(snap.hoverCenterHalfWidthPx, 180);
  assert.equal(snap.hoverDelayMs, 240);
  assert.deepEqual(snap.nookWidgets, ['timer', 'media', 'pulse']);
  assert.equal(snap.liveActivitiesEnabled, false);
  assert.equal(snap.pulseViewMode, 'rings');
  assert.deepEqual(snap.toggleNookShortcut, ['<Super><Shift>n']);

  // Updating nookWidgets via bus writes back to GSettings without recursion.
  bus.updateSettings({
    ...snap,
    nookWidgets: ['pulse', 'timer'],
  });
  assert.deepEqual(settings.get_strv(GSETTINGS_SCHEMA_KEYS.nookWidgets), ['pulse', 'timer']);

  scope.dispose();
  assert.equal(bridge.isDisposed(), true);
  assert.equal(settings.activeSignalCount, 0);
  assert.equal(scope.activeCount, 0);
});

test('Integrated App: demand-driven fft/pulse lifecycle across Nook modes, hot-reload widgets, and offline degradation', async () => {
  const timerDriver = new ControlledTimerDriver();
  const settings = new FakeGSettings();
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.nookWidgets, [...CORE_WIDGET_IDS]);
  const transport = new InMemoryDaemonTransport();
  const ipc: NasuIpcClient = createIpcClientHandle({ transport });
  const surface = createHeadlessShellSurfaceAdapter(DEFAULT_DUAL_MONITORS);

  const app = createIntegratedNasuIslandApp({
    timerDriver,
    settings,
    ipc,
    surfaceAdapter: surface,
    monitors: DEFAULT_DUAL_MONITORS,
    osdManager: null,
    autoConnectIpc: false,
  });
  app.start();

  const connected = await ipc.connect();
  assert.equal(connected, true);

  // When Nook is closed, demand-driven channels fft & pulse MUST stay at 0.
  assert.equal(app.coordinator.nook.getMode(), 'closed');
  assert.equal(ipc.getChannelRefCount('fft'), 0);
  assert.equal(ipc.getChannelRefCount('pulse'), 0);
  assert.equal(transport.serverChannelCounts.get('fft') ?? 0, 0);
  assert.equal(transport.serverChannelCounts.get('pulse') ?? 0, 0);

  // Open Nook -> 'nook': both fft and pulse subscribe to 1, and widgets refresh via IPC.
  app.coordinator.setNookMode('nook');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ipc.getChannelRefCount('fft'), 1);
  assert.equal(ipc.getChannelRefCount('pulse'), 1);
  assert.equal(transport.serverChannelCounts.get('fft'), 1);
  assert.equal(transport.serverChannelCounts.get('pulse'), 1);

  const mediaWidget = app.getMountedWidget<MediaWidgetHandle>('media');
  const pulseWidget = app.getMountedWidget<SystemPulseWidgetHandle>('pulse');
  const mixerWidget = app.getMountedWidget<VolumeMixerWidgetHandle>('volume-mixer');
  const trayWidget = app.getMountedWidget<FileTrayWidgetHandle>('downloads');
  const btWidget = app.getMountedWidget<BluetoothWidgetHandle>('bluetooth');
  assert.ok(mediaWidget && pulseWidget && mixerWidget && trayWidget && btWidget);
  assert.equal(mediaWidget.getState().activePlayer?.title, 'Nasu Nocturne');
  assert.equal(pulseWidget.getState().latestSample?.cpuPercent, 22.5);
  assert.equal(mixerWidget.getState().streams.length, 1);
  assert.equal(trayWidget.getState().downloads.length, 1);
  assert.equal(btWidget.getState().devices.length, 1);

  // Switch to 'music': fft stays 1, pulse drops to 0.
  app.coordinator.setNookMode('music');
  assert.equal(ipc.getChannelRefCount('fft'), 1);
  assert.equal(ipc.getChannelRefCount('pulse'), 0);
  assert.equal(transport.serverChannelCounts.get('pulse') ?? 0, 0);

  // Switch to 'mixer': both fft and pulse drop to 0, audio refreshed.
  const audioCallsBefore = transport.rpcLog.filter((m) => m === 'audio.listStreams').length;
  app.coordinator.setNookMode('mixer');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ipc.getChannelRefCount('fft'), 0);
  assert.equal(ipc.getChannelRefCount('pulse'), 0);
  assert.ok(transport.rpcLog.filter((m) => m === 'audio.listStreams').length > audioCallsBefore);

  // Switch to 'tray': downloads refreshed, fft/pulse remain 0.
  const dlCallsBefore = transport.rpcLog.filter((m) => m === 'downloads.list').length;
  app.coordinator.setNookMode('tray');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ipc.getChannelRefCount('fft'), 0);
  assert.equal(ipc.getChannelRefCount('pulse'), 0);
  assert.ok(transport.rpcLog.filter((m) => m === 'downloads.list').length > dlCallsBefore);

  // Re-open 'nook', then hot-reload GSettings nook-widgets & pulse-view-mode without leaking subscriptions.
  app.coordinator.setNookMode('nook');
  assert.equal(ipc.getChannelRefCount('fft'), 1);
  assert.equal(ipc.getChannelRefCount('pulse'), 1);

  settings.setRaw(GSETTINGS_SCHEMA_KEYS.pulseViewMode, 'list');
  assert.equal(
    app.getMountedWidget<SystemPulseWidgetHandle>('pulse')?.getState().viewMode,
    'list',
  );

  // Disable 'pulse' and reorder remaining widgets via GSettings live -> pulse ref-count drops to 0.
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.nookWidgets, ['timer', 'media', 'bluetooth']);
  assert.deepEqual(app.registry.getMountedIds(), ['timer', 'media', 'bluetooth']);
  assert.equal(ipc.getChannelRefCount('pulse'), 0);
  assert.equal(ipc.getChannelRefCount('fft'), 1);
  assert.equal(transport.serverChannelCounts.get('pulse') ?? 0, 0);

  // Close Nook -> fft drops to 0.
  app.coordinator.setNookMode('closed');
  assert.equal(ipc.getChannelRefCount('fft'), 0);
  assert.equal(ipc.getChannelRefCount('pulse'), 0);
  assert.equal(transport.serverChannelCounts.get('fft') ?? 0, 0);

  app.dispose();
  assert.equal(ipc.getChannelRefCount('fft'), 0);
  assert.equal(ipc.getChannelRefCount('pulse'), 0);
  assert.equal(app.scope.activeCount, 0);
  assert.equal(timerDriver.timeouts.size, 0);
  assert.equal(timerDriver.intervals.size, 0);

  // Graceful offline degradation when daemon is not running (0 unhandled rejection).
  const offlineTransport = new InMemoryDaemonTransport();
  offlineTransport.shouldFailConnect = true;
  const offlineApp = createIntegratedNasuIslandApp({
    timerDriver: new ControlledTimerDriver(),
    transport: offlineTransport,
    surfaceAdapter: createHeadlessShellSurfaceAdapter(DEFAULT_DUAL_MONITORS),
    monitors: DEFAULT_DUAL_MONITORS,
    osdManager: null,
    autoConnectIpc: true,
  });
  offlineApp.start();
  offlineApp.coordinator.setNookMode('nook');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(offlineApp.coordinator.getRenderState().ipcConnected, false);
  offlineApp.dispose();
  assert.equal(offlineApp.scope.activeCount, 0);
});

test('Integrated App: Timer/Pomodoro pushes Live Activity with priority ordering and clears on finish/reset/unmount', () => {
  const timerDriver = new ControlledTimerDriver();
  const settings = new FakeGSettings();
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.nookWidgets, ['media', 'timer']);

  const app = createIntegratedNasuIslandApp({
    timerDriver,
    settings,
    surfaceAdapter: createHeadlessShellSurfaceAdapter(DEFAULT_DUAL_MONITORS),
    monitors: DEFAULT_DUAL_MONITORS,
    osdManager: null,
    autoConnectIpc: false,
    widgets: {
      timer: {
        tickIntervalMs: 1_000,
        initialMode: 'quick-timer',
        initialQuickMinutes: 1,
      },
    },
  });
  app.start();

  const timerWidget = app.getMountedWidget<TimerPomodoroWidgetHandle>('timer');
  assert.ok(timerWidget);
  assert.equal(app.coordinator.activities.getActiveActivity(), null);

  // Start timer -> pushes timer Live Activity (priority 60) and switches bus to 'activity'.
  timerWidget.start();
  const activeTimer = app.coordinator.activities.getActiveActivity();
  assert.ok(activeTimer);
  assert.equal(activeTimer.kind, 'timer');
  assert.equal(activeTimer.priority, 60);
  assert.equal(app.bus.getSnapshot().mode, 'activity');

  // Higher-priority low battery (priority 100) preempts Timer while Timer stays queued.
  app.coordinator.activities.handleBatteryState({
    percentage: 15,
    state: 'discharging',
    lowSticky: true,
  });
  assert.equal(app.coordinator.activities.getActiveActivity()?.kind, 'battery-low');
  assert.equal(app.coordinator.activities.getSnapshot().queue.length, 2);

  // Battery recovers -> Timer returns as top Live Activity.
  app.coordinator.activities.handleBatteryState({
    percentage: 55,
    state: 'charging',
    lowSticky: false,
  });
  app.coordinator.activities.dismiss('battery-charge');
  assert.equal(app.coordinator.activities.getActiveActivity()?.kind, 'timer');

  // Tick timer to completion (60 ticks of 1s) -> Timer Live Activity clears automatically.
  timerDriver.tickIntervals(60);
  assert.equal(timerWidget.getState().status, 'completed');
  assert.equal(app.coordinator.activities.getActiveActivity(), null);
  assert.equal(app.bus.getSnapshot().mode, 'idle');

  // Restart timer in Pomodoro mode then unmount 'timer' via GSettings -> activity clears cleanly.
  timerWidget.setMode('pomodoro');
  timerWidget.start();
  assert.equal(app.coordinator.activities.getActiveActivity()?.kind, 'timer');
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.nookWidgets, ['media']);
  assert.equal(app.coordinator.activities.getActiveActivity(), null);

  app.dispose();
  assert.equal(app.scope.activeCount, 0);
  assert.equal(timerDriver.intervals.size, 0);
});

test('GNOME Shell 50 Runtime Bridge: 3x enable/disable cycles restore Main.osdWindowManager, Main.panel, keybindings, signals, actors & channels cleanly', async () => {
  const harness = createFakeGnomeRuntimeHarness();
  const settings = new FakeGSettings();
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.nookWidgets, [...CORE_WIDGET_IDS]);

  for (let cycle = 1; cycle <= 3; cycle += 1) {
    const timerDriver = new ControlledTimerDriver();
    const transport = new InMemoryDaemonTransport();
    const ipc = createIpcClientHandle({ transport });
    const runtimeBridge = createGnomeRuntimeBridge(harness.modules);

    // Ensure baseline 2 monitors at start of each cycle.
    harness.setMonitors([
      { index: 0, connector: 'eDP-1', x: 0, y: 0, width: 1920, height: 1080, geometry_scale: 1 },
      { index: 1, connector: 'DP-2', x: 1920, y: 0, width: 1920, height: 1080, geometry_scale: 1 },
    ]);

    const app = createIntegratedNasuIslandApp({
      timerDriver,
      settings,
      ipc,
      runtimeBridge,
      autoConnectIpc: false,
    });
    app.start();
    await ipc.connect();

    // 1. Multi-monitor chrome actors: seamless-full-width reserves 32px struts (affectsStruts: true).
    assert.equal(harness.chromeActors.size, 2);
    for (const [actor, chromeParams] of harness.chromeActors.entries()) {
      assert.equal(chromeParams?.['affectsStruts'], true);
      assert.equal(chromeParams?.['trackFullscreen'], true);
      assert.equal(actor.can_focus, false);
      assert.equal(actor.focusGrabCount, 0);
    }

    // 2. Main.panel and chrome affectsStruts coordinate across all 3 top-bar-mode values.
    assert.equal(harness.panel.visible, false);
    settings.setRaw(GSETTINGS_SCHEMA_KEYS.topBarMode, 'slide-below');
    assert.equal(harness.panel.visible, true);
    for (const [, chromeParams] of harness.chromeActors.entries()) {
      assert.equal(chromeParams?.['affectsStruts'], false);
    }
    const slideLayouts = app.coordinator.getMonitorLayouts();
    assert.equal(slideLayouts[0]?.barBounds.y, 32);
    assert.equal(slideLayouts[1]?.barBounds.y, 0);

    settings.setRaw(GSETTINGS_SCHEMA_KEYS.topBarMode, 'auto-hide');
    assert.equal(harness.panel.visible, false);
    for (const [, chromeParams] of harness.chromeActors.entries()) {
      assert.equal(chromeParams?.['affectsStruts'], false);
    }

    settings.setRaw(GSETTINGS_SCHEMA_KEYS.topBarMode, 'seamless-full-width');
    assert.equal(harness.panel.visible, false);
    for (const [, chromeParams] of harness.chromeActors.entries()) {
      assert.equal(chromeParams?.['affectsStruts'], true);
    }
    const seamlessLayouts = app.coordinator.getMonitorLayouts();
    assert.equal(seamlessLayouts[0]?.barBounds.y, 0);
    assert.equal(seamlessLayouts[1]?.barBounds.y, 0);

    // 3. Hover side reveals bar without opening Nook; hover center ±130px + 120ms opens Nook Grid.
    harness.emitStageMotion(160, 10);
    assert.equal(app.coordinator.nook.isOpen(), false);
    harness.emitStageMotion(960, 10);
    assert.equal(timerDriver.timeouts.size, 1);
    timerDriver.fireNextTimeout();
    assert.equal(app.coordinator.nook.isOpen(), true);
    assert.equal(ipc.getChannelRefCount('fft'), 1);
    assert.equal(ipc.getChannelRefCount('pulse'), 1);

    // Nook panel chrome actor is mounted alongside the 2 monitor bars.
    const nookActor = [...harness.chromeActors.keys()].find((a) =>
      a.style_class.includes('nasu-nook-panel'),
    );
    assert.ok(nookActor);
    assert.equal(nookActor.initParams?.['orientation'], 1);
    assert.equal(
      harness.allCreatedActors.some((actor) =>
        actor.initParams ? Object.prototype.hasOwnProperty.call(actor.initParams, 'vertical') : false,
      ),
      false,
    );
    const nookClasses = collectStyleClasses(nookActor);
    assert.ok(nookClasses.some((cls) => cls.includes('nasu-nook-tab--active')));
    assert.ok(nookClasses.some((cls) => cls.includes('nasu-nook-widget-card')));

    // 4. Escape closes Nook; global toggle-nook-shortcut reopens; outside click closes.
    const escResults = harness.emitStageKey(0xff1b);
    assert.equal(escResults.includes(true), true);
    assert.equal(app.coordinator.nook.isOpen(), false);
    assert.equal(ipc.getChannelRefCount('fft'), 0);
    assert.equal(ipc.getChannelRefCount('pulse'), 0);

    const toggleHandler = harness.registeredKeybindings.get(
      GSETTINGS_SCHEMA_KEYS.toggleNookShortcut,
    );
    assert.ok(toggleHandler);
    toggleHandler();
    assert.equal(app.coordinator.nook.isOpen(), true);

    harness.emitStageClick(100, 700);
    assert.equal(app.coordinator.nook.isOpen(), false);

    // 5. Main.osdWindowManager interception (volume boost 135% + brightness 1/64 + other pass-through).
    assert.equal(app.coordinator.hud.isOsdIntercepted(), true);
    harness.osdManager.show?.(0, 'audio-volume-high-symbolic', 'Speakers', 1.35, 1.5);
    const hudActor = [...harness.chromeActors.keys()].find((a) =>
      a.style_class.includes('nasu-hud-pill'),
    );
    assert.ok(hudActor);
    const hudClasses = collectStyleClasses(hudActor);
    assert.ok(hudClasses.some((cls) => cls.includes('nasu-hud-volume-segment--overflow')));
    assert.ok(hudClasses.some((cls) => cls.includes('nasu-hud-value--warning')));

    app.coordinator.hud.adjustBrightness(1, 'fine', 'eDP-1');
    const brightHud = [...harness.chromeActors.keys()].find((a) =>
      a.style_class.includes('nasu-hud-pill'),
    );
    assert.ok(brightHud);
    assert.ok(
      collectStyleClasses(brightHud).some((cls) => cls.includes('nasu-hud-brightness-fill')),
    );

    const passthroughBefore = harness.osdPassthroughCalls.length;
    harness.osdManager.show?.(0, 'keyboard-caps-lock-symbolic', 'Caps Lock', 1, 1);
    assert.equal(harness.osdPassthroughCalls.length, passthroughBefore + 1);

    // 6. Hot-unplug DP-2 via monitors-changed updates mounted connectors cleanly.
    harness.setMonitors([
      { index: 0, connector: 'eDP-1', x: 0, y: 0, width: 1920, height: 1080, geometry_scale: 1 },
    ]);
    assert.deepEqual(runtimeBridge.surfaceAdapter.getMountedConnectors(), ['eDP-1']);

    // 7. Dispose (disable()) twice idempotently -> 0 leaks & 100% restoration.
    app.dispose();
    app.dispose();

    assert.equal(app.scope.activeCount, 0, `cycle ${cycle}: scope activeCount must be 0`);
    assert.equal(timerDriver.timeouts.size, 0, `cycle ${cycle}: 0 timeouts remaining`);
    assert.equal(timerDriver.intervals.size, 0, `cycle ${cycle}: 0 intervals remaining`);
    assert.equal(settings.activeSignalCount, 0, `cycle ${cycle}: 0 GSettings signals remaining`);
    assert.equal(harness.layoutSignals.activeSignalCount, 0, `cycle ${cycle}: 0 layout signals`);
    assert.equal(harness.stageSignals.activeSignalCount, 0, `cycle ${cycle}: 0 stage signals`);
    assert.equal(
      harness.workspaceSignals.activeSignalCount,
      0,
      `cycle ${cycle}: 0 workspace signals`,
    );
    assert.equal(harness.chromeActors.size, 0, `cycle ${cycle}: 0 chrome actors remaining`);
    assert.equal(harness.registeredKeybindings.size, 0, `cycle ${cycle}: 0 keybindings remaining`);
    assert.equal(ipc.getChannelRefCount('fft'), 0, `cycle ${cycle}: fft ref-count must be 0`);
    assert.equal(ipc.getChannelRefCount('pulse'), 0, `cycle ${cycle}: pulse ref-count must be 0`);
    assert.equal(
      transport.serverChannelCounts.size,
      0,
      `cycle ${cycle}: daemon channel map must be empty`,
    );
    assert.equal(
      harness.osdManager.show,
      harness.originalShow,
      `cycle ${cycle}: Main.osdWindowManager.show restored`,
    );
    assert.equal(
      harness.osdManager.showAll,
      harness.originalShowAll,
      `cycle ${cycle}: Main.osdWindowManager.showAll restored`,
    );
    assert.equal(harness.panel.visible, true, `cycle ${cycle}: Main.panel.visible restored`);
    assert.equal(harness.panel.opacity, 255, `cycle ${cycle}: Main.panel.opacity restored`);
    assert.equal(harness.panelBox.visible, true, `cycle ${cycle}: panelBox.visible restored`);
    assert.ok(harness.allCreatedActors.every((actor) => actor.focusGrabCount === 0));
  }
});

test('dev-install.sh: dry-run succeeds and staging install produces complete GNOME Shell 50 bundle without touching $HOME or repo schemas/', () => {
  const repoRoot = process.cwd();
  const scriptPath = path.join(repoRoot, 'scripts', 'dev-install.sh');
  assert.ok(fs.existsSync(scriptPath));

  // Verify bash syntax and dry-run unconditionally across all environments.
  execFileSync('bash', ['-n', scriptPath], { cwd: repoRoot, stdio: 'pipe' });
  const dryRunTmp = path.join(os.tmpdir(), `nasu-dry-run-${process.pid}-${Date.now()}`);
  const dryRunOut = execFileSync(
    'bash',
    [scriptPath, '--dry-run', '--extension-only', '--staging-dir', dryRunTmp],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.match(dryRunOut, /\[dev-install\]\[dry-run\]/);
  assert.equal(fs.existsSync(dryRunTmp), false);

  // Full staging verification whenever glib-compile-schemas is present (local + Ubuntu CI).
  const hasGlibCompile =
    spawnSync('glib-compile-schemas', ['--version'], { encoding: 'utf8' }).status === 0;
  if (!hasGlibCompile) {
    return;
  }

  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nasu-staging-test-'));
  try {
    execFileSync(
      'bash',
      [scriptPath, '--extension-only', '--staging-dir', stagingDir],
      { cwd: repoRoot, stdio: 'pipe' },
    );

    const expectedArtifacts = [
      'extension.js',
      'prefs.js',
      'metadata.json',
      'stylesheet.css',
      path.join('schemas', 'org.gnome.shell.extensions.nasu-island.gschema.xml'),
      path.join('schemas', 'gschemas.compiled'),
      path.join('locale', 'vi', 'LC_MESSAGES', 'nasu-island.mo'),
      path.join('locale', 'en', 'LC_MESSAGES', 'nasu-island.mo'),
    ];
    for (const rel of expectedArtifacts) {
      const full = path.join(stagingDir, rel);
      assert.ok(fs.existsSync(full), `Missing staged artifact: ${rel}`);
      assert.ok(fs.statSync(full).size > 0, `Empty staged artifact: ${rel}`);
    }

    // Confirm generated .mo catalogs start with valid GNU gettext MO magic (0x950412de LE).
    for (const lang of ['vi', 'en']) {
      const moPath = path.join(stagingDir, 'locale', lang, 'LC_MESSAGES', 'nasu-island.mo');
      const header = fs.readFileSync(moPath).subarray(0, 4);
      const magicLe = header.readUInt32LE(0);
      assert.equal(magicLe, 0x950412de, `${lang} .mo must carry GNU MO little-endian magic`);
    }

    // Ensure repo schemas/gschemas.compiled was NOT dirtied.
    assert.equal(
      fs.existsSync(path.join(repoRoot, 'schemas', 'gschemas.compiled')),
      false,
      'Repository schemas/gschemas.compiled must never be created by dev-install.sh',
    );
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
  assert.equal(fs.existsSync(stagingDir), false);
});

test('GNOME Shell 50.1 Meta.MonitorManager & Clutter-18 fallback: resolves connectors via get_logical_monitors() and get_monitors() fallback, filters enabled-monitors, and honors DEFAULT_CLUTTER_BUTTON_PRESS = 6', () => {
  const stageSignals = new FakeSignalEmitter();
  const chromeActors = new Set<GjsActorLike>();

  // 1. Primary path: global.backend.get_monitor_manager().get_logical_monitors() with DP-2 at index 0 and HDMI-1 at index 1.
  // Real GNOME Shell 50.1 layoutManager monitors have no `.connector` and global.display has no `get_monitor_name`.
  const logicalModules: GnomeRuntimeModules = {
    St: {
      BoxLayout: FakeStActor,
      Label: FakeStActor,
      Button: FakeStActor,
    },
    Main: {
      layoutManager: {
        primaryIndex: 0,
        panelBox: { visible: true, opacity: 255, reactive: true, height: 32 },
        monitors: [
          { index: 0, x: 0, y: 0, width: 2560, height: 1440, geometry_scale: 1 },
          { index: 1, x: 2560, y: 0, width: 1920, height: 1080, geometry_scale: 1 },
        ],
        addChrome(actor: GjsActorLike): void {
          chromeActors.add(actor);
        },
        removeChrome(actor: GjsActorLike): void {
          chromeActors.delete(actor);
        },
      },
      panel: { visible: true, opacity: 255, reactive: true, height: 32 },
    },
    // Omit Clutter intentionally to verify DEFAULT_CLUTTER_BUTTON_PRESS === 6 fallback!
    global: {
      stage: stageSignals,
      backend: {
        get_monitor_manager: () => ({
          get_logical_monitors: () => [
            {
              get_number: () => 0,
              get_monitors: () => [{ get_connector: () => 'DP-2' }],
            },
            {
              get_number: () => 1,
              get_monitors: () => [{ get_connector: () => 'HDMI-1' }],
            },
          ],
        }),
      },
    },
  };

  assert.equal(resolveGnomeMonitorConnector(logicalModules, 0), 'DP-2');
  assert.equal(resolveGnomeMonitorConnector(logicalModules, 1), 'HDMI-1');

  const settings = new FakeGSettings();
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.enabledMonitors, ['HDMI-1']);
  const timerDriver = new ControlledTimerDriver();
  const transport = new InMemoryDaemonTransport();
  const ipc = createIpcClientHandle({ transport });
  const bridge = createGnomeRuntimeBridge(logicalModules);

  const app = createIntegratedNasuIslandApp({
    timerDriver,
    settings,
    ipc,
    runtimeBridge: bridge,
    autoConnectIpc: false,
  });
  app.start();

  // Only HDMI-1 is mounted because enabled-monitors matches the real Meta.MonitorManager connector.
  assert.deepEqual(bridge.surfaceAdapter.getMountedConnectors(), ['HDMI-1']);

  // Verify DEFAULT_CLUTTER_BUTTON_PRESS === 6 fallback when Clutter module is absent.
  app.coordinator.setNookMode('nook');
  assert.equal(app.coordinator.nook.isOpen(), true);
  // Event type 5 (old pre-Clutter-18 value) must NOT close Nook.
  stageSignals.emit('captured-event', {
    type: () => 5,
    get_coords: () => [2600, 900] as const,
  } satisfies GnomeClutterEventLike);
  assert.equal(app.coordinator.nook.isOpen(), true);
  // Event type 6 (Clutter-18 BUTTON_PRESS) outside Nook & bar MUST close Nook.
  stageSignals.emit('captured-event', {
    type: () => 6,
    get_coords: () => [2600, 900] as const,
  } satisfies GnomeClutterEventLike);
  assert.equal(app.coordinator.nook.isOpen(), false);

  app.dispose();

  // 2. Fallback path: get_logical_monitors() returns empty, falls back to get_monitors() + get_monitor_for_connector().
  const fallbackModules: GnomeRuntimeModules = {
    ...logicalModules,
    global: {
      stage: stageSignals,
      backend: {
        get_monitor_manager: () => ({
          get_logical_monitors: () => [],
          get_monitors: () => [
            { get_connector: () => 'HDMI-1' },
            { get_connector: () => 'DP-2' },
          ],
          get_monitor_for_connector: (connector: string) =>
            connector === 'DP-2' ? 0 : connector === 'HDMI-1' ? 1 : -1,
        }),
      },
    },
  };

  assert.equal(resolveGnomeMonitorConnector(fallbackModules, 0), 'DP-2');
  assert.equal(resolveGnomeMonitorConnector(fallbackModules, 1), 'HDMI-1');

  const fallbackBridge = createGnomeRuntimeBridge(fallbackModules);
  const fallbackMonitors = fallbackBridge.surfaceAdapter.getMonitors();
  assert.deepEqual(
    fallbackMonitors.map((m) => m.connector),
    ['DP-2', 'HDMI-1'],
  );
  fallbackBridge.dispose();
});

test('PR #7 Overhaul: pill toggle + cooldown, close button, focus-window dismiss, 450ms grace leave, 2-col ScrollView Nook, ease() animations, interactive widgets & live vi/en i18n', async () => {
  const stageSignals = new FakeSignalEmitter();
  const displaySignals = new FakeSignalEmitter();
  const layoutSignals = new FakeSignalEmitter();
  const workspaceSignals = new FakeSignalEmitter();
  const chromeActors = new Map<RichUiActor, Record<string, boolean> | undefined>();
  let overviewToggles = 0;
  let quickSettingsToggles = 0;
  let openPrefsCalls = 0;

  class RichUiActor extends FakeStActor {
    public label?: string;
    public icon_name?: string;
    public accessible_name?: string;
    public hover = false;
    public opacity = 255;
    public scale_x = 1;
    public scale_y = 1;
    public translation_y = 0;
    public pivot_point: unknown = null;
    public clip_to_allocation = false;
    public readonly easeCalls: Record<string, unknown>[] = [];
    public transitionClears = 0;

    public constructor(params?: Record<string, unknown>) {
      super(params);
      if (typeof params?.['label'] === 'string') {
        this.label = params['label'];
      }
      if (typeof params?.['icon_name'] === 'string') {
        this.icon_name = params['icon_name'];
      }
      if (typeof params?.['accessible_name'] === 'string') {
        this.accessible_name = params['accessible_name'];
      }
    }

    public set_child(child: GjsActorLike | null): void {
      this.children.length = 0;
      if (child) {
        this.children.push(child as FakeStActor);
      }
    }

    public ease(params: Record<string, unknown>): void {
      this.easeCalls.push(params);
      if (typeof params['opacity'] === 'number') {
        this.opacity = params['opacity'];
      }
      if (typeof params['scale_x'] === 'number') {
        this.scale_x = params['scale_x'];
      }
      if (typeof params['scale_y'] === 'number') {
        this.scale_y = params['scale_y'];
      }
      if (typeof params['translation_y'] === 'number') {
        this.translation_y = params['translation_y'];
      }
      const onComplete = params['onComplete'];
      if (typeof onComplete === 'function') {
        (onComplete as () => void)();
      }
    }

    public remove_all_transitions(): void {
      this.transitionClears += 1;
    }
  }

  function walkActors(root: RichUiActor): RichUiActor[] {
    const out: RichUiActor[] = [root];
    for (const child of root.children) {
      out.push(...walkActors(child as RichUiActor));
    }
    return out;
  }

  function findActorByClass(classFragment: string): RichUiActor | undefined {
    for (const root of chromeActors.keys()) {
      for (const node of walkActors(root)) {
        if (node.style_class.includes(classFragment)) {
          return node;
        }
      }
    }
    return undefined;
  }

  const modules: GnomeRuntimeModules = {
    St: {
      BoxLayout: RichUiActor,
      Label: RichUiActor,
      Button: RichUiActor,
      Icon: RichUiActor,
      ScrollView: RichUiActor,
      PolicyType: { NEVER: 2, AUTOMATIC: 1 },
    },
    Main: {
      layoutManager: {
        primaryIndex: 0,
        panelBox: { visible: true, opacity: 255, reactive: true, height: 32 },
        monitors: [
          { index: 0, connector: 'eDP-1', x: 0, y: 0, width: 1920, height: 1080, geometry_scale: 1 },
        ],
        addChrome(actor: GjsActorLike, params?: Record<string, boolean>): void {
          chromeActors.set(actor as RichUiActor, params);
        },
        removeChrome(actor: GjsActorLike): void {
          chromeActors.delete(actor as RichUiActor);
        },
        connect: (sig, fn) => layoutSignals.connect(sig, fn),
        disconnect: (id) => layoutSignals.disconnect(id),
      },
      panel: {
        visible: true,
        opacity: 255,
        reactive: true,
        height: 32,
        statusArea: {
          quickSettings: {
            menu: {
              toggle: () => {
                quickSettingsToggles += 1;
              },
            },
          },
        },
      },
      overview: {
        toggle: () => {
          overviewToggles += 1;
        },
      },
    },
    Clutter: {
      EventType: { MOTION: 3, KEY_PRESS: 1, BUTTON_PRESS: 6 },
      Orientation: { HORIZONTAL: 0, VERTICAL: 1 },
      AnimationMode: { EASE_OUT_EXPO: 18, EASE_OUT_QUAD: 3, EASE_IN_QUAD: 2 },
      ActorAlign: { FILL: 0, START: 1, CENTER: 2, END: 3 },
      KEY_Escape: 0xff1b,
      EVENT_STOP: true,
      EVENT_PROPAGATE: false,
    },
    Graphene: {
      Point: class {
        public readonly x: number;
        public readonly y: number;
        public constructor(p?: { readonly x?: number; readonly y?: number }) {
          this.x = p?.x ?? 0;
          this.y = p?.y ?? 0;
        }
      },
    },
    global: {
      stage: stageSignals,
      display: {
        get_monitor_name: () => 'eDP-1',
        connect: (sig, fn) => displaySignals.connect(sig, fn),
        disconnect: (id) => displaySignals.disconnect(id),
      },
      workspace_manager: {
        get_active_workspace_index: () => 0,
        connect: (sig, fn) => workspaceSignals.connect(sig, fn),
        disconnect: (id) => workspaceSignals.disconnect(id),
      },
    },
  };

  const timerDriver = new ControlledTimerDriver();
  const settings = new FakeGSettings();
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.language, 'vi');
  const transport = new InMemoryDaemonTransport();
  const ipc = createIpcClientHandle({ transport });
  const bridge = createGnomeRuntimeBridge(modules);

  const app = createIntegratedNasuIslandApp({
    timerDriver,
    settings,
    ipc,
    runtimeBridge: bridge,
    openPreferences: () => {
      openPrefsCalls += 1;
    },
    readCpuTemperatureC: () => 58,
    autoConnectIpc: false,
  });
  app.start();
  await ipc.connect();
  await new Promise((resolve) => setImmediate(resolve));

  // 1. Top Bar has symbolic Quick Settings, Settings button, Workspace pill, and Online dot (no raw 'Wi-Fi · BT' string).
  const qsBtn = findActorByClass('nasu-qs-button');
  const wsBtn = findActorByClass('nasu-workspace-pill');
  const barSettingsBtn = findActorByClass('nasu-bar-icon-btn');
  const daemonDot = findActorByClass('nasu-daemon-dot--online');
  const pillBtn = findActorByClass('nasu-island-core');
  assert.ok(qsBtn && wsBtn && barSettingsBtn && daemonDot && pillBtn);
  assert.equal(daemonDot.accessible_name, 'Trực tuyến');

  wsBtn.emit('clicked');
  assert.equal(overviewToggles, 1);
  qsBtn.emit('clicked');
  assert.equal(quickSettingsToggles, 1);
  barSettingsBtn.emit('clicked');
  assert.equal(openPrefsCalls, 1);

  // 2. Click center pill opens Nook with Clutter ease(), compact 3-column horizontal row, specular top-rim & Vietnamese labels.
  pillBtn.emit('clicked');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.coordinator.nook.isOpen(), true);

  const nookPanel = findActorByClass('nasu-nook-panel');
  assert.ok(nookPanel);
  assert.equal(nookPanel.clip_to_allocation, true);
  assert.ok(nookPanel.height >= 185 && nookPanel.height <= 225, `Expected compact Nook height 185-225px, got ${nookPanel.height}`);
  assert.ok(nookPanel.easeCalls.length >= 1, 'Expected Nook entrance ease() animation');
  const nookNodes = walkActors(nookPanel);
  assert.ok(nookNodes.some((n) => n.style_class.includes('nasu-nook-top-rim')));
  assert.ok(nookNodes.some((n) => n.style_class.includes('nasu-nook-scroll')));
  assert.equal(
    nookNodes.filter((n) => n.style_class.includes('nasu-nook-compact-row')).length,
    1,
    'Default compact Nook must render a single weighted horizontal row',
  );
  assert.equal(
    nookNodes.filter((n) => n.style_class.includes('nasu-nook-vdivider')).length,
    2,
    '3-column Nook must include 2 vertical dividers',
  );
  assert.ok(
    nookNodes.some((n) => n.label === 'Phương tiện' || n.text === 'Phương tiện'),
    'Vietnamese i18n must render tab/title in Vietnamese when language=vi',
  );
  assert.ok(
    nookNodes.some((n) => n.style_class.includes('nasu-daemon-dot--online') && n.accessible_name === 'Trực tuyến'),
    'Nook header must display compact localized Online status dot instead of duplicate text pill',
  );
  assert.ok(
    nookNodes.some((n) => n.text.includes('58°C')),
    'System Pulse card must render live CPU temperature',
  );

  // Live language switch vi -> en updates Nook labels immediately.
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.language, 'en');
  const nookNodesEn = walkActors(nookPanel);
  assert.ok(nookNodesEn.some((n) => n.label === 'Media' || n.text === 'Media'));
  assert.ok(
    nookNodesEn.some((n) => n.style_class.includes('nasu-daemon-dot--online') && n.accessible_name === 'Online'),
  );

  // 3. Click center pill again closes Nook + enforces 350ms hover cooldown (pointer still on pill does NOT bounce open).
  pillBtn.emit('clicked');
  assert.equal(app.coordinator.nook.isOpen(), false);
  stageSignals.emit('captured-event', {
    type: () => 3,
    get_coords: () => [960, 10] as const,
  } satisfies GnomeClutterEventLike);
  assert.equal(app.coordinator.hover.getSnapshot().centerDwellPending, false);
  // Expire 350ms cooldown timer.
  timerDriver.fireNextTimeout();

  // 4. Open via hover dwell, leave pointer -> schedules 450ms grace timer, then collapses cleanly.
  stageSignals.emit('captured-event', {
    type: () => 3,
    get_coords: () => [960, 10] as const,
  } satisfies GnomeClutterEventLike);
  timerDriver.fireNextTimeout();
  assert.equal(app.coordinator.nook.isOpen(), true);
  assert.equal(app.coordinator.hover.getSnapshot().nookExpandedByHover, true);

  stageSignals.emit('captured-event', {
    type: () => 3,
    get_coords: () => [1800, 900] as const,
  } satisfies GnomeClutterEventLike);
  assert.equal(app.coordinator.nook.isOpen(), true, 'Must wait 450ms grace delay before hover collapse');
  timerDriver.fireNextTimeout();
  assert.equal(app.coordinator.nook.isOpen(), false);

  // 5. Close button (X) closes Nook immediately.
  pillBtn.emit('clicked');
  assert.equal(app.coordinator.nook.isOpen(), true);
  const closeBtn = findActorByClass('nasu-nook-close-btn');
  assert.ok(closeBtn);
  closeBtn.emit('clicked');
  assert.equal(app.coordinator.nook.isOpen(), false);

  // 6. Wayland focus-window change closes Nook immediately.
  pillBtn.emit('clicked');
  assert.equal(app.coordinator.nook.isOpen(), true);
  displaySignals.emit('notify::focus-window');
  assert.equal(app.coordinator.nook.isOpen(), false);

  // 6b. Wayland transparent dismiss backdrop closes Nook on outside button-press-event and cleans up.
  pillBtn.emit('clicked');
  assert.equal(app.coordinator.nook.isOpen(), true);
  const backdrop = findActorByClass('nasu-nook-backdrop');
  assert.ok(backdrop, 'Transparent Wayland dismiss backdrop must be mounted while Nook is open');
  backdrop.emit('button-press-event');
  assert.equal(app.coordinator.nook.isOpen(), false);

  // 6c. Hover dwell immediately followed by center pill click pins Nook open (does not slam shut),
  //     and subsequent pointer motion on center bar does not re-fire hover dwell while open.
  timerDriver.fireNextTimeout(); // expire previous cooldown
  stageSignals.emit('captured-event', {
    type: () => 3,
    get_coords: () => [960, 10] as const,
  } satisfies GnomeClutterEventLike);
  timerDriver.fireNextTimeout();
  assert.equal(app.coordinator.nook.isOpen(), true);
  assert.equal(app.coordinator.hover.getSnapshot().nookExpandedByHover, true);
  pillBtn.emit('clicked');
  assert.equal(app.coordinator.nook.isOpen(), true, 'Click immediately after hover dwell must pin Nook open');
  assert.equal(app.coordinator.hover.getSnapshot().nookExpandedByHover, false);
  stageSignals.emit('captured-event', {
    type: () => 3,
    get_coords: () => [962, 12] as const,
  } satisfies GnomeClutterEventLike);
  assert.equal(app.coordinator.hover.getSnapshot().centerDwellPending, false);
  // Second pill click closes pinned Nook immediately.
  pillBtn.emit('clicked');
  assert.equal(app.coordinator.nook.isOpen(), false);
  // Even after the 350ms cooldown expires, nudging inside center zone MUST NOT bounce Nook open
  // until the pointer leaves the center zone first.
  timerDriver.fireNextTimeout();
  stageSignals.emit('captured-event', {
    type: () => 3,
    get_coords: () => [961, 14] as const,
  } satisfies GnomeClutterEventLike);
  assert.equal(
    app.coordinator.hover.getSnapshot().centerDwellPending,
    false,
    'Pointer staying in center after pill close must not re-open Nook via hover',
  );
  // Exiting center zone via top-bar notify::hover=false (Wayland client window swallowing stage
  // MOTION) re-arms hover, and BUTTON_PRESS on top bar cancels in-flight dwell.
  const topBarRoot = findActorByClass('nasu-top-bar');
  assert.ok(topBarRoot, 'topBar root actor must exist');
  topBarRoot.hover = false;
  topBarRoot.emit('notify::hover');
  stageSignals.emit('captured-event', {
    type: () => 3,
    get_coords: () => [960, 10] as const,
  } satisfies GnomeClutterEventLike);
  assert.equal(app.coordinator.hover.getSnapshot().centerDwellPending, true);
  stageSignals.emit('captured-event', {
    type: () => 6,
    get_coords: () => [960, 16] as const,
  } satisfies GnomeClutterEventLike);
  assert.equal(
    app.coordinator.hover.getSnapshot().centerDwellPending,
    false,
    'BUTTON_PRESS on top bar must cancel pending hover dwell before clicked fires',
  );

  // 7. Timer tab works out of the box even when 'timer' is not in nook-widgets GSettings.
  app.coordinator.setNookMode('timer');
  const timerReadout = findActorByClass('nasu-timer-readout');
  assert.ok(timerReadout);
  const startBtn = findActorByClass('nasu-chip-btn--primary');
  assert.ok(startBtn);
  startBtn.emit('clicked');
  assert.equal(app.coordinator.activities.getActiveActivity()?.kind, 'timer');

  // 8. Verify extension i18n catalog has every key defined in EXTENSION_I18N_VI/EN cleanly.
  assert.deepEqual(Object.keys(EXTENSION_I18N_VI).sort(), Object.keys(EXTENSION_I18N_EN).sort());
  assert.equal(EXTENSION_I18N_VI['Online'], 'Trực tuyến');
  assert.equal(EXTENSION_I18N_VI['Offline'], 'Ngoại tuyến');
  assert.equal(EXTENSION_I18N_VI['Nothing playing'], 'Chưa có nội dung phát');

  // Clean dispose leaves 0 leaks & 0 display signals.
  app.dispose();
  assert.equal(app.scope.activeCount, 0);
  assert.equal(displaySignals.activeSignalCount, 0);
  assert.equal(stageSignals.activeSignalCount, 0);
  assert.equal(chromeActors.size, 0);
});

test('PR #8 UI parity (WP-1..WP-7): compact 3-col nook, media scrubber/FFT/lyrics L, Cairo pulse modes, HUD classic/inline, mixer snap, edit mode & top bar v3', async () => {
  // Pure helper invariants (WP-1, WP-2, WP-4, WP-6, WP-7)
  assert.deepEqual(
    resolveCompactNookColumnIds(['media', 'volume-mixer', 'lyrics', 'pulse', 'downloads', 'bluetooth']),
    ['media', 'pulse', 'timer'],
  );
  assert.deepEqual(resolveCompactNookColumnIds(['pulse', 'media', 'timer']), ['pulse', 'media', 'timer']);
  assert.equal(sanitizeLocalArtUrl('file:///tmp/cover.png'), 'file:///tmp/cover.png');
  assert.equal(sanitizeLocalArtUrl('https://evil.example/a.png'), null);
  assert.equal(sanitizeLocalArtUrl('file:///tmp/bad"quote.png'), null);
  assert.equal(
    downsampleFftBands([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2], 8)
      .length,
    8,
  );
  assert.equal(snapMixerVolumePercent(97), 100);
  assert.equal(snapMixerVolumePercent(103), 100);
  assert.equal(snapMixerVolumePercent(96), 96);
  assert.equal(snapMixerVolumePercent(145), 145);
  assert.equal(snapMixerVolumePercent(250), 200);
  assert.equal(formatInputSourceShortCode('Unikey', 'en'), 'vi');
  assert.equal(formatInputSourceShortCode('us', 'vi'), 'en');
  assert.deepEqual(
    parseDroppedUriList('file:///home/nhatnam/a%20file.txt\r\n#comment\r\nfile:///tmp/b.pdf'),
    ['/home/nhatnam/a file.txt', '/tmp/b.pdf'],
  );

  const timerDriver = new ControlledTimerDriver();
  const settings = new FakeGSettings();
  const stageSignals = new FakeSignalEmitter();
  const chromeActors = new Map<FakeStActor, Record<string, boolean> | undefined>();
  const cairoRepaints: string[] = [];

  class FakeRichActor extends FakeStActor {
    public label = '';
    public icon_name = '';
    public style = '';
    public accessible_name = '';
    public x_expand = false;
    public y_expand = false;
    public _delegate: unknown = undefined;
    public readonly children: FakeRichActor[] = [];

    public constructor(params?: Record<string, unknown>) {
      super(params);
      if (typeof params?.['label'] === 'string') {
        this.label = params['label'];
      }
      if (typeof params?.['icon_name'] === 'string') {
        this.icon_name = params['icon_name'];
      }
      if (typeof params?.['style'] === 'string') {
        this.style = params['style'];
      }
      if (typeof params?.['accessible_name'] === 'string') {
        this.accessible_name = params['accessible_name'];
      }
    }

    public set_child(child: GjsActorLike | null): void {
      this.children.length = 0;
      if (child) {
        this.children.push(child as FakeRichActor);
      }
    }

    public add_child(child: GjsActorLike): void {
      this.children.push(child as FakeRichActor);
    }

    public remove_all_children(): void {
      this.children.length = 0;
    }

    public get_children(): readonly GjsActorLike[] {
      return [...this.children];
    }

    public get_size(): readonly [number, number] {
      return [Math.max(1, this.width), Math.max(1, this.height)];
    }

    public get_surface_size(): readonly [number, number] {
      return [Math.max(10, this.width), Math.max(10, this.height)];
    }

    public get_context(): GjsCairoContextLike {
      return {
        save() {},
        restore() {},
        setSourceRGBA() {},
        setLineWidth() {},
        moveTo() {},
        lineTo() {},
        arc() {},
        rectangle() {},
        closePath() {},
        clip() {},
        stroke() {},
        fill() {},
        $dispose() {},
      };
    }

    public queue_repaint(): void {
      cairoRepaints.push(this.style_class);
      this.emit('repaint', this);
    }
  }

  const walk = (root: FakeRichActor): FakeRichActor[] => {
    const out: FakeRichActor[] = [root];
    for (const child of root.children) {
      out.push(...walk(child));
    }
    return out;
  };
  const allNodes = (): FakeRichActor[] => {
    const out: FakeRichActor[] = [];
    for (const actor of chromeActors.keys()) {
      out.push(...walk(actor as FakeRichActor));
    }
    return out;
  };

  const modules: GnomeRuntimeModules = {
    St: {
      BoxLayout: FakeRichActor as unknown as GjsShellRuntimeModules['St']['BoxLayout'],
      Label: FakeRichActor as unknown as NonNullable<GjsShellRuntimeModules['St']['Label']>,
      Button: FakeRichActor as unknown as NonNullable<GjsShellRuntimeModules['St']['Button']>,
      Icon: FakeRichActor as unknown as NonNullable<GjsShellRuntimeModules['St']['Icon']>,
      ScrollView: FakeRichActor as unknown as NonNullable<GjsShellRuntimeModules['St']['ScrollView']>,
      DrawingArea: FakeRichActor as unknown as NonNullable<GjsShellRuntimeModules['St']['DrawingArea']>,
      PolicyType: { AUTOMATIC: 1, NEVER: 2 },
    },
    Main: {
      layoutManager: {
        monitors: [{ index: 0, connector: 'eDP-1', x: 0, y: 0, width: 1920, height: 1080 }],
        primaryIndex: 0,
        panelBox: { height: 32 },
        addChrome(actor, params) {
          chromeActors.set(actor as FakeRichActor, params);
        },
        removeChrome(actor) {
          chromeActors.delete(actor as FakeRichActor);
        },
      },
      panel: { visible: true, height: 32 },
    },
    Clutter: {
      EventType: { MOTION: 3, KEY_PRESS: 1, BUTTON_PRESS: 6, SCROLL: 8 },
      ScrollDirection: { UP: 0, DOWN: 1, SMOOTH: 4 },
      Orientation: { HORIZONTAL: 0, VERTICAL: 1 },
      ActorAlign: { FILL: 0, START: 1, CENTER: 2, END: 3 },
      AnimationMode: { EASE_OUT_BACK: 27, EASE_OUT_EXPO: 18, EASE_OUT_QUAD: 3, EASE_IN_QUAD: 2 },
      KEY_Escape: 0xff1b,
      EVENT_STOP: true,
      EVENT_PROPAGATE: false,
    },
    inputSourceManager: {
      currentSource: { id: 'Unikey', shortName: 'vi' },
    },
    global: {
      stage: stageSignals,
      workspace_manager: {
        get_active_workspace_index: () => 1,
        get_n_workspaces: () => 4,
      },
    },
    hasShellGlobal: true,
  };

  let seekPositionMs: number | null = null;
  let lastStreamVolume: number | null = null;
  const resolveMockRpc = (method: string, params: Record<string, unknown>): Record<string, unknown> => {
    if (method === 'media.listPlayers') {
      return {
        players: [
          {
            playerId: 'org.mpris.MediaPlayer2.spotify',
            identity: 'Spotify',
            playbackStatus: 'playing',
            title: 'Midnight Signal',
            artist: 'Nasu Ensemble',
            album: 'Glass',
            artUrl: 'file:///tmp/midnight.png',
            durationMs: 200_000,
            positionMs: seekPositionMs ?? 60_000,
            canControl: true,
          },
        ],
      };
    }
    if (method === 'media.seek') {
      seekPositionMs = Number(params['positionMs'] ?? 0);
      return { positionMs: seekPositionMs };
    }
    if (method === 'lyrics.get') {
      return {
        source: 'cache',
        syncedLines: [
          { timeMs: 50_000, text: 'Previous verse line' },
          { timeMs: 95_000, text: 'Active chorus line' },
          { timeMs: 140_000, text: 'Next refrain line' },
        ],
        plainLyrics: null,
      };
    }
    if (method === 'audio.listStreams') {
      return {
        streams: [
          {
            id: 42,
            appName: 'Firefox',
            mediaName: 'YouTube',
            volume: 1.0,
            muted: false,
          },
        ],
      };
    }
    if (method === 'audio.listOutputs') {
      return {
        outputs: [{ id: 1, name: 'alsa_out', description: 'Speakers', isDefault: true, volume: 0.7, muted: false }],
      };
    }
    if (method === 'audio.setStreamVolume') {
      lastStreamVolume = Number(params['volume'] ?? 1);
      return { streamId: Number(params['streamId'] ?? 42), volume: lastStreamVolume };
    }
    if (method === 'pulse.getSnapshot') {
      return {
        timestampMs: 1_700_000_001_000,
        cpuPercent: 34,
        ramUsedMb: 8_192,
        ramTotalMb: 16_384,
        gpuPercent: 27,
        netRxBps: 120_000,
        netTxBps: 32_000,
        powerWatts: 18.4,
      };
    }
    if (method === 'bluetooth.listDevices') {
      return {
        devices: [
          {
            address: 'AA:BB:CC:DD:EE:01',
            name: 'AirPods Pro',
            icon: 'audio-headphones',
            paired: true,
            connected: true,
            batteryPercent: 84,
          },
        ],
      };
    }
    if (method === 'downloads.list') {
      return { items: [] };
    }
    if (method === 'stream.subscribe' || method === 'stream.unsubscribe') {
      return { channel: params['channel'], activeCount: 1 };
    }
    return {};
  };

  const mockTransport: IpcTransport = {
    async connect(_socketPath, callbacks) {
      let open = true;
      return {
        get isOpen() {
          return open;
        },
        write(chunk: string) {
          if (!open) {
            return;
          }
          for (const line of chunk.split('\n')) {
            const trimmed = line.trim();
            if (trimmed.length === 0) {
              continue;
            }
            const msg = decodeNdjsonLine(trimmed);
            if (msg.kind === 'request') {
              const result = resolveMockRpc(
                msg.method,
                (msg.params ?? {}) as Record<string, unknown>,
              );
              callbacks.onData(
                encodeNdjsonLine({
                  protocolVersion: IPC_PROTOCOL_VERSION,
                  kind: 'response',
                  id: msg.id,
                  ok: true,
                  result,
                }),
              );
            }
          }
        },
        dispose() {
          if (!open) {
            return;
          }
          open = false;
          callbacks.onClose('client-disposed');
        },
      };
    },
  };

  const ipc = createIpcClientHandle({
    transport: mockTransport,
  });
  const bridge = createGnomeRuntimeBridge(modules);
  const app = createIntegratedNasuIslandApp({
    settings,
    ipc,
    timerDriver,
    runtimeBridge: bridge,
    autoConnectIpc: false,
  });
  app.start();
  await ipc.connect();
  await new Promise((resolve) => setImmediate(resolve));

  // WP-4: Top Bar has workspace pill dots (active index 1) and input-source 'vi'
  const wsDots = allNodes().filter((n) => n.style_class.includes('nasu-ws-dot'));
  assert.equal(wsDots.length, 4);
  assert.ok(wsDots[1]?.style_class.includes('nasu-ws-dot--active'));
  const inputPill = allNodes().find((n) => n.style_class.includes('nasu-input-source-pill'));
  assert.equal(inputPill?.text, 'vi');

  // WP-1: Scroll DOWN on center bar opens compact Nook; scroll UP closes it
  stageSignals.emit('captured-event', {
    type: () => 8,
    get_coords: () => [960, 12] as const,
    get_scroll_direction: () => 1,
  } satisfies GnomeClutterEventLike);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.coordinator.nook.isOpen(), true);
  assert.equal(app.coordinator.nook.getMode(), 'nook');

  // WP-2: Compact Nook renders album cover, FFT bars, and interactive scrubber
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-media-cover--image')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-fft-bar')));
  const scrubber = allNodes().find((n) => n.style_class.includes('nasu-media-scrubber'));
  assert.ok(scrubber);
  scrubber.width = 200;
  scrubber.emit('button-press-event', { get_coords: () => [100, 5] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(seekPositionMs, 100_000);

  // WP-2: Dedicated Media tab + "L" button opens 3-tier Synced Lyrics column
  app.coordinator.setNookMode('music');
  await new Promise((resolve) => setImmediate(resolve));
  const lyricsBtn = allNodes().find((n) => n.style_class.includes('nasu-lyrics-toggle-btn'));
  assert.ok(lyricsBtn);
  lyricsBtn.emit('clicked');
  const lyricsNodes = allNodes();
  assert.ok(lyricsNodes.some((n) => n.style_class.includes('nasu-lyrics-prev') && n.text.includes('Previous verse')));
  assert.ok(lyricsNodes.some((n) => n.style_class.includes('nasu-lyrics-active') && n.text.includes('Active chorus')));
  assert.ok(lyricsNodes.some((n) => n.style_class.includes('nasu-lyrics-next') && n.text.includes('Next refrain')));

  // WP-3: System Pulse switches live across cards -> rings -> list with GPU %
  app.coordinator.setNookMode('nook');
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-pulse-sparkline')));
  assert.ok(allNodes().some((n) => n.text.includes('GPU 27%')));
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.pulseViewMode, 'rings');
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-pulse-ring-canvas')));
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.pulseViewMode, 'list');
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-pulse-list-row')));
  assert.ok(cairoRepaints.length >= 2);

  // WP-5: Volume HUD 16 ascending staircase segments + boost amber + Classic -> Inline switch
  app.coordinator.hud.showVolume(1.5, false);
  const hudSegments = allNodes().filter((n) => n.style_class.includes('nasu-hud-volume-segment'));
  assert.equal(hudSegments.length, 16);
  assert.ok((hudSegments[15]?.height ?? 0) > (hudSegments[0]?.height ?? 0));
  assert.ok(hudSegments.some((n) => n.style_class.includes('nasu-hud-volume-segment--boost')));
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.hudStyle, 'inline');
  assert.equal(allNodes().some((n) => n.style_class.includes('nasu-hud-pill')), false);
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-island-core--inline-hud')));
  // Brightness HUD fine badge 1/64
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.hudStyle, 'classic');
  app.coordinator.hud.showBrightness(0.5, 'fine', 'eDP-1');
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-hud-brightness-head')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-hud-fine-badge') && n.text === '1/64'));

  // WP-6: Volume Mixer smooth slider 0-200% with unity snap at 100%
  app.coordinator.setNookMode('mixer');
  await new Promise((resolve) => setImmediate(resolve));
  const mixerSlider = allNodes().find((n) => n.style_class.includes('nasu-mixer-slider'));
  assert.ok(mixerSlider);
  mixerSlider.width = 200;
  // 101px / 200px => 101% => snaps to 100% (1.0)
  mixerSlider.emit('button-press-event', { get_coords: () => [101, 10] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(lastStreamVolume, 1.0);
  // 150px / 200px => 150% => boost (1.5)
  const mixerSlider2 = allNodes().find((n) => n.style_class.includes('nasu-mixer-slider'));
  assert.ok(mixerSlider2);
  mixerSlider2.width = 200;
  mixerSlider2.emit('button-press-event', { get_coords: () => [150, 10] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(lastStreamVolume, 1.5);

  // WP-7: File Tray DropArea DND + TimerRuler + Edit Mode directly on Nook header
  app.coordinator.setNookMode('tray');
  const dropZone = allNodes().find((n) => n.style_class.includes('nasu-tray-dropzone'));
  assert.ok(dropZone && typeof dropZone._delegate === 'object');
  const delegate = dropZone._delegate as { acceptDrop: (source: unknown) => boolean };
  assert.equal(delegate.acceptDrop({ uriList: 'file:///tmp/demo-report.pdf' }), true);
  assert.ok(allNodes().some((n) => n.text.includes('demo-report.pdf')));

  app.coordinator.setNookMode('timer');
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-timer-ruler')));

  app.coordinator.setNookMode('nook');
  const editBtn = allNodes().find((n) => n.style_class.includes('nasu-nook-edit-btn'));
  assert.ok(editBtn);
  editBtn.emit('clicked');
  assert.equal(app.coordinator.nook.isEditMode(), true);
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-edit-remove-btn')));
  const addSlot = allNodes().find((n) => n.style_class.includes('nasu-edit-add-slot'));
  assert.ok(addSlot);
  addSlot.emit('clicked');
  assert.ok(settings.get_strv(GSETTINGS_SCHEMA_KEYS.nookWidgets).includes('timer'));
  editBtn.emit('clicked');
  assert.equal(app.coordinator.nook.isEditMode(), false);

  // Scroll UP on center bar closes Nook cleanly
  stageSignals.emit('captured-event', {
    type: () => 8,
    get_coords: () => [960, 12] as const,
    get_scroll_direction: () => 0,
  } satisfies GnomeClutterEventLike);
  assert.equal(app.coordinator.nook.isOpen(), false);

  app.dispose();
  assert.equal(app.scope.activeCount, 0);
  assert.equal(chromeActors.size, 0);
});

test('PR #8 P1/4 (#1/#4/#5): concave-ear notch glass, hover-peek 120ms, fullscreen auto-hide/restore, 2-wing Live Activities + compact bubble (5 states), and Cairo Brightness Comet HUD', async () => {
  const timerDriver = new ControlledTimerDriver();
  const settings = new FakeGSettings();
  const transport = new InMemoryDaemonTransport();
  const ipc = createIpcClientHandle({ transport });

  const chromeActors = new Map<GjsActorLike, Record<string, boolean> | undefined>();
  const cairoCalls: { readonly styleClass: string; readonly ops: string[] }[] = [];
  const appliedBlurConfigs: { readonly actorClass: string; readonly radius: number; readonly mode: number }[] = [];

  class P1RichActor extends FakeSignalEmitter implements GjsActorLike {
    public style_class: string;
    public visible = true;
    public text: string;
    public label: string;
    public icon_name: string;
    public accessible_name: string;
    public style: string;
    public reactive: boolean;
    public can_focus: boolean;
    public opacity = 255;
    public scale_x = 1;
    public scale_y = 1;
    public translation_x = 0;
    public translation_y = 0;
    public width = 0;
    public height = 0;
    public readonly children: P1RichActor[] = [];
    public readonly effects = new Map<string, unknown>();
    public readonly easeHistory: Record<string, unknown>[] = [];
    public destroyed = false;

    public constructor(params?: Record<string, unknown>) {
      super();
      this.style_class = typeof params?.['style_class'] === 'string' ? params['style_class'] : '';
      this.text = typeof params?.['text'] === 'string' ? params['text'] : '';
      this.label = typeof params?.['label'] === 'string' ? params['label'] : '';
      this.icon_name = typeof params?.['icon_name'] === 'string' ? params['icon_name'] : '';
      this.accessible_name =
        typeof params?.['accessible_name'] === 'string' ? params['accessible_name'] : '';
      this.style = typeof params?.['style'] === 'string' ? params['style'] : '';
      this.reactive = Boolean(params?.['reactive']);
      this.can_focus = Boolean(params?.['can_focus']);
    }

    public set_position(_x: number, _y: number): void {
      // No-op in mock.
    }

    public set_size(width: number, height: number): void {
      this.width = width;
      this.height = height;
    }

    public get_size(): readonly [number, number] {
      return [this.width, this.height];
    }

    public set_child(child: GjsActorLike | null): void {
      this.children.length = 0;
      if (child) {
        this.children.push(child as P1RichActor);
      }
    }

    public add_child(child: GjsActorLike): void {
      this.children.push(child as P1RichActor);
    }

    public remove_all_children(): void {
      this.children.length = 0;
    }

    public get_surface_size(): readonly [number, number] {
      return [Math.max(10, this.width), Math.max(10, this.height)];
    }

    public get_context(): GjsCairoContextLike {
      const ops: string[] = [];
      const rec = { styleClass: this.style_class, ops };
      cairoCalls.push(rec);
      return {
        setSourceRGBA: () => {
          ops.push('rgba');
        },
        setLineWidth: () => {
          ops.push('lw');
        },
        setLineCap: () => {
          ops.push('cap');
        },
        newPath: () => {
          ops.push('newPath');
        },
        moveTo: () => {
          ops.push('moveTo');
        },
        lineTo: () => {
          ops.push('lineTo');
        },
        arc: () => {
          ops.push('arc');
        },
        rectangle: () => {
          ops.push('rect');
        },
        closePath: () => {
          ops.push('closePath');
        },
        stroke: () => {
          ops.push('stroke');
        },
        fill: () => {
          ops.push('fill');
        },
        $dispose: () => {
          ops.push('dispose');
        },
      };
    }

    public queue_repaint(): void {
      this.emit('repaint', this);
    }

    public add_effect_with_name(name: string, effect: unknown): void {
      this.effects.set(name, effect);
      const cfg = effect as { readonly radius?: number; readonly mode?: number };
      appliedBlurConfigs.push({
        actorClass: this.style_class,
        radius: cfg.radius ?? 0,
        mode: cfg.mode ?? 0,
      });
    }

    public remove_effect_by_name(name: string): void {
      this.effects.delete(name);
    }

    public get_effect(name: string): unknown {
      return this.effects.get(name);
    }

    public ease(params: Record<string, unknown>): void {
      this.easeHistory.push(params);
      if (typeof params['opacity'] === 'number') {
        this.opacity = params['opacity'];
      }
      if (typeof params['scale_x'] === 'number') {
        this.scale_x = params['scale_x'];
      }
      if (typeof params['scale_y'] === 'number') {
        this.scale_y = params['scale_y'];
      }
      if (typeof params['translation_y'] === 'number') {
        this.translation_y = params['translation_y'];
      }
      if (typeof params['onComplete'] === 'function') {
        (params['onComplete'] as () => void)();
      }
    }

    public remove_all_transitions(): void {
      // No-op in mock.
    }

    public destroy(): void {
      this.destroyed = true;
    }
  }

  class FakeFocusWindow extends FakeSignalEmitter {
    public fullscreen = false;
    public is_fullscreen(): boolean {
      return this.fullscreen;
    }
  }

  class FakeBlurEffect {
    public readonly radius: number;
    public readonly mode: number;
    public readonly brightness: number;
    public constructor(params?: Record<string, unknown>) {
      this.radius = typeof params?.['radius'] === 'number' ? params['radius'] : 0;
      this.mode = typeof params?.['mode'] === 'number' ? params['mode'] : 0;
      this.brightness = typeof params?.['brightness'] === 'number' ? params['brightness'] : 0;
    }
  }

  const stageSignals = new FakeSignalEmitter();
  const displaySignals = new FakeSignalEmitter();
  let currentFocusWindow: FakeFocusWindow | null = new FakeFocusWindow();

  const modules: GnomeRuntimeModules = {
    St: {
      BoxLayout: P1RichActor,
      Label: P1RichActor,
      Button: P1RichActor,
      Icon: P1RichActor,
      ScrollView: P1RichActor,
      DrawingArea: P1RichActor,
      PolicyType: { AUTOMATIC: 1, NEVER: 2 },
    },
    Clutter: {
      Orientation: { HORIZONTAL: 0, VERTICAL: 1 },
      ActorAlign: { FILL: 0, START: 1, CENTER: 2, END: 3 },
      AnimationMode: { EASE_OUT_BACK: 27, EASE_OUT_QUAD: 3, EASE_IN_QUAD: 2 },
      EventType: { MOTION: 3, KEY_PRESS: 1, BUTTON_PRESS: 6, SCROLL: 8 },
      ScrollDirection: { UP: 0, DOWN: 1, SMOOTH: 4 },
      KEY_Escape: 0xff1b,
      EVENT_STOP: true,
      EVENT_PROPAGATE: false,
    },
    Shell: {
      BlurEffect: FakeBlurEffect,
      BlurMode: { ACTOR: 0, BACKGROUND: 1 },
    },
    hasShellGlobal: true,
    Main: {
      panel: { visible: true, height: 32 },
      layoutManager: {
        primaryIndex: 0,
        panelBox: { height: 32 },
        monitors: [
          { index: 0, connector: 'eDP-1', x: 0, y: 0, width: 1920, height: 1080, geometry_scale: 1 },
        ],
        addChrome(actor: GjsActorLike, params?: Record<string, boolean>): void {
          chromeActors.set(actor, params);
        },
        removeChrome(actor: GjsActorLike): void {
          chromeActors.delete(actor);
        },
      },
    },
    global: {
      stage: stageSignals,
      display: Object.assign(displaySignals, {
        get_focus_window: () => currentFocusWindow,
      }),
    },
  };

  const allNodes = (): P1RichActor[] => {
    const out: P1RichActor[] = [];
    const walk = (node: P1RichActor): void => {
      out.push(node);
      for (const child of node.children) {
        walk(child);
      }
    };
    for (const actor of chromeActors.keys()) {
      walk(actor as P1RichActor);
    }
    return out;
  };

  const bridge = createGnomeRuntimeBridge(modules);
  const app = createIntegratedNasuIslandApp({
    timerDriver,
    settings,
    ipc,
    runtimeBridge: bridge,
    autoConnectIpc: false,
  });
  app.start();
  await ipc.connect();

  // #1a. Idle notch has concave top ears, Liquid Glass BlurEffect (radius=32, BACKGROUND), and ZERO "nasuIsland ▴/▾" text.
  const idleNodes = allNodes();
  assert.ok(idleNodes.some((n) => n.style_class.includes('nasu-notch-ear--left')));
  assert.ok(idleNodes.some((n) => n.style_class.includes('nasu-notch-ear--right')));
  assert.ok(idleNodes.some((n) => n.style_class.includes('nasu-island-idle-capsule')));
  assert.equal(
    idleNodes.some((n) => n.text.includes('nasuIsland ▴') || n.text.includes('nasuIsland ▾')),
    false,
  );
  assert.ok(appliedBlurConfigs.some((b) => b.radius === 32 && b.mode === 1));

  // #1b. Hover-peek 120ms marks islandCore with --peeking and runs spring ease() before opening Nook with concave ears.
  stageSignals.emit('captured-event', {
    type: () => 3,
    get_coords: () => [960, 10] as const,
  } satisfies GnomeClutterEventLike);
  const peekCore = allNodes().find((n) => n.style_class.includes('nasu-island-core'));
  assert.ok(peekCore?.style_class.includes('nasu-island-core--peeking'));
  assert.ok((peekCore?.easeHistory.length ?? 0) >= 1);

  timerDriver.fireNextTimeout();
  assert.equal(app.coordinator.nook.isOpen(), true);
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-nook-ear--left')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-nook-ear--right')));

  // #1c. Fullscreen auto-hide via notify::fullscreen on focused window -> closes Nook, hides bar & releases struts, then restores cleanly.
  assert.equal(currentFocusWindow.activeSignalCount, 1);
  currentFocusWindow.fullscreen = true;
  currentFocusWindow.emit('notify::fullscreen');
  assert.equal(app.coordinator.isFullscreenHidden(), true);
  assert.equal(app.coordinator.nook.isOpen(), false);
  const barEntryFs = [...chromeActors.entries()].find(([actor]) =>
    actor.style_class.includes('nasu-top-bar'),
  );
  assert.ok(barEntryFs);
  assert.equal(barEntryFs[0].visible, false);
  assert.equal(barEntryFs[1]?.['affectsStruts'], false);

  // Switch focus to a non-fullscreen window -> old window signal is disconnected cleanly and Top Bar + struts restore!
  const prevFocusWindow = currentFocusWindow;
  const nextFocusWindow = new FakeFocusWindow();
  nextFocusWindow.fullscreen = false;
  currentFocusWindow = nextFocusWindow;
  displaySignals.emit('notify::focus-window');
  assert.equal(prevFocusWindow.activeSignalCount, 0);
  assert.equal(nextFocusWindow.activeSignalCount, 1);
  assert.equal(app.coordinator.isFullscreenHidden(), false);
  const barEntryRestored = [...chromeActors.entries()].find(([actor]) =>
    actor.style_class.includes('nasu-top-bar'),
  );
  assert.equal(barEntryRestored?.[0].visible, true);
  assert.equal(barEntryRestored?.[1]?.['affectsStruts'], true);

  // #4. Multi-wing Live Activities (all 5 states + detached compact bubble bud->absorb).
  // 4.1 Downloads progress ring
  app.coordinator.activities.handleDownloadsUpdate([
    {
      id: 'dl-iso',
      fileName: 'ubuntu.iso',
      path: '/home/nhatnam/Downloads/ubuntu.iso',
      bytesReceived: 400,
      bytesTotal: 1000,
      status: 'active',
      updatedAtMs: 1_000,
    },
  ]);
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-activity-wing-left')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-activity-wing-right')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-activity--downloads')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-pill-ring')));
  assert.ok(allNodes().some((n) => n.text === '40%'));

  // 4.2 Timer (amber #f59e0b) preempts Downloads -> Downloads moves into detached compact bubble!
  app.coordinator.activities.setTimerActivity({
    id: 'timer-1',
    label: 'Focus',
    remainingSec: 95,
    totalSec: 600,
    running: true,
  });
  const timerNodes = allNodes();
  assert.ok(timerNodes.some((n) => n.style_class.includes('nasu-activity--timer')));
  assert.ok(timerNodes.some((n) => n.style_class.includes('nasu-activity--amber') && n.text === '01:35'));
  const bubbleNode = timerNodes.find((n) => n.style_class.includes('nasu-activity-bubble--downloads'));
  assert.ok(bubbleNode);
  assert.equal(bubbleNode.visible, true);

  // 4.3 Media Quick Peek 2.5s (mini album art + title/artist + 4 equalizer bars, expanded)
  app.coordinator.activities.handleMediaState({
    playerId: 'spotify',
    identity: 'Spotify',
    playbackStatus: 'playing',
    title: 'Neon Drift',
    artist: 'Nasu',
    album: 'Glass',
    artUrl: 'file:///tmp/album.png',
    positionMs: 5_000,
    durationMs: 210_000,
    canControl: true,
  });
  const mediaPeekNodes = allNodes();
  assert.ok(mediaPeekNodes.some((n) => n.style_class.includes('nasu-activity--media-peek')));
  assert.ok(mediaPeekNodes.some((n) => n.style_class.includes('nasu-activity-card--expanded')));
  assert.ok(mediaPeekNodes.some((n) => n.style_class.includes('nasu-pill-mini-art')));
  assert.equal(mediaPeekNodes.filter((n) => n.style_class.includes('nasu-pill-eq-bar')).length, 4);

  // 4.4 Bluetooth card 5s with Cairo L/R/Case progress rings
  app.coordinator.activities.handleBluetoothEvent({
    address: 'AA:BB:CC:DD:EE:01',
    name: 'AirPods Pro',
    connected: true,
    batteryPercent: 88,
    leftBatteryPercent: 92,
    rightBatteryPercent: 84,
    caseBatteryPercent: 76,
    icon: 'audio-headphones-symbolic',
  });
  const btNodes = allNodes();
  assert.ok(btNodes.some((n) => n.style_class.includes('nasu-bt-pods-row')));
  assert.ok(btNodes.some((n) => n.style_class.includes('nasu-bt-pod-label') && n.text === 'L 92%'));
  assert.ok(btNodes.some((n) => n.style_class.includes('nasu-bt-pod-label') && n.text === 'R 84%'));
  assert.ok(btNodes.some((n) => n.style_class.includes('nasu-bt-pod-label') && n.text === 'C 76%'));

  // 4.5 Low battery <= 20% red danger alert (#ef4444)
  app.coordinator.activities.handleBatteryState({
    percentage: 15,
    state: 'discharging',
    lowSticky: true,
  });
  const lowBatNodes = allNodes();
  assert.ok(lowBatNodes.some((n) => n.style_class.includes('nasu-island-core--danger')));
  assert.ok(lowBatNodes.some((n) => n.style_class.includes('nasu-pill-ring--danger')));
  assert.ok(lowBatNodes.some((n) => n.style_class.includes('nasu-activity--danger') && n.text === '15%'));

  // #5. Brightness HUD Comet Glow rendered via Cairo DrawingArea (both Classic and Inline, zero slider knob)
  const cairoBeforeComet = cairoCalls.length;
  app.coordinator.hud.showBrightness(0.75, 'fine', 'eDP-1');
  const classicComet = allNodes().find((n) =>
    n.style_class.split(' ').includes('nasu-hud-brightness-comet'),
  );
  assert.ok(classicComet);
  assert.equal(classicComet.activeSignalCount, 1);
  assert.ok(
    cairoCalls
      .slice(cairoBeforeComet)
      .some(
        (c) =>
          c.styleClass.split(' ').includes('nasu-hud-brightness-comet') &&
          c.ops.includes('arc') &&
          c.ops.includes('fill'),
      ),
  );
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-hud-fine-badge') && n.text === '1/64'));

  // Switch to Inline HUD -> Classic HUD comet signal disconnected cleanly and Inline comet painted.
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.hudStyle, 'inline');
  assert.equal(classicComet.activeSignalCount, 0);
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-island-core--inline-hud')));
  assert.ok(
    allNodes().some((n) => n.style_class.split(' ').includes('nasu-hud-brightness-comet')),
  );

  // Dispose cleans up 100% of signals, focus-window fullscreen listeners, and chrome actors.
  app.dispose();
  assert.equal(app.scope.activeCount, 0);
  assert.equal(chromeActors.size, 0);
  assert.equal(nextFocusWindow.activeSignalCount, 0);
  assert.equal(displaySignals.activeSignalCount, 0);
  assert.equal(stageSignals.activeSignalCount, 0);
});

test('PR #8 P2/4 (#2/#7/#8/#10/#11): in-place FFT/position/pulse/timer updates (0 gridBox rebuilds), Gio.FileIcon real cover + vinyl fallback, hover scrubber, player chips, loading/3-tier/expandable lyrics, 6-metric Pulse list & numbered TimerRuler Focus/Rest + Live Activity + Timer Done', async () => {
  const timerDriver = new ControlledTimerDriver();
  const settings = new FakeGSettings();
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.language, 'vi');
  const stageSignals = new FakeSignalEmitter();
  const chromeActors = new Map<GjsActorLike, Record<string, boolean> | undefined>();
  const cairoTextDraws: { readonly styleClass: string; readonly texts: string[] }[] = [];
  let gridRemoveAllChildrenCalls = 0;

  class P2RichActor extends FakeSignalEmitter implements GjsActorLike {
    public style_class: string;
    public visible = true;
    public text = '';
    public label = '';
    public icon_name = '';
    public gicon: unknown = undefined;
    public accessible_name = '';
    public style = '';
    public reactive = false;
    public hover = false;
    public can_focus = false;
    public opacity = 255;
    public scale_x = 1;
    public scale_y = 1;
    public translation_x = 0;
    public translation_y = 0;
    public width = 0;
    public height = 0;
    public clip_to_allocation = false;
    public _delegate: unknown = undefined;
    public readonly children: P2RichActor[] = [];

    public constructor(params?: Record<string, unknown>) {
      super();
      this.style_class = typeof params?.['style_class'] === 'string' ? params['style_class'] : '';
      if (typeof params?.['text'] === 'string') {
        this.text = params['text'];
      }
      if (typeof params?.['label'] === 'string') {
        this.label = params['label'];
      }
      if (typeof params?.['icon_name'] === 'string') {
        this.icon_name = params['icon_name'];
      }
      if (params?.['gicon'] !== undefined) {
        this.gicon = params['gicon'];
      }
      if (typeof params?.['accessible_name'] === 'string') {
        this.accessible_name = params['accessible_name'];
      }
      if (typeof params?.['style'] === 'string') {
        this.style = params['style'];
      }
      if (typeof params?.['reactive'] === 'boolean') {
        this.reactive = params['reactive'];
      }
      if (typeof params?.['clip_to_allocation'] === 'boolean') {
        this.clip_to_allocation = params['clip_to_allocation'];
      }
    }

    public set_position(_x: number, _y: number): void {}
    public set_size(width: number, height: number): void {
      this.width = width;
      this.height = height;
    }
    public get_size(): readonly [number, number] {
      return [Math.max(1, this.width), Math.max(1, this.height)];
    }
    public set_child(child: GjsActorLike | null): void {
      this.children.length = 0;
      if (child) {
        this.children.push(child as P2RichActor);
      }
    }
    public add_child(child: GjsActorLike): void {
      this.children.push(child as P2RichActor);
    }
    public remove_all_children(): void {
      if (this.style_class.includes('nasu-nook-grid')) {
        gridRemoveAllChildrenCalls += 1;
      }
      this.children.length = 0;
    }
    public get_children(): readonly GjsActorLike[] {
      return [...this.children];
    }
    public get_surface_size(): readonly [number, number] {
      return [Math.max(10, this.width), Math.max(10, this.height)];
    }
    public get_context(): GjsCairoContextLike {
      const texts: string[] = [];
      cairoTextDraws.push({ styleClass: this.style_class, texts });
      return {
        save() {},
        restore() {},
        setSourceRGBA() {},
        setLineWidth() {},
        setLineCap() {},
        moveTo() {},
        lineTo() {},
        arc() {},
        rectangle() {},
        closePath() {},
        clip() {},
        stroke() {},
        fill() {},
        selectFontFace() {},
        setFontSize() {},
        showText(text: string) {
          texts.push(text);
        },
        textExtents(text: string) {
          return { width: text.length * 5, height: 8 };
        },
        $dispose() {},
      };
    }
    public queue_repaint(): void {
      this.emit('repaint', this);
    }
    public ease(params: Record<string, unknown>): void {
      if (typeof params['onComplete'] === 'function') {
        (params['onComplete'] as () => void)();
      }
    }
    public remove_all_transitions(): void {}
    public destroy(): void {
      this.children.length = 0;
    }
  }

  const walk = (root: P2RichActor): P2RichActor[] => {
    const out: P2RichActor[] = [root];
    for (const child of root.children) {
      out.push(...walk(child));
    }
    return out;
  };
  const allNodes = (): P2RichActor[] => {
    const out: P2RichActor[] = [];
    for (const actor of chromeActors.keys()) {
      out.push(...walk(actor as P2RichActor));
    }
    return out;
  };

  class FakeFileIcon {
    public readonly file: { readonly uri: string };
    public constructor(params: { readonly file: { readonly uri: string } }) {
      this.file = params.file;
    }
  }

  const existingLocalUris = new Set(['file:///tmp/real-cover.png']);
  const modules: GnomeRuntimeModules = {
    St: {
      BoxLayout: P2RichActor as unknown as GjsShellRuntimeModules['St']['BoxLayout'],
      Label: P2RichActor as unknown as NonNullable<GjsShellRuntimeModules['St']['Label']>,
      Button: P2RichActor as unknown as NonNullable<GjsShellRuntimeModules['St']['Button']>,
      Icon: P2RichActor as unknown as NonNullable<GjsShellRuntimeModules['St']['Icon']>,
      ScrollView: P2RichActor as unknown as NonNullable<GjsShellRuntimeModules['St']['ScrollView']>,
      DrawingArea: P2RichActor as unknown as NonNullable<GjsShellRuntimeModules['St']['DrawingArea']>,
      PolicyType: { AUTOMATIC: 1, NEVER: 2 },
    },
    Main: {
      layoutManager: {
        monitors: [{ index: 0, connector: 'eDP-1', x: 0, y: 0, width: 1920, height: 1080 }],
        primaryIndex: 0,
        panelBox: { height: 32 },
        addChrome(actor, params) {
          chromeActors.set(actor, params);
        },
        removeChrome(actor) {
          chromeActors.delete(actor);
        },
      },
      panel: { visible: true, height: 32 },
    },
    Clutter: {
      EventType: { MOTION: 3, KEY_PRESS: 1, BUTTON_PRESS: 6, SCROLL: 8 },
      ScrollDirection: { UP: 0, DOWN: 1, SMOOTH: 4 },
      Orientation: { HORIZONTAL: 0, VERTICAL: 1 },
      ActorAlign: { FILL: 0, START: 1, CENTER: 2, END: 3 },
      AnimationMode: { EASE_OUT_BACK: 27, EASE_OUT_EXPO: 18, EASE_OUT_QUAD: 3, EASE_IN_QUAD: 2 },
      KEY_Escape: 0xff1b,
      EVENT_STOP: true,
      EVENT_PROPAGATE: false,
    },
    Gio: {
      File: {
        new_for_uri(uri: string) {
          return {
            uri,
            query_exists: () => existingLocalUris.has(uri),
          };
        },
      },
      FileIcon: FakeFileIcon as unknown as NonNullable<NonNullable<GjsShellRuntimeModules['Gio']>['FileIcon']>,
    },
    global: { stage: stageSignals },
    hasShellGlobal: true,
  };

  let seekPositionMs = 55_000;
  const lyricsGate: { resolve: ((payload: Record<string, unknown>) => void) | null } = {
    resolve: null,
  };
  let holdNextLyrics = true;

  const spotifyTrack = {
    playerId: 'org.mpris.MediaPlayer2.spotify',
    identity: 'Spotify',
    playbackStatus: 'playing' as const,
    title: 'Glass Horizon',
    artist: 'Nasu Collective',
    album: 'Nocturne',
    artUrl: 'file:///tmp/real-cover.png',
    durationMs: 200_000,
    positionMs: seekPositionMs,
    canControl: true,
  };
  const firefoxTrack = {
    playerId: 'org.mpris.MediaPlayer2.firefox',
    identity: 'Firefox',
    playbackStatus: 'paused' as const,
    title: 'Missing Cover Track',
    artist: 'LoFi Lab',
    album: 'Tape',
    artUrl: 'file:///tmp/missing-cover.png',
    durationMs: 180_000,
    positionMs: 10_000,
    canControl: true,
  };

  let activeConn: { push: (line: string) => void } | null = null;
  const emitDaemonEvent = (event: IpcEvent['event'], payload: Record<string, unknown>): void => {
    activeConn?.push(
      encodeNdjsonLine({
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'event',
        event,
        payload,
      } as IpcEvent),
    );
  };

  const transport: IpcTransport = {
    async connect(_socketPath: string, callbacks: IpcTransportCallbacks): Promise<IpcTransportConnection> {
      let open = true;
      activeConn = {
        push: (line: string) => {
          if (open) {
            callbacks.onData(line);
          }
        },
      };
      return {
        write(data: string): void {
          for (const line of data.split('\n').filter((l) => l.trim().length > 0)) {
            const msg = decodeNdjsonLine(line) as IpcRequest;
            if (msg.method === 'lyrics.get' && holdNextLyrics) {
              holdNextLyrics = false;
              const reqId = msg.id;
              lyricsGate.resolve = (result) => {
                if (open) {
                  callbacks.onData(
                    encodeNdjsonLine({
                      protocolVersion: IPC_PROTOCOL_VERSION,
                      kind: 'response',
                      id: reqId,
                      ok: true,
                      result,
                    } as IpcResponse),
                  );
                }
              };
              continue;
            }
            let result: Record<string, unknown> = { status: 'ok', daemonVersion: '0.1.0', protocolVersion: '1.0', uptimeMs: 10 };
            if (msg.method === 'stream.subscribe' || msg.method === 'stream.unsubscribe') {
              result = { channel: (msg.params as { channel: string }).channel, activeCount: 1 };
            } else if (msg.method === 'media.listPlayers') {
              result = { players: [{ ...spotifyTrack, positionMs: seekPositionMs }, firefoxTrack] };
            } else if (msg.method === 'media.seek') {
              seekPositionMs = Number((msg.params as { positionMs: number }).positionMs ?? 0);
              result = { playerId: spotifyTrack.playerId, positionMs: seekPositionMs };
            } else if (msg.method === 'lyrics.get') {
              result = {
                kind: 'lyrics.response',
                source: 'lrclib',
                syncedLines: [
                  { timeMs: 20_000, text: 'Verse one glowing' },
                  { timeMs: 50_000, text: 'Chorus in liquid glass' },
                  { timeMs: 100_000, text: 'Bridge across midnight' },
                  { timeMs: 150_000, text: 'Final quiet fade' },
                ],
              };
            } else if (msg.method === 'pulse.getSnapshot') {
              result = {
                timestampMs: 1_700_000_000_000,
                cpuPercent: 24,
                ramUsedMb: 8_192,
                ramTotalMb: 16_384,
                gpuPercent: 31,
                netRxBps: 240_000,
                netTxBps: 64_000,
                powerWatts: 15.2,
              };
            } else if (msg.method === 'audio.listStreams') {
              result = { streams: [] };
            } else if (msg.method === 'audio.listOutputs') {
              result = { outputs: [] };
            } else if (msg.method === 'bluetooth.listDevices') {
              result = { devices: [] };
            } else if (msg.method === 'battery.getState') {
              result = { percentage: 78, state: 'charging', lowSticky: false };
            } else if (msg.method === 'downloads.list') {
              result = { items: [] };
            }
            callbacks.onData(
              encodeNdjsonLine({
                protocolVersion: IPC_PROTOCOL_VERSION,
                kind: 'response',
                id: msg.id,
                ok: true,
                result,
              } as IpcResponse),
            );
          }
        },
        get isOpen(): boolean {
          return open;
        },
        dispose(): void {
          open = false;
        },
      };
    },
  };

  const ipc = createIpcClientHandle({ transport });
  const bridge = createGnomeRuntimeBridge(modules);
  const app = createIntegratedNasuIslandApp({
    timerDriver,
    settings,
    ipc,
    runtimeBridge: bridge,
    readCpuTemperatureC: () => 56,
    readDiskUsage: () => ({ usedGb: 240, totalGb: 512, percent: 47 }),
    widgets: {
      timer: {
        tickIntervalMs: 1_000,
        initialQuickMinutes: 1,
        pomodoroConfig: {
          workMinutes: 1,
          shortBreakMinutes: 1,
          longBreakMinutes: 2,
          cyclesBeforeLongBreak: 2,
        },
      },
    },
    autoConnectIpc: false,
  });

  app.start();
  await ipc.connect();
  emitDaemonEvent('battery.state', { percentage: 78, state: 'charging', lowSticky: false });
  app.coordinator.setNookMode('nook');
  await new Promise((resolve) => setImmediate(resolve));

  // #2. Compact Nook preserves ears + top-rim + compact height and uses short Timer badge ("Nhanh"/"Quick"), never "Hẹn giờ nhanh"
  const compactNodes = allNodes();
  assert.ok(compactNodes.some((n) => n.style_class.includes('nasu-nook-ear')));
  assert.ok(compactNodes.some((n) => n.style_class.includes('nasu-nook-top-rim')));
  assert.ok(compactNodes.some((n) => n.style_class.includes('nasu-card-badge') && n.text === 'Nhanh'));
  assert.equal(
    compactNodes.some((n) => n.style_class.includes('nasu-card-badge') && n.text.includes('Hẹn giờ nhanh')),
    false,
  );

  // #7a. Real local file:// cover art renders via Gio.FileIcon inside St.Icon (not Cairo vinyl)
  const coverImageFrame = compactNodes.find((n) => n.style_class.includes('nasu-media-cover--image'));
  assert.ok(coverImageFrame);
  const coverIcon = walk(coverImageFrame).find((n) => n.style_class.includes('nasu-media-cover-icon'));
  assert.ok(coverIcon && coverIcon.gicon instanceof FakeFileIcon);
  assert.equal((coverIcon.gicon as FakeFileIcon).file.uri, 'file:///tmp/real-cover.png');

  // #A. In-place FFT, media.positionMs, pulse.sample updates trigger ZERO gridBox.remove_all_children() rebuilds!
  const rebuildsBeforeHighFreq = gridRemoveAllChildrenCalls;
  const compactFftBarsBefore = allNodes().filter((n) => n.style_class.includes('nasu-fft-bar'));
  assert.equal(compactFftBarsBefore.length, 8);

  for (let frameIdx = 0; frameIdx < 5; frameIdx += 1) {
    emitDaemonEvent('fft.frame', {
      timestampMs: 1_000 + frameIdx * 33,
      bands: Array.from({ length: 16 }, (_, b) => ((frameIdx + b) % 5) * 0.22),
    });
  }
  assert.equal(
    gridRemoveAllChildrenCalls,
    rebuildsBeforeHighFreq,
    'High-frequency fft.frame updates must update bars in-place without rebuilding gridBox',
  );
  assert.ok(compactFftBarsBefore.some((bar) => bar.height > 4));

  // Position update on same track also updates scrubber & elapsed time in-place with 0 gridBox rebuilds
  emitDaemonEvent('media.state', { ...spotifyTrack, positionMs: 85_000 });
  assert.equal(gridRemoveAllChildrenCalls, rebuildsBeforeHighFreq);
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-meta-caption') && n.text === '1:25'));

  // Pulse samples update sparklines & large % values in-place with 0 gridBox rebuilds
  emitDaemonEvent('pulse.sample', {
    timestampMs: 1_700_000_002_000,
    cpuPercent: 48,
    ramUsedMb: 10_240,
    ramTotalMb: 16_384,
    gpuPercent: 42,
    netRxBps: 500_000,
    netTxBps: 120_000,
    powerWatts: 19.5,
  });
  assert.equal(gridRemoveAllChildrenCalls, rebuildsBeforeHighFreq);
  assert.equal(allNodes().filter((n) => n.style_class.includes('nasu-pulse-sparkline')).length, 3);
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-pulse-metric-value') && n.text === '48%'));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-pulse-metric-value') && n.text === '42%'));

  // #10. Pulse list mode displays all 6 telemetry groups: CPU, RAM, GPU, Disk, Battery, Network
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.pulseViewMode, 'list');
  const pulseListTexts = allNodes()
    .filter((n) => n.style_class.includes('nasu-pulse-list-row'))
    .map((row) => walk(row).map((c) => c.text).join(' '));
  assert.equal(pulseListTexts.length, 6);
  assert.ok(pulseListTexts.some((t) => t.includes('CPU') && t.includes('48%')));
  assert.ok(pulseListTexts.some((t) => t.includes('Bộ nhớ') && t.includes('63%')));
  assert.ok(pulseListTexts.some((t) => t.includes('GPU') && t.includes('42%')));
  assert.ok(pulseListTexts.some((t) => t.includes('Đĩa') && t.includes('47%')));
  assert.ok(pulseListTexts.some((t) => t.includes('Pin') && t.includes('78%')));
  assert.ok(pulseListTexts.some((t) => t.includes('Mạng')));
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.pulseViewMode, 'cards');

  // #7 & #8. Switch to Media tab -> verify "L" next to title, scrubber hover 4->8px, player chips, loading/3-tier/expand lyrics
  app.coordinator.setNookMode('music');
  await new Promise((resolve) => setImmediate(resolve));

  const titleRow = allNodes().find((n) => n.style_class.includes('nasu-media-title-row'));
  assert.ok(titleRow);
  const lyricsBtn = walk(titleRow).find((n) => n.style_class.includes('nasu-lyrics-toggle-btn'));
  assert.ok(lyricsBtn, 'Lyrics "L" button must be placed right next to the Media title');

  // 16-bar FFT in Media tab updates in-place with 0 gridBox rebuilds
  const mediaFftBars = allNodes().filter((n) => n.style_class.includes('nasu-fft-bar'));
  assert.equal(mediaFftBars.length, 16);
  const rebuildsInMedia = gridRemoveAllChildrenCalls;
  emitDaemonEvent('fft.frame', {
    timestampMs: 2_000,
    bands: Array.from({ length: 16 }, () => 0.8),
  });
  assert.equal(gridRemoveAllChildrenCalls, rebuildsInMedia);
  assert.ok(mediaFftBars.every((bar) => bar.height >= 16));

  // Scrubber hover thickens track from 4px -> 8px and restores 4px on leave
  const scrubber = allNodes().find((n) => n.style_class.includes('nasu-media-scrubber'));
  const track = allNodes().find((n) => n.style_class.includes('nasu-media-progress-track'));
  assert.ok(scrubber && track);
  assert.equal(track.height, 4);
  scrubber.emit('enter-event');
  assert.equal(track.height, 8);
  scrubber.emit('leave-event');
  assert.equal(track.height, 4);

  // Lyrics loading state ("Đang tìm lời bài hát…" / "Querying lrclib…")
  lyricsBtn.emit('clicked');
  assert.ok(
    allNodes().some(
      (n) => n.style_class.includes('nasu-lyrics-loading') && n.text === 'Đang tìm lời bài hát…',
    ),
  );
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.language, 'en');
  assert.ok(
    allNodes().some(
      (n) => n.style_class.includes('nasu-lyrics-loading') && n.text === 'Querying lrclib…',
    ),
  );

  // Resolve LRCLIB response -> 3-tier synced lyrics appear; seeking shifts active line IN-PLACE (0 gridBox rebuilds!)
  assert.ok(lyricsGate.resolve);
  lyricsGate.resolve({
    kind: 'lyrics.response',
    source: 'lrclib',
    syncedLines: [
      { timeMs: 20_000, text: 'Verse one glowing' },
      { timeMs: 50_000, text: 'Chorus in liquid glass' },
      { timeMs: 100_000, text: 'Bridge across midnight' },
      { timeMs: 150_000, text: 'Final quiet fade' },
    ],
  });
  await new Promise((resolve) => setImmediate(resolve));

  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-lyrics-prev') && n.text.includes('Verse one')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-lyrics-active') && n.text.includes('Chorus in liquid glass')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-lyrics-next') && n.text.includes('Bridge across midnight')));

  const rebuildsBeforeSeek = gridRemoveAllChildrenCalls;
  const activeScrubber = allNodes().find((n) => n.style_class.includes('nasu-media-scrubber'));
  assert.ok(activeScrubber);
  activeScrubber.width = 200;
  // 120 / 200 = 0.60 * 200_000ms = 120_000ms -> activates line 2 ("Bridge across midnight")
  activeScrubber.emit('button-press-event', { get_coords: () => [120, 4] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(gridRemoveAllChildrenCalls, rebuildsBeforeSeek);
  assert.ok(
    allNodes().some(
      (n) => n.style_class.includes('nasu-lyrics-active') && n.text.includes('Bridge across midnight'),
    ),
  );

  // Expand / Collapse full synced lyrics list
  const expandBtn = allNodes().find((n) => n.style_class.includes('nasu-lyrics-expand-btn'));
  assert.ok(expandBtn && expandBtn.label === 'Expand');
  expandBtn.emit('clicked');
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-lyrics-list')));
  const collapseBtn = allNodes().find((n) => n.style_class.includes('nasu-lyrics-expand-btn'));
  assert.ok(collapseBtn && collapseBtn.label === 'Collapse');
  collapseBtn.emit('clicked');
  assert.equal(allNodes().some((n) => n.style_class.includes('nasu-lyrics-list')), false);

  // Player switcher chip switches to Firefox whose local cover file is missing -> falls back cleanly to Cairo vinyl!
  const playerChips = allNodes().filter((n) => n.style_class.includes('nasu-player-chip'));
  assert.equal(playerChips.length, 2);
  const firefoxChip = playerChips.find((c) => c.label === 'Firefox');
  assert.ok(firefoxChip);
  firefoxChip.emit('clicked');
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-media-cover--vinyl')));
  assert.equal(allNodes().some((n) => n.style_class.includes('nasu-media-cover--image')), false);

  // Output shortcut button opens Mixer tab
  const outputBtn = allNodes().find((n) => n.style_class.includes('nasu-media-output-btn'));
  assert.ok(outputBtn);
  outputBtn.emit('clicked');
  assert.equal(app.coordinator.nook.getMode(), 'mixer');

  // #11. Timer & Pomodoro: numbered TimerRuler, Focus (#f59e0b) vs Rest (#4ade80), live countdown + Live Activity + "Timer Done"
  cairoTextDraws.length = 0;
  app.coordinator.setNookMode('timer');
  const rulerDraw = cairoTextDraws.find((entry) => entry.styleClass.includes('nasu-timer-ruler'));
  assert.ok(rulerDraw);
  for (const milestone of ['5', '10', '15', '20', '25', '30', '45', '60']) {
    assert.ok(
      rulerDraw.texts.includes(milestone),
      `Expected TimerRuler Cairo draw to render minute label "${milestone}"`,
    );
  }

  // Switch to Pomodoro -> Focus -> Skip to Rest -> verify Rest classes
  const pomodoroBtn = allNodes().find((n) => n.label === 'Pomodoro');
  assert.ok(pomodoroBtn);
  pomodoroBtn.emit('clicked');
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-timer-readout--focus')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-timer-ruler--focus')));

  const skipBtn = allNodes().find((n) => n.accessible_name === 'Skip');
  assert.ok(skipBtn);
  skipBtn.emit('clicked');
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-timer-readout--rest')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-timer-ruler--rest')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-card-badge--rest')));

  // Flush transient battery-charge / media-peek banners so Timer becomes primary Live Activity
  while (timerDriver.fireNextTimeout() !== null) {
    // Drain transient activity timers
  }

  // Start live countdown -> verify ticks update in-place (0 gridBox rebuilds!) and sync Live Activity
  const startBtn = allNodes().find((n) => n.style_class.includes('nasu-chip-btn--primary'));
  assert.ok(startBtn);
  startBtn.emit('clicked');
  assert.equal(app.coordinator.activities.getSnapshot().active?.kind, 'timer');
  const rebuildsWhileRunning = gridRemoveAllChildrenCalls;

  timerDriver.tickIntervals(2);
  assert.equal(gridRemoveAllChildrenCalls, rebuildsWhileRunning);
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-timer-readout') && n.text === '00:58'));
  assert.equal(app.coordinator.activities.getSnapshot().active?.rightWing.label, '00:58');

  // Advance to 00:00 -> displays "Timer Done" (en) and "Hết giờ" (vi) + clears Live Activity + quick Reset works
  timerDriver.tickIntervals(58);
  assert.ok(
    allNodes().some((n) => n.style_class.includes('nasu-timer-done-banner') && n.text === 'Timer Done'),
  );
  assert.equal(app.coordinator.activities.getSnapshot().active, null);
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.language, 'vi');
  assert.ok(
    allNodes().some((n) => n.style_class.includes('nasu-timer-done-banner') && n.text === 'Hết giờ'),
  );

  const quickResetBtn = allNodes().find((n) => n.accessible_name === 'Khôi phục');
  assert.ok(quickResetBtn);
  quickResetBtn.emit('clicked');
  assert.equal(allNodes().some((n) => n.style_class.includes('nasu-timer-done-banner')), false);

  app.dispose();
  assert.equal(app.scope.activeCount, 0);
  assert.equal(chromeActors.size, 0);
});

test('PR #8 P3/4 (#3/#9): direct drag-drop Edit Mode + live previews + placeholder + Catalog sync, and top-edge File Tray DND + visual chips + Cairo Downloads ring/shimmer', async () => {
  assert.equal(resolveFileTypeIconName('design-spec.pdf'), 'x-office-document-symbolic');
  assert.equal(resolveFileTypeIconName('ubuntu-26.04.iso'), 'package-x-generic-symbolic');
  assert.equal(resolveFileTypeIconName('cover.png'), 'image-x-generic-symbolic');
  assert.equal(resolveFileTypeIconName('track.flac'), 'audio-x-generic-symbolic');
  assert.equal(resolveFileTypeIconName('demo.mp4'), 'video-x-generic-symbolic');

  const timerDriver = new ControlledTimerDriver();
  const settings = new FakeGSettings();
  settings.setRaw(GSETTINGS_SCHEMA_KEYS.language, 'en');

  const stageSignals = new FakeSignalEmitter();
  const xdndSignals = new FakeSignalEmitter();
  const chromeActors = new Set<FakeP3Actor>();
  let gridRemoveAllChildrenCalls = 0;
  let cairoRingDraws = 0;
  let cairoShimmerDraws = 0;

  class FakeP3Actor extends FakeSignalEmitter implements GjsActorLike {
    public style_class = '';
    public visible = true;
    public text = '';
    public label = '';
    public icon_name = '';
    public accessible_name = '';
    public style = '';
    public reactive = false;
    public hover = false;
    public can_focus = false;
    public opacity = 255;
    public scale_x = 1;
    public scale_y = 1;
    public translation_x = 0;
    public translation_y = 0;
    public width = 0;
    public height = 0;
    public _delegate?: unknown;
    public readonly children: FakeP3Actor[] = [];

    public constructor(params?: Record<string, unknown>) {
      super();
      if (params) {
        if (typeof params.style_class === 'string') {
          this.style_class = params.style_class;
        }
        if (typeof params.text === 'string') {
          this.text = params.text;
        }
        if (typeof params.label === 'string') {
          this.label = params.label;
        }
        if (typeof params.icon_name === 'string') {
          this.icon_name = params.icon_name;
        }
        if (typeof params.accessible_name === 'string') {
          this.accessible_name = params.accessible_name;
        }
        if (typeof params.reactive === 'boolean') {
          this.reactive = params.reactive;
        }
        if (typeof params.can_focus === 'boolean') {
          this.can_focus = params.can_focus;
        }
      }
    }

    public set_position(): void {}
    public set_size(w: number, h: number): void {
      this.width = w;
      this.height = h;
    }
    public get_size(): readonly [number, number] {
      return [this.width || 200, this.height || 24];
    }
    public get_surface_size(): readonly [number, number] {
      return [this.width || 20, this.height || 20];
    }
    public get_context(): GjsCairoContextLike {
      const styleClass = this.style_class;
      return {
        setSourceRGBA(): void {},
        setLineWidth(): void {},
        setLineCap(): void {},
        moveTo(): void {},
        lineTo(): void {},
        arc(): void {
          if (styleClass.includes('nasu-download-progress-ring')) {
            cairoRingDraws += 1;
          }
        },
        rectangle(): void {},
        closePath(): void {},
        stroke(): void {
          if (styleClass.includes('nasu-download-shimmer-bar')) {
            cairoShimmerDraws += 1;
          }
        },
        fill(): void {},
        $dispose(): void {},
      };
    }
    public queue_repaint(): void {
      this.emit('repaint', this);
    }
    public set_child(child: GjsActorLike | null): void {
      this.children.length = 0;
      if (child) {
        this.children.push(child as FakeP3Actor);
      }
    }
    public add_child(child: GjsActorLike): void {
      this.children.push(child as FakeP3Actor);
    }
    public remove_all_children(): void {
      if (this.style_class.includes('nasu-nook-grid')) {
        gridRemoveAllChildrenCalls += 1;
      }
      this.children.length = 0;
    }
    public get_children(): readonly GjsActorLike[] {
      return [...this.children];
    }
    public destroy(): void {
      this.children.length = 0;
    }
  }

  const allNodes = (): FakeP3Actor[] => {
    const out: FakeP3Actor[] = [];
    const visit = (node: FakeP3Actor): void => {
      out.push(node);
      for (const child of node.children) {
        visit(child);
      }
    };
    for (const root of chromeActors) {
      visit(root);
    }
    return out;
  };

  const modules: GnomeRuntimeModules = {
    St: {
      BoxLayout: FakeP3Actor as never,
      Label: FakeP3Actor as never,
      Button: FakeP3Actor as never,
      Icon: FakeP3Actor as never,
      ScrollView: FakeP3Actor as never,
      DrawingArea: FakeP3Actor as never,
      PolicyType: { AUTOMATIC: 1, NEVER: 2 },
    },
    Main: {
      layoutManager: {
        monitors: [{ index: 0, connector: 'eDP-1', x: 0, y: 0, width: 1920, height: 1080 }],
        primaryIndex: 0,
        addChrome(actor: unknown): void {
          chromeActors.add(actor as FakeP3Actor);
        },
        removeChrome(actor: unknown): void {
          chromeActors.delete(actor as FakeP3Actor);
        },
      },
      xdndHandler: xdndSignals,
    },
    Clutter: {
      Orientation: { HORIZONTAL: 0, VERTICAL: 1 },
      ActorAlign: { FILL: 0, START: 1, CENTER: 2, END: 3 },
      EventType: { MOTION: 3, KEY_PRESS: 1, BUTTON_PRESS: 6, BUTTON_RELEASE: 7, SCROLL: 8 },
      KEY_Escape: 0xff1b,
      KEY_Left: 0xff51,
      KEY_Right: 0xff53,
      KEY_Delete: 0xffff,
      KEY_BackSpace: 0xff08,
      EVENT_STOP: true,
      EVENT_PROPAGATE: false,
    },
    global: {
      stage: stageSignals,
    },
    hasShellGlobal: true,
  };

  let downloadsList: DownloadItem[] = [];
  const daemonPush: { emit: ((event: IpcEvent) => void) | null } = { emit: null };
  const transport: IpcTransport = {
    async connect(_socketPath: string, callbacks: IpcTransportCallbacks): Promise<IpcTransportConnection> {
      let open = true;
      daemonPush.emit = (event: IpcEvent): void => {
        if (open) {
          callbacks.onData(encodeNdjsonLine(event));
        }
      };
      return {
        write(data: string): void {
          for (const line of data.split('\n').filter((l) => l.trim().length > 0)) {
            const msg = decodeNdjsonLine(line) as IpcRequest;
            let result: Record<string, unknown> = {};
            if (msg.method === 'downloads.list') {
              result = { items: downloadsList };
            } else if (msg.method === 'media.listPlayers') {
              result = { players: [] };
            } else if (msg.method === 'pulse.getSnapshot') {
              result = {
                timestampMs: 1_700_000_000,
                cpuPercent: 28,
                ramUsedMb: 6144,
                ramTotalMb: 16384,
                gpuPercent: 14,
                netRxBps: 1024,
                netTxBps: 512,
              };
            } else if (msg.method === 'audio.listStreams') {
              result = { streams: [] };
            } else if (msg.method === 'audio.listOutputs') {
              result = { outputs: [] };
            } else if (msg.method === 'bluetooth.listDevices') {
              result = { devices: [] };
            } else if (msg.method === 'battery.getState') {
              result = { percentage: 80, state: 'discharging', lowSticky: false };
            }
            callbacks.onData(
              encodeNdjsonLine({
                protocolVersion: IPC_PROTOCOL_VERSION,
                kind: 'response',
                id: msg.id,
                ok: true,
                result,
              } as IpcResponse),
            );
          }
        },
        get isOpen(): boolean {
          return open;
        },
        dispose(): void {
          open = false;
        },
      };
    },
  };

  const ipc = createIpcClientHandle({ transport });
  const bridge = createGnomeRuntimeBridge(modules);
  const app = createIntegratedNasuIslandApp({
    timerDriver,
    settings,
    ipc,
    runtimeBridge: bridge,
    downloadsDirPath: '/home/nhatnam/Downloads',
    readFileSize: (p) => (p.endsWith('design-spec.pdf') ? 12_800 : 4096),
    autoConnectIpc: true,
  });
  app.start();
  await new Promise((resolve) => setImmediate(resolve));

  // === Part A: #3 Direct Drag-Drop Edit Mode + Real Previews + Placeholder + Widget Catalog ===
  app.coordinator.setNookMode('nook');
  const editBtn = allNodes().find((n) => n.style_class.includes('nasu-nook-edit-btn'));
  assert.ok(editBtn);
  editBtn.emit('clicked');
  assert.equal(app.coordinator.nook.isEditMode(), true);

  const hasClass = (node: FakeP3Actor, cls: string): boolean =>
    node.style_class.split(/\s+/).includes(cls);

  // Real widget previews rendered inside draggable slots (no old ◀ ▶ buttons, no #1..#6 dry labels)
  const slots = allNodes().filter((n) => hasClass(n, 'nasu-edit-slot'));
  assert.equal(slots.length, 6);
  assert.ok(allNodes().some((n) => hasClass(n, 'nasu-edit-widget-preview')));
  assert.equal(allNodes().some((n) => hasClass(n, 'nasu-edit-move-btn')), false);
  assert.equal(allNodes().some((n) => n.text.startsWith('#1 ')), false);

  // Catalog drawer below Nook displays hidden 'timer' widget with description and icon
  assert.ok(allNodes().some((n) => hasClass(n, 'nasu-edit-catalog')));
  assert.ok(allNodes().some((n) => hasClass(n, 'nasu-edit-catalog-title') && n.text === 'Widget Catalog'));
  assert.ok(allNodes().some((n) => hasClass(n, 'nasu-edit-catalog-name') && n.text === 'Timer & Pomodoro'));

  // Pick up 'pulse' (index 3) -> lifted state (translation_y = -3), hover index 0 -> dashed placeholder appears BEFORE release!
  const pulseSlot = slots[3];
  assert.ok(pulseSlot);
  pulseSlot.emit('button-press-event', { get_button: () => 1 });
  assert.equal(app.coordinator.nook.getSnapshot().grid.draggingId, 'pulse');
  const liftedSlot = allNodes().find((n) => hasClass(n, 'nasu-edit-slot--dragging'));
  assert.ok(liftedSlot && liftedSlot.translation_y === -3);

  const firstSlot = allNodes().filter((n) => hasClass(n, 'nasu-edit-slot'))[0];
  assert.ok(firstSlot);
  firstSlot.emit('enter-event');
  assert.equal(app.coordinator.nook.getSnapshot().grid.proposedIndex, 0);
  const placeholder = allNodes().find((n) => hasClass(n, 'nasu-edit-placeholder'));
  assert.ok(placeholder, 'Dashed drop placeholder must appear before drop release');

  // Drop on placeholder -> commits reorder and syncs GSettings nook-widgets immediately
  placeholder.emit('button-release-event');
  assert.equal(app.coordinator.nook.getSnapshot().grid.draggingId, null);
  assert.equal(settings.get_strv(GSETTINGS_SCHEMA_KEYS.nookWidgets)[0], 'pulse');

  // Drag 'timer' from Catalog -> placeholder appears in top grid -> drop via DND delegate inserts at index 1
  const timerCatalogBtn = allNodes().find((n) => hasClass(n, 'nasu-edit-catalog-card'));
  assert.ok(timerCatalogBtn);
  timerCatalogBtn.emit('button-press-event', { get_button: () => 1 });
  timerCatalogBtn.emit('motion-event');
  assert.equal(app.coordinator.nook.getSnapshot().grid.draggingId, 'timer');
  assert.equal(app.coordinator.nook.getSnapshot().grid.dragSource, 'catalog');
  assert.ok(allNodes().some((n) => hasClass(n, 'nasu-edit-placeholder')));

  const secondSlot = allNodes().filter((n) => hasClass(n, 'nasu-edit-slot'))[1];
  assert.ok(secondSlot && typeof secondSlot._delegate === 'object');
  const slotDelegate = secondSlot._delegate as { acceptDrop: (src: unknown) => boolean };
  assert.equal(slotDelegate.acceptDrop({ widgetId: 'timer', source: 'catalog' }), true);
  assert.equal(settings.get_strv(GSETTINGS_SCHEMA_KEYS.nookWidgets)[1], 'timer');

  // Click red '−' button removes widget and puts it into Catalog below
  const removeBtns = allNodes().filter((n) => n.style_class.includes('nasu-edit-remove-btn'));
  assert.equal(removeBtns.length, 7);
  removeBtns[6]?.emit('clicked');
  assert.equal(settings.get_strv(GSETTINGS_SCHEMA_KEYS.nookWidgets).length, 6);
  assert.equal(allNodes().filter((n) => n.style_class.includes('nasu-edit-catalog-card')).length, 1);

  // Close Nook to test top-edge DND auto-open
  app.coordinator.closeNook('programmatic');
  assert.equal(app.coordinator.nook.isOpen(), false);

  // === Part B: #9 Top-Edge DND Auto-Open File Tray + Visual File Chips + Cairo Downloads Ring/Shimmer ===
  // 1. Top bar DND handleDragOver automatically opens Nook to 'tray' in dragActive state
  const topBar = allNodes().find((n) => n.style_class.includes('nasu-top-bar'));
  assert.ok(topBar && typeof topBar._delegate === 'object');
  const topBarDelegate = topBar._delegate as {
    handleDragOver: (src: unknown) => number;
    acceptDrop: (src: unknown) => boolean;
  };
  assert.equal(topBarDelegate.handleDragOver({ uriList: 'file:///tmp/design-spec.pdf' }), 2);
  assert.equal(app.coordinator.nook.getMode(), 'tray');
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-tray-dropzone--active')));

  // 2. Drop file into DropArea -> visual file chip with file-type icon, size, dir & drag-out delegate
  const dropZone = allNodes().find((n) => n.style_class.includes('nasu-tray-dropzone'));
  assert.ok(dropZone && typeof dropZone._delegate === 'object');
  const dropDelegate = dropZone._delegate as { acceptDrop: (src: unknown) => boolean };
  assert.equal(dropDelegate.acceptDrop({ uriList: 'file:///tmp/design-spec.pdf' }), true);

  const chip = allNodes().find((n) => n.style_class.includes('nasu-tray-file-chip'));
  assert.ok(chip, 'Visual file chip must be mounted after drop');
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-tray-chip-icon') && n.icon_name === 'x-office-document-symbolic'));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-tray-chip-name') && n.text.includes('design-spec.pdf')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-tray-chip-meta') && n.text.includes('12.5 KB')));
  const chipDelegate = chip._delegate as { uris: readonly string[]; filePath: string };
  assert.equal(chipDelegate.filePath, '/tmp/design-spec.pdf');
  assert.deepEqual(chipDelegate.uris, ['file:///tmp/design-spec.pdf']);

  // 3. Main.xdndHandler drag-begin + top-edge pointer motion auto-opens 'tray' in dragActive, drag-end resets it
  app.coordinator.closeNook('programmatic');
  xdndSignals.emit('drag-begin');
  stageSignals.emit('captured-event', {
    type: () => 3,
    get_coords: () => [960, 10] as const,
  } satisfies GnomeClutterEventLike);
  assert.equal(app.coordinator.nook.getMode(), 'tray');
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-tray-dropzone--active')));
  xdndSignals.emit('drag-end');
  assert.equal(allNodes().some((n) => n.style_class.includes('nasu-tray-dropzone--active')), false);

  // 4. Downloads Progress Ring (Cairo) & Monochrome Shimmer Bar + in-place progress update (0 rebuilds) + Live Activity sync
  cairoRingDraws = 0;
  cairoShimmerDraws = 0;
  downloadsList = [
    {
      id: 'dl-iso',
      fileName: 'ubuntu-26.04.iso',
      path: '/home/nhatnam/Downloads/ubuntu-26.04.iso',
      bytesReceived: 256 * 1024 * 1024,
      bytesTotal: 1024 * 1024 * 1024,
      status: 'active',
      updatedAtMs: 1_700_000_100,
    },
  ];
  daemonPush.emit?.({
    protocolVersion: IPC_PROTOCOL_VERSION,
    kind: 'event',
    event: 'downloads.update',
    payload: { items: downloadsList },
  });
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-download-progress-ring--active')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-download-shimmer-bar--active')));
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-download-progress-label') && n.text.includes('25%')));
  assert.ok(cairoRingDraws > 0, 'Cairo DownloadProgressRing must paint arc');
  assert.ok(cairoShimmerDraws > 0, 'Cairo monochrome shimmer bar must paint');
  assert.equal(app.coordinator.activities.getSnapshot().active?.kind, 'downloads');
  assert.equal(app.coordinator.activities.getSnapshot().active?.rightWing.label, '25%');

  const rebuildsBeforeProgressTick = gridRemoveAllChildrenCalls;
  const ringDrawsBeforeTick = cairoRingDraws;
  const shimmerDrawsBeforeTick = cairoShimmerDraws;
  const activeDl = downloadsList[0];
  assert.ok(activeDl);
  downloadsList = [
    {
      ...activeDl,
      bytesReceived: 768 * 1024 * 1024,
      updatedAtMs: 1_700_000_200,
    },
  ];
  daemonPush.emit?.({
    protocolVersion: IPC_PROTOCOL_VERSION,
    kind: 'event',
    event: 'downloads.update',
    payload: { items: downloadsList },
  });
  assert.equal(
    gridRemoveAllChildrenCalls,
    rebuildsBeforeProgressTick,
    'Active download progress ticks must update ring, shimmer, and label IN-PLACE without rebuilding gridBox',
  );
  assert.ok(cairoRingDraws > ringDrawsBeforeTick);
  assert.ok(cairoShimmerDraws > shimmerDrawsBeforeTick);
  assert.ok(allNodes().some((n) => n.style_class.includes('nasu-download-progress-label') && n.text.includes('75%')));
  assert.equal(app.coordinator.activities.getSnapshot().active?.rightWing.label, '75%');

  // Cleanup verification: 0 leaks on scope, chrome actors, and xdndHandler signals
  app.dispose();
  assert.equal(app.scope.activeCount, 0);
  assert.equal(chromeActors.size, 0);
  assert.equal(xdndSignals.activeSignalCount, 0);
});
