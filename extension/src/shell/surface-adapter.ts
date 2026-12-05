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
  getDedicatedTabWidgetIds,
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
  pivot_point?: unknown;
  clip_to_allocation?: boolean;
  x_expand?: boolean;
  y_expand?: boolean;
  x_align?: number;
  y_align?: number;
  clutter_text?: { ellipsize?: number };
  set_position(x: number, y: number): void;
  set_size(width: number, height: number): void;
  set_child?(child: GjsActorLike | null): void;
  add_child?(child: GjsActorLike): void;
  remove_child?(child: GjsActorLike): void;
  remove_all_children?(): void;
  get_children?(): readonly GjsActorLike[];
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
  readonly EASE_OUT_EXPO?: number;
  readonly EASE_OUT_QUAD?: number;
  readonly EASE_IN_QUAD?: number;
}

export interface GjsClutterActorAlignLike {
  readonly FILL?: number;
  readonly START?: number;
  readonly CENTER?: number;
  readonly END?: number;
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

export interface GjsShellRuntimeModules {
  readonly St: {
    readonly BoxLayout: GjsStBoxLayoutCtor;
    readonly Label?: GjsStLabelCtor;
    readonly Button?: GjsStButtonCtor;
    readonly Icon?: GjsStIconCtor;
    readonly ScrollView?: GjsStScrollViewCtor;
    readonly PolicyType?: GjsStPolicyTypeLike;
  };
  readonly Main: {
    readonly layoutManager: GjsLayoutManagerLike;
  };
  readonly Clutter?: {
    readonly Orientation?: GjsClutterOrientationLike;
    readonly AnimationMode?: GjsClutterAnimationModeLike;
    readonly ActorAlign?: GjsClutterActorAlignLike;
  };
  readonly Graphene?: GjsGrapheneLike;
  readonly Pango?: GjsPangoLike;
  readonly Shell?: GjsShellBlurLike;
  readonly hasShellGlobal?: boolean;
}

export interface StatusBarRuntimeInfo {
  readonly workspaceLabel: string;
  readonly activeAppLabel: string;
  readonly clockLabel: string;
  readonly languageLabel: string;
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
  readonly onCloseNook?: () => void;
  readonly onOutsideClick?: () => void;
  readonly onTopBarPointerLeave?: () => void;
  readonly onOpenPreferences?: () => void;
  readonly onToggleOverview?: () => void;
  readonly onToggleQuickSettings?: () => void;
  readonly onNookBoundsChange?: (bounds: SeamlessBarSlotLayout | null) => void;
}

const NOOK_TAB_MODES: readonly { readonly mode: OpenNookMode; readonly labelKey: string }[] = [
  { mode: 'nook', labelKey: 'Nook' },
  { mode: 'music', labelKey: 'Media' },
  { mode: 'tray', labelKey: 'File Tray' },
  { mode: 'mixer', labelKey: 'Volume Mixer' },
  { mode: 'timer', labelKey: 'Timer' },
] as const;

const LIQUID_GLASS_BLUR_EFFECT_NAME = 'nasu-liquid-glass-blur';
const DEFAULT_EASE_OUT_EXPO = 18;
const DEFAULT_EASE_OUT_QUAD = 3;
const DEFAULT_EASE_IN_QUAD = 2;

interface MountedBarTree {
  readonly root: GjsActorLike;
  affectsStruts: boolean;
  readonly signals: TrackedActorSignal[];
  readonly leftBox?: GjsActorLike;
  readonly centerBox?: GjsActorLike;
  readonly rightBox?: GjsActorLike;
  readonly workspacePill?: GjsActorLike;
  readonly workspaceLabel?: GjsActorLike;
  readonly activeAppLabel?: GjsActorLike;
  readonly islandCore?: GjsActorLike;
  readonly islandIcon?: GjsActorLike;
  readonly leftWingLabel?: GjsActorLike;
  readonly coreLabel?: GjsActorLike;
  readonly rightWingLabel?: GjsActorLike;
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
  readonly tabsRow: GjsActorLike;
  readonly daemonStatusPill?: GjsActorLike;
  readonly settingsButton?: GjsActorLike;
  readonly closeButton?: GjsActorLike;
  readonly scrollView?: GjsActorLike;
  readonly gridBox: GjsActorLike;
  readonly tabButtons: ReadonlyMap<OpenNookMode, { readonly actor: GjsActorLike; readonly labelKey: string }>;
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
    activeAppLabel: 'Desktop',
    clockLabel: `${hh}:${mm}`,
    languageLabel: 'vi',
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
  visibleCount: number,
  maxPanelHeight: number,
  hasRichWidgets: boolean,
): number {
  let desiredHeight: number;
  if (mode === 'nook') {
    const rows = Math.max(1, Math.ceil(Math.max(1, visibleCount) / 2));
    desiredHeight = hasRichWidgets ? 86 + rows * 158 : 76 + rows * 96;
  } else if (mode === 'timer') {
    desiredHeight = 290;
  } else if (mode === 'music') {
    desiredHeight = 350;
  } else {
    desiredHeight = 360;
  }
  return Math.min(maxPanelHeight, Math.max(220, desiredHeight));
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
        radius: 24,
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
        translation_y: -10,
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
    const ButtonCtor = modules.St.Button;
    const IconCtor = modules.St.Icon;

    if (!canBuildRichTree || !LabelCtor || typeof root.add_child !== 'function') {
      return { root, affectsStruts: desiredStruts, signals };
    }

    // Left cluster: Workspace pill button + focused app name
    const leftBox = new modules.St.BoxLayout({
      style_class: 'nasu-top-bar-left',
      orientation: horizontalOrientation,
      clip_to_allocation: true,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });

    const workspaceLabel = new LabelCtor({
      style_class: 'nasu-workspace-pill-label',
      text: 'WS 1',
    });
    let workspacePill: GjsActorLike;
    if (ButtonCtor) {
      workspacePill = new ButtonCtor({
        style_class: 'nasu-workspace-pill',
        reactive: true,
        track_hover: true,
        can_focus: false,
      });
      setBinChild(workspacePill, workspaceLabel);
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
      workspacePill = workspaceLabel;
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

    // Center cluster: Interactive Dynamic Island Pill button (true screen-center)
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
    const islandIcon = IconCtor
      ? new IconCtor({
          icon_name: 'view-grid-symbolic',
          style_class: 'nasu-island-core-icon',
          icon_size: 13,
        })
      : undefined;
    const leftWingLabel = new LabelCtor({ style_class: 'nasu-activity-wing', text: '' });
    const coreLabel = new LabelCtor({ style_class: 'nasu-island-core-label', text: 'nasuIsland' });
    const rightWingLabel = new LabelCtor({ style_class: 'nasu-activity-wing', text: '' });
    leftWingLabel.visible = false;
    rightWingLabel.visible = false;

    if (islandIcon) {
      islandInner.add_child?.(islandIcon);
    }
    islandInner.add_child?.(leftWingLabel);
    islandInner.add_child?.(coreLabel);
    islandInner.add_child?.(rightWingLabel);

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
    } else {
      islandCore = islandInner;
      islandCore.style_class = 'nasu-island-core';
    }
    centerBox.add_child?.(islandCore);

    // Right cluster: Quick Settings icons + clock + daemon dot + Settings gear button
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
      leftBox,
      centerBox,
      rightBox,
      workspacePill,
      workspaceLabel,
      activeAppLabel,
      islandCore,
      ...(islandIcon ? { islandIcon } : {}),
      leftWingLabel,
      coreLabel,
      rightWingLabel,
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
    if (tree.workspaceLabel) {
      tree.workspaceLabel.text = statusInfo.workspaceLabel;
    }
    if (tree.activeAppLabel) {
      tree.activeAppLabel.text = clampLabelText(statusInfo.activeAppLabel, 28);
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

    if (!tree.islandCore || !tree.leftWingLabel || !tree.coreLabel || !tree.rightWingLabel) {
      return;
    }

    const active = state.activities.enabled ? state.activities.active : null;
    if (active) {
      const presentationClass =
        active.presentation === 'expanded'
          ? 'nasu-activity-card--expanded'
          : 'nasu-activity-pill--compact';
      tree.islandCore.style_class = `nasu-island-core nasu-island-core--activity ${presentationClass}`;
      if (tree.islandIcon) {
        tree.islandIcon.icon_name = active.leftWing.icon || 'view-grid-symbolic';
      }
      tree.leftWingLabel.text = clampLabelText(
        active.leftWing.detail
          ? `${active.leftWing.label} · ${active.leftWing.detail}`
          : active.leftWing.label,
        26,
      );
      tree.leftWingLabel.style_class =
        active.leftWing.accent === 'warning'
          ? 'nasu-activity-wing nasu-activity--warning'
          : 'nasu-activity-wing';
      tree.leftWingLabel.visible = true;

      tree.coreLabel.text = '•';

      tree.rightWingLabel.text = clampLabelText(
        active.rightWing.detail
          ? `${active.rightWing.label} ${active.rightWing.detail}`
          : active.rightWing.label,
        18,
      );
      tree.rightWingLabel.style_class =
        active.rightWing.accent === 'warning'
          ? 'nasu-activity-wing nasu-activity--warning'
          : 'nasu-activity-wing';
      tree.rightWingLabel.visible = true;
    } else {
      tree.islandCore.style_class = state.nook.router.isOpen
        ? 'nasu-island-core nasu-island-core--open'
        : 'nasu-island-core';
      if (tree.islandIcon) {
        tree.islandIcon.icon_name = 'view-grid-symbolic';
      }
      tree.leftWingLabel.text = '';
      tree.leftWingLabel.visible = false;
      tree.coreLabel.text = state.nook.router.isOpen ? 'nasuIsland ▴' : 'nasuIsland ▾';
      tree.rightWingLabel.text = '';
      tree.rightWingLabel.visible = false;
    }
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
      x_expand: true,
      can_focus: false,
    });

    const tabButtons = new Map<OpenNookMode, { readonly actor: GjsActorLike; readonly labelKey: string }>();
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

    const headerActions = new modules.St.BoxLayout({
      style_class: 'nasu-nook-header-actions',
      orientation: horizontalOrientation,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });

    const daemonStatusPill = new LabelCtor({
      style_class: 'nasu-daemon-pill nasu-daemon-pill--offline',
      text: translate('Offline'),
    });
    headerActions.add_child?.(daemonStatusPill);

    let settingsButton: GjsActorLike | undefined;
    let closeButton: GjsActorLike | undefined;
    if (ButtonCtor) {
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
            icon_size: 14,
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
            icon_size: 14,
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
    headerRow.add_child?.(headerActions);

    const gridBox = new modules.St.BoxLayout({
      style_class: 'nasu-nook-grid',
      orientation: verticalOrientation,
      x_expand: true,
      can_focus: false,
    });

    root.add_child?.(headerRow);

    let scrollView: GjsActorLike | undefined;
    if (ScrollViewCtor) {
      scrollView = new ScrollViewCtor({
        style_class: 'nasu-nook-scroll',
        hscrollbar_policy: modules.St.PolicyType?.NEVER ?? 2,
        vscrollbar_policy: modules.St.PolicyType?.AUTOMATIC ?? 1,
        overlay_scrollbars: true,
        x_expand: true,
        y_expand: true,
        can_focus: false,
      });
      setBinChild(scrollView, gridBox);
      root.add_child?.(scrollView);
    } else {
      root.add_child?.(gridBox);
    }

    let backdrop: GjsActorLike | undefined;
    if (options.onOutsideClick) {
      backdrop = new modules.St.BoxLayout({
        style_class: 'nasu-nook-backdrop',
        reactive: true,
        can_focus: false,
      });
      // Keep actor opacity non-zero (CSS paints 0.01 alpha) so Clutter-18 picking
      // reliably captures Wayland outside clicks above focused client windows.
      backdrop.opacity = 255;
      const outsideHandler = options.onOutsideClick;
      if (typeof backdrop.connect === 'function') {
        staticSignals.push({
          actor: backdrop,
          id: backdrop.connect('button-press-event', () => {
            outsideHandler();
            return true;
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
      tabsRow,
      daemonStatusPill,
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
    const visibleItems = state.nook.grid.items.filter(
      (item) => item.visible || state.nook.grid.editMode,
    );

    const panelWidth = Math.min(720, Math.max(360, activeLayout.monitor.width - 32));
    const maxPanelHeight = Math.min(560, Math.max(320, activeLayout.monitor.height - 96));
    const panelHeight = computeNookPanelHeight(
      currentMode,
      visibleItems.length,
      maxPanelHeight,
      Boolean(options.widgetProvider),
    );

    const minX = activeLayout.monitor.x + 12;
    const maxX = Math.max(minX, activeLayout.monitor.x + activeLayout.monitor.width - panelWidth - 12);
    const desiredX = Math.round(activeLayout.centerSlot.centerX - panelWidth / 2);
    const panelX = Math.max(minX, Math.min(maxX, desiredX));
    const panelY = activeLayout.barBounds.y + activeLayout.barBounds.height + 6;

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

    panel.root.style_class =
      activeLayout.material === 'classic'
        ? 'nasu-nook-panel nasu-nook-panel--classic'
        : 'nasu-nook-panel nasu-nook-panel--liquid-glass';
    safeSetPosition(panel.root, panelX, panelY);
    safeSetSize(panel.root, panelWidth, panelHeight);
    syncBlurEffect(panel.root, activeLayout.material === 'liquid-glass', panelWidth, panelHeight);

    if (panel.daemonStatusPill) {
      panel.daemonStatusPill.text = state.ipcConnected ? translate('Online') : translate('Offline');
      panel.daemonStatusPill.style_class = state.ipcConnected
        ? 'nasu-daemon-pill nasu-daemon-pill--online'
        : 'nasu-daemon-pill nasu-daemon-pill--offline';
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

    panel.gridBox.style_class = state.nook.grid.editMode
      ? 'nasu-nook-grid nasu-nook-grid--edit'
      : 'nasu-nook-grid';

    disconnectSignals(panel.bodySignals);
    panel.gridBox.remove_all_children?.();

    const buildFallbackCard = (titleKey: string, widgetId: string, mounted: boolean, cardClasses: readonly string[]): GjsActorLike => {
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

    if (currentMode === 'nook') {
      const renderEnv = {
        modules,
        translate,
        signals: panel.bodySignals,
        expanded: false,
      };
      for (let i = 0; i < visibleItems.length; i += 2) {
        const pair = visibleItems.slice(i, i + 2);
        const row = new modules.St.BoxLayout({
          style_class: 'nasu-nook-grid-row',
          orientation: horizontalOrientation,
          x_expand: true,
          can_focus: false,
        });
        const rowLayout = (row as { layout_manager?: { homogeneous?: boolean } }).layout_manager;
        if (pair.length === 2 && rowLayout && typeof rowLayout === 'object') {
          rowLayout.homogeneous = true;
        }
        for (const item of pair) {
          const cardClasses = ['nasu-nook-widget-card'];
          if (state.nook.grid.draggingId === item.id) {
            cardClasses.push('nasu-nook-widget-card--dragging');
          }
          if (!item.visible) {
            cardClasses.push('nasu-nook-widget-card--hidden');
          }
          const richCard = options.widgetProvider
            ? buildInteractiveWidgetCard(renderEnv, options.widgetProvider, item.id, cardClasses)
            : null;
          row.add_child?.(
            richCard ?? buildFallbackCard(item.titleKey, item.id, item.mounted, cardClasses),
          );
        }
        panel.gridBox.add_child?.(row);
      }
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
        panel.root.scale_y = 0.88;
        panel.root.translation_y = -12;
        panel.root.visible = true;
        try {
          panel.root.ease({
            opacity: 255,
            scale_x: 1,
            scale_y: 1,
            translation_y: 0,
            duration: 220,
            mode: modules.Clutter?.AnimationMode?.EASE_OUT_EXPO ?? DEFAULT_EASE_OUT_EXPO,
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
    const activeHud = state.hud.visible ? state.hud.active : null;
    if (!canBuildRichTree || !LabelCtor || !activeHud) {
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
      style_class: 'nasu-hud-pill',
      orientation: horizontalOrientation,
      reactive: false,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });

    if (activeHud.kind === 'volume') {
      const heading = activeHud.muted
        ? translate('Muted')
        : (activeHud.outputLabel ?? translate('Volume'));
      pill.add_child?.(new LabelCtor({ style_class: 'nasu-hud-label', text: heading }));

      const pillsBox = new modules.St.BoxLayout({
        style_class: 'nasu-hud-volume-pills',
        orientation: horizontalOrientation,
        can_focus: false,
      });
      for (const segment of activeHud.pills) {
        const segClasses = ['nasu-hud-volume-segment'];
        if (segment.overflow) {
          segClasses.push('nasu-hud-volume-segment--overflow');
        } else if (segment.active) {
          segClasses.push('nasu-hud-volume-segment--active');
        }
        pillsBox.add_child?.(
          new modules.St.BoxLayout({
            style_class: segClasses.join(' '),
            can_focus: false,
          }),
        );
      }
      pill.add_child?.(pillsBox);

      const valueClass = activeHud.isBoosted
        ? 'nasu-hud-value nasu-hud-value--warning'
        : 'nasu-hud-value';
      const valueText = activeHud.isBoosted
        ? `${activeHud.displayPercent}% !`
        : `${activeHud.displayPercent}%`;
      pill.add_child?.(new LabelCtor({ style_class: valueClass, text: valueText }));
    } else {
      const stepLabel = activeHud.precision === 'fine' ? '1/64' : '1/16';
      pill.add_child?.(
        new LabelCtor({
          style_class: 'nasu-hud-label',
          text: `${translate('Brightness')} ${stepLabel}`,
        }),
      );

      const trackWidth = 160;
      const track = new modules.St.BoxLayout({
        style_class: 'nasu-hud-brightness-track',
        can_focus: false,
      });
      safeSetSize(track, trackWidth, 6);
      const fillWidth = Math.round(trackWidth * activeHud.level);
      if (fillWidth >= 1) {
        const fill = new modules.St.BoxLayout({
          style_class: 'nasu-hud-brightness-fill',
          can_focus: false,
        });
        safeSetSize(fill, Math.max(2, fillWidth), 6);
        track.add_child?.(fill);
      }
      pill.add_child?.(track);
      pill.add_child?.(
        new LabelCtor({
          style_class: 'nasu-hud-value',
          text: `${activeHud.displayPercent}%`,
        }),
      );
    }

    const hudWidth = 310;
    const hudHeight = 36;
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
          mode: modules.Clutter?.AnimationMode?.EASE_OUT_QUAD ?? DEFAULT_EASE_OUT_QUAD,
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
      destroyHudActor();
      destroyNookPanelImmediate();
      for (const connector of [...barTrees.keys()]) {
        destroyConnectorActor(connector);
      }
    },
  };
}
