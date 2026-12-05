import type { IslandStateBus } from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';

export const NOOK_MODES = ['closed', 'nook', 'music', 'mixer', 'tray', 'timer', 'bluetooth'] as const;
export type NookMode = (typeof NOOK_MODES)[number];
export type OpenNookMode = Exclude<NookMode, 'closed'>;

export type ModeTransitionReason =
  | 'hover'
  | 'scroll'
  | 'shortcut'
  | 'tab-click'
  | 'pill-click'
  | 'close-button'
  | 'escape'
  | 'outside-click'
  | 'focus-change'
  | 'fullscreen'
  | 'bus-sync'
  | 'programmatic'
  | 'dispose';

export interface ModeTransitionEvent {
  readonly previous: NookMode;
  readonly current: NookMode;
  readonly reason: ModeTransitionReason;
}

export interface ModeRouterSnapshot {
  readonly mode: NookMode;
  readonly isOpen: boolean;
  readonly lastOpenMode: OpenNookMode;
}

export interface ModeRouter extends Disposable {
  getMode(): NookMode;
  isOpen(): boolean;
  getSnapshot(): ModeRouterSnapshot;
  setMode(mode: NookMode, reason?: ModeTransitionReason): NookMode;
  toggle(target?: OpenNookMode, reason?: ModeTransitionReason): NookMode;
  close(reason?: ModeTransitionReason): boolean;
  handleKeyPress(keyName: string): boolean;
  handleOutsideClick(): boolean;
  handleShortcut(): NookMode;
  onChange(listener: (event: ModeTransitionEvent) => void): Disposable;
}

export function createModeRouter(bus: IslandStateBus): ModeRouter {
  let mode: NookMode = bus.getSnapshot().mode === 'nook' ? 'nook' : 'closed';
  let lastOpenMode: OpenNookMode = 'nook';
  let disposed = false;
  let syncingBus = false;
  const listeners = new Set<(event: ModeTransitionEvent) => void>();

  const emitChange = (previous: NookMode, current: NookMode, reason: ModeTransitionReason): void => {
    const event: ModeTransitionEvent = { previous, current, reason };
    for (const listener of [...listeners]) {
      listener(event);
    }
  };

  const applyMode = (next: NookMode, reason: ModeTransitionReason, syncToBus: boolean): NookMode => {
    if (disposed && reason !== 'dispose') {
      return mode;
    }
    if (mode === next) {
      return mode;
    }
    const previous = mode;
    mode = next;
    if (next !== 'closed') {
      lastOpenMode = next;
    }

    if (syncToBus) {
      syncingBus = true;
      try {
        if (next === 'closed') {
          if (bus.getSnapshot().mode === 'nook') {
            bus.setMode('idle');
          }
        } else if (bus.getSnapshot().mode !== 'nook') {
          bus.setMode('nook');
        }
      } finally {
        syncingBus = false;
      }
    }

    emitChange(previous, next, reason);
    return mode;
  };

  const busSub = bus.subscribe('mode.changed', ({ current }) => {
    if (disposed || syncingBus) {
      return;
    }
    if (current === 'nook' && mode === 'closed') {
      applyMode(lastOpenMode, 'bus-sync', false);
    } else if (current !== 'nook' && mode !== 'closed') {
      applyMode('closed', 'bus-sync', false);
    }
  });

  return {
    getMode(): NookMode {
      return mode;
    },

    isOpen(): boolean {
      return mode !== 'closed';
    },

    getSnapshot(): ModeRouterSnapshot {
      return {
        mode,
        isOpen: mode !== 'closed',
        lastOpenMode,
      };
    },

    setMode(next: NookMode, reason: ModeTransitionReason = 'programmatic'): NookMode {
      return applyMode(next, reason, true);
    },

    toggle(target?: OpenNookMode, reason: ModeTransitionReason = 'programmatic'): NookMode {
      if (target) {
        return mode === target ? applyMode('closed', reason, true) : applyMode(target, reason, true);
      }
      return mode === 'closed'
        ? applyMode(lastOpenMode, reason, true)
        : applyMode('closed', reason, true);
    },

    close(reason: ModeTransitionReason = 'programmatic'): boolean {
      if (mode === 'closed') {
        return false;
      }
      applyMode('closed', reason, true);
      return true;
    },

    handleKeyPress(keyName: string): boolean {
      if (disposed) {
        return false;
      }
      if (keyName === 'Escape' && mode !== 'closed') {
        applyMode('closed', 'escape', true);
        return true;
      }
      return false;
    },

    handleOutsideClick(): boolean {
      if (disposed || mode === 'closed') {
        return false;
      }
      applyMode('closed', 'outside-click', true);
      return true;
    },

    handleShortcut(): NookMode {
      return mode === 'closed'
        ? applyMode('nook', 'shortcut', true)
        : applyMode('closed', 'shortcut', true);
    },

    onChange(listener: (event: ModeTransitionEvent) => void): Disposable {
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
      busSub.dispose();
      applyMode('closed', 'dispose', true);
      listeners.clear();
    },
  };
}
