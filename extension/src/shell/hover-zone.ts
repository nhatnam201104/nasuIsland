import type { ExtensionSettingsSnapshot } from '../contracts.js';
import type { Disposable, LifecycleScope } from '../core/lifecycle.js';
import {
  findMonitorAtPoint,
  resolveMonitorTopBarOffsetY,
  SEAMLESS_TOP_BAR_HEIGHT_PX,
  type MonitorGeometry,
} from './monitors.js';

export type HoverZone = 'outside' | 'side' | 'center';

export interface PointerClassification {
  readonly zone: HoverZone;
  readonly monitor: MonitorGeometry | null;
  readonly distanceFromCenterPx: number | null;
}

export interface HoverZoneSnapshot {
  readonly zone: HoverZone;
  readonly activeMonitor: string | null;
  readonly seamlessBarRevealed: boolean;
  readonly centerDwellPending: boolean;
  readonly peeking?: boolean;
  readonly nookExpandedByHover: boolean;
}

export interface HoverZoneControllerOptions {
  readonly scope: LifecycleScope;
  readonly getSettings: () => ExtensionSettingsSnapshot;
  readonly getMonitors: () => readonly MonitorGeometry[];
  readonly getTopPanelHeight?: () => number | undefined;
  readonly onExpandNook?: (monitorConnector: string) => void;
  readonly onCollapseNook?: () => void;
  readonly onChange?: (snapshot: HoverZoneSnapshot) => void;
}

export const DEFAULT_HOVER_CLOSE_COOLDOWN_MS = 350 as const;
export const DEFAULT_HOVER_LEAVE_GRACE_MS = 450 as const;

export interface HoverZoneController extends Disposable {
  handlePointerMove(pointerX: number, pointerY: number): HoverZoneSnapshot;
  handlePointerLeave(): HoverZoneSnapshot;
  scheduleLeaveCollapse(graceMs?: number): void;
  cancelLeaveCollapse(): void;
  pinNookOpen(): void;
  suppressHoverFor(cooldownMs?: number): void;
  syncNookOpenState(isOpen: boolean): void;
  cancelPendingDwell(): void;
  getSnapshot(): HoverZoneSnapshot;
  onChange(listener: (snapshot: HoverZoneSnapshot) => void): Disposable;
}

export function classifyPointerZone(
  pointerX: number,
  pointerY: number,
  monitors: readonly MonitorGeometry[],
  settings: ExtensionSettingsSnapshot,
  triggerBandHeightPx: number = SEAMLESS_TOP_BAR_HEIGHT_PX,
  topPanelHeightPx?: number,
): PointerClassification {
  const monitor = findMonitorAtPoint(monitors, pointerX, pointerY);
  if (!monitor) {
    return { zone: 'outside', monitor: null, distanceFromCenterPx: null };
  }

  const barOffsetY = resolveMonitorTopBarOffsetY(monitor, settings.topBarMode, topPanelHeightPx);
  const relativeY = pointerY - (monitor.y + barOffsetY);
  if (relativeY < 0 || relativeY > triggerBandHeightPx) {
    return { zone: 'outside', monitor, distanceFromCenterPx: null };
  }

  const centerX = monitor.x + Math.round(monitor.width / 2);
  const halfWidthPx = Math.max(60, Math.min(320, Math.round(settings.hoverCenterHalfWidthPx)));
  const distanceFromCenterPx = Math.abs(pointerX - centerX);

  if (distanceFromCenterPx <= halfWidthPx) {
    return { zone: 'center', monitor, distanceFromCenterPx };
  }

  return { zone: 'side', monitor, distanceFromCenterPx };
}

export function createHoverZoneController(
  options: HoverZoneControllerOptions,
): HoverZoneController {
  const ownScope = options.scope.createChild();
  const listeners = new Set<(snapshot: HoverZoneSnapshot) => void>();

  let zone: HoverZone = 'outside';
  let activeMonitor: string | null = null;
  let seamlessBarRevealed = false;
  let nookIsOpen = false;
  let nookExpandedByHover = false;
  let dwellTimerHandle: number | null = null;
  let leaveCollapseTimerHandle: number | null = null;
  let cooldownTimerHandle: number | null = null;
  let hoverSuppressed = false;
  let requireCenterExitBeforeHover = false;
  let pendingMonitor: string | null = null;
  let disposed = false;

  const buildSnapshot = (): HoverZoneSnapshot => ({
    zone,
    activeMonitor,
    seamlessBarRevealed,
    centerDwellPending: dwellTimerHandle !== null,
    peeking: dwellTimerHandle !== null && !nookIsOpen && !hoverSuppressed,
    nookExpandedByHover,
  });

  const emitSnapshot = (): HoverZoneSnapshot => {
    const snapshot = buildSnapshot();
    options.onChange?.(snapshot);
    for (const listener of [...listeners]) {
      listener(snapshot);
    }
    return snapshot;
  };

  const cancelPendingDwell = (): void => {
    if (dwellTimerHandle !== null && !ownScope.isDisposed) {
      ownScope.removeTimeout(dwellTimerHandle);
    }
    dwellTimerHandle = null;
    pendingMonitor = null;
  };

  const cancelLeaveCollapseInternal = (): void => {
    if (leaveCollapseTimerHandle !== null && !ownScope.isDisposed) {
      ownScope.removeTimeout(leaveCollapseTimerHandle);
    }
    leaveCollapseTimerHandle = null;
  };

  const cancelCooldownInternal = (): void => {
    if (cooldownTimerHandle !== null && !ownScope.isDisposed) {
      ownScope.removeTimeout(cooldownTimerHandle);
    }
    cooldownTimerHandle = null;
    hoverSuppressed = false;
  };

  const scheduleCenterDwell = (monitorConnector: string, delayMs: number): void => {
    if (
      disposed ||
      nookIsOpen ||
      nookExpandedByHover ||
      hoverSuppressed ||
      requireCenterExitBeforeHover
    ) {
      return;
    }
    if (dwellTimerHandle !== null && pendingMonitor === monitorConnector) {
      return;
    }
    cancelPendingDwell();

    const safeDelay = Math.max(0, Math.round(delayMs));
    if (safeDelay === 0) {
      nookExpandedByHover = true;
      options.onExpandNook?.(monitorConnector);
      return;
    }

    pendingMonitor = monitorConnector;
    try {
      dwellTimerHandle = ownScope.addTimeout(safeDelay, () => {
        dwellTimerHandle = null;
        const targetMonitor = pendingMonitor;
        pendingMonitor = null;
        if (disposed || zone !== 'center' || !targetMonitor) {
          return;
        }
        nookExpandedByHover = true;
        options.onExpandNook?.(targetMonitor);
        emitSnapshot();
      });
    } catch {
      dwellTimerHandle = null;
      pendingMonitor = null;
    }
  };

  const controller: HoverZoneController = {
    handlePointerMove(pointerX: number, pointerY: number): HoverZoneSnapshot {
      if (disposed) {
        return buildSnapshot();
      }
      const settings = options.getSettings();
      const monitors = options.getMonitors();
      const topPanelHeight = options.getTopPanelHeight?.();
      const classification = classifyPointerZone(
        pointerX,
        pointerY,
        monitors,
        settings,
        SEAMLESS_TOP_BAR_HEIGHT_PX,
        topPanelHeight,
      );

      zone = classification.zone;
      activeMonitor = classification.monitor?.connector ?? null;

      if (classification.zone === 'side') {
        requireCenterExitBeforeHover = false;
        cancelPendingDwell();
        cancelLeaveCollapseInternal();
        seamlessBarRevealed = true;
        return emitSnapshot();
      }

      if (classification.zone === 'center' && classification.monitor) {
        cancelLeaveCollapseInternal();
        seamlessBarRevealed = true;
        scheduleCenterDwell(classification.monitor.connector, settings.hoverDelayMs);
        return emitSnapshot();
      }

      // Pointer left top edge band.
      requireCenterExitBeforeHover = false;
      cancelPendingDwell();
      seamlessBarRevealed = false;
      return emitSnapshot();
    },

    handlePointerLeave(): HoverZoneSnapshot {
      if (disposed) {
        return buildSnapshot();
      }
      requireCenterExitBeforeHover = false;
      cancelPendingDwell();
      cancelLeaveCollapseInternal();
      zone = 'outside';
      activeMonitor = null;
      seamlessBarRevealed = false;
      if (nookExpandedByHover) {
        nookExpandedByHover = false;
        options.onCollapseNook?.();
      }
      return emitSnapshot();
    },

    scheduleLeaveCollapse(graceMs: number = DEFAULT_HOVER_LEAVE_GRACE_MS): void {
      if (disposed || !nookExpandedByHover || leaveCollapseTimerHandle !== null) {
        return;
      }
      const safeDelay = Math.max(0, Math.round(graceMs));
      if (safeDelay === 0) {
        controller.handlePointerLeave();
        return;
      }
      try {
        leaveCollapseTimerHandle = ownScope.addTimeout(safeDelay, () => {
          leaveCollapseTimerHandle = null;
          if (!disposed && nookExpandedByHover) {
            controller.handlePointerLeave();
          }
        });
      } catch {
        // Fallback without TimerDriver: collapse immediately.
        leaveCollapseTimerHandle = null;
        controller.handlePointerLeave();
      }
    },

    cancelLeaveCollapse(): void {
      cancelLeaveCollapseInternal();
    },

    pinNookOpen(): void {
      if (disposed) {
        return;
      }
      cancelPendingDwell();
      cancelLeaveCollapseInternal();
      if (nookExpandedByHover) {
        nookExpandedByHover = false;
        emitSnapshot();
      }
    },

    suppressHoverFor(cooldownMs: number = DEFAULT_HOVER_CLOSE_COOLDOWN_MS): void {
      if (disposed) {
        return;
      }
      cancelPendingDwell();
      cancelLeaveCollapseInternal();
      cancelCooldownInternal();
      if (zone === 'center') {
        requireCenterExitBeforeHover = true;
      }
      const safeCooldown = Math.max(0, Math.round(cooldownMs));
      if (safeCooldown === 0) {
        return;
      }
      try {
        hoverSuppressed = true;
        cooldownTimerHandle = ownScope.addTimeout(safeCooldown, () => {
          cooldownTimerHandle = null;
          hoverSuppressed = false;
        });
      } catch {
        cooldownTimerHandle = null;
        hoverSuppressed = false;
      }
    },

    syncNookOpenState(isOpen: boolean): void {
      if (disposed) {
        return;
      }
      nookIsOpen = isOpen;
      if (isOpen) {
        cancelPendingDwell();
      }
      if (!isOpen) {
        cancelLeaveCollapseInternal();
      }
      if (!isOpen && nookExpandedByHover) {
        nookExpandedByHover = false;
        emitSnapshot();
      }
    },

    cancelPendingDwell(): void {
      const hadPending = dwellTimerHandle !== null;
      cancelPendingDwell();
      if (hadPending && !disposed) {
        emitSnapshot();
      }
    },

    getSnapshot(): HoverZoneSnapshot {
      return buildSnapshot();
    },

    onChange(listener: (snapshot: HoverZoneSnapshot) => void): Disposable {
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
      cancelPendingDwell();
      cancelLeaveCollapseInternal();
      cancelCooldownInternal();
      requireCenterExitBeforeHover = false;
      zone = 'outside';
      activeMonitor = null;
      seamlessBarRevealed = false;
      nookExpandedByHover = false;
      listeners.clear();
      if (!ownScope.isDisposed) {
        ownScope.dispose();
      }
    },
  };

  ownScope.onDispose(() => {
    controller.dispose();
  });

  return controller;
}
