import type { LiveActivitiesSnapshot } from '../activities/index.js';
import type { IslandMode } from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';
import type { HudControllerSnapshot } from '../hud/index.js';
import type { NookControllerSnapshot, OpenNookMode } from '../nook/index.js';
import type { HoverZoneSnapshot } from './hover-zone.js';
import {
  DEFAULT_DUAL_MONITORS,
  SEAMLESS_TOP_BAR_HEIGHT_PX,
  type MonitorGeometry,
  type MonitorShellLayout,
  type SeamlessBarSlotLayout,
} from './monitors.js';
import {
  buildInteractiveWidgetCard,
  downsampleFftBands,
  getDedicatedTabWidgetIds,
  sanitizeLocalArtUrl,
  type NookWidgetSurfaceProvider,
  type TrackedActorSignal,
} from './nook-widgets-view.js';

export interface ShellRenderState {
  readonly mode: IslandMode;
  readonly monitors: readonly MonitorShellLayout[];
  readonly hover: HoverZoneSnapshot;
  readonly nook: NookControllerSnapshot;
  readonly activities: LiveActivitiesSnapshot;
  readonly hud: HudControllerSnapshot;
  readonly ipcConnected: boolean;
}

export interface ShellSurfaceAdapter extends Disposable {
  getMonitors(): readonly MonitorGeometry[];
  setMonitors?(monitors: readonly MonitorGeometry[]): void;
  getTopPanelHeight?(): number;
  render(state: ShellRenderState): void;
  getMountedConnectors(): readonly string[];
}

export interface HeadlessShellSurfaceAdapter extends ShellSurfaceAdapter {
  getLastState(): ShellRenderState | null;
  getRenderCount(): number;
  isDisposed(): boolean;
}

export function createHeadlessShellSurfaceAdapter(
  initialMonitors: readonly MonitorGeometry[] = DEFAULT_DUAL_MONITORS,
): HeadlessShellSurfaceAdapter {
  let monitors: readonly MonitorGeometry[] = [...initialMonitors];
  let lastState: ShellRenderState | null = null;
  let mountedConnectors: string[] = [];
  let renderCount = 0;
  let disposed = false;

  return {
    getMonitors(): readonly MonitorGeometry[] {
      return monitors;
    },

    setMonitors(nextMonitors: readonly MonitorGeometry[]): void {
      if (disposed) {
        return;
      }
      monitors = [...nextMonitors];
    },

    render(state: ShellRenderState): void {
      if (disposed) {
        return;
      }
      lastState = state;
      mountedConnectors = state.monitors.map((layout) => layout.monitor.connector);
      renderCount += 1;
    },

    getMountedConnectors(): readonly string[] {
      return [...mountedConnectors];
    },

    getLastState(): ShellRenderState | null {
      return lastState;
    },

    getRenderCount(): number {
      return renderCount;
    },

    isDisposed(): boolean {
      return disposed;
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      mountedConnectors = [];
      lastState = null;
    },
  };
}

export interface GjsCairoContextLike {
  save?(): void;
  restore?(): void;
  setSourceRGBA(r: number, g: number, b: number, a: number): void;
  setLineWidth(width: number): void;
  setLineCap?(cap: number): void;
  setLineJoin?(join: number): void;
  beginPath?(): void;
  newPath?(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(xc: number, yc: number, radius: number, angle1: number, angle2: number): void;
  rectangle(x: number, y: number, width: number, height: number): void;
  closePath?(): void;
  clip?(): void;
  stroke(): void;
  strokePreserve?(): void;
  fill(): void;
  fillPreserve?(): void;
  $dispose?(): void;
}

export interface GjsClutterEventLike {
  type?(): number;
  get_coords?(): readonly [number, number];
  get_scroll_direction?(): number;
  get_scroll_delta?(): readonly [number, number];
  get_key_symbol?(): number;
}

export interface GjsActorLike {
  style_class: string;
  visible: boolean;
  text?: string;
  label?: string;
  icon_name?: string;
  accessible_name?: string;
  style?: string;
  reactive?: boolean;
  hover?: boolean;
  can_focus?: boolean;
  opacity?: number;
  scale_x?: number;
  scale_y?: number;
  translation_x?: number;
  translation_y?: number;
  width?: number;
  height?: number;
  pivot_point?: unknown;
  clip_to_allocation?: boolean;
  x_expand?: boolean;
  y_expand?: boolean;
  x_align?: number;
  y_align?: number;
  _delegate?: unknown;
  clutter_text?: { ellipsize?: number };
  set_position(x: number, y: number): void;
  set_size(width: number, height: number): void;
  get_size?(): readonly [number, number];
  set_child?(child: GjsActorLike | null): void;
  add_child?(child: GjsActorLike): void;
  remove_child?(child: GjsActorLike): void;
  remove_all_children?(): void;
  get_children?(): readonly GjsActorLike[];
  get_surface_size?(): readonly [number, number];
  get_context?(): GjsCairoContextLike;
  queue_repaint?(): void;
  get_transformed_position?(): readonly [number, number];
  get_allocation_box?(): {
    readonly x1: number;
    readonly y1: number;
    readonly x2: number;
    readonly y2: number;
  };
  connect?(signalName: string, handler: (...args: unknown[]) => unknown): number;
  disconnect?(connectionId: number): void;
  ease?(params: Record<string, unknown>): void;
  remove_all_transitions?(): void;
  add_effect_with_name?(name: string, effect: unknown): void;
  remove_effect_by_name?(name: string): void;
  get_effect?(name: string): unknown;
  destroy(): void;
}

export interface GjsLayoutManagerLike {
  readonly monitors: readonly {
    readonly index?: number;
    readonly connector?: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly geometry_scale?: number;
  }[];
  readonly primaryIndex: number;
  readonly panelBox?: {
    readonly height?: number;
  } | null;
  addChrome(actor: GjsActorLike, params?: Record<string, boolean>): void;
  removeChrome(actor: GjsActorLike): void;
  connect?(signalName: string, handler: (...args: unknown[]) => unknown): number;
  disconnect?(connectionId: number): void;
}

export interface GjsClutterOrientationLike {
  readonly HORIZONTAL?: number;
  readonly VERTICAL?: number;
}

export interface GjsClutterAnimationModeLike {
  readonly EASE_OUT_BACK?: number;
  readonly EASE_OUT_EXPO?: number;
  readonly EASE_OUT_CUBIC?: number;
  readonly EASE_OUT_QUAD?: number;
  readonly EASE_IN_QUAD?: number;
}

export interface GjsClutterActorAlignLike {
  readonly FILL?: number;
  readonly START?: number;
  readonly CENTER?: number;
  readonly END?: number;
}

export interface GjsClutterScrollDirectionLike {
  readonly UP?: number;
  readonly DOWN?: number;
  readonly SMOOTH?: number;
}

export interface GjsStPolicyTypeLike {
  readonly AUTOMATIC?: number;
  readonly NEVER?: number;
}

export interface GjsGrapheneLike {
  readonly Point?: new (params?: { readonly x?: number; readonly y?: number }) => unknown;
}

export interface GjsPangoLike {
  readonly EllipsizeMode?: {
    readonly END?: number;
  };
}

export interface GjsShellBlurLike {
  readonly BlurEffect?: new (params?: Record<string, unknown>) => unknown;
  readonly BlurMode?: {
    readonly ACTOR?: number;
    readonly BACKGROUND?: number;
  };
}

export interface GjsStBoxLayoutCtor {
  new (params?: Record<string, unknown>): GjsActorLike;
}

export interface GjsStLabelCtor {
  new (params?: Record<string, unknown>): GjsActorLike;
}

export interface GjsStButtonCtor {
  new (params?: Record<string, unknown>): GjsActorLike;
}

export interface GjsStIconCtor {
  new (params?: Record<string, unknown>): GjsActorLike;
}

export interface GjsStScrollViewCtor {
  new (params?: Record<string, unknown>): GjsActorLike;
}

export interface GjsStDrawingAreaCtor {
  new (params?: Record<string, unknown>): GjsActorLike;
}

export interface GjsShellRuntimeModules {
  readonly St: {
    readonly BoxLayout: GjsStBoxLayoutCtor;
    readonly Label?: GjsStLabelCtor;
    readonly Button?: GjsStButtonCtor;
    readonly Icon?: GjsStIconCtor;
    readonly ScrollView?: GjsStScrollViewCtor;
    readonly DrawingArea?: GjsStDrawingAreaCtor;
    readonly PolicyType?: GjsStPolicyTypeLike;
  };
  readonly Main: {
    readonly layoutManager: GjsLayoutManagerLike;
  };
  readonly Clutter?: {
    readonly Orientation?: GjsClutterOrientationLike;
    readonly AnimationMode?: GjsClutterAnimationModeLike;
    readonly ActorAlign?: GjsClutterActorAlignLike;
    readonly ScrollDirection?: GjsClutterScrollDirectionLike;
    readonly EventType?: {
      readonly MOTION?: number;
      readonly KEY_PRESS?: number;
      readonly BUTTON_PRESS?: number;
      readonly SCROLL?: number;
    };
    readonly EVENT_STOP?: boolean;
    readonly EVENT_PROPAGATE?: boolean;
  };
  readonly Graphene?: GjsGrapheneLike;
  readonly Pango?: GjsPangoLike;
  readonly Shell?: GjsShellBlurLike;
  readonly hasShellGlobal?: boolean;
}

export interface StatusBarRuntimeInfo {
  readonly workspaceLabel: string;
  readonly workspaceIndex?: number;
  readonly workspaceCount?: number;
  readonly activeAppLabel: string;
  readonly clockLabel: string;
  readonly languageLabel: string;
  readonly inputSourceLabel?: string;
  readonly statusSummary: string;
  readonly batteryPercent?: number | null;
  readonly batteryCharging?: boolean;
  readonly bluetoothConnectedCount?: number;
  readonly audioMuted?: boolean;
}

export interface GjsSurfaceAdapterOptions {
  readonly connectorResolver?: (monitorIndex: number) => string;
  readonly getTopPanelHeight?: () => number;
  readonly getStatusBarInfo?: () => StatusBarRuntimeInfo;
  readonly getWidgetSummary?: (widgetId: string) => string;
  readonly widgetProvider?: NookWidgetSurfaceProvider;
  readonly translate?: (msgid: string) => string;
  readonly onSelectNookMode?: (mode: OpenNookMode) => void;
  readonly onToggleNookFromPill?: () => void;
  readonly onScrollCenterPill?: (direction: 'open' | 'close') => void;
  readonly onCloseNook?: () => void;
  readonly onOutsideClick?: () => void;
  readonly onTopBarPointerLeave?: () => void;
  readonly onOpenPreferences?: () => void;
  readonly onToggleOverview?: () => void;
  readonly onToggleQuickSettings?: () => void;
  readonly onToggleEditMode?: () => void;
  readonly onToggleWidgetVisible?: (widgetId: string) => void;
  readonly onReorderWidget?: (widgetId: string, toIndex: number) => void;
  readonly onNookBoundsChange?: (bounds: SeamlessBarSlotLayout | null) => void;
}

const NOOK_TAB_MODES: readonly { readonly mode: OpenNookMode; readonly labelKey: string }[] = [
  { mode: 'nook', labelKey: 'Nook' },
  { mode: 'music', labelKey: 'Media' },
  { mode: 'mixer', labelKey: 'Mixer' },
  { mode: 'tray', labelKey: 'File Tray' },
  { mode: 'timer', labelKey: 'Timer' },
  { mode: 'bluetooth', labelKey: 'Bluetooth' },
] as const;

const COMPACT_NOOK_COLUMN_WEIGHTS: Readonly<Record<string, number>> = {
  media: 1.38,
  pulse: 1.0,
  timer: 0.9,
  'volume-mixer': 1.15,
  downloads: 1.05,
  bluetooth: 0.95,
};

const LIQUID_GLASS_BLUR_EFFECT_NAME = 'nasu-liquid-glass-blur';
const DEFAULT_EASE_OUT_BACK = 27;
const DEFAULT_EASE_OUT_QUAD = 3;
const DEFAULT_EASE_IN_QUAD = 2;

export function resolveCompactNookColumnIds(enabledWidgetIds: readonly string[]): readonly string[] {
  const filtered = enabledWidgetIds.filter((id) => id !== 'lyrics');
  const preferred: string[] = [];
  const primarySet = new Set(['media', 'pulse', 'timer']);

  for (const id of filtered) {
    if (primarySet.has(id) && !preferred.includes(id)) {
      preferred.push(id);
    }
  }

  // Keep the 3-column v3 island balance (Media+FFT | Pulse | Timer) when default schema widgets are active.
  if (preferred.includes('media') && preferred.includes('pulse') && !preferred.includes('timer')) {
    preferred.push('timer');
  }

  for (const id of filtered) {
    if (preferred.length >= 3) {
      break;
    }
    if (!preferred.includes(id)) {
      preferred.push(id);
    }
  }

  if (preferred.length === 0) {
    return ['media', 'pulse', 'timer'];
  }
  return preferred.slice(0, 3);
}

interface MountedBarTree {
  readonly root: GjsActorLike;
  affectsStruts: boolean;
  readonly signals: TrackedActorSignal[];
  readonly dynamicSignals: TrackedActorSignal[];
  readonly leftBox?: GjsActorLike;
  readonly centerBox?: GjsActorLike;
  readonly rightBox?: GjsActorLike;
  readonly workspacePill?: GjsActorLike;
  readonly workspaceDotsBox?: GjsActorLike;
  readonly workspaceLabel?: GjsActorLike;
  readonly activeAppLabel?: GjsActorLike;
  readonly islandCore?: GjsActorLike;
  readonly islandInner?: GjsActorLike;
  readonly inputSourceLabel?: GjsActorLike;
  readonly clockLabel?: GjsActorLike;
  readonly btIcon?: GjsActorLike;
  readonly audioIcon?: GjsActorLike;
  readonly batteryIcon?: GjsActorLike;
  readonly batteryLabel?: GjsActorLike;
  readonly daemonDot?: GjsActorLike;
  readonly statusLabel?: GjsActorLike;
  readonly quickSettingsButton?: GjsActorLike;
  readonly settingsButton?: GjsActorLike;
}

interface MountedNookTree {
  readonly backdrop?: GjsActorLike;
  readonly root: GjsActorLike;
  readonly topRim?: GjsActorLike;
  readonly tabsRow: GjsActorLike;
  readonly daemonDot?: GjsActorLike;
  readonly editModeButton?: GjsActorLike;
  readonly settingsButton?: GjsActorLike;
  readonly closeButton?: GjsActorLike;
  readonly scrollView?: GjsActorLike;
  readonly gridBox: GjsActorLike;
  readonly tabButtons: ReadonlyMap<
    OpenNookMode,
    { readonly actor: GjsActorLike; readonly labelKey: string }
  >;
  readonly staticSignals: TrackedActorSignal[];
  readonly bodySignals: TrackedActorSignal[];
}

export async function loadGjsShellRuntimeModules(): Promise<GjsShellRuntimeModules | null> {
  const stSpecifier = ['gi:', '//St'].join('');
  const clutterSpecifier = ['gi:', '//Clutter'].join('');
  const grapheneSpecifier = ['gi:', '//Graphene'].join('');
  const pangoSpecifier = ['gi:', '//Pango'].join('');
  const shellSpecifier = ['gi:', '//Shell'].join('');
  const mainSpecifier = ['resource:', '///org/gnome/shell/ui/main.js'].join('');
  try {
    const stMod = (await import(stSpecifier)) as { default?: GjsShellRuntimeModules['St'] };
    const mainMod = (await import(mainSpecifier)) as Partial<GjsShellRuntimeModules['Main']>;
    if (!stMod.default || !mainMod.layoutManager) {
      return null;
    }
    const [clutterMod, grapheneMod, pangoMod, shellMod] = await Promise.all([
      import(clutterSpecifier)
        .then((mod) => (mod as { default?: GjsShellRuntimeModules['Clutter'] }).default)
        .catch(() => undefined),
      import(grapheneSpecifier)
        .then((mod) => (mod as { default?: GjsGrapheneLike }).default)
        .catch(() => undefined),
      import(pangoSpecifier)
        .then((mod) => (mod as { default?: GjsPangoLike }).default)
        .catch(() => undefined),
      import(shellSpecifier)
        .then((mod) => (mod as { default?: GjsShellBlurLike }).default)
        .catch(() => undefined),
    ]);
    const shellGlobal = (globalThis as { global?: { stage?: unknown } }).global;
    return {
      St: stMod.default,
      Main: { layoutManager: mainMod.layoutManager },
      ...(clutterMod ? { Clutter: clutterMod } : {}),
      ...(grapheneMod ? { Graphene: grapheneMod } : {}),
      ...(pangoMod ? { Pango: pangoMod } : {}),
      ...(shellMod ? { Shell: shellMod } : {}),
      hasShellGlobal: Boolean(shellGlobal?.stage),
    };
  } catch {
    return null;
  }
}

function defaultStatusBarInfo(): StatusBarRuntimeInfo {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return {
    workspaceLabel: 'WS 1',
    workspaceIndex: 0,
    workspaceCount: 4,
    activeAppLabel: 'Desktop',
    clockLabel: `${hh}:${mm}`,
    languageLabel: 'vi',
    inputSourceLabel: 'vi',
    statusSummary: 'Wi-Fi · BT · Vol · Bat',
    batteryPercent: null,
    batteryCharging: false,
    bluetoothConnectedCount: 0,
    audioMuted: false,
  };
}

function safeSetPosition(actor: GjsActorLike, x: number, y: number): void {
  const safeX = Number.isFinite(x) ? Math.round(x) : 0;
  const safeY = Number.isFinite(y) ? Math.round(y) : 0;
  actor.set_position(safeX, safeY);
}

function safeSetSize(actor: GjsActorLike, width: number, height: number): void {
  const safeW = Number.isFinite(width) ? Math.max(1, Math.round(width)) : 1;
  const safeH = Number.isFinite(height) ? Math.max(1, Math.round(height)) : 1;
  actor.set_size(safeW, safeH);
}

function setBinChild(container: GjsActorLike, child: GjsActorLike): void {
  if (typeof container.set_child === 'function') {
    container.set_child(child);
  } else {
    container.add_child?.(child);
  }
}

function disconnectSignals(list: TrackedActorSignal[]): void {
  while (list.length > 0) {
    const entry = list.pop();
    if (!entry) {
      continue;
    }
    try {
      entry.actor.disconnect?.(entry.id);
    } catch {
      // Ignore already disconnected signal handlers.
    }
  }
}

function clampLabelText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

function pickActiveMonitorLayout(
  state: ShellRenderState,
  preferredConnector?: string,
): MonitorShellLayout | null {
  if (state.monitors.length === 0) {
    return null;
  }
  if (preferredConnector) {
    const byPreferred = state.monitors.find((item) => item.monitor.connector === preferredConnector);
    if (byPreferred) {
      return byPreferred;
    }
  }
  if (state.hover.activeMonitor) {
    const byHover = state.monitors.find(
      (item) => item.monitor.connector === state.hover.activeMonitor,
    );
    if (byHover) {
      return byHover;
    }
  }
  return state.monitors.find((item) => item.monitor.isPrimary) ?? state.monitors[0] ?? null;
}

function computeNookPanelHeight(
  mode: OpenNookMode,
  editMode: boolean,
  visibleCount: number,
  hiddenCount: number,
  maxPanelHeight: number,
  hasRichWidgets: boolean,
): number {
  let desiredHeight: number;
  if (mode === 'nook') {
    if (editMode) {
      const enabledRows = Math.max(1, Math.ceil(Math.max(1, visibleCount) / 3));
      const addSection = hiddenCount > 0 ? 52 : 0;
      desiredHeight = 72 + enabledRows * 74 + addSection;
      return Math.min(maxPanelHeight, Math.max(230, desiredHeight));
    }
    desiredHeight = hasRichWidgets ? 210 : 188;
    return Math.min(maxPanelHeight, Math.max(185, desiredHeight));
  }
  if (mode === 'music') {
    desiredHeight = 272;
  } else if (mode === 'mixer') {
    desiredHeight = 264;
  } else if (mode === 'tray') {
    desiredHeight = 274;
  } else if (mode === 'timer') {
    desiredHeight = 250;
  } else if (mode === 'bluetooth') {
    desiredHeight = 248;
  } else {
    desiredHeight = 260;
  }
  return Math.min(maxPanelHeight, Math.max(210, desiredHeight));
}

function computeVolumeSegmentHeightPx(index: number, total: number, compact: boolean): number {
  const minH = compact ? 6 : 10;
  const maxH = compact ? 13 : 18;
  const ratio = total <= 1 ? 1 : index / (total - 1);
  return Math.round(minH + ratio * (maxH - minH));
}

function resolveVolumeIconName(muted: boolean, level: number): string {
  if (muted || level <= 0.001) {
    return 'audio-volume-muted-symbolic';
  }
  if (level > 1.001) {
    return 'audio-volume-overamplified-symbolic';
  }
  if (level < 0.34) {
    return 'audio-volume-low-symbolic';
  }
  if (level < 0.67) {
    return 'audio-volume-medium-symbolic';
  }
  return 'audio-volume-high-symbolic';
}

export function createGjsShellSurfaceAdapter(
  modules: GjsShellRuntimeModules,
  connectorResolverOrOptions?: ((monitorIndex: number) => string) | GjsSurfaceAdapterOptions,
): ShellSurfaceAdapter {
  const options: GjsSurfaceAdapterOptions =
    typeof connectorResolverOrOptions === 'function'
      ? { connectorResolver: connectorResolverOrOptions }
      : (connectorResolverOrOptions ?? {});
  const translate = options.translate ?? ((msgid: string) => msgid);
  const canBuildRichTree = typeof modules.St.Label === 'function';
  const horizontalOrientation = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const verticalOrientation = modules.Clutter?.Orientation?.VERTICAL ?? 1;
  const alignEnd = modules.Clutter?.ActorAlign?.END;
  const alignCenter = modules.Clutter?.ActorAlign?.CENTER;

  const barTrees = new Map<string, MountedBarTree>();
  let nookTree: MountedNookTree | null = null;
  let nookIsVisiblyOpen = false;
  let nookAnimToken = 0;
  let hudActor: GjsActorLike | null = null;
  let hudWasVisible = false;
  let lastNookBounds: SeamlessBarSlotLayout | null = null;
  let disposed = false;

  const applyPivot = (actor: GjsActorLike, x: number, y: number): void => {
    const PointCtor = modules.Graphene?.Point;
    if (!PointCtor) {
      return;
    }
    try {
      actor.pivot_point = new PointCtor({ x, y });
    } catch {
      // Ignore on mock actors that do not accept Graphene.Point.
    }
  };

  const syncBlurEffect = (
    actor: GjsActorLike,
    enableBlur: boolean,
    width: number,
    height: number,
  ): void => {
    if (typeof actor.add_effect_with_name !== 'function') {
      return;
    }
    const existing = actor.get_effect?.(LIQUID_GLASS_BLUR_EFFECT_NAME);
    if (!enableBlur || !modules.hasShellGlobal || width < 1 || height < 1) {
      if (existing) {
        try {
          actor.remove_effect_by_name?.(LIQUID_GLASS_BLUR_EFFECT_NAME);
        } catch {
          // Ignore removal errors on destroyed actors.
        }
      }
      return;
    }
    const BlurCtor = modules.Shell?.BlurEffect;
    if (!BlurCtor || existing) {
      return;
    }
    try {
      const effect = new BlurCtor({
        brightness: 0.88,
        radius: 26,
        mode: modules.Shell?.BlurMode?.BACKGROUND ?? 1,
      });
      actor.add_effect_with_name(LIQUID_GLASS_BLUR_EFFECT_NAME, effect);
    } catch {
      // Fall back cleanly to translucent CSS surface if BlurEffect is unavailable.
    }
  };

  const safeRemoveChromeAndDestroy = (actor: GjsActorLike): void => {
    try {
      actor.remove_all_transitions?.();
    } catch {
      // Ignore transition cleanup errors on mock actors.
    }
    try {
      actor.remove_effect_by_name?.(LIQUID_GLASS_BLUR_EFFECT_NAME);
    } catch {
      // Ignore effect cleanup errors.
    }
    try {
      modules.Main.layoutManager.removeChrome(actor);
    } catch {
      // Ignore if actor was already removed from chrome.
    }
    actor.destroy();
  };

  const destroyConnectorActor = (connector: string): void => {
    const entry = barTrees.get(connector);
    if (!entry) {
      return;
    }
    barTrees.delete(connector);
    disconnectSignals(entry.dynamicSignals);
    disconnectSignals(entry.signals);
    safeRemoveChromeAndDestroy(entry.root);
  };

  const clearReportedNookBounds = (): void => {
    if (lastNookBounds !== null) {
      lastNookBounds = null;
      options.onNookBoundsChange?.(null);
    }
  };

  const destroyNookPanelImmediate = (): void => {
    nookAnimToken += 1;
    nookIsVisiblyOpen = false;
    if (!nookTree) {
      clearReportedNookBounds();
      return;
    }
    const current = nookTree;
    nookTree = null;
    disconnectSignals(current.bodySignals);
    disconnectSignals(current.staticSignals);
    if (current.backdrop) {
      safeRemoveChromeAndDestroy(current.backdrop);
    }
    safeRemoveChromeAndDestroy(current.root);
    clearReportedNookBounds();
  };

  const closeNookAnimated = (): void => {
    clearReportedNookBounds();
    if (!nookTree) {
      nookIsVisiblyOpen = false;
      return;
    }
    if (nookTree.backdrop) {
      nookTree.backdrop.reactive = false;
      nookTree.backdrop.visible = false;
    }
    const root = nookTree.root;
    const easeFn = root.ease;
    if (!nookIsVisiblyOpen || typeof easeFn !== 'function') {
      destroyNookPanelImmediate();
      return;
    }
    nookIsVisiblyOpen = false;
    nookAnimToken += 1;
    const closeToken = nookAnimToken;
    try {
      root.remove_all_transitions?.();
      applyPivot(root, 0.5, 0);
      easeFn.call(root, {
        opacity: 0,
        scale_x: 0.95,
        scale_y: 0.9,
        translation_y: -8,
        duration: 160,
        mode: modules.Clutter?.AnimationMode?.EASE_IN_QUAD ?? DEFAULT_EASE_IN_QUAD,
        onComplete: () => {
          if (!disposed && closeToken === nookAnimToken) {
            if (nookTree && nookTree.root === root) {
              root.visible = false;
              destroyNookPanelImmediate();
            }
          }
        },
      });
    } catch {
      destroyNookPanelImmediate();
    }
  };

  const destroyHudActor = (): void => {
    hudWasVisible = false;
    if (!hudActor) {
      return;
    }
    const current = hudActor;
    hudActor = null;
    safeRemoveChromeAndDestroy(current);
  };

  const createMiniProgressRing = (
    fraction: number,
    warning: boolean,
    signals: TrackedActorSignal[],
  ): GjsActorLike => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
    const DrawingAreaCtor = modules.St.DrawingArea;
    if (DrawingAreaCtor) {
      const area = new DrawingAreaCtor({
        style_class: 'nasu-pill-ring',
        can_focus: false,
      });
      safeSetSize(area, 16, 16);
      if (typeof area.connect === 'function') {
        const sigId = area.connect('repaint', (selfArg: unknown) => {
          const target = (selfArg ?? area) as GjsActorLike;
          try {
            const size = target.get_surface_size?.();
            const w = size?.[0] ?? 16;
            const h = size?.[1] ?? 16;
            if (w < 2 || h < 2) {
              return;
            }
            const cr = target.get_context?.();
            if (!cr) {
              return;
            }
            const cx = w / 2;
            const cy = h / 2;
            const radius = Math.max(2, Math.min(w, h) / 2 - 2);
            cr.setLineWidth(2.2);
            cr.setSourceRGBA(1, 1, 1, 0.16);
            cr.arc(cx, cy, radius, 0, Math.PI * 2);
            cr.stroke();

            if (clamped > 0.005) {
              const start = -Math.PI / 2;
              const end = start + Math.PI * 2 * clamped;
              if (warning) {
                cr.setSourceRGBA(0.96, 0.62, 0.04, 0.96);
              } else {
                cr.setSourceRGBA(0.96, 0.96, 0.97, 0.95);
              }
              cr.arc(cx, cy, radius, start, end);
              cr.stroke();
            }
            cr.$dispose?.();
          } catch {
            // Safe fallback on headless mocks.
          }
        });
        signals.push({ actor: area, id: sigId });
        area.queue_repaint?.();
      }
      return area;
    }

    const fallback = new modules.St.BoxLayout({
      style_class: warning ? 'nasu-pill-ring nasu-pill-ring--warning' : 'nasu-pill-ring',
      can_focus: false,
    });
    safeSetSize(fallback, 14, 14);
    return fallback;
  };

  const createMiniAlbumArt = (artUrl: string | undefined): GjsActorLike => {
    const safeUrl = sanitizeLocalArtUrl(artUrl);
    if (safeUrl) {
      const box = new modules.St.BoxLayout({
        style_class: 'nasu-pill-mini-art nasu-pill-mini-art--image',
        can_focus: false,
        style: `background-image: url("${safeUrl}"); background-size: 18px 18px;`,
      });
      safeSetSize(box, 18, 18);
      return box;
    }
    const vinyl = new modules.St.BoxLayout({
      style_class: 'nasu-pill-mini-art nasu-pill-mini-art--vinyl',
      can_focus: false,
    });
    safeSetSize(vinyl, 18, 18);
    return vinyl;
  };

  const createPillEqualizer = (fftBands: readonly number[]): GjsActorLike => {
    const eqBox = new modules.St.BoxLayout({
      style_class: 'nasu-pill-eq',
      orientation: horizontalOrientation,
      can_focus: false,
      ...(alignEnd !== undefined ? { y_align: alignEnd } : {}),
    });
    const sampled = downsampleFftBands(
      fftBands.length > 0 ? fftBands : [0.45, 0.82, 0.6, 0.72],
      4,
    );
    for (const val of sampled) {
      const h = Math.max(4, Math.min(13, Math.round(4 + val * 9)));
      const bar = new modules.St.BoxLayout({
        style_class: 'nasu-pill-eq-bar',
        can_focus: false,
        ...(alignEnd !== undefined ? { y_align: alignEnd } : {}),
      });
      safeSetSize(bar, 2, h);
      eqBox.add_child?.(bar);
    }
    return eqBox;
  };

  const buildVolumeSegmentsBox = (
    pills: readonly { readonly active: boolean; readonly overflow: boolean }[],
    compact: boolean,
  ): GjsActorLike => {
    const pillsBox = new modules.St.BoxLayout({
      style_class: compact
        ? 'nasu-hud-volume-pills nasu-hud-volume-pills--inline'
        : 'nasu-hud-volume-pills',
      orientation: horizontalOrientation,
      can_focus: false,
      ...(alignEnd !== undefined ? { y_align: alignEnd } : {}),
    });
    const total = pills.length;
    for (let i = 0; i < total; i += 1) {
      const segment = pills[i];
      if (!segment) {
        continue;
      }
      const segClasses = ['nasu-hud-volume-segment'];
      if (segment.overflow) {
        segClasses.push('nasu-hud-volume-segment--boost', 'nasu-hud-volume-segment--overflow');
      } else if (segment.active) {
        segClasses.push('nasu-hud-volume-segment--active');
      }
      const bar = new modules.St.BoxLayout({
        style_class: segClasses.join(' '),
        can_focus: false,
        ...(alignEnd !== undefined ? { y_align: alignEnd } : {}),
      });
      safeSetSize(bar, compact ? 4 : 6, computeVolumeSegmentHeightPx(i, total, compact));
      pillsBox.add_child?.(bar);
    }
    return pillsBox;
  };

  const buildBrightnessCometBar = (level: number, trackWidth: number): GjsActorLike => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0));
    const track = new modules.St.BoxLayout({
      style_class: 'nasu-hud-brightness-track',
      orientation: horizontalOrientation,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });
    safeSetSize(track, trackWidth, 6);
    const fillWidth = Math.round(trackWidth * clamped);
    if (fillWidth >= 2) {
      const tailWidth = Math.max(0, fillWidth - 6);
      if (tailWidth > 0) {
        const fill = new modules.St.BoxLayout({
          style_class: 'nasu-hud-brightness-fill',
          can_focus: false,
        });
        safeSetSize(fill, tailWidth, 6);
        track.add_child?.(fill);
      }
      const head = new modules.St.BoxLayout({
        style_class: 'nasu-hud-brightness-head',
        can_focus: false,
      });
      safeSetSize(head, Math.min(8, fillWidth), 6);
      track.add_child?.(head);
    }
    return track;
  };

  const createBarTree = (layout: MonitorShellLayout): MountedBarTree => {
    const desiredStruts = layout.topBarMode === 'seamless-full-width';
    const root = new modules.St.BoxLayout({
      style_class: layout.styleClasses.join(' '),
      orientation: horizontalOrientation,
      reactive: true,
      track_hover: true,
      can_focus: false,
      x_expand: true,
    });
    modules.Main.layoutManager.addChrome(root, {
      affectsStruts: desiredStruts,
      trackFullscreen: true,
    });

    const signals: TrackedActorSignal[] = [];
    const dynamicSignals: TrackedActorSignal[] = [];

    if (typeof root.connect === 'function' && options.onTopBarPointerLeave) {
      const leaveHandler = options.onTopBarPointerLeave;
      signals.push({
        actor: root,
        id: root.connect('notify::hover', () => {
          if (root.hover === false) {
            leaveHandler();
          }
        }),
      });
    }

    const LabelCtor = modules.St.Label;
    if (!canBuildRichTree || !LabelCtor) {
      return { root, affectsStruts: desiredStruts, signals, dynamicSignals };
    }

    const ButtonCtor = modules.St.Button;
    const IconCtor = modules.St.Icon;

    // Left cluster: Workspace pill dots + Active App title
    const leftBox = new modules.St.BoxLayout({
      style_class: 'nasu-top-bar-left',
      orientation: horizontalOrientation,
      clip_to_allocation: true,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });

    const workspaceDotsBox = new modules.St.BoxLayout({
      style_class: 'nasu-workspace-dots',
      orientation: horizontalOrientation,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });
    const workspaceLabel = new LabelCtor({
      style_class: 'nasu-workspace-pill-label',
      text: 'WS 1',
    });
    workspaceLabel.visible = false;

    const wsInner = new modules.St.BoxLayout({
      style_class: 'nasu-workspace-inner',
      orientation: horizontalOrientation,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });
    wsInner.add_child?.(workspaceDotsBox);
    wsInner.add_child?.(workspaceLabel);

    let workspacePill: GjsActorLike;
    if (ButtonCtor) {
      workspacePill = new ButtonCtor({
        style_class: 'nasu-workspace-pill',
        reactive: true,
        track_hover: true,
        can_focus: false,
        accessible_name: 'WS 1',
      });
      setBinChild(workspacePill, wsInner);
      if (typeof workspacePill.connect === 'function' && options.onToggleOverview) {
        const handler = options.onToggleOverview;
        signals.push({
          actor: workspacePill,
          id: workspacePill.connect('clicked', () => {
            handler();
          }),
        });
      }
    } else {
      workspacePill = wsInner;
    }

    const activeAppLabel = new LabelCtor({
      style_class: 'nasu-app-label',
      text: translate('Desktop'),
    });
    if (activeAppLabel.clutter_text && modules.Pango?.EllipsizeMode?.END !== undefined) {
      activeAppLabel.clutter_text.ellipsize = modules.Pango.EllipsizeMode.END;
    }
    leftBox.add_child?.(workspacePill);
    leftBox.add_child?.(activeAppLabel);

    // Center cluster: Dynamic Island Pill button (true screen-center)
    const centerBox = new modules.St.BoxLayout({
      style_class: 'nasu-top-bar-center',
      orientation: horizontalOrientation,
      x_expand: true,
      can_focus: false,
      ...(alignCenter !== undefined ? { x_align: alignCenter, y_align: alignCenter } : {}),
    });

    const islandInner = new modules.St.BoxLayout({
      style_class: 'nasu-island-core-inner',
      orientation: horizontalOrientation,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });

    let islandCore: GjsActorLike;
    if (ButtonCtor) {
      islandCore = new ButtonCtor({
        style_class: 'nasu-island-core',
        reactive: true,
        track_hover: true,
        can_focus: false,
      });
      setBinChild(islandCore, islandInner);
      if (typeof islandCore.connect === 'function' && options.onToggleNookFromPill) {
        const handler = options.onToggleNookFromPill;
        signals.push({
          actor: islandCore,
          id: islandCore.connect('clicked', () => {
            handler();
          }),
        });
      }
      if (typeof islandCore.connect === 'function' && options.onScrollCenterPill) {
        const scrollHandler = options.onScrollCenterPill;
        signals.push({
          actor: islandCore,
          id: islandCore.connect('scroll-event', (_actor: unknown, rawEvent: unknown) => {
            const event = rawEvent as GjsClutterEventLike | undefined;
            const dir = event?.get_scroll_direction?.();
            const up = modules.Clutter?.ScrollDirection?.UP ?? 0;
            const down = modules.Clutter?.ScrollDirection?.DOWN ?? 1;
            const smooth = modules.Clutter?.ScrollDirection?.SMOOTH ?? 4;
            if (dir === down) {
              scrollHandler('open');
              return modules.Clutter?.EVENT_STOP ?? true;
            }
            if (dir === up) {
              scrollHandler('close');
              return modules.Clutter?.EVENT_STOP ?? true;
            }
            if (dir === smooth) {
              const delta = event?.get_scroll_delta?.();
              const dy = delta?.[1] ?? 0;
              if (dy > 0.15) {
                scrollHandler('open');
                return modules.Clutter?.EVENT_STOP ?? true;
              }
              if (dy < -0.15) {
                scrollHandler('close');
                return modules.Clutter?.EVENT_STOP ?? true;
              }
            }
            return modules.Clutter?.EVENT_PROPAGATE ?? false;
          }),
        });
      }
    } else {
      islandCore = islandInner;
      islandCore.style_class = 'nasu-island-core';
    }
    centerBox.add_child?.(islandCore);

    // Right cluster: Input source (vi/en) + Quick Settings icons + clock + daemon dot + Settings gear button
    const rightBox = new modules.St.BoxLayout({
      style_class: 'nasu-top-bar-right',
      orientation: horizontalOrientation,
      clip_to_allocation: true,
      can_focus: false,
      ...(alignEnd !== undefined ? { x_align: alignEnd } : {}),
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });
    const statusCluster = new modules.St.BoxLayout({
      style_class: 'nasu-status-cluster',
      orientation: horizontalOrientation,
      x_expand: true,
      can_focus: false,
      ...(alignEnd !== undefined ? { x_align: alignEnd } : {}),
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });

    const inputSourceLabel = new LabelCtor({
      style_class: 'nasu-input-source-pill',
      text: 'vi',
    });
    statusCluster.add_child?.(inputSourceLabel);

    let btIcon: GjsActorLike | undefined;
    let audioIcon: GjsActorLike | undefined;
    let batteryIcon: GjsActorLike | undefined;
    let batteryLabel: GjsActorLike | undefined;
    let statusLabel: GjsActorLike | undefined;
    let quickSettingsButton: GjsActorLike | undefined;

    if (IconCtor && ButtonCtor) {
      const qsInner = new modules.St.BoxLayout({
        style_class: 'nasu-qs-icons',
        orientation: horizontalOrientation,
        can_focus: false,
        ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
      });
      qsInner.add_child?.(
        new IconCtor({
          icon_name: 'network-wireless-signal-excellent-symbolic',
          style_class: 'nasu-status-icon',
          icon_size: 14,
        }),
      );
      btIcon = new IconCtor({
        icon_name: 'bluetooth-active-symbolic',
        style_class: 'nasu-status-icon',
        icon_size: 14,
      });
      audioIcon = new IconCtor({
        icon_name: 'audio-volume-high-symbolic',
        style_class: 'nasu-status-icon',
        icon_size: 14,
      });
      batteryIcon = new IconCtor({
        icon_name: 'battery-good-symbolic',
        style_class: 'nasu-status-icon',
        icon_size: 14,
      });
      batteryLabel = new LabelCtor({
        style_class: 'nasu-status-battery-label',
        text: '',
      });
      batteryLabel.visible = false;

      qsInner.add_child?.(btIcon);
      qsInner.add_child?.(audioIcon);
      qsInner.add_child?.(batteryIcon);
      qsInner.add_child?.(batteryLabel);

      quickSettingsButton = new ButtonCtor({
        style_class: 'nasu-qs-button',
        reactive: true,
        track_hover: true,
        can_focus: false,
        accessible_name: translate('Quick Settings'),
      });
      setBinChild(quickSettingsButton, qsInner);
      if (typeof quickSettingsButton.connect === 'function' && options.onToggleQuickSettings) {
        const handler = options.onToggleQuickSettings;
        signals.push({
          actor: quickSettingsButton,
          id: quickSettingsButton.connect('clicked', () => {
            handler();
          }),
        });
      }
      statusCluster.add_child?.(quickSettingsButton);
    } else {
      statusLabel = new LabelCtor({ style_class: 'nasu-status-item', text: '' });
      statusCluster.add_child?.(statusLabel);
    }

    const clockLabel = new LabelCtor({ style_class: 'nasu-clock-label', text: '' });
    statusCluster.add_child?.(clockLabel);

    const daemonDot = new modules.St.BoxLayout({
      style_class: 'nasu-daemon-dot nasu-daemon-dot--offline',
      can_focus: false,
      accessible_name: translate('Offline'),
    });
    safeSetSize(daemonDot, 8, 8);
    statusCluster.add_child?.(daemonDot);

    let settingsButton: GjsActorLike | undefined;
    if (ButtonCtor) {
      settingsButton = new ButtonCtor({
        style_class: 'nasu-bar-icon-btn',
        reactive: true,
        track_hover: true,
        can_focus: false,
        accessible_name: translate('Settings'),
      });
      if (IconCtor) {
        setBinChild(
          settingsButton,
          new IconCtor({
            icon_name: 'preferences-system-symbolic',
            style_class: 'nasu-status-icon',
            icon_size: 14,
          }),
        );
      } else {
        settingsButton.label = '⚙';
      }
      if (typeof settingsButton.connect === 'function' && options.onOpenPreferences) {
        const handler = options.onOpenPreferences;
        signals.push({
          actor: settingsButton,
          id: settingsButton.connect('clicked', () => {
            handler();
          }),
        });
      }
      statusCluster.add_child?.(settingsButton);
    }

    rightBox.add_child?.(statusCluster);

    root.add_child?.(leftBox);
    root.add_child?.(centerBox);
    root.add_child?.(rightBox);

    return {
      root,
      affectsStruts: desiredStruts,
      signals,
      dynamicSignals,
      leftBox,
      centerBox,
      rightBox,
      workspacePill,
      workspaceDotsBox,
      workspaceLabel,
      activeAppLabel,
      islandCore,
      islandInner,
      inputSourceLabel,
      clockLabel,
      ...(btIcon ? { btIcon } : {}),
      ...(audioIcon ? { audioIcon } : {}),
      ...(batteryIcon ? { batteryIcon } : {}),
      ...(batteryLabel ? { batteryLabel } : {}),
      daemonDot,
      ...(statusLabel ? { statusLabel } : {}),
      ...(quickSettingsButton ? { quickSettingsButton } : {}),
      ...(settingsButton ? { settingsButton } : {}),
    };
  };

  const updateBarTreeContent = (
    tree: MountedBarTree,
    state: ShellRenderState,
    statusInfo: StatusBarRuntimeInfo,
  ): void => {
    const LabelCtor = modules.St.Label;
    const IconCtor = modules.St.Icon;

    // 1. Workspace pill dots (WP-4)
    if (tree.workspaceLabel) {
      tree.workspaceLabel.text = statusInfo.workspaceLabel;
    }
    if (tree.workspacePill) {
      tree.workspacePill.accessible_name = statusInfo.workspaceLabel;
    }
    if (tree.workspaceDotsBox) {
      tree.workspaceDotsBox.remove_all_children?.();
      const wsCount = Math.max(3, Math.min(6, statusInfo.workspaceCount ?? 4));
      const activeIdx = Math.max(0, Math.min(wsCount - 1, statusInfo.workspaceIndex ?? 0));
      for (let i = 0; i < wsCount; i += 1) {
        const isActive = i === activeIdx;
        const dot = new modules.St.BoxLayout({
          style_class: isActive ? 'nasu-ws-dot nasu-ws-dot--active' : 'nasu-ws-dot',
          can_focus: false,
          ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
        });
        safeSetSize(dot, isActive ? 18 : 5, isActive ? 6 : 5);
        tree.workspaceDotsBox.add_child?.(dot);
      }
    }

    if (tree.activeAppLabel) {
      tree.activeAppLabel.text = clampLabelText(statusInfo.activeAppLabel, 28);
    }
    if (tree.inputSourceLabel) {
      const code = (statusInfo.inputSourceLabel ?? statusInfo.languageLabel ?? 'vi').trim();
      tree.inputSourceLabel.text = code.length > 0 ? code.toLowerCase().slice(0, 4) : 'vi';
    }
    if (tree.clockLabel) {
      tree.clockLabel.text = statusInfo.clockLabel;
    }
    if (tree.daemonDot) {
      tree.daemonDot.style_class = state.ipcConnected
        ? 'nasu-daemon-dot nasu-daemon-dot--online'
        : 'nasu-daemon-dot nasu-daemon-dot--offline';
      tree.daemonDot.accessible_name = state.ipcConnected
        ? translate('Online')
        : translate('Offline');
    }
    if (tree.btIcon) {
      const hasBt = (statusInfo.bluetoothConnectedCount ?? 0) > 0;
      tree.btIcon.style_class = hasBt
        ? 'nasu-status-icon nasu-status-icon--active'
        : 'nasu-status-icon';
    }
    if (tree.audioIcon) {
      tree.audioIcon.icon_name = statusInfo.audioMuted
        ? 'audio-volume-muted-symbolic'
        : 'audio-volume-high-symbolic';
    }
    if (tree.batteryIcon) {
      tree.batteryIcon.icon_name = statusInfo.batteryCharging
        ? 'battery-good-charging-symbolic'
        : 'battery-good-symbolic';
    }
    if (tree.batteryLabel) {
      if (typeof statusInfo.batteryPercent === 'number' && Number.isFinite(statusInfo.batteryPercent)) {
        tree.batteryLabel.text = `${Math.round(statusInfo.batteryPercent)}%`;
        tree.batteryLabel.visible = true;
      } else {
        tree.batteryLabel.text = '';
        tree.batteryLabel.visible = false;
      }
    }
    if (tree.statusLabel) {
      tree.statusLabel.text = state.ipcConnected
        ? translate('Online')
        : translate('Offline');
    }
    if (tree.quickSettingsButton) {
      tree.quickSettingsButton.accessible_name = translate('Quick Settings');
    }
    if (tree.settingsButton) {
      tree.settingsButton.accessible_name = translate('Settings');
    }

    if (!tree.islandCore || !tree.islandInner || !LabelCtor) {
      return;
    }

    disconnectSignals(tree.dynamicSignals);
    tree.islandInner.remove_all_children?.();

    // 2. Inline HUD mode inside center Dynamic Island pill (WP-5)
    const activeHud =
      state.hud.visible && state.hud.style === 'inline' ? state.hud.active : null;
    if (activeHud) {
      tree.islandCore.style_class = 'nasu-island-core nasu-island-core--inline-hud';
      if (activeHud.kind === 'volume') {
        if (IconCtor) {
          tree.islandInner.add_child?.(
            new IconCtor({
              icon_name: resolveVolumeIconName(activeHud.muted, activeHud.level),
              style_class: activeHud.isBoosted
                ? 'nasu-hud-icon nasu-hud-icon--boost'
                : 'nasu-hud-icon',
              icon_size: 13,
            }),
          );
        }
        tree.islandInner.add_child?.(buildVolumeSegmentsBox(activeHud.pills, true));
        tree.islandInner.add_child?.(
          new LabelCtor({
            style_class: activeHud.isBoosted
              ? 'nasu-hud-value nasu-hud-value--boost nasu-hud-value--warning'
              : 'nasu-hud-value',
            text: activeHud.isBoosted
              ? `${activeHud.displayPercent}% !`
              : `${activeHud.displayPercent}%`,
          }),
        );
      } else {
        if (IconCtor) {
          tree.islandInner.add_child?.(
            new IconCtor({
              icon_name: 'display-brightness-symbolic',
              style_class: 'nasu-hud-icon',
              icon_size: 13,
            }),
          );
        }
        tree.islandInner.add_child?.(buildBrightnessCometBar(activeHud.level, 88));
        if (activeHud.precision === 'fine') {
          tree.islandInner.add_child?.(
            new LabelCtor({
              style_class: 'nasu-hud-fine-badge',
              text: '1/64',
            }),
          );
        }
        tree.islandInner.add_child?.(
          new LabelCtor({
            style_class: 'nasu-hud-value',
            text: `${activeHud.displayPercent}%`,
          }),
        );
      }
      return;
    }

    // 3. Live Activities inside center Dynamic Island pill (WP-4)
    const active = state.activities.enabled ? state.activities.active : null;
    if (active) {
      const presentationClass =
        active.presentation === 'expanded'
          ? 'nasu-activity-card--expanded'
          : 'nasu-activity-pill--compact';
      tree.islandCore.style_class = `nasu-island-core nasu-island-core--activity ${presentationClass}`;

      if (active.kind === 'media-peek') {
        const mediaView = options.widgetProvider?.getMediaView?.() ?? null;
        tree.islandInner.add_child?.(
          createMiniAlbumArt(active.leftWing.artUrl ?? mediaView?.artUrl),
        );
        tree.islandInner.add_child?.(
          new LabelCtor({
            style_class: 'nasu-activity-wing',
            text: clampLabelText(active.leftWing.label, 20),
          }),
        );
        tree.islandInner.add_child?.(createPillEqualizer(mediaView?.fftBands ?? []));
        const rightText = clampLabelText(active.rightWing.label, 14);
        if (rightText.length > 0) {
          tree.islandInner.add_child?.(
            new LabelCtor({
              style_class: 'nasu-activity-wing nasu-activity-wing--muted',
              text: rightText,
            }),
          );
        }
        return;
      }

      if (IconCtor) {
        tree.islandInner.add_child?.(
          new IconCtor({
            icon_name: active.leftWing.icon || 'view-grid-symbolic',
            style_class: 'nasu-island-core-icon',
            icon_size: 13,
          }),
        );
      }
      tree.islandInner.add_child?.(
        new LabelCtor({
          style_class:
            active.leftWing.accent === 'warning'
              ? 'nasu-activity-wing nasu-activity--warning'
              : 'nasu-activity-wing',
          text: clampLabelText(
            active.leftWing.detail
              ? `${active.leftWing.label} · ${active.leftWing.detail}`
              : active.leftWing.label,
            22,
          ),
        }),
      );

      const ringProgress = active.rightWing.progress;
      if (typeof ringProgress === 'number' && Number.isFinite(ringProgress)) {
        tree.islandInner.add_child?.(
          createMiniProgressRing(
            ringProgress,
            active.rightWing.accent === 'warning' || active.leftWing.accent === 'warning',
            tree.dynamicSignals,
          ),
        );
      } else {
        tree.islandInner.add_child?.(
          new LabelCtor({
            style_class: 'nasu-island-core-label',
            text: '•',
          }),
        );
      }

      tree.islandInner.add_child?.(
        new LabelCtor({
          style_class:
            active.rightWing.accent === 'warning'
              ? 'nasu-activity-wing nasu-activity--warning'
              : 'nasu-activity-wing',
          text: clampLabelText(
            active.rightWing.detail
              ? `${active.rightWing.label} ${active.rightWing.detail}`
              : active.rightWing.label,
            16,
          ),
        }),
      );
      return;
    }

    // 4. Idle / Playing media compact pill fallback or neutral nasuIsland pill
    const mediaView = options.widgetProvider?.getMediaView?.() ?? null;
    if (
      state.activities.enabled &&
      mediaView &&
      mediaView.hasTrack &&
      mediaView.playbackStatus === 'playing' &&
      !state.nook.router.isOpen
    ) {
      tree.islandCore.style_class =
        'nasu-island-core nasu-island-core--activity nasu-activity-pill--compact';
      tree.islandInner.add_child?.(createMiniAlbumArt(mediaView.artUrl));
      tree.islandInner.add_child?.(
        new LabelCtor({
          style_class: 'nasu-island-core-label',
          text: clampLabelText(mediaView.title, 18),
        }),
      );
      tree.islandInner.add_child?.(createPillEqualizer(mediaView.fftBands));
      return;
    }

    tree.islandCore.style_class = state.nook.router.isOpen
      ? 'nasu-island-core nasu-island-core--open'
      : 'nasu-island-core';
    if (IconCtor) {
      tree.islandInner.add_child?.(
        new IconCtor({
          icon_name: 'view-grid-symbolic',
          style_class: 'nasu-island-core-icon',
          icon_size: 13,
        }),
      );
    }
    tree.islandInner.add_child?.(
      new LabelCtor({
        style_class: 'nasu-island-core-label',
        text: state.nook.router.isOpen ? 'nasuIsland ▴' : 'nasuIsland ▾',
      }),
    );
  };

  const ensureNookTree = (): MountedNookTree | null => {
    const LabelCtor = modules.St.Label;
    if (!canBuildRichTree || !LabelCtor) {
      return null;
    }
    if (nookTree) {
      return nookTree;
    }

    const ButtonCtor = modules.St.Button;
    const IconCtor = modules.St.Icon;
    const ScrollViewCtor = modules.St.ScrollView;

    const root = new modules.St.BoxLayout({
      style_class: 'nasu-nook-panel',
      orientation: verticalOrientation,
      reactive: true,
      can_focus: false,
    });
    root.clip_to_allocation = true;

    // Specular top-rim highlight bar (WP-1, Aesthetic v3 neutral light edge)
    const topRim = new modules.St.BoxLayout({
      style_class: 'nasu-nook-top-rim',
      x_expand: true,
      can_focus: false,
    });
    safeSetSize(topRim, 1, 1);
    root.add_child?.(topRim);

    const headerRow = new modules.St.BoxLayout({
      style_class: 'nasu-nook-header',
      orientation: horizontalOrientation,
      x_expand: true,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });

    const tabsRow = new modules.St.BoxLayout({
      style_class: 'nasu-nook-tabs',
      orientation: horizontalOrientation,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });

    const tabButtons = new Map<
      OpenNookMode,
      { readonly actor: GjsActorLike; readonly labelKey: string }
    >();
    const staticSignals: TrackedActorSignal[] = [];

    for (const tab of NOOK_TAB_MODES) {
      const tabActor = ButtonCtor
        ? new ButtonCtor({
            style_class: 'nasu-nook-tab',
            label: translate(tab.labelKey),
            reactive: true,
            track_hover: true,
            can_focus: false,
          })
        : new LabelCtor({
            style_class: 'nasu-nook-tab',
            text: translate(tab.labelKey),
          });
      if (typeof tabActor.connect === 'function' && options.onSelectNookMode) {
        const handler = options.onSelectNookMode;
        const sigId = tabActor.connect('clicked', () => {
          handler(tab.mode);
        });
        staticSignals.push({ actor: tabActor, id: sigId });
      }
      tabButtons.set(tab.mode, { actor: tabActor, labelKey: tab.labelKey });
      tabsRow.add_child?.(tabActor);
    }

    const headerSpacer = new modules.St.BoxLayout({
      x_expand: true,
      can_focus: false,
    });

    const headerActions = new modules.St.BoxLayout({
      style_class: 'nasu-nook-header-actions',
      orientation: horizontalOrientation,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });

    // Compact status dot only — removes duplicated 'Trực tuyến'/'Ngoại tuyến' text pill (WP-1)
    const daemonDot = new modules.St.BoxLayout({
      style_class: 'nasu-daemon-dot nasu-daemon-dot--offline',
      can_focus: false,
      accessible_name: translate('Offline'),
    });
    safeSetSize(daemonDot, 8, 8);
    headerActions.add_child?.(daemonDot);

    let editModeButton: GjsActorLike | undefined;
    let settingsButton: GjsActorLike | undefined;
    let closeButton: GjsActorLike | undefined;

    if (ButtonCtor) {
      editModeButton = new ButtonCtor({
        style_class: 'nasu-nook-action-btn nasu-nook-edit-btn',
        reactive: true,
        track_hover: true,
        can_focus: false,
        accessible_name: translate('Edit layout'),
      });
      if (IconCtor) {
        setBinChild(
          editModeButton,
          new IconCtor({
            icon_name: 'document-edit-symbolic',
            style_class: 'nasu-action-icon',
            icon_size: 13,
          }),
        );
      } else {
        editModeButton.label = translate('Edit layout');
      }
      if (typeof editModeButton.connect === 'function' && options.onToggleEditMode) {
        const handler = options.onToggleEditMode;
        staticSignals.push({
          actor: editModeButton,
          id: editModeButton.connect('clicked', () => {
            handler();
          }),
        });
      }
      headerActions.add_child?.(editModeButton);

      settingsButton = new ButtonCtor({
        style_class: 'nasu-nook-action-btn',
        reactive: true,
        track_hover: true,
        can_focus: false,
        accessible_name: translate('Settings'),
      });
      if (IconCtor) {
        setBinChild(
          settingsButton,
          new IconCtor({
            icon_name: 'preferences-system-symbolic',
            style_class: 'nasu-action-icon',
            icon_size: 13,
          }),
        );
      } else {
        settingsButton.label = '⚙';
      }
      if (typeof settingsButton.connect === 'function' && options.onOpenPreferences) {
        const handler = options.onOpenPreferences;
        staticSignals.push({
          actor: settingsButton,
          id: settingsButton.connect('clicked', () => {
            handler();
          }),
        });
      }
      headerActions.add_child?.(settingsButton);

      closeButton = new ButtonCtor({
        style_class: 'nasu-nook-action-btn nasu-nook-close-btn',
        reactive: true,
        track_hover: true,
        can_focus: false,
        accessible_name: translate('Close'),
      });
      if (IconCtor) {
        setBinChild(
          closeButton,
          new IconCtor({
            icon_name: 'window-close-symbolic',
            style_class: 'nasu-action-icon',
            icon_size: 13,
          }),
        );
      } else {
        closeButton.label = '✕';
      }
      if (typeof closeButton.connect === 'function' && options.onCloseNook) {
        const handler = options.onCloseNook;
        staticSignals.push({
          actor: closeButton,
          id: closeButton.connect('clicked', () => {
            handler();
          }),
        });
      }
      headerActions.add_child?.(closeButton);
    }

    headerRow.add_child?.(tabsRow);
    headerRow.add_child?.(headerSpacer);
    headerRow.add_child?.(headerActions);

    const gridBox = new modules.St.BoxLayout({
      style_class: 'nasu-nook-grid',
      orientation: verticalOrientation,
      x_expand: true,
      y_expand: true,
      can_focus: false,
    });

    let scrollView: GjsActorLike | undefined;
    if (ScrollViewCtor) {
      const policyNever = modules.St.PolicyType?.NEVER ?? 2;
      const policyAuto = modules.St.PolicyType?.AUTOMATIC ?? 1;
      scrollView = new ScrollViewCtor({
        style_class: 'nasu-nook-scroll',
        x_expand: true,
        y_expand: true,
        hscrollbar_policy: policyNever,
        vscrollbar_policy: policyAuto,
        can_focus: false,
      });
      setBinChild(scrollView, gridBox);
    }

    root.add_child?.(headerRow);
    root.add_child?.(scrollView ?? gridBox);

    let backdrop: GjsActorLike | undefined;
    if (options.onOutsideClick) {
      backdrop = new modules.St.BoxLayout({
        style_class: 'nasu-nook-backdrop',
        reactive: true,
        can_focus: false,
        accessible_name: translate('Close'),
      });
      if (typeof backdrop.connect === 'function') {
        const outsideHandler = options.onOutsideClick;
        staticSignals.push({
          actor: backdrop,
          id: backdrop.connect('button-press-event', () => {
            outsideHandler();
            return modules.Clutter?.EVENT_STOP ?? true;
          }),
        });
      }
      modules.Main.layoutManager.addChrome(backdrop, {
        affectsStruts: false,
        trackFullscreen: true,
      });
    }

    modules.Main.layoutManager.addChrome(root, {
      affectsStruts: false,
      trackFullscreen: true,
    });

    nookTree = {
      ...(backdrop ? { backdrop } : {}),
      root,
      topRim,
      tabsRow,
      daemonDot,
      ...(editModeButton ? { editModeButton } : {}),
      ...(settingsButton ? { settingsButton } : {}),
      ...(closeButton ? { closeButton } : {}),
      ...(scrollView ? { scrollView } : {}),
      gridBox,
      tabButtons,
      staticSignals,
      bodySignals: [],
    };
    return nookTree;
  };

  const renderNookPanel = (state: ShellRenderState): void => {
    const LabelCtor = modules.St.Label;
    const ButtonCtor = modules.St.Button;
    if (!canBuildRichTree || !LabelCtor || !state.nook.router.isOpen) {
      closeNookAnimated();
      return;
    }

    const activeLayout = pickActiveMonitorLayout(state);
    if (!activeLayout) {
      destroyNookPanelImmediate();
      return;
    }

    const panel = ensureNookTree();
    if (!panel) {
      return;
    }

    const currentMode = state.nook.router.mode === 'closed' ? 'nook' : state.nook.router.mode;
    const isEditMode = currentMode === 'nook' && state.nook.grid.editMode;
    const enabledItems = state.nook.grid.items.filter((item) => item.visible);
    const hiddenItems = state.nook.grid.items.filter((item) => !item.visible);

    const targetWidth = currentMode === 'nook' && !isEditMode ? 676 : 680;
    const panelWidth = Math.min(targetWidth, Math.max(360, activeLayout.monitor.width - 32));
    const maxPanelHeight = Math.min(460, Math.max(220, activeLayout.monitor.height - 96));
    const panelHeight = computeNookPanelHeight(
      currentMode,
      isEditMode,
      enabledItems.length,
      hiddenItems.length,
      maxPanelHeight,
      Boolean(options.widgetProvider),
    );

    const minX = activeLayout.monitor.x + 12;
    const maxX = Math.max(minX, activeLayout.monitor.x + activeLayout.monitor.width - panelWidth - 12);
    const desiredX = Math.round(activeLayout.centerSlot.centerX - panelWidth / 2);
    const panelX = Math.max(minX, Math.min(maxX, desiredX));
    // Flush attachment right below the top bar (WP-1)
    const panelY = activeLayout.barBounds.y + activeLayout.barBounds.height;

    if (panel.backdrop) {
      const backdropY = activeLayout.barBounds.y + activeLayout.barBounds.height;
      const backdropHeight = Math.max(
        1,
        activeLayout.monitor.y + activeLayout.monitor.height - backdropY,
      );
      safeSetPosition(panel.backdrop, activeLayout.monitor.x, backdropY);
      safeSetSize(panel.backdrop, activeLayout.monitor.width, backdropHeight);
      panel.backdrop.opacity = 255;
      panel.backdrop.reactive = true;
      panel.backdrop.visible = true;
    }

    const panelClasses = [
      'nasu-nook-panel',
      activeLayout.material === 'classic'
        ? 'nasu-nook-panel--classic'
        : 'nasu-nook-panel--liquid-glass',
    ];
    if (currentMode === 'nook' && !isEditMode) {
      panelClasses.push('nasu-nook-panel--compact');
    }
    panel.root.style_class = panelClasses.join(' ');
    safeSetPosition(panel.root, panelX, panelY);
    safeSetSize(panel.root, panelWidth, panelHeight);
    syncBlurEffect(panel.root, activeLayout.material === 'liquid-glass', panelWidth, panelHeight);

    if (panel.scrollView) {
      const policyNever = modules.St.PolicyType?.NEVER ?? 2;
      const policyAuto = modules.St.PolicyType?.AUTOMATIC ?? 1;
      (panel.scrollView as { vscrollbar_policy?: number }).vscrollbar_policy =
        currentMode === 'nook' && !isEditMode ? policyNever : policyAuto;
    }

    if (panel.daemonDot) {
      panel.daemonDot.style_class = state.ipcConnected
        ? 'nasu-daemon-dot nasu-daemon-dot--online'
        : 'nasu-daemon-dot nasu-daemon-dot--offline';
      panel.daemonDot.accessible_name = state.ipcConnected
        ? translate('Online')
        : translate('Offline');
    }
    if (panel.editModeButton) {
      panel.editModeButton.style_class = isEditMode
        ? 'nasu-nook-action-btn nasu-nook-edit-btn nasu-nook-edit-btn--active'
        : 'nasu-nook-action-btn nasu-nook-edit-btn';
      panel.editModeButton.accessible_name = isEditMode
        ? translate('Done editing')
        : translate('Edit layout');
      panel.editModeButton.visible = currentMode === 'nook';
    }
    if (panel.settingsButton) {
      panel.settingsButton.accessible_name = translate('Settings');
    }
    if (panel.closeButton) {
      panel.closeButton.accessible_name = translate('Close');
    }

    for (const [tabMode, entry] of panel.tabButtons.entries()) {
      const translatedLabel = translate(entry.labelKey);
      if (typeof entry.actor.label === 'string') {
        entry.actor.label = translatedLabel;
      } else {
        entry.actor.text = translatedLabel;
      }
      entry.actor.style_class =
        tabMode === currentMode ? 'nasu-nook-tab nasu-nook-tab--active' : 'nasu-nook-tab';
    }

    panel.gridBox.style_class = isEditMode
      ? 'nasu-nook-grid nasu-nook-grid--edit'
      : 'nasu-nook-grid';

    disconnectSignals(panel.bodySignals);
    panel.gridBox.remove_all_children?.();

    const buildFallbackCard = (
      titleKey: string,
      widgetId: string,
      mounted: boolean,
      cardClasses: readonly string[],
    ): GjsActorLike => {
      const card = new modules.St.BoxLayout({
        style_class: cardClasses.join(' '),
        orientation: verticalOrientation,
        x_expand: true,
        can_focus: false,
      });
      card.add_child?.(
        new LabelCtor({
          style_class: 'nasu-nook-widget-title',
          text: translate(titleKey),
        }),
      );
      const summaryText =
        options.getWidgetSummary?.(widgetId) ?? (mounted ? translate('Active') : '');
      card.add_child?.(
        new LabelCtor({
          style_class: 'nasu-nook-widget-summary',
          text: summaryText,
        }),
      );
      return card;
    };

    const connectBodyButton = (button: GjsActorLike, handler: () => void): void => {
      if (typeof button.connect !== 'function') {
        return;
      }
      const stop = modules.Clutter?.EVENT_STOP ?? true;
      const propagate = modules.Clutter?.EVENT_PROPAGATE ?? false;
      let handledByPress = false;
      panel.bodySignals.push({
        actor: button,
        id: button.connect('notify::pressed', () => {
          const isPressed = (button as { readonly pressed?: boolean }).pressed === true;
          if (!isPressed || handledByPress) {
            return;
          }
          handledByPress = true;
          handler();
        }),
      });
      panel.bodySignals.push({
        actor: button,
        id: button.connect('button-press-event', (_actor, rawEvent) => {
          const event = rawEvent as { readonly get_button?: () => number } | null | undefined;
          const btn = event?.get_button?.();
          if (typeof btn === 'number' && btn !== 1) {
            return propagate;
          }
          if (handledByPress) {
            return stop;
          }
          handledByPress = true;
          handler();
          return stop;
        }),
      });
      panel.bodySignals.push({
        actor: button,
        id: button.connect('clicked', () => {
          if (handledByPress) {
            handledByPress = false;
            return;
          }
          handler();
        }),
      });
    };

    if (currentMode === 'nook' && isEditMode) {
      // WP-7: Direct Nook Edit Mode (red remove badges, left/right reorder buttons, dashed + Add slots)
      for (let i = 0; i < enabledItems.length; i += 3) {
        const chunk = enabledItems.slice(i, i + 3);
        const row = new modules.St.BoxLayout({
          style_class: 'nasu-nook-grid-row',
          orientation: horizontalOrientation,
          x_expand: true,
          can_focus: false,
        });
        for (const item of chunk) {
          const idx = enabledItems.indexOf(item);
          const editCard = new modules.St.BoxLayout({
            style_class:
              state.nook.grid.draggingId === item.id
                ? 'nasu-nook-edit-card nasu-nook-widget-card--dragging'
                : 'nasu-nook-edit-card',
            orientation: verticalOrientation,
            x_expand: true,
            can_focus: false,
          });
          const topBar = new modules.St.BoxLayout({
            style_class: 'nasu-edit-card-top',
            orientation: horizontalOrientation,
            x_expand: true,
            can_focus: false,
            ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
          });
          const titleLabel = new LabelCtor({
            style_class: 'nasu-nook-widget-title',
            text: `#${idx + 1} ${translate(item.titleKey)}`,
            x_expand: true,
          });
          topBar.add_child?.(titleLabel);

          if (ButtonCtor && options.onToggleWidgetVisible) {
            const removeBtn = new ButtonCtor({
              style_class: 'nasu-edit-remove-btn',
              label: '−',
              reactive: true,
              track_hover: true,
              can_focus: false,
              accessible_name: translate('Remove'),
            });
            const toggleFn = options.onToggleWidgetVisible;
            const widgetId = item.id;
            connectBodyButton(removeBtn, () => {
              toggleFn(widgetId);
            });
            topBar.add_child?.(removeBtn);
          }
          editCard.add_child?.(topBar);

          if (ButtonCtor && options.onReorderWidget) {
            const controls = new modules.St.BoxLayout({
              style_class: 'nasu-edit-card-controls',
              orientation: horizontalOrientation,
              can_focus: false,
            });
            const reorderFn = options.onReorderWidget;
            const widgetId = item.id;
            const leftBtn = new ButtonCtor({
              style_class: 'nasu-mini-btn nasu-edit-move-btn',
              label: '◀',
              reactive: idx > 0,
              track_hover: true,
              can_focus: false,
              accessible_name: translate('Move left'),
            });
            if (idx > 0) {
              connectBodyButton(leftBtn, () => {
                reorderFn(widgetId, idx - 1);
              });
            }
            const rightBtn = new ButtonCtor({
              style_class: 'nasu-mini-btn nasu-edit-move-btn',
              label: '▶',
              reactive: idx < enabledItems.length - 1,
              track_hover: true,
              can_focus: false,
              accessible_name: translate('Move right'),
            });
            if (idx < enabledItems.length - 1) {
              connectBodyButton(rightBtn, () => {
                reorderFn(widgetId, idx + 1);
              });
            }
            controls.add_child?.(leftBtn);
            controls.add_child?.(rightBtn);
            editCard.add_child?.(controls);
          }
          row.add_child?.(editCard);
        }
        panel.gridBox.add_child?.(row);
      }

      if (hiddenItems.length > 0) {
        const addRow = new modules.St.BoxLayout({
          style_class: 'nasu-edit-add-row',
          orientation: horizontalOrientation,
          x_expand: true,
          can_focus: false,
        });
        for (const hidden of hiddenItems) {
          const labelText = `${translate('+ Add')} ${translate(hidden.titleKey)}`;
          if (ButtonCtor && options.onToggleWidgetVisible) {
            const addBtn = new ButtonCtor({
              style_class: 'nasu-edit-add-slot',
              label: labelText,
              reactive: true,
              track_hover: true,
              can_focus: false,
              x_expand: true,
            });
            const toggleFn = options.onToggleWidgetVisible;
            const widgetId = hidden.id;
            connectBodyButton(addBtn, () => {
              toggleFn(widgetId);
            });
            addRow.add_child?.(addBtn);
          } else {
            addRow.add_child?.(
              new LabelCtor({
                style_class: 'nasu-edit-add-slot',
                text: labelText,
              }),
            );
          }
        }
        panel.gridBox.add_child?.(addRow);
      }
    } else if (currentMode === 'nook') {
      // WP-1: Compact 1-row 3-column weighted Island layout (Media+FFT | Pulse | Timer) with VDividers
      const renderEnv = {
        modules,
        translate,
        signals: panel.bodySignals,
        expanded: false,
      };
      const columnIds = resolveCompactNookColumnIds(enabledItems.map((item) => item.id));
      const row = new modules.St.BoxLayout({
        style_class: 'nasu-nook-grid-row nasu-nook-compact-row',
        orientation: horizontalOrientation,
        x_expand: true,
        y_expand: true,
        can_focus: false,
      });

      const innerWidth = Math.max(300, panelWidth - 28 - Math.max(0, columnIds.length - 1) * 15);
      const totalWeight = columnIds.reduce(
        (acc, id) => acc + (COMPACT_NOOK_COLUMN_WEIGHTS[id] ?? 1.0),
        0,
      );

      for (let i = 0; i < columnIds.length; i += 1) {
        const widgetId = columnIds[i];
        if (!widgetId) {
          continue;
        }
        if (i > 0) {
          const divider = new modules.St.BoxLayout({
            style_class: 'nasu-nook-vdivider',
            y_expand: true,
            can_focus: false,
          });
          safeSetSize(divider, 1, 132);
          row.add_child?.(divider);
        }

        const item = state.nook.grid.items.find((entry) => entry.id === widgetId);
        const cardClasses = [
          'nasu-nook-widget-card',
          'nasu-nook-widget-card--compact',
          `nasu-nook-col--${widgetId}`,
        ];
        const richCard = options.widgetProvider
          ? buildInteractiveWidgetCard(renderEnv, options.widgetProvider, widgetId, cardClasses)
          : null;
        const card =
          richCard ??
          buildFallbackCard(
            item?.titleKey ?? widgetId,
            widgetId,
            item?.mounted ?? false,
            cardClasses,
          );
        const weight = COMPACT_NOOK_COLUMN_WEIGHTS[widgetId] ?? 1.0;
        const colWidth = Math.max(110, Math.floor((innerWidth * weight) / Math.max(0.1, totalWeight)));
        card.style = `${card.style ? `${card.style} ` : ''}width: ${colWidth}px;`;
        row.add_child?.(card);
      }

      panel.gridBox.add_child?.(row);
    } else {
      const dedicatedIds = getDedicatedTabWidgetIds(currentMode);
      const renderEnv = {
        modules,
        translate,
        signals: panel.bodySignals,
        expanded: true,
      };
      for (const widgetId of dedicatedIds) {
        const cardClasses = ['nasu-nook-widget-card', 'nasu-nook-widget-card--expanded'];
        const richCard = options.widgetProvider
          ? buildInteractiveWidgetCard(renderEnv, options.widgetProvider, widgetId, cardClasses)
          : null;
        if (richCard) {
          panel.gridBox.add_child?.(richCard);
        } else {
          const item = state.nook.grid.items.find((entry) => entry.id === widgetId);
          panel.gridBox.add_child?.(
            buildFallbackCard(
              item?.titleKey ?? widgetId,
              widgetId,
              item?.mounted ?? false,
              cardClasses,
            ),
          );
        }
      }
    }

    if (!nookIsVisiblyOpen) {
      nookIsVisiblyOpen = true;
      nookAnimToken += 1;
      try {
        panel.root.remove_all_transitions?.();
      } catch {
        // Ignore on mocks.
      }
      applyPivot(panel.root, 0.5, 0);
      if (typeof panel.root.ease === 'function') {
        panel.root.opacity = 0;
        panel.root.scale_x = 0.94;
        panel.root.scale_y = 0.86;
        panel.root.translation_y = -8;
        panel.root.visible = true;
        try {
          panel.root.ease({
            opacity: 255,
            scale_x: 1,
            scale_y: 1,
            translation_y: 0,
            duration: 240,
            mode:
              modules.Clutter?.AnimationMode?.EASE_OUT_BACK ??
              modules.Clutter?.AnimationMode?.EASE_OUT_EXPO ??
              DEFAULT_EASE_OUT_BACK,
          });
        } catch {
          panel.root.opacity = 255;
          panel.root.scale_x = 1;
          panel.root.scale_y = 1;
          panel.root.translation_y = 0;
        }
      } else {
        panel.root.opacity = 255;
        panel.root.scale_x = 1;
        panel.root.scale_y = 1;
        panel.root.translation_y = 0;
        panel.root.visible = true;
      }
    } else {
      panel.root.visible = true;
    }

    const nextBounds: SeamlessBarSlotLayout = {
      x: panelX,
      y: panelY,
      width: panelWidth,
      height: panelHeight,
    };
    if (
      !lastNookBounds ||
      lastNookBounds.x !== nextBounds.x ||
      lastNookBounds.y !== nextBounds.y ||
      lastNookBounds.width !== nextBounds.width ||
      lastNookBounds.height !== nextBounds.height
    ) {
      lastNookBounds = nextBounds;
      options.onNookBoundsChange?.(nextBounds);
    }
  };

  const renderHudOverlay = (state: ShellRenderState): void => {
    const LabelCtor = modules.St.Label;
    const IconCtor = modules.St.Icon;
    const activeHud = state.hud.visible ? state.hud.active : null;
    // Inline HUD is rendered inside the center Dynamic Island pill; tear down any floating pill.
    if (!canBuildRichTree || !LabelCtor || !activeHud || state.hud.style === 'inline') {
      destroyHudActor();
      return;
    }

    const preferredConnector =
      activeHud.kind === 'brightness' ? activeHud.monitorConnector : undefined;
    const targetLayout = pickActiveMonitorLayout(state, preferredConnector);
    if (!targetLayout) {
      destroyHudActor();
      return;
    }

    const animateIn = !hudWasVisible;
    if (hudActor) {
      safeRemoveChromeAndDestroy(hudActor);
      hudActor = null;
    }

    const pill = new modules.St.BoxLayout({
      style_class:
        targetLayout.material === 'classic'
          ? 'nasu-hud-pill nasu-hud-pill--classic'
          : 'nasu-hud-pill nasu-hud-pill--liquid-glass',
      orientation: horizontalOrientation,
      reactive: false,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });

    if (activeHud.kind === 'volume') {
      if (IconCtor) {
        pill.add_child?.(
          new IconCtor({
            icon_name: resolveVolumeIconName(activeHud.muted, activeHud.level),
            style_class: activeHud.isBoosted
              ? 'nasu-hud-icon nasu-hud-icon--boost'
              : 'nasu-hud-icon',
            icon_size: 16,
          }),
        );
      } else {
        pill.add_child?.(
          new LabelCtor({
            style_class: 'nasu-hud-label',
            text: activeHud.muted ? translate('Muted') : translate('Volume'),
          }),
        );
      }

      pill.add_child?.(buildVolumeSegmentsBox(activeHud.pills, false));

      const valueClass = activeHud.isBoosted
        ? 'nasu-hud-value nasu-hud-value--boost nasu-hud-value--warning'
        : 'nasu-hud-value';
      const valueText = activeHud.isBoosted
        ? `${activeHud.displayPercent}% !`
        : `${activeHud.displayPercent}%`;
      pill.add_child?.(new LabelCtor({ style_class: valueClass, text: valueText }));
    } else {
      if (IconCtor) {
        pill.add_child?.(
          new IconCtor({
            icon_name: 'display-brightness-symbolic',
            style_class: 'nasu-hud-icon',
            icon_size: 16,
          }),
        );
      } else {
        pill.add_child?.(
          new LabelCtor({
            style_class: 'nasu-hud-label',
            text: translate('Brightness'),
          }),
        );
      }

      pill.add_child?.(buildBrightnessCometBar(activeHud.level, 176));

      if (activeHud.precision === 'fine') {
        pill.add_child?.(
          new LabelCtor({
            style_class: 'nasu-hud-fine-badge',
            text: '1/64',
          }),
        );
      }

      pill.add_child?.(
        new LabelCtor({
          style_class: 'nasu-hud-value',
          text: `${activeHud.displayPercent}%`,
        }),
      );
    }

    const hudWidth = 286;
    const hudHeight = 38;
    const hudX = Math.round(targetLayout.centerSlot.centerX - hudWidth / 2);
    const hudY = targetLayout.barBounds.y + targetLayout.barBounds.height + 10;
    safeSetPosition(pill, hudX, hudY);
    safeSetSize(pill, hudWidth, hudHeight);
    syncBlurEffect(pill, targetLayout.material === 'liquid-glass', hudWidth, hudHeight);

    modules.Main.layoutManager.addChrome(pill, {
      affectsStruts: false,
      trackFullscreen: true,
    });

    if (animateIn && typeof pill.ease === 'function') {
      pill.opacity = 0;
      pill.translation_y = -8;
      pill.visible = true;
      try {
        pill.ease({
          opacity: 255,
          translation_y: 0,
          duration: 160,
          mode:
            modules.Clutter?.AnimationMode?.EASE_OUT_QUAD ??
            modules.Clutter?.AnimationMode?.EASE_OUT_EXPO ??
            DEFAULT_EASE_OUT_QUAD,
        });
      } catch {
        pill.opacity = 255;
        pill.translation_y = 0;
      }
    } else {
      pill.visible = true;
    }

    hudActor = pill;
    hudWasVisible = true;
  };

  return {
    getMonitors(): readonly MonitorGeometry[] {
      const rawMonitors = modules.Main.layoutManager.monitors ?? [];
      return rawMonitors.map((monitor, idx) => {
        const index = monitor.index ?? idx;
        const explicitConnector =
          typeof monitor.connector === 'string' && monitor.connector.trim().length > 0
            ? monitor.connector.trim()
            : null;
        const connector =
          explicitConnector ??
          options.connectorResolver?.(index) ??
          (index === 0 ? 'eDP-1' : `DP-${index + 1}`);
        return {
          index,
          connector,
          x: monitor.x,
          y: monitor.y,
          width: monitor.width,
          height: monitor.height,
          scale: monitor.geometry_scale ?? 1,
          isPrimary: index === modules.Main.layoutManager.primaryIndex,
        };
      });
    },

    getTopPanelHeight(): number {
      if (options.getTopPanelHeight) {
        const measured = options.getTopPanelHeight();
        return Number.isFinite(measured) && measured > 0 ? Math.round(measured) : 0;
      }
      const panelBox = modules.Main.layoutManager.panelBox;
      if (!panelBox) {
        return 0;
      }
      if (
        typeof panelBox.height === 'number' &&
        Number.isFinite(panelBox.height) &&
        panelBox.height > 0
      ) {
        return Math.round(panelBox.height);
      }
      return SEAMLESS_TOP_BAR_HEIGHT_PX;
    },

    render(state: ShellRenderState): void {
      if (disposed) {
        return;
      }
      const statusInfo = options.getStatusBarInfo?.() ?? defaultStatusBarInfo();
      const nextConnectors = new Set<string>();
      for (const layout of state.monitors) {
        const connector = layout.monitor.connector;
        nextConnectors.add(connector);
        let tree = barTrees.get(connector);
        if (!tree) {
          tree = createBarTree(layout);
          barTrees.set(connector, tree);
        } else {
          const desiredStruts = layout.topBarMode === 'seamless-full-width';
          if (tree.affectsStruts !== desiredStruts) {
            try {
              modules.Main.layoutManager.removeChrome(tree.root);
            } catch {
              // Ignore if not currently registered.
            }
            modules.Main.layoutManager.addChrome(tree.root, {
              affectsStruts: desiredStruts,
              trackFullscreen: true,
            });
            tree.affectsStruts = desiredStruts;
          }
        }
        tree.root.style_class = layout.styleClasses.join(' ');
        safeSetPosition(tree.root, layout.barBounds.x, layout.barBounds.y);
        safeSetSize(tree.root, layout.barBounds.width, layout.barBounds.height);
        if (tree.leftBox && tree.rightBox) {
          const sideWidth = Math.max(120, Math.floor(layout.barBounds.width * 0.32));
          safeSetSize(tree.leftBox, sideWidth, layout.barBounds.height);
          safeSetSize(tree.rightBox, sideWidth, layout.barBounds.height);
        }
        tree.root.visible = layout.barVisible;
        updateBarTreeContent(tree, state, statusInfo);
      }

      for (const existing of [...barTrees.keys()]) {
        if (!nextConnectors.has(existing)) {
          destroyConnectorActor(existing);
        }
      }

      renderNookPanel(state);
      renderHudOverlay(state);
    },

    getMountedConnectors(): readonly string[] {
      return [...barTrees.keys()];
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const connector of [...barTrees.keys()]) {
        destroyConnectorActor(connector);
      }
      destroyNookPanelImmediate();
      destroyHudActor();
    },
  };
}
