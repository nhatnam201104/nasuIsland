import type {
  ExtensionSettingsSnapshot,
  IslandMode,
  SurfaceMaterial,
  TopBarMode,
} from '../contracts.js';

export const SEAMLESS_TOP_BAR_HEIGHT_PX = 32 as const;
export const SEAMLESS_TOP_BAR_SIDE_MARGIN_PX = 6 as const;
export const DEFAULT_ISLAND_CORE_WIDTH_PX = 180 as const;
export const DEFAULT_SLIDE_BELOW_PANEL_HEIGHT_PX = SEAMLESS_TOP_BAR_HEIGHT_PX;

export interface MonitorGeometry {
  readonly index: number;
  readonly connector: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly isPrimary: boolean;
}

export interface SeamlessBarSlotLayout {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface MonitorShellLayout {
  readonly monitor: MonitorGeometry;
  readonly material: SurfaceMaterial;
  readonly topBarMode: TopBarMode;
  readonly barVisible: boolean;
  readonly continuousSingleBar: true;
  readonly barBounds: SeamlessBarSlotLayout;
  readonly leftSlot: {
    readonly bounds: SeamlessBarSlotLayout;
    readonly elements: readonly ['workspace', 'active-app'];
  };
  readonly centerSlot: {
    readonly bounds: SeamlessBarSlotLayout;
    readonly centerX: number;
    readonly hoverMinX: number;
    readonly hoverMaxX: number;
    readonly halfWidthPx: number;
    readonly embeddedInBar: true;
  };
  readonly rightSlot: {
    readonly bounds: SeamlessBarSlotLayout;
    readonly elements: readonly ['clock', 'input-source', 'wifi', 'bluetooth', 'volume', 'battery'];
  };
  readonly styleClasses: readonly string[];
}

export const DEFAULT_DUAL_MONITORS: readonly MonitorGeometry[] = [
  {
    index: 0,
    connector: 'eDP-1',
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    scale: 1,
    isPrimary: true,
  },
  {
    index: 1,
    connector: 'DP-2',
    x: 1920,
    y: 0,
    width: 1920,
    height: 1080,
    scale: 1,
    isPrimary: false,
  },
];

export function resolveEnabledMonitors(
  allMonitors: readonly MonitorGeometry[],
  enabledConnectors: readonly string[],
): readonly MonitorGeometry[] {
  if (allMonitors.length === 0) {
    return [];
  }
  const normalized = enabledConnectors
    .map((connector) => connector.trim())
    .filter((connector) => connector.length > 0);
  if (normalized.length === 0) {
    return [...allMonitors];
  }
  const allowed = new Set(normalized);
  return allMonitors.filter((monitor) => allowed.has(monitor.connector));
}

export function findMonitorAtPoint(
  monitors: readonly MonitorGeometry[],
  pointerX: number,
  pointerY: number,
): MonitorGeometry | null {
  for (const monitor of monitors) {
    if (
      pointerX >= monitor.x &&
      pointerX < monitor.x + monitor.width &&
      pointerY >= monitor.y &&
      pointerY < monitor.y + monitor.height
    ) {
      return monitor;
    }
  }
  return null;
}

export function resolveMonitorTopBarOffsetY(
  monitor: MonitorGeometry,
  topBarMode: TopBarMode,
  topPanelHeightPx?: number,
): number {
  if (topBarMode !== 'slide-below' || !monitor.isPrimary) {
    return 0;
  }
  if (typeof topPanelHeightPx === 'number' && Number.isFinite(topPanelHeightPx)) {
    return topPanelHeightPx > 0 ? Math.round(topPanelHeightPx) : 0;
  }
  return DEFAULT_SLIDE_BELOW_PANEL_HEIGHT_PX;
}

export function computeMonitorShellLayout(
  monitor: MonitorGeometry,
  settings: ExtensionSettingsSnapshot,
  mode: IslandMode,
  seamlessBarRevealed: boolean,
  topPanelHeightPx?: number,
): MonitorShellLayout {
  const sideMargin = SEAMLESS_TOP_BAR_SIDE_MARGIN_PX;
  const barWidth = Math.max(320, monitor.width - sideMargin * 2);
  const barX = monitor.x + sideMargin;
  const topPanelOffsetY = resolveMonitorTopBarOffsetY(
    monitor,
    settings.topBarMode,
    topPanelHeightPx,
  );
  const barY = monitor.y + topPanelOffsetY;
  const barHeight = SEAMLESS_TOP_BAR_HEIGHT_PX;

  const centerX = monitor.x + Math.round(monitor.width / 2);
  const halfWidthPx = Math.max(60, Math.min(320, Math.round(settings.hoverCenterHalfWidthPx)));
  const hoverMinX = Math.max(monitor.x, centerX - halfWidthPx);
  const hoverMaxX = Math.min(monitor.x + monitor.width, centerX + halfWidthPx);

  const coreWidth = Math.min(DEFAULT_ISLAND_CORE_WIDTH_PX, Math.floor(barWidth / 3));
  const coreX = centerX - Math.round(coreWidth / 2);
  const leftWidth = Math.max(0, coreX - barX);
  const rightX = coreX + coreWidth;
  const rightWidth = Math.max(0, barX + barWidth - rightX);

  const barVisible =
    settings.topBarMode === 'auto-hide' ? seamlessBarRevealed || mode === 'nook' : true;

  const styleClasses: string[] = [
    'nasu-top-bar',
    `nasu-top-bar--${settings.topBarMode}`,
    settings.material === 'classic' ? 'nasu-top-bar--classic' : 'nasu-top-bar--liquid-glass',
  ];
  if (!barVisible) {
    styleClasses.push('nasu-top-bar--hidden');
  }
  if (seamlessBarRevealed) {
    styleClasses.push('nasu-top-bar--revealed');
  }

  return {
    monitor,
    material: settings.material,
    topBarMode: settings.topBarMode,
    barVisible,
    continuousSingleBar: true,
    barBounds: {
      x: barX,
      y: barY,
      width: barWidth,
      height: barHeight,
    },
    leftSlot: {
      bounds: {
        x: barX,
        y: barY,
        width: leftWidth,
        height: barHeight,
      },
      elements: ['workspace', 'active-app'],
    },
    centerSlot: {
      bounds: {
        x: coreX,
        y: barY,
        width: coreWidth,
        height: barHeight,
      },
      centerX,
      hoverMinX,
      hoverMaxX,
      halfWidthPx,
      embeddedInBar: true,
    },
    rightSlot: {
      bounds: {
        x: rightX,
        y: barY,
        width: rightWidth,
        height: barHeight,
      },
      elements: ['clock', 'input-source', 'wifi', 'bluetooth', 'volume', 'battery'],
    },
    styleClasses,
  };
}
