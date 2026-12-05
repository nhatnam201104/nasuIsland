import type {
  BatteryState,
  BluetoothDevice,
  DownloadItem,
  MediaPlayerState,
} from '../../../protocol/ts/index.js';
import type { Disposable, LifecycleScope } from '../core/lifecycle.js';

export const LOW_BATTERY_THRESHOLD_PERCENT = 20;
export const BLUETOOTH_EXPANDED_DURATION_MS = 5_000;
export const MEDIA_QUICK_PEEK_DURATION_MS = 2_500;
export const BATTERY_CHARGE_TRANSIENT_MS = 4_000;

export const LIVE_ACTIVITY_PRIORITIES = {
  'battery-low': 100,
  'battery-charge': 85,
  bluetooth: 80,
  'media-peek': 70,
  timer: 60,
  downloads: 50,
} as const;

export type LiveActivityKind = keyof typeof LIVE_ACTIVITY_PRIORITIES;
export type LiveActivityPresentation = 'expanded' | 'compact';
export type WingAccent = 'neutral' | 'warning';
export type LiveActivityTone = 'neutral' | 'amber' | 'danger';

export interface BluetoothBatteryPod {
  readonly key: 'L' | 'R' | 'C';
  readonly percent: number;
}

export interface BluetoothActivityInput extends BluetoothDevice {
  readonly leftBatteryPercent?: number;
  readonly rightBatteryPercent?: number;
  readonly caseBatteryPercent?: number;
}

export interface ActivityWingContent {
  readonly icon: string;
  readonly label: string;
  readonly detail?: string;
  readonly artUrl?: string;
  readonly progress?: number;
  readonly batteryPods?: readonly BluetoothBatteryPod[];
  readonly accent: WingAccent;
  readonly tone?: LiveActivityTone;
}

export interface LiveActivityEntry {
  readonly id: string;
  readonly kind: LiveActivityKind;
  readonly priority: number;
  readonly presentation: LiveActivityPresentation;
  readonly sticky: boolean;
  readonly leftWing: ActivityWingContent;
  readonly rightWing: ActivityWingContent;
  readonly updatedAtMs: number;
}

export interface TimerActivityInput {
  readonly id: string;
  readonly label: string;
  readonly remainingSec: number;
  readonly totalSec?: number;
  readonly running: boolean;
}

export interface LiveActivityQueueOptions {
  readonly scope?: LifecycleScope;
  readonly now?: () => number;
  readonly bluetoothExpandedMs?: number;
  readonly mediaQuickPeekMs?: number;
  readonly batteryChargeMs?: number;
}

export interface LiveActivityQueueSnapshot {
  readonly active: LiveActivityEntry | null;
  readonly secondary?: LiveActivityEntry | null;
  readonly queue: readonly LiveActivityEntry[];
}

export interface LiveActivityQueue extends Disposable {
  onBatteryState(state: BatteryState): LiveActivityQueueSnapshot;
  onBluetoothEvent(device: BluetoothActivityInput): LiveActivityQueueSnapshot;
  onMediaState(media: MediaPlayerState): LiveActivityQueueSnapshot;
  onDownloadsUpdate(items: readonly DownloadItem[]): LiveActivityQueueSnapshot;
  setTimerActivity(timer: TimerActivityInput | null): LiveActivityQueueSnapshot;
  dismiss(kind: LiveActivityKind): LiveActivityQueueSnapshot;
  clearTransient(): LiveActivityQueueSnapshot;
  getActive(): LiveActivityEntry | null;
  getQueue(): readonly LiveActivityEntry[];
  getSnapshot(): LiveActivityQueueSnapshot;
  onChange(listener: (snapshot: LiveActivityQueueSnapshot) => void): Disposable;
}

function formatTimerClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function createLiveActivityQueue(options: LiveActivityQueueOptions = {}): LiveActivityQueue {
  const ownScope = options.scope ? options.scope.createChild() : null;
  const now = options.now ?? (() => Date.now());
  const bluetoothExpandedMs = options.bluetoothExpandedMs ?? BLUETOOTH_EXPANDED_DURATION_MS;
  const mediaQuickPeekMs = options.mediaQuickPeekMs ?? MEDIA_QUICK_PEEK_DURATION_MS;
  const batteryChargeMs = options.batteryChargeMs ?? BATTERY_CHARGE_TRANSIENT_MS;

  const entries = new Map<LiveActivityKind, LiveActivityEntry>();
  const timers = new Map<LiveActivityKind, number>();
  const listeners = new Set<(snapshot: LiveActivityQueueSnapshot) => void>();

  let lastTrackSignature: string | null = null;
  let lastBatteryState: BatteryState['state'] | null = null;
  let disposed = false;

  const cancelKindTimer = (kind: LiveActivityKind): void => {
    const handle = timers.get(kind);
    if (handle === undefined) {
      return;
    }
    timers.delete(kind);
    if (ownScope && !ownScope.isDisposed) {
      ownScope.removeTimeout(handle);
    }
  };

  const scheduleKindTimer = (kind: LiveActivityKind, delayMs: number, fn: () => void): void => {
    cancelKindTimer(kind);
    if (disposed || !ownScope || ownScope.isDisposed || delayMs <= 0) {
      return;
    }
    try {
      const handle = ownScope.addTimeout(delayMs, () => {
        timers.delete(kind);
        if (!disposed) {
          fn();
        }
      });
      timers.set(kind, handle);
    } catch {
      // Running without a TimerDriver in headless unit tests is allowed.
    }
  };

  const getSortedQueue = (): readonly LiveActivityEntry[] => {
    return [...entries.values()].sort((a, b) => {
      if (b.priority !== a.priority) {
        return b.priority - a.priority;
      }
      return b.updatedAtMs - a.updatedAtMs;
    });
  };

  const buildSnapshot = (): LiveActivityQueueSnapshot => {
    const queue = getSortedQueue();
    return {
      active: queue[0] ?? null,
      secondary: queue[1] ?? null,
      queue,
    };
  };

  const emitSnapshot = (): LiveActivityQueueSnapshot => {
    const snapshot = buildSnapshot();
    for (const listener of [...listeners]) {
      listener(snapshot);
    }
    return snapshot;
  };

  const queue: LiveActivityQueue = {
    onBatteryState(state: BatteryState): LiveActivityQueueSnapshot {
      if (disposed) {
        return buildSnapshot();
      }
      const percent = clampPercent(state.percentage);
      const isPlugged = state.state === 'charging' || state.state === 'full';
      const isLowSticky =
        !isPlugged &&
        (state.lowSticky || (state.state === 'discharging' && percent <= LOW_BATTERY_THRESHOLD_PERCENT));

      if (isLowSticky) {
        cancelKindTimer('battery-charge');
        entries.delete('battery-charge');
        entries.set('battery-low', {
          id: 'battery-low',
          kind: 'battery-low',
          priority: LIVE_ACTIVITY_PRIORITIES['battery-low'],
          presentation: 'compact',
          sticky: true,
          leftWing: {
            icon: 'battery-caution-symbolic',
            label: 'Low Battery',
            accent: 'warning',
            tone: 'danger',
          },
          rightWing: {
            icon: 'battery-level-10-symbolic',
            label: `${percent}%`,
            progress: percent / 100,
            accent: 'warning',
            tone: 'danger',
          },
          updatedAtMs: now(),
        });
      } else {
        entries.delete('battery-low');
        if (isPlugged && lastBatteryState !== state.state) {
          const isFull = state.state === 'full';
          entries.set('battery-charge', {
            id: isFull ? 'battery-full' : 'battery-charging',
            kind: 'battery-charge',
            priority: LIVE_ACTIVITY_PRIORITIES['battery-charge'],
            presentation: 'compact',
            sticky: false,
            leftWing: {
              icon: isFull ? 'battery-level-100-charged-symbolic' : 'battery-good-charging-symbolic',
              label: isFull ? 'Battery Full' : 'Charging',
              accent: 'neutral',
            },
            rightWing: {
              icon: 'power-profile-balanced-symbolic',
              label: `${percent}%`,
              progress: percent / 100,
              accent: 'neutral',
            },
            updatedAtMs: now(),
          });
          scheduleKindTimer('battery-charge', batteryChargeMs, () => {
            entries.delete('battery-charge');
            emitSnapshot();
          });
        } else if (!isPlugged) {
          cancelKindTimer('battery-charge');
          entries.delete('battery-charge');
        }
      }

      lastBatteryState = state.state;
      return emitSnapshot();
    },

    onBluetoothEvent(device: BluetoothActivityInput): LiveActivityQueueSnapshot {
      if (disposed) {
        return buildSnapshot();
      }
      if (!device.connected) {
        cancelKindTimer('bluetooth');
        entries.delete('bluetooth');
        return emitSnapshot();
      }

      const batteryPods: BluetoothBatteryPod[] = [];
      if (typeof device.leftBatteryPercent === 'number' && Number.isFinite(device.leftBatteryPercent)) {
        batteryPods.push({ key: 'L', percent: clampPercent(device.leftBatteryPercent) });
      }
      if (typeof device.rightBatteryPercent === 'number' && Number.isFinite(device.rightBatteryPercent)) {
        batteryPods.push({ key: 'R', percent: clampPercent(device.rightBatteryPercent) });
      }
      if (typeof device.caseBatteryPercent === 'number' && Number.isFinite(device.caseBatteryPercent)) {
        batteryPods.push({ key: 'C', percent: clampPercent(device.caseBatteryPercent) });
      }

      const fallbackPodPercent =
        batteryPods.length > 0
          ? Math.round(batteryPods.reduce((acc, pod) => acc + pod.percent, 0) / batteryPods.length)
          : undefined;
      const effectivePercent =
        device.batteryPercent !== undefined ? clampPercent(device.batteryPercent) : fallbackPodPercent;
      const batteryLabel = effectivePercent !== undefined ? `${effectivePercent}%` : 'Connected';
      const entry: LiveActivityEntry = {
        id: `bluetooth:${device.address}`,
        kind: 'bluetooth',
        priority: LIVE_ACTIVITY_PRIORITIES.bluetooth,
        presentation: 'expanded',
        sticky: false,
        leftWing: {
          icon: device.icon || 'bluetooth-active-symbolic',
          label: device.name,
          detail: 'Connected',
          accent: 'neutral',
          tone: 'neutral',
        },
        rightWing: {
          icon: 'battery-good-symbolic',
          label: batteryLabel,
          ...(effectivePercent !== undefined ? { progress: effectivePercent / 100 } : {}),
          ...(batteryPods.length > 0 ? { batteryPods } : {}),
          accent: 'neutral',
          tone: 'neutral',
        },
        updatedAtMs: now(),
      };
      entries.set('bluetooth', entry);

      scheduleKindTimer('bluetooth', bluetoothExpandedMs, () => {
        const current = entries.get('bluetooth');
        if (!current || current.id !== entry.id) {
          return;
        }
        entries.set('bluetooth', {
          ...current,
          presentation: 'compact',
          updatedAtMs: now(),
        });
        emitSnapshot();
      });

      return emitSnapshot();
    },

    onMediaState(media: MediaPlayerState): LiveActivityQueueSnapshot {
      if (disposed) {
        return buildSnapshot();
      }
      if (media.playbackStatus === 'stopped' || media.title.trim().length === 0) {
        lastTrackSignature = null;
        cancelKindTimer('media-peek');
        entries.delete('media-peek');
        return emitSnapshot();
      }

      const signature = `${media.playerId}::${media.title}::${media.artist}::${media.album}`;
      const trackChanged = signature !== lastTrackSignature;
      lastTrackSignature = signature;

      if (!trackChanged || media.playbackStatus !== 'playing') {
        return buildSnapshot();
      }

      entries.set('media-peek', {
        id: `media-peek:${media.playerId}`,
        kind: 'media-peek',
        priority: LIVE_ACTIVITY_PRIORITIES['media-peek'],
        presentation: 'expanded',
        sticky: false,
        leftWing: {
          icon: 'audio-x-generic-symbolic',
          label: media.title,
          detail: media.artist,
          ...(media.artUrl ? { artUrl: media.artUrl } : {}),
          accent: 'neutral',
          tone: 'neutral',
        },
        rightWing: {
          icon: 'media-playback-start-symbolic',
          label: media.artist || media.identity,
          ...(media.durationMs > 0
            ? { progress: Math.max(0, Math.min(1, media.positionMs / media.durationMs)) }
            : {}),
          accent: 'neutral',
          tone: 'neutral',
        },
        updatedAtMs: now(),
      });

      scheduleKindTimer('media-peek', mediaQuickPeekMs, () => {
        entries.delete('media-peek');
        emitSnapshot();
      });

      return emitSnapshot();
    },

    onDownloadsUpdate(items: readonly DownloadItem[]): LiveActivityQueueSnapshot {
      if (disposed) {
        return buildSnapshot();
      }
      const activeDownloads = items.filter((item) => item.status === 'active');
      if (activeDownloads.length === 0) {
        entries.delete('downloads');
        return emitSnapshot();
      }

      let receivedSum = 0;
      let totalSum = 0;
      let hasTotals = true;
      for (const item of activeDownloads) {
        receivedSum += Math.max(0, item.bytesReceived);
        if (item.bytesTotal !== undefined && item.bytesTotal > 0) {
          totalSum += item.bytesTotal;
        } else {
          hasTotals = false;
        }
      }

      const progress = hasTotals && totalSum > 0 ? Math.max(0, Math.min(1, receivedSum / totalSum)) : undefined;
      const firstFile = activeDownloads[0]?.fileName ?? 'Downloads';
      const label =
        activeDownloads.length === 1 ? firstFile : `${activeDownloads.length} downloads`;

      entries.set('downloads', {
        id: 'downloads-active',
        kind: 'downloads',
        priority: LIVE_ACTIVITY_PRIORITIES.downloads,
        presentation: 'compact',
        sticky: false,
        leftWing: {
          icon: 'folder-download-symbolic',
          label,
          accent: 'neutral',
        },
        rightWing: {
          icon: 'emblem-synchronizing-symbolic',
          label: progress !== undefined ? `${Math.round(progress * 100)}%` : `${activeDownloads.length}`,
          ...(progress !== undefined ? { progress } : {}),
          accent: 'neutral',
        },
        updatedAtMs: now(),
      });

      return emitSnapshot();
    },

    setTimerActivity(timer: TimerActivityInput | null): LiveActivityQueueSnapshot {
      if (disposed) {
        return buildSnapshot();
      }
      if (!timer || !timer.running || timer.remainingSec <= 0) {
        entries.delete('timer');
        return emitSnapshot();
      }
      const progress =
        timer.totalSec !== undefined && timer.totalSec > 0
          ? Math.max(0, Math.min(1, 1 - timer.remainingSec / timer.totalSec))
          : undefined;

      entries.set('timer', {
        id: `timer:${timer.id}`,
        kind: 'timer',
        priority: LIVE_ACTIVITY_PRIORITIES.timer,
        presentation: 'compact',
        sticky: false,
        leftWing: {
          icon: 'alarm-symbolic',
          label: timer.label,
          accent: 'neutral',
          tone: 'amber',
        },
        rightWing: {
          icon: 'document-open-recent-symbolic',
          label: formatTimerClock(timer.remainingSec),
          ...(progress !== undefined ? { progress } : {}),
          accent: 'neutral',
          tone: 'amber',
        },
        updatedAtMs: now(),
      });

      return emitSnapshot();
    },

    dismiss(kind: LiveActivityKind): LiveActivityQueueSnapshot {
      if (disposed) {
        return buildSnapshot();
      }
      const existing = entries.get(kind);
      if (!existing || existing.sticky) {
        return buildSnapshot();
      }
      cancelKindTimer(kind);
      entries.delete(kind);
      return emitSnapshot();
    },

    clearTransient(): LiveActivityQueueSnapshot {
      if (disposed) {
        return buildSnapshot();
      }
      for (const [kind, entry] of [...entries.entries()]) {
        if (!entry.sticky) {
          cancelKindTimer(kind);
          entries.delete(kind);
        }
      }
      return emitSnapshot();
    },

    getActive(): LiveActivityEntry | null {
      return buildSnapshot().active;
    },

    getQueue(): readonly LiveActivityEntry[] {
      return buildSnapshot().queue;
    },

    getSnapshot(): LiveActivityQueueSnapshot {
      return buildSnapshot();
    },

    onChange(listener: (snapshot: LiveActivityQueueSnapshot) => void): Disposable {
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
      for (const kind of [...timers.keys()]) {
        cancelKindTimer(kind);
      }
      entries.clear();
      listeners.clear();
      lastTrackSignature = null;
      lastBatteryState = null;
      if (ownScope && !ownScope.isDisposed) {
        ownScope.dispose();
      }
    },
  };

  if (ownScope) {
    ownScope.onDispose(() => {
      queue.dispose();
    });
  }

  return queue;
}
