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

export interface HoverZoneController extends Disposable {
  handlePointerMove(pointerX: number, pointerY: number): HoverZoneSnapshot;
  handlePointerLeave(): HoverZoneSnapshot;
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
  let nookExpandedByHover = false;
  let dwellTimerHandle: number | null = null;
  let pendingMonitor: string | null = null;
  let disposed = false;

  const buildSnapshot = (): HoverZoneSnapshot => ({
    zone,
    activeMonitor,
    seamlessBarRevealed,
    centerDwellPending: dwellTimerHandle !== null,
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

  const scheduleCenterDwell = (monitorConnector: string, delayMs: number): void => {
    if (disposed || nookExpandedByHover) {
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
        cancelPendingDwell();
        seamlessBarRevealed = true;
        return emitSnapshot();
      }

      if (classification.zone === 'center' && classification.monitor) {
        seamlessBarRevealed = true;
        scheduleCenterDwell(classification.monitor.connector, settings.hoverDelayMs);
        return emitSnapshot();
      }

      // Pointer left top edge band.
      cancelPendingDwell();
      seamlessBarRevealed = false;
      return emitSnapshot();
    },

    handlePointerLeave(): HoverZoneSnapshot {
      if (disposed) {
        return buildSnapshot();
      }
      cancelPendingDwell();
      zone = 'outside';
      activeMonitor = null;
      seamlessBarRevealed = false;
      if (nookExpandedByHover) {
        nookExpandedByHover = false;
        options.onCollapseNook?.();
      }
      return emitSnapshot();
    },

    syncNookOpenState(isOpen: boolean): void {
      if (disposed) {
        return;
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
