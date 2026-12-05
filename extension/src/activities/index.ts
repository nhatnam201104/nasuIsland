import type {
  BatteryState,
  DownloadItem,
  IpcEvent,
  MediaPlayerState,
} from '../../../protocol/ts/index.js';
import type { IslandStateBus } from '../contracts.js';
import type { Disposable, LifecycleScope } from '../core/lifecycle.js';
import {
  createLiveActivityQueue,
  type BluetoothActivityInput,
  type LiveActivityEntry,
  type LiveActivityKind,
  type LiveActivityQueue,
  type LiveActivityQueueOptions,
  type LiveActivityQueueSnapshot,
  type TimerActivityInput,
} from './queue.js';

export {
  BATTERY_CHARGE_TRANSIENT_MS,
  BLUETOOTH_EXPANDED_DURATION_MS,
  createLiveActivityQueue,
  LIVE_ACTIVITY_PRIORITIES,
  LOW_BATTERY_THRESHOLD_PERCENT,
  MEDIA_QUICK_PEEK_DURATION_MS,
  type ActivityWingContent,
  type BluetoothActivityInput,
  type BluetoothBatteryPod,
  type LiveActivityEntry,
  type LiveActivityKind,
  type LiveActivityPresentation,
  type LiveActivityQueue,
  type LiveActivityQueueOptions,
  type LiveActivityQueueSnapshot,
  type LiveActivityTone,
  type TimerActivityInput,
  type WingAccent,
} from './queue.js';

export interface LiveActivitiesControllerOptions extends LiveActivityQueueOptions {
  readonly scope?: LifecycleScope;
}

export interface LiveActivitiesSnapshot extends LiveActivityQueueSnapshot {
  readonly enabled: boolean;
}

export interface LiveActivitiesController extends Disposable {
  sync(): void;
  isEnabled(): boolean;
  getActiveActivity(): LiveActivityEntry | null;
  getSnapshot(): LiveActivitiesSnapshot;
  handleIpcEvent(event: IpcEvent): void;
  handleBatteryState(state: BatteryState): void;
  handleBluetoothEvent(device: BluetoothActivityInput): void;
  handleMediaState(media: MediaPlayerState): void;
  handleDownloadsUpdate(items: readonly DownloadItem[]): void;
  setTimerActivity(timer: TimerActivityInput | null): void;
  dismiss(kind: LiveActivityKind): void;
  onChange(listener: (snapshot: LiveActivitiesSnapshot) => void): Disposable;
}

export function createLiveActivitiesController(
  bus: IslandStateBus,
  options: LiveActivitiesControllerOptions = {},
): LiveActivitiesController {
  const queue: LiveActivityQueue = createLiveActivityQueue(options);
  const listeners = new Set<(snapshot: LiveActivitiesSnapshot) => void>();
  let enabled = bus.getSnapshot().settings.liveActivitiesEnabled;
  let disposed = false;

  const buildSnapshot = (): LiveActivitiesSnapshot => {
    if (!enabled) {
      return { enabled: false, active: null, secondary: null, queue: [] };
    }
    const base = queue.getSnapshot();
    return {
      enabled: true,
      active: base.active,
      secondary: base.secondary ?? null,
      queue: base.queue,
    };
  };

  const syncBusMode = (snapshot: LiveActivitiesSnapshot): void => {
    if (disposed) {
      return;
    }
    const currentMode = bus.getSnapshot().mode;
    if (snapshot.enabled && snapshot.active !== null) {
      if (currentMode === 'idle') {
        bus.setMode('activity');
      }
    } else if (currentMode === 'activity') {
      bus.setMode('idle');
    }
  };

  const emitSnapshot = (): void => {
    const snapshot = buildSnapshot();
    syncBusMode(snapshot);
    for (const listener of [...listeners]) {
      listener(snapshot);
    }
  };

  const queueSub = queue.onChange(() => {
    if (!disposed) {
      emitSnapshot();
    }
  });

  const settingsSub = bus.subscribe('settings.changed', (settings) => {
    if (disposed) {
      return;
    }
    const nextEnabled = settings.liveActivitiesEnabled;
    if (enabled === nextEnabled) {
      return;
    }
    enabled = nextEnabled;
    emitSnapshot();
  });

  const handleIpcEvent = (event: IpcEvent): void => {
    if (disposed) {
      return;
    }
    switch (event.event) {
      case 'battery.state':
        queue.onBatteryState(event.payload);
        break;
      case 'bluetooth.event':
        queue.onBluetoothEvent(event.payload);
        break;
      case 'media.state':
        queue.onMediaState(event.payload);
        break;
      case 'downloads.update':
        queue.onDownloadsUpdate(event.payload.items);
        break;
      case 'audio.changed':
      case 'fft.frame':
      case 'pulse.sample':
        break;
    }
  };

  const ipcSub = bus.subscribe('ipc.event', handleIpcEvent);

  return {
    sync(): void {
      if (disposed) {
        return;
      }
      enabled = bus.getSnapshot().settings.liveActivitiesEnabled;
      emitSnapshot();
    },

    isEnabled(): boolean {
      return enabled;
    },

    getActiveActivity(): LiveActivityEntry | null {
      return buildSnapshot().active;
    },

    getSnapshot(): LiveActivitiesSnapshot {
      return buildSnapshot();
    },

    handleIpcEvent,

    handleBatteryState(state: BatteryState): void {
      if (!disposed) {
        queue.onBatteryState(state);
      }
    },

    handleBluetoothEvent(device: BluetoothActivityInput): void {
      if (!disposed) {
        queue.onBluetoothEvent(device);
      }
    },

    handleMediaState(media: MediaPlayerState): void {
      if (!disposed) {
        queue.onMediaState(media);
      }
    },

    handleDownloadsUpdate(items: readonly DownloadItem[]): void {
      if (!disposed) {
        queue.onDownloadsUpdate(items);
      }
    },

    setTimerActivity(timer: TimerActivityInput | null): void {
      if (!disposed) {
        queue.setTimerActivity(timer);
      }
    },

    dismiss(kind: LiveActivityKind): void {
      if (!disposed) {
        queue.dismiss(kind);
      }
    },

    onChange(listener: (snapshot: LiveActivitiesSnapshot) => void): Disposable {
      if (disposed) {
        return { dispose: () => undefined };
      }
      listeners.add(listener);
      let active = true;
      return {
        dispose: () => {
          if (!active) {
            return;
          }
          active = false;
          listeners.delete(listener);
        },
      };
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      enabled = false;
      ipcSub.dispose();
      settingsSub.dispose();
      queueSub.dispose();
      queue.dispose();
      listeners.clear();
      if (bus.getSnapshot().mode === 'activity') {
        bus.setMode('idle');
      }
    },
  };
}
