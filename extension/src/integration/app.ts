import type { BatteryState } from '../../../protocol/ts/index.js';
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
import { translateExtensionLabel } from '../i18n.js';
import { createIpcClientHandle, type IpcTransport } from '../ipc/index.js';
import type { NookMode } from '../nook/index.js';
import {
  createShellCoordinator,
  type MonitorGeometry,
  type NookWidgetSurfaceProvider,
  type ShellCoordinator,
  type ShellSurfaceAdapter,
  type StatusBarRuntimeInfo,
} from '../shell/index.js';
import {
  BLUETOOTH_WIDGET_ID,
  computeRamPercent,
  createTimerPomodoroWidgetPlugin,
  FILE_TRAY_WIDGET_ID,
  formatByteCount,
  formatBytesPerSecond,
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

export interface PulseDiskUsage {
  readonly usedGb: number;
  readonly totalGb: number;
  readonly percent: number;
}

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
  readonly openPreferences?: () => void;
  readonly downloadsDirPath?: string | null;
  readonly readCpuTemperatureC?: () => number | null;
  readonly readDiskUsage?: () => PulseDiskUsage | null;
  readonly readFileSize?: (filePath: string) => number | null;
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

  const initialSettings = options.settings
    ? readSettingsSnapshot(options.settings)
    : (options.initialSettings ?? DEFAULT_SETTINGS_SNAPSHOT);

  const bus = new SimpleIslandStateBus(initialSettings);

  const translate: TranslatorFn = (msgid: string): string =>
    translateExtensionLabel(bus.getSnapshot().settings.language, msgid, options.translate);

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
  let widgetRenderSubScope: LifecycleScope | null = null;
  let fallbackTimerScope: LifecycleScope | null = null;
  let fallbackTimerHandle: TimerPomodoroWidgetHandle | null = null;
  let runtimeBridge: GnomeRuntimeBridge | null = options.runtimeBridge ?? null;
  let started = false;
  let disposed = false;
  let lyricsOpen = false;
  let lyricsExpanded = false;
  let latestBatteryState: BatteryState | null = null;

  appScope.track(
    ipc.onEvent('battery.state', (battery) => {
      latestBatteryState = battery;
      if (!disposed && coordinatorRef?.nook.isOpen()) {
        coordinatorRef.requestRender();
      }
    }),
  );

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
    ...(options.widgets?.bluetooth ? { bluetooth: options.widgets.bluetooth } : {}),
    timer: {
      ...options.widgets?.timer,
      onActivityChange: forwardTimerActivity,
    },
  });

  const disposeFallbackTimer = (): void => {
    if (fallbackTimerHandle) {
      fallbackTimerHandle.dispose();
      fallbackTimerHandle = null;
    }
    if (fallbackTimerScope && !fallbackTimerScope.isDisposed) {
      fallbackTimerScope.dispose();
    }
    fallbackTimerScope = null;
  };

  const getOrCreateActiveTimerHandle = (): TimerPomodoroWidgetHandle | null => {
    const mounted = mountedHandles.get(TIMER_WIDGET_ID);
    if (isTimerWidgetHandle(mounted)) {
      return mounted;
    }
    if (disposed) {
      return null;
    }
    if (!fallbackTimerHandle) {
      fallbackTimerScope = appScope.createChild();
      const plugin = createTimerPomodoroWidgetPlugin({
        ...options.widgets?.timer,
        onActivityChange: forwardTimerActivity,
      });
      fallbackTimerHandle = plugin.mount({
        scope: fallbackTimerScope,
        bus,
        ipc,
        translate,
      });
      fallbackTimerScope.track(
        fallbackTimerHandle.subscribe(() => {
          if (!disposed) {
            coordinatorRef?.requestRender();
          }
        }),
      );
    }
    return fallbackTimerHandle;
  };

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

  const refreshInitialSnapshots = (includePulseSnapshot: boolean): void => {
    if (disposed) {
      return;
    }
    safeFireAndForget(ipc.call('daemon.ping', {}));
    const media = mountedHandles.get(MEDIA_WIDGET_ID);
    const lyrics = mountedHandles.get(LYRICS_WIDGET_ID);
    const pulse = mountedHandles.get(SYSTEM_PULSE_WIDGET_ID);
    const mixer = mountedHandles.get(VOLUME_MIXER_WIDGET_ID);
    const tray = mountedHandles.get(FILE_TRAY_WIDGET_ID);
    const bluetooth = mountedHandles.get(BLUETOOTH_WIDGET_ID);

    if (isMediaWidgetHandle(media)) {
      safeFireAndForget(media.refreshPlayers());
    }
    if (isLyricsWidgetHandle(lyrics)) {
      safeFireAndForget(lyrics.refreshPlayers());
    }
    if (includePulseSnapshot && isSystemPulseWidgetHandle(pulse)) {
      safeFireAndForget(pulse.refreshSnapshot());
    }
    if (isVolumeMixerWidgetHandle(mixer)) {
      safeFireAndForget(mixer.refresh());
    }
    if (isFileTrayWidgetHandle(tray)) {
      safeFireAndForget(tray.refreshDownloads());
    }
    if (isBluetoothWidgetHandle(bluetooth)) {
      safeFireAndForget(bluetooth.refresh());
    }
  };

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

    if (disposed || mode === 'closed' || mode === 'timer') {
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
      return;
    }

    if (mode === 'bluetooth') {
      mediaHandle?.close();
      pulseHandle?.close();
      if (triggerRefresh && bluetoothHandle) {
        safeFireAndForget(bluetoothHandle.refresh());
      }
    }
  };

  const subscribeMountedWidgetsForRender = (): void => {
    if (widgetRenderSubScope && !widgetRenderSubScope.isDisposed) {
      widgetRenderSubScope.dispose();
    }
    widgetRenderSubScope = null;
    if (disposed) {
      return;
    }
    widgetRenderSubScope = appScope.createChild();
    const requestUpdate = (): void => {
      if (!disposed) {
        coordinatorRef?.requestRender();
      }
    };
    for (const handle of mountedHandles.values()) {
      if (
        isMediaWidgetHandle(handle) ||
        isLyricsWidgetHandle(handle) ||
        isSystemPulseWidgetHandle(handle) ||
        isVolumeMixerWidgetHandle(handle) ||
        isFileTrayWidgetHandle(handle) ||
        isBluetoothWidgetHandle(handle) ||
        isTimerWidgetHandle(handle)
      ) {
        widgetRenderSubScope.track(handle.subscribe(requestUpdate));
      }
    }
  };

  const handleWidgetsMounted = (handles: ReadonlyMap<string, WidgetHandle>): void => {
    mountedHandles = new Map(handles);
    if (mountedHandles.has(TIMER_WIDGET_ID)) {
      disposeFallbackTimer();
    } else if (!fallbackTimerHandle) {
      coordinatorRef?.activities.setTimerActivity(null);
    }
    subscribeMountedWidgetsForRender();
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
      if (disposed || !connected) {
        return;
      }
      if (coordinator.nook.isOpen()) {
        syncWidgetsForMode(coordinator.nook.getMode(), true);
      } else {
        refreshInitialSnapshots(false);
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
      const ram = vm.cards[1]?.valueLabel ?? '0.0 / 0.0 GB';
      return `${translate('CPU')} ${cpu} · ${translate('Memory')} ${ram}`;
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

  const widgetProvider: NookWidgetSurfaceProvider = {
    getMediaView() {
      const rawMedia = mountedHandles.get(MEDIA_WIDGET_ID);
      const rawLyrics = mountedHandles.get(LYRICS_WIDGET_ID);
      const mediaHandle = isMediaWidgetHandle(rawMedia) ? rawMedia : null;
      const lyricsHandle = isLyricsWidgetHandle(rawLyrics) ? rawLyrics : null;
      const sourceHandle = mediaHandle ?? lyricsHandle;
      if (!sourceHandle) {
        return null;
      }
      const vm = sourceHandle.getViewModel();
      const lyricsVm =
        vm.lyrics.lines.length > 0 || vm.lyrics.plainText || vm.lyrics.loading
          ? vm.lyrics
          : lyricsHandle
            ? lyricsHandle.getViewModel().lyrics
            : vm.lyrics;
      const effectiveIndex =
        lyricsVm.lines.length > 0 ? Math.max(0, lyricsVm.activeIndex) : -1;
      const prevLine =
        effectiveIndex > 0 ? (lyricsVm.lines[effectiveIndex - 1]?.text ?? null) : null;
      const activeLine =
        effectiveIndex >= 0 ? (lyricsVm.lines[effectiveIndex]?.text ?? null) : null;
      const nextLine =
        effectiveIndex >= 0 ? (lyricsVm.lines[effectiveIndex + 1]?.text ?? null) : null;
      return {
        title: vm.track.title,
        artist: vm.track.artist,
        ...(vm.track.artUrl ? { artUrl: vm.track.artUrl } : {}),
        playbackStatus: vm.track.playbackStatus,
        canControl: vm.track.canControl,
        hasTrack: vm.track.hasTrack,
        progressRatio: vm.seekBar.ratio,
        elapsedLabel: vm.seekBar.elapsedLabel,
        durationLabel: vm.seekBar.durationLabel,
        fftBands: vm.fftBars.map((bar) => bar.value),
        players: vm.players.map((p) => ({
          playerId: p.playerId,
          identity: p.identity,
          isSelected: p.isSelected,
          isPlaying: p.isPlaying,
        })),
        lyricsPrevLine: prevLine,
        lyricsActiveLine: activeLine,
        lyricsNextLine: nextLine,
        lyricsLoading: lyricsVm.loading,
        lyricsLoadingLabel: translate('Querying lrclib…'),
        lyricsLines: lyricsVm.lines.map((line) => ({
          timeMs: line.timeMs,
          text: line.text,
        })),
        lyricsActiveIndex: effectiveIndex,
        lyricsPlainText: lyricsVm.plainText,
        lyricsEmptyLabel: lyricsVm.emptyLabel,
        lyricsOpen,
        lyricsExpanded,
        onControl: (action) => {
          if (mediaHandle) {
            safeFireAndForget(mediaHandle.control(action));
          }
        },
        onSeekRatio: (ratio) => {
          if (mediaHandle) {
            safeFireAndForget(mediaHandle.seekByRatio(ratio));
          }
        },
        onSelectPlayer: (playerId) => {
          if (mediaHandle) {
            mediaHandle.selectPlayer(playerId);
          }
        },
        onOpenMixer: () => {
          coordinatorRef?.setNookMode('mixer');
        },
        onToggleLyrics: () => {
          lyricsOpen = !lyricsOpen;
          if (!lyricsOpen) {
            lyricsExpanded = false;
          } else if (
            mediaHandle &&
            !lyricsVm.loading &&
            vm.lyrics.lines.length === 0 &&
            !vm.lyrics.plainText
          ) {
            safeFireAndForget(mediaHandle.fetchLyricsForActiveTrack());
          }
          coordinatorRef?.requestRender();
        },
        onToggleLyricsExpanded: () => {
          lyricsExpanded = !lyricsExpanded;
          coordinatorRef?.requestRender();
        },
      };
    },

    getVolumeMixerView() {
      const raw = mountedHandles.get(VOLUME_MIXER_WIDGET_ID);
      if (!isVolumeMixerWidgetHandle(raw)) {
        return null;
      }
      const vm = raw.getViewModel();
      return {
        streams: vm.streams.map((s) => ({
          id: s.id,
          appName: s.appName,
          mediaName: s.mediaName,
          percent: s.percent,
          muted: s.muted,
          isBoosted: s.isBoosted,
        })),
        outputs: vm.outputs.map((o) => ({
          id: o.id,
          description: o.description,
          isDefault: o.isDefault,
          volumePercent: o.volumePercent,
          muted: o.muted,
        })),
        emptyStreamsLabel: vm.emptyStreamsLabel,
        outputSectionLabel: vm.outputSectionLabel,
        onToggleMute: (streamId) => {
          safeFireAndForget(raw.toggleStreamMuted(streamId));
        },
        onStepVolume: (streamId, deltaPercent) => {
          const existing = raw.getViewModel().streams.find((s) => s.id === streamId);
          const nextPercent = Math.max(0, Math.min(200, (existing?.percent ?? 100) + deltaPercent));
          safeFireAndForget(raw.setStreamVolumePercent(streamId, nextPercent));
        },
        onSetVolumePercent: (streamId, percent) => {
          safeFireAndForget(raw.setStreamVolumePercent(streamId, percent));
        },
        onSelectOutput: (outputId) => {
          safeFireAndForget(raw.setDefaultOutput(outputId));
        },
      };
    },

    getPulseView() {
      const raw = mountedHandles.get(SYSTEM_PULSE_WIDGET_ID);
      if (!isSystemPulseWidgetHandle(raw)) {
        return null;
      }
      const st = raw.getState();
      const vm = raw.getViewModel();
      const latest = st.latestSample;
      const ramCard = vm.cards.find((c) => c.id === 'ram');
      const netCard = vm.cards.find((c) => c.id === 'network');
      let temperatureC: number | null = null;
      try {
        temperatureC = options.readCpuTemperatureC?.() ?? null;
      } catch {
        temperatureC = null;
      }
      let diskUsage: PulseDiskUsage | null = null;
      try {
        diskUsage = options.readDiskUsage?.() ?? null;
      } catch {
        diskUsage = null;
      }
      const rawBt = mountedHandles.get(BLUETOOTH_WIDGET_ID);
      const battery =
        latestBatteryState ?? (isBluetoothWidgetHandle(rawBt) ? rawBt.getState().battery : null);

      const cpuPct = Math.round(latest?.cpuPercent ?? 0);
      const ramPct = Math.round(computeRamPercent(latest));
      const gpuPct = latest?.gpuPercent !== undefined ? Math.round(latest.gpuPercent) : null;
      const diskLabel = diskUsage
        ? `${Math.round(diskUsage.percent)}% (${diskUsage.usedGb.toFixed(0)}/${diskUsage.totalGb.toFixed(0)} GB)`
        : '—';
      const batteryCharging =
        battery?.state === 'charging' || battery?.state === 'pending-charge';
      const batteryLabel = battery
        ? `${Math.round(battery.percentage)}%${batteryCharging ? ` · ${translate('Charging')}` : ''}${latest?.powerWatts !== undefined && latest.powerWatts > 0 ? ` · ${latest.powerWatts.toFixed(1)} W` : ''}`
        : latest?.powerWatts !== undefined
          ? `${latest.powerWatts.toFixed(1)} W`
          : '—';

      const listRows = [
        {
          id: 'cpu' as const,
          label: translate('CPU'),
          valueLabel: `${cpuPct}%`,
        },
        {
          id: 'ram' as const,
          label: translate('Memory'),
          valueLabel: latest
            ? `${ramPct}% (${(latest.ramUsedMb / 1024).toFixed(1)} GB)`
            : '0%',
        },
        {
          id: 'gpu' as const,
          label: translate('GPU'),
          valueLabel: gpuPct !== null ? `${gpuPct}%` : '—',
        },
        {
          id: 'disk' as const,
          label: translate('Disk'),
          valueLabel: diskLabel,
        },
        {
          id: 'battery' as const,
          label: translate('Battery'),
          valueLabel: batteryLabel,
        },
        {
          id: 'net-rx' as const,
          label: translate('Download'),
          valueLabel: formatBytesPerSecond(latest?.netRxBps ?? 0),
        },
        {
          id: 'net-tx' as const,
          label: translate('Upload'),
          valueLabel: formatBytesPerSecond(latest?.netTxBps ?? 0),
        },
      ];

      return {
        viewMode: vm.viewMode,
        cpuPercent: latest?.cpuPercent ?? 0,
        ramPercent: computeRamPercent(latest),
        ramLabel: ramCard?.valueLabel ?? '0.0 / 0.0 GB',
        gpuPercent: latest?.gpuPercent ?? null,
        diskPercent: diskUsage?.percent ?? null,
        diskLabel,
        batteryPercent: battery?.percentage ?? null,
        batteryCharging,
        batteryLabel,
        networkLabel: netCard?.valueLabel ?? '↓ 0 B/s · ↑ 0 B/s',
        powerWatts: latest?.powerWatts ?? null,
        temperatureC,
        sampleCount: vm.sampleCount,
        cards: vm.cards.map((c) => ({
          id: c.id,
          label: c.label,
          valueLabel: c.valueLabel,
          series: c.series,
        })),
        rings: vm.rings.map((r) => ({
          id: r.id,
          label: r.label,
          fraction: r.fraction,
          valueLabel: r.valueLabel,
        })),
        listRows,
      };
    },

    getTimerView() {
      const timerHandle = getOrCreateActiveTimerHandle();
      if (!timerHandle) {
        return null;
      }
      const vm = timerHandle.getViewModel();
      return {
        mode: vm.mode,
        phase: vm.phase,
        phaseLabel: vm.phaseLabel,
        status: vm.status,
        doneLabel: translate('Timer Done'),
        formattedTime: vm.formattedTime,
        progressRatio: vm.progressRatio,
        quickMinutes: vm.ruler.selectedMinutes,
        rulerTicks: vm.ruler.ticks,
        canStart: vm.controls.canStart,
        canPause: vm.controls.canPause,
        canResume: vm.controls.canResume,
        canReset: vm.controls.canReset,
        canSkipPhase: vm.controls.canSkipPhase,
        onSetMode: (mode) => {
          timerHandle.setMode(mode);
        },
        onSetQuickMinutes: (minutes) => {
          timerHandle.setQuickMinutes(minutes);
        },
        onScrollMinutes: (deltaMinutes) => {
          timerHandle.scrollMinutes(deltaMinutes);
        },
        onStart: () => {
          timerHandle.start();
        },
        onPause: () => {
          timerHandle.pause();
        },
        onResume: () => {
          timerHandle.resume();
        },
        onReset: () => {
          timerHandle.reset();
        },
        onSkipPhase: () => {
          timerHandle.skipPhase();
        },
      };
    },

    getBluetoothView() {
      const raw = mountedHandles.get(BLUETOOTH_WIDGET_ID);
      if (!isBluetoothWidgetHandle(raw)) {
        return null;
      }
      const vm = raw.getViewModel();
      return {
        devices: vm.devices.map((d) => ({
          address: d.address,
          name: d.name,
          connected: d.connected,
          ...(d.batteryPercent !== undefined ? { batteryPercent: d.batteryPercent } : {}),
          icon: d.icon,
          busy: vm.busyAddress === d.address.toUpperCase(),
        })),
        emptyLabel: vm.emptyLabel,
        onConnect: (address) => {
          safeFireAndForget(raw.connectDevice(address));
        },
        onDisconnect: (address) => {
          safeFireAndForget(raw.disconnectDevice(address));
        },
      };
    },

    getFileTrayView() {
      const raw = mountedHandles.get(FILE_TRAY_WIDGET_ID);
      if (!isFileTrayWidgetHandle(raw)) {
        return null;
      }
      const vm = raw.getViewModel();
      const downloadsDir = options.downloadsDirPath ?? null;
      return {
        trayItems: vm.trayItems.map((item) => {
          const sizeBytes = options.readFileSize?.(item.path) ?? null;
          return {
            id: item.id,
            name: item.name,
            path: item.path,
            directoryPath: item.directoryPath,
            sizeBytes,
            ...(sizeBytes !== null ? { sizeLabel: formatByteCount(sizeBytes) } : {}),
          };
        }),
        downloads: vm.downloads.map((dl) => ({
          id: dl.id,
          fileName: dl.fileName,
          path: dl.path,
          status: dl.status,
          statusLabel: dl.statusLabel,
          progressRatio: dl.progressRatio,
          progressLabel: dl.progressLabel,
        })),
        isDragOver: vm.dropZone.isDragOver,
        dropHintLabel: vm.dropZone.hintLabel,
        emptyDownloadsLabel: vm.emptyDownloadsLabel,
        downloadsDirPath: downloadsDir,
        onDropFiles: (paths) => {
          raw.dropFiles(paths);
        },
        onDragOverChange: (active) => {
          raw.setDragOver(active);
        },
        onOpenPath: (targetPath) => {
          safeFireAndForget(raw.openPath(targetPath));
        },
        onOpenFolder: (filePath) => {
          safeFireAndForget(raw.openContainingFolder(filePath));
        },
        onRemoveTrayFile: (filePath) => {
          raw.removeFile(filePath);
        },
        onClearTray: () => {
          raw.clearTray();
        },
        onOpenDownloadsDir: () => {
          if (downloadsDir) {
            safeFireAndForget(raw.openPath(downloadsDir));
          } else if (vm.downloads[0]?.path) {
            safeFireAndForget(raw.openContainingFolder(vm.downloads[0].path));
          }
        },
      };
    },
  };

  const getStatusBarExtras = (): Partial<StatusBarRuntimeInfo> => {
    const rawBt = mountedHandles.get(BLUETOOTH_WIDGET_ID);
    const rawMixer = mountedHandles.get(VOLUME_MIXER_WIDGET_ID);
    const btState = isBluetoothWidgetHandle(rawBt) ? rawBt.getState() : null;
    const mixerState = isVolumeMixerWidgetHandle(rawMixer) ? rawMixer.getState() : null;
    const defaultOutput = mixerState?.outputs.find((o) => o.isDefault) ?? mixerState?.outputs[0];

    return {
      batteryPercent:
        latestBatteryState?.percentage ?? btState?.battery?.percentage ?? null,
      batteryCharging:
        (latestBatteryState ?? btState?.battery)?.state === 'charging' ||
        (latestBatteryState ?? btState?.battery)?.state === 'pending-charge',
      bluetoothConnectedCount: btState ? btState.devices.filter((d) => d.connected).length : 0,
      audioMuted: defaultOutput?.muted ?? false,
    };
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
        widgetProvider,
        getStatusBarExtras,
        ...(options.openPreferences ? { openPreferences: options.openPreferences } : {}),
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
          widgetProvider,
          getStatusBarExtras,
          ...(options.openPreferences ? { openPreferences: options.openPreferences } : {}),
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
      disposeFallbackTimer();
      if (widgetRenderSubScope && !widgetRenderSubScope.isDisposed) {
        widgetRenderSubScope.dispose();
      }
      widgetRenderSubScope = null;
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
