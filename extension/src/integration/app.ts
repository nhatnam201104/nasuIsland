import {
  DEFAULT_SETTINGS_SNAPSHOT,
  SimpleIslandStateBus,
  WidgetRegistry,
  type ExtensionSettingsSnapshot,
  type IpcClientHandle,
  type TranslatorFn,
  type WidgetHandle,
} from '../contracts.js';
import { LifecycleScope, type Disposable, type TimerDriver } from '../core/lifecycle.js';
import type { OsdWindowManagerLike } from '../hud/index.js';
import { createIpcClientHandle, type IpcTransport } from '../ipc/index.js';
import type { NookMode } from '../nook/index.js';
import {
  createShellCoordinator,
  type MonitorGeometry,
  type ShellCoordinator,
  type ShellSurfaceAdapter,
} from '../shell/index.js';
import {
  BLUETOOTH_WIDGET_ID,
  FILE_TRAY_WIDGET_ID,
  LYRICS_WIDGET_ID,
  MEDIA_WIDGET_ID,
  registerCoreWidgets,
  SYSTEM_PULSE_WIDGET_ID,
  TIMER_WIDGET_ID,
  VOLUME_MIXER_WIDGET_ID,
  type BluetoothWidgetHandle,
  type CoreWidgetsOptions,
  type FileTrayWidgetHandle,
  type LyricsWidgetHandle,
  type MediaWidgetHandle,
  type SystemPulseWidgetHandle,
  type TimerLiveActivityEvent,
  type TimerPomodoroWidgetHandle,
  type VolumeMixerWidgetHandle,
} from '../widgets/index.js';
import type { GnomeRuntimeBridge } from './gnome-runtime.js';
import {
  createGSettingsBridge,
  readSettingsSnapshot,
  type GSettingsBridge,
  type GSettingsLike,
} from './gsettings-bridge.js';

export interface IntegratedNasuIslandAppOptions {
  readonly scope?: LifecycleScope;
  readonly timerDriver?: TimerDriver;
  readonly settings?: GSettingsLike | null;
  readonly initialSettings?: ExtensionSettingsSnapshot;
  readonly syncBackNookWidgets?: boolean;
  readonly ipc?: IpcClientHandle;
  readonly disposeExternalIpc?: boolean;
  readonly transport?: IpcTransport;
  readonly socketPath?: string;
  readonly surfaceAdapter?: ShellSurfaceAdapter;
  readonly monitors?: readonly MonitorGeometry[];
  readonly osdManager?: OsdWindowManagerLike | null;
  readonly runtimeBridge?: GnomeRuntimeBridge | null;
  readonly translate?: TranslatorFn;
  readonly now?: () => number;
  readonly autoConnectIpc?: boolean;
  readonly widgets?: CoreWidgetsOptions;
}

export interface IntegratedNasuIslandApp extends Disposable {
  readonly scope: LifecycleScope;
  readonly bus: SimpleIslandStateBus;
  readonly ipc: IpcClientHandle;
  readonly registry: WidgetRegistry;
  readonly coordinator: ShellCoordinator;
  readonly settingsBridge: GSettingsBridge | null;
  getRuntimeBridge(): GnomeRuntimeBridge | null;
  attachRuntimeBridge(bridge: GnomeRuntimeBridge): void;
  start(): void;
  getMountedWidget<T extends WidgetHandle = WidgetHandle>(widgetId: string): T | undefined;
  getWidgetSummary(widgetId: string): string;
  syncWidgetsForMode(mode?: NookMode): void;
  isDisposed(): boolean;
}

function isMediaWidgetHandle(handle: WidgetHandle | undefined): handle is MediaWidgetHandle {
  return (
    handle !== undefined &&
    handle.widgetId === MEDIA_WIDGET_ID &&
    typeof (handle as Partial<MediaWidgetHandle>).open === 'function' &&
    typeof (handle as Partial<MediaWidgetHandle>).close === 'function'
  );
}

function isLyricsWidgetHandle(handle: WidgetHandle | undefined): handle is LyricsWidgetHandle {
  return (
    handle !== undefined &&
    handle.widgetId === LYRICS_WIDGET_ID &&
    typeof (handle as Partial<LyricsWidgetHandle>).refreshPlayers === 'function'
  );
}

function isSystemPulseWidgetHandle(
  handle: WidgetHandle | undefined,
): handle is SystemPulseWidgetHandle {
  return (
    handle !== undefined &&
    handle.widgetId === SYSTEM_PULSE_WIDGET_ID &&
    typeof (handle as Partial<SystemPulseWidgetHandle>).open === 'function' &&
    typeof (handle as Partial<SystemPulseWidgetHandle>).close === 'function'
  );
}

function isVolumeMixerWidgetHandle(
  handle: WidgetHandle | undefined,
): handle is VolumeMixerWidgetHandle {
  return (
    handle !== undefined &&
    handle.widgetId === VOLUME_MIXER_WIDGET_ID &&
    typeof (handle as Partial<VolumeMixerWidgetHandle>).refresh === 'function'
  );
}

function isFileTrayWidgetHandle(handle: WidgetHandle | undefined): handle is FileTrayWidgetHandle {
  return (
    handle !== undefined &&
    handle.widgetId === FILE_TRAY_WIDGET_ID &&
    typeof (handle as Partial<FileTrayWidgetHandle>).refreshDownloads === 'function'
  );
}

function isBluetoothWidgetHandle(handle: WidgetHandle | undefined): handle is BluetoothWidgetHandle {
  return (
    handle !== undefined &&
    handle.widgetId === BLUETOOTH_WIDGET_ID &&
    typeof (handle as Partial<BluetoothWidgetHandle>).refresh === 'function'
  );
}

function isTimerWidgetHandle(handle: WidgetHandle | undefined): handle is TimerPomodoroWidgetHandle {
  return (
    handle !== undefined &&
    handle.widgetId === TIMER_WIDGET_ID &&
    typeof (handle as Partial<TimerPomodoroWidgetHandle>).getViewModel === 'function'
  );
}

function safeFireAndForget(promise: Promise<unknown>): void {
  void promise.catch(() => {
    // Graceful degradation when nasu-daemon is stopped or unavailable.
  });
}

export function createIntegratedNasuIslandApp(
  options: IntegratedNasuIslandAppOptions = {},
): IntegratedNasuIslandApp {
  const appScope = options.scope
    ? options.scope.createChild()
    : new LifecycleScope(options.timerDriver);
  const translate: TranslatorFn = options.translate ?? ((msgid: string) => msgid);

  const initialSettings = options.settings
    ? readSettingsSnapshot(options.settings)
    : (options.initialSettings ?? DEFAULT_SETTINGS_SNAPSHOT);

  const bus = new SimpleIslandStateBus(initialSettings);

  const ipc: IpcClientHandle = options.ipc
    ? options.ipc
    : appScope.track(
        createIpcClientHandle({
          ...(options.transport ? { transport: options.transport } : {}),
          ...(options.socketPath ? { socketPath: options.socketPath } : {}),
        }),
      );
  if (options.ipc && options.disposeExternalIpc !== false) {
    appScope.onDispose(() => {
      options.ipc?.dispose();
    });
  }

  const registry = appScope.track(new WidgetRegistry());

  let coordinatorRef: ShellCoordinator | null = null;
  let mountedHandles: ReadonlyMap<string, WidgetHandle> = new Map();
  let runtimeBridge: GnomeRuntimeBridge | null = options.runtimeBridge ?? null;
  let started = false;
  let disposed = false;

  const forwardTimerActivity = (event: TimerLiveActivityEvent): void => {
    options.widgets?.timer?.onActivityChange?.(event);
    if (disposed || !coordinatorRef) {
      return;
    }
    if (!event.active) {
      coordinatorRef.activities.setTimerActivity(null);
      return;
    }
    coordinatorRef.activities.setTimerActivity({
      id: 'timer-pomodoro',
      label: event.label,
      remainingSec: Math.max(0, Math.ceil(event.remainingMs / 1000)),
      totalSec: Math.max(0, Math.ceil(event.totalMs / 1000)),
      running: event.status === 'running',
    });
  };

  registerCoreWidgets(registry, {
    ...(options.widgets?.fileTray ? { fileTray: options.widgets.fileTray } : {}),
    timer: {
      ...options.widgets?.timer,
      onActivityChange: forwardTimerActivity,
    },
  });

  const settingsBridge: GSettingsBridge | null = options.settings
    ? appScope.track(
        createGSettingsBridge({
          scope: appScope,
          settings: options.settings,
          bus,
          ...(options.syncBackNookWidgets !== undefined
            ? { syncBackNookWidgets: options.syncBackNookWidgets }
            : {}),
        }),
      )
    : null;

  const syncWidgetsForMode = (mode: NookMode, triggerRefresh: boolean = true): void => {
    const media = mountedHandles.get(MEDIA_WIDGET_ID);
    const lyrics = mountedHandles.get(LYRICS_WIDGET_ID);
    const pulse = mountedHandles.get(SYSTEM_PULSE_WIDGET_ID);
    const mixer = mountedHandles.get(VOLUME_MIXER_WIDGET_ID);
    const tray = mountedHandles.get(FILE_TRAY_WIDGET_ID);
    const bluetooth = mountedHandles.get(BLUETOOTH_WIDGET_ID);

    const mediaHandle = isMediaWidgetHandle(media) ? media : null;
    const lyricsHandle = isLyricsWidgetHandle(lyrics) ? lyrics : null;
    const pulseHandle = isSystemPulseWidgetHandle(pulse) ? pulse : null;
    const mixerHandle = isVolumeMixerWidgetHandle(mixer) ? mixer : null;
    const trayHandle = isFileTrayWidgetHandle(tray) ? tray : null;
    const bluetoothHandle = isBluetoothWidgetHandle(bluetooth) ? bluetooth : null;

    if (disposed || mode === 'closed') {
      mediaHandle?.close();
      pulseHandle?.close();
      return;
    }

    if (mode === 'nook') {
      mediaHandle?.open();
      pulseHandle?.open();
      if (triggerRefresh) {
        if (mediaHandle) {
          safeFireAndForget(mediaHandle.refreshPlayers());
        }
        if (lyricsHandle) {
          safeFireAndForget(lyricsHandle.refreshPlayers());
        }
        if (pulseHandle) {
          safeFireAndForget(pulseHandle.refreshSnapshot());
        }
        if (mixerHandle) {
          safeFireAndForget(mixerHandle.refresh());
        }
        if (trayHandle) {
          safeFireAndForget(trayHandle.refreshDownloads());
        }
        if (bluetoothHandle) {
          safeFireAndForget(bluetoothHandle.refresh());
        }
      }
      return;
    }

    if (mode === 'music') {
      mediaHandle?.open();
      pulseHandle?.close();
      if (triggerRefresh) {
        if (mediaHandle) {
          safeFireAndForget(mediaHandle.refreshPlayers());
        }
        if (lyricsHandle) {
          safeFireAndForget(lyricsHandle.refreshPlayers());
        }
      }
      return;
    }

    if (mode === 'tray') {
      mediaHandle?.close();
      pulseHandle?.close();
      if (triggerRefresh && trayHandle) {
        safeFireAndForget(trayHandle.refreshDownloads());
      }
      return;
    }

    if (mode === 'mixer') {
      mediaHandle?.close();
      pulseHandle?.close();
      if (triggerRefresh && mixerHandle) {
        safeFireAndForget(mixerHandle.refresh());
      }
    }
  };

  const handleWidgetsMounted = (handles: ReadonlyMap<string, WidgetHandle>): void => {
    mountedHandles = new Map(handles);
    if (!mountedHandles.has(TIMER_WIDGET_ID)) {
      coordinatorRef?.activities.setTimerActivity(null);
    }
    if (!disposed && coordinatorRef) {
      syncWidgetsForMode(coordinatorRef.nook.getMode(), true);
    }
  };

  const resolvedSurfaceAdapter = options.surfaceAdapter ?? runtimeBridge?.surfaceAdapter;
  const resolvedOsdManager =
    options.osdManager !== undefined ? options.osdManager : (runtimeBridge?.osdManager ?? null);

  const coordinator = appScope.track(
    createShellCoordinator({
      scope: appScope,
      bus,
      ipc,
      registry,
      translate,
      ...(options.monitors ? { monitors: options.monitors } : {}),
      ...(resolvedSurfaceAdapter ? { surfaceAdapter: resolvedSurfaceAdapter } : {}),
      osdManager: resolvedOsdManager,
      ...(options.now ? { now: options.now } : {}),
      ...(options.autoConnectIpc !== undefined ? { autoConnectIpc: options.autoConnectIpc } : {}),
      autoUpgradeGjsSurface: false,
      onWidgetsMounted: handleWidgetsMounted,
    }),
  );
  coordinatorRef = coordinator;

  appScope.track(
    coordinator.nook.onModeChange(({ current }) => {
      if (!disposed) {
        syncWidgetsForMode(current, true);
      }
    }),
  );

  appScope.track(
    bus.subscribe('ipc.connection', ({ connected }) => {
      if (!disposed && connected && coordinator.nook.isOpen()) {
        syncWidgetsForMode(coordinator.nook.getMode(), true);
      }
    }),
  );

  const getWidgetSummary = (widgetId: string): string => {
    const handle = mountedHandles.get(widgetId);
    if (!handle) {
      return '';
    }
    if (isMediaWidgetHandle(handle)) {
      const vm = handle.getViewModel();
      return vm.track.hasTrack
        ? `${vm.track.title}${vm.track.artist ? ` — ${vm.track.artist}` : ''}`
        : vm.track.title;
    }
    if (isLyricsWidgetHandle(handle)) {
      const vm = handle.getViewModel();
      const activeLine = vm.lyrics.lines[vm.lyrics.activeIndex];
      return activeLine?.text ?? vm.lyrics.emptyLabel;
    }
    if (isVolumeMixerWidgetHandle(handle)) {
      const vm = handle.getViewModel();
      return vm.streams.length > 0
        ? `${vm.streams.length} ${translate('streams')}`
        : vm.emptyStreamsLabel;
    }
    if (isSystemPulseWidgetHandle(handle)) {
      const vm = handle.getViewModel();
      const cpu = vm.cards[0]?.valueLabel ?? '0%';
      const ram = vm.cards[1]?.valueLabel ?? '0%';
      return `CPU ${cpu} · RAM ${ram}`;
    }
    if (isFileTrayWidgetHandle(handle)) {
      const vm = handle.getViewModel();
      return `${vm.trayItems.length} ${translate('files')} · ${vm.downloads.length} ${translate('Downloads')}`;
    }
    if (isTimerWidgetHandle(handle)) {
      const vm = handle.getViewModel();
      return `${vm.phaseLabel} · ${vm.formattedTime}`;
    }
    if (isBluetoothWidgetHandle(handle)) {
      const vm = handle.getViewModel();
      return vm.connectedDevices.length > 0
        ? vm.connectedDevices.map((d) => d.name).join(', ')
        : vm.emptyLabel;
    }
    return '';
  };

  const attachBridgeInternal = (bridge: GnomeRuntimeBridge): void => {
    if (disposed) {
      bridge.dispose();
      return;
    }
    if (runtimeBridge && runtimeBridge !== bridge) {
      runtimeBridge.dispose();
    }
    runtimeBridge = bridge;
    if (started && !bridge.isAttached()) {
      bridge.attach({
        scope: appScope,
        bus,
        coordinator,
        settings: options.settings ?? null,
        getWidgetSummary,
        translate,
      });
    }
  };

  const app: IntegratedNasuIslandApp = {
    scope: appScope,
    bus,
    ipc,
    registry,
    coordinator,
    settingsBridge,

    getRuntimeBridge(): GnomeRuntimeBridge | null {
      return runtimeBridge;
    },

    attachRuntimeBridge(bridge: GnomeRuntimeBridge): void {
      attachBridgeInternal(bridge);
    },

    start(): void {
      if (disposed || started) {
        return;
      }
      started = true;
      coordinator.start();
      if (runtimeBridge && !runtimeBridge.isAttached()) {
        runtimeBridge.attach({
          scope: appScope,
          bus,
          coordinator,
          settings: options.settings ?? null,
          getWidgetSummary,
          translate,
        });
      }
      syncWidgetsForMode(coordinator.nook.getMode(), false);
    },

    getMountedWidget<T extends WidgetHandle = WidgetHandle>(widgetId: string): T | undefined {
      return mountedHandles.get(widgetId) as T | undefined;
    },

    getWidgetSummary,

    syncWidgetsForMode(mode?: NookMode): void {
      if (!disposed) {
        syncWidgetsForMode(mode ?? coordinator.nook.getMode(), true);
      }
    },

    isDisposed(): boolean {
      return disposed;
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      started = false;
      syncWidgetsForMode('closed', false);
      coordinator.activities.setTimerActivity(null);
      runtimeBridge?.dispose();
      runtimeBridge = null;
      coordinator.dispose();
      settingsBridge?.dispose();
      mountedHandles = new Map();
      if (!appScope.isDisposed) {
        appScope.dispose();
      }
    },
  };

  appScope.onDispose(() => {
    app.dispose();
  });

  return app;
}
