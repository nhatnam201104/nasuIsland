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
  reactive?: boolean;
  can_focus?: boolean;
  set_position(x: number, y: number): void;
  set_size(width: number, height: number): void;
  add_child?(child: GjsActorLike): void;
  remove_child?(child: GjsActorLike): void;
  remove_all_children?(): void;
  get_children?(): readonly GjsActorLike[];
  connect?(signalName: string, handler: (...args: unknown[]) => unknown): number;
  disconnect?(connectionId: number): void;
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

export interface GjsStBoxLayoutCtor {
  new (params?: Record<string, unknown>): GjsActorLike;
}

export interface GjsStLabelCtor {
  new (params?: Record<string, unknown>): GjsActorLike;
}

export interface GjsStButtonCtor {
  new (params?: Record<string, unknown>): GjsActorLike;
}

export interface GjsShellRuntimeModules {
  readonly St: {
    readonly BoxLayout: GjsStBoxLayoutCtor;
    readonly Label?: GjsStLabelCtor;
    readonly Button?: GjsStButtonCtor;
  };
  readonly Main: {
    readonly layoutManager: GjsLayoutManagerLike;
  };
  readonly Clutter?: {
    readonly Orientation?: GjsClutterOrientationLike;
  };
}

export interface StatusBarRuntimeInfo {
  readonly workspaceLabel: string;
  readonly activeAppLabel: string;
  readonly clockLabel: string;
  readonly languageLabel: string;
  readonly statusSummary: string;
}

export interface GjsSurfaceAdapterOptions {
  readonly connectorResolver?: (monitorIndex: number) => string;
  readonly getTopPanelHeight?: () => number;
  readonly getStatusBarInfo?: () => StatusBarRuntimeInfo;
  readonly getWidgetSummary?: (widgetId: string) => string;
  readonly translate?: (msgid: string) => string;
  readonly onSelectNookMode?: (mode: OpenNookMode) => void;
  readonly onNookBoundsChange?: (bounds: SeamlessBarSlotLayout | null) => void;
}

const NOOK_TAB_MODES: readonly { readonly mode: OpenNookMode; readonly labelKey: string }[] = [
  { mode: 'nook', labelKey: 'Nook' },
  { mode: 'music', labelKey: 'Media' },
  { mode: 'tray', labelKey: 'File Tray' },
  { mode: 'mixer', labelKey: 'Volume Mixer' },
] as const;

interface MountedBarTree {
  readonly root: GjsActorLike;
  readonly workspacePill?: GjsActorLike;
  readonly activeAppLabel?: GjsActorLike;
  readonly islandCore?: GjsActorLike;
  readonly leftWingLabel?: GjsActorLike;
  readonly coreLabel?: GjsActorLike;
  readonly rightWingLabel?: GjsActorLike;
  readonly clockLabel?: GjsActorLike;
  readonly languageLabel?: GjsActorLike;
  readonly statusLabel?: GjsActorLike;
}

interface MountedNookTree {
  readonly root: GjsActorLike;
  readonly tabsRow: GjsActorLike;
  readonly gridBox: GjsActorLike;
  readonly tabButtons: ReadonlyMap<OpenNookMode, GjsActorLike>;
  readonly tabSignals: readonly { readonly actor: GjsActorLike; readonly id: number }[];
}

export async function loadGjsShellRuntimeModules(): Promise<GjsShellRuntimeModules | null> {
  const stSpecifier = ['gi:', '//St'].join('');
  const clutterSpecifier = ['gi:', '//Clutter'].join('');
  const mainSpecifier = ['resource:', '///org/gnome/shell/ui/main.js'].join('');
  try {
    const stMod = (await import(stSpecifier)) as { default?: GjsShellRuntimeModules['St'] };
    const mainMod = (await import(mainSpecifier)) as Partial<GjsShellRuntimeModules['Main']>;
    if (!stMod.default || !mainMod.layoutManager) {
      return null;
    }
    const clutterMod = await import(clutterSpecifier)
      .then((mod) => (mod as { default?: GjsShellRuntimeModules['Clutter'] }).default)
      .catch(() => undefined);
    return {
      St: stMod.default,
      Main: { layoutManager: mainMod.layoutManager },
      ...(clutterMod ? { Clutter: clutterMod } : {}),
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
  };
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
  const verticalOrientation = modules.Clutter?.Orientation?.VERTICAL ?? 1;

  const barTrees = new Map<string, MountedBarTree>();
  let nookTree: MountedNookTree | null = null;
  let hudActor: GjsActorLike | null = null;
  let lastNookBounds: SeamlessBarSlotLayout | null = null;
  let disposed = false;

  const safeRemoveChromeAndDestroy = (actor: GjsActorLike): void => {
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
    safeRemoveChromeAndDestroy(entry.root);
  };

  const destroyNookPanel = (): void => {
    if (!nookTree) {
      return;
    }
    const current = nookTree;
    nookTree = null;
    for (const sig of current.tabSignals) {
      try {
        sig.actor.disconnect?.(sig.id);
      } catch {
        // Ignore already disconnected signal handlers.
      }
    }
    safeRemoveChromeAndDestroy(current.root);
    if (lastNookBounds !== null) {
      lastNookBounds = null;
      options.onNookBoundsChange?.(null);
    }
  };

  const destroyHudActor = (): void => {
    if (!hudActor) {
      return;
    }
    const current = hudActor;
    hudActor = null;
    safeRemoveChromeAndDestroy(current);
  };

  const createBarTree = (layout: MonitorShellLayout): MountedBarTree => {
    const root = new modules.St.BoxLayout({
      style_class: layout.styleClasses.join(' '),
      reactive: true,
      track_hover: true,
      can_focus: false,
      x_expand: true,
    });
    modules.Main.layoutManager.addChrome(root, {
      affectsStruts: false,
      trackFullscreen: true,
    });

    const LabelCtor = modules.St.Label;
    if (!canBuildRichTree || !LabelCtor || typeof root.add_child !== 'function') {
      return { root };
    }

    const leftBox = new modules.St.BoxLayout({
      style_class: 'nasu-top-bar-left',
      x_expand: true,
      can_focus: false,
    });
    const workspacePill = new LabelCtor({ style_class: 'nasu-workspace-pill', text: 'WS 1' });
    const activeAppLabel = new LabelCtor({ style_class: 'nasu-app-label', text: 'Desktop' });
    leftBox.add_child?.(workspacePill);
    leftBox.add_child?.(activeAppLabel);

    const centerBox = new modules.St.BoxLayout({
      style_class: 'nasu-top-bar-center',
      can_focus: false,
    });
    const islandCore = new modules.St.BoxLayout({
      style_class: 'nasu-island-core',
      can_focus: false,
    });
    const leftWingLabel = new LabelCtor({ style_class: 'nasu-activity-wing', text: '' });
    const coreLabel = new LabelCtor({ style_class: 'nasu-island-core-label', text: 'nasuIsland' });
    const rightWingLabel = new LabelCtor({ style_class: 'nasu-activity-wing', text: '' });
    leftWingLabel.visible = false;
    rightWingLabel.visible = false;
    islandCore.add_child?.(leftWingLabel);
    islandCore.add_child?.(coreLabel);
    islandCore.add_child?.(rightWingLabel);
    centerBox.add_child?.(islandCore);

    const rightBox = new modules.St.BoxLayout({
      style_class: 'nasu-top-bar-right',
      x_expand: true,
      can_focus: false,
    });
    const statusCluster = new modules.St.BoxLayout({
      style_class: 'nasu-status-cluster',
      can_focus: false,
    });
    const clockLabel = new LabelCtor({ style_class: 'nasu-status-item', text: '' });
    const languageLabel = new LabelCtor({ style_class: 'nasu-status-item', text: 'vi' });
    const statusLabel = new LabelCtor({ style_class: 'nasu-status-item', text: '' });
    statusCluster.add_child?.(clockLabel);
    statusCluster.add_child?.(languageLabel);
    statusCluster.add_child?.(statusLabel);
    rightBox.add_child?.(statusCluster);

    root.add_child(leftBox);
    root.add_child(centerBox);
    root.add_child(rightBox);

    return {
      root,
      workspacePill,
      activeAppLabel,
      islandCore,
      leftWingLabel,
      coreLabel,
      rightWingLabel,
      clockLabel,
      languageLabel,
      statusLabel,
    };
  };

  const updateBarTreeContent = (
    tree: MountedBarTree,
    state: ShellRenderState,
    statusInfo: StatusBarRuntimeInfo,
  ): void => {
    if (tree.workspacePill) {
      tree.workspacePill.text = statusInfo.workspaceLabel;
    }
    if (tree.activeAppLabel) {
      tree.activeAppLabel.text = statusInfo.activeAppLabel;
    }
    if (tree.clockLabel) {
      tree.clockLabel.text = statusInfo.clockLabel;
    }
    if (tree.languageLabel) {
      tree.languageLabel.text = statusInfo.languageLabel;
    }
    if (tree.statusLabel) {
      tree.statusLabel.text = state.ipcConnected
        ? statusInfo.statusSummary
        : `${statusInfo.statusSummary} · ${translate('Offline')}`;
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
      tree.leftWingLabel.text = active.leftWing.detail
        ? `${active.leftWing.label} · ${active.leftWing.detail}`
        : active.leftWing.label;
      tree.leftWingLabel.style_class =
        active.leftWing.accent === 'warning'
          ? 'nasu-activity-wing nasu-activity--warning'
          : 'nasu-activity-wing';
      tree.leftWingLabel.visible = true;

      tree.coreLabel.text = '•';

      tree.rightWingLabel.text = active.rightWing.detail
        ? `${active.rightWing.label} ${active.rightWing.detail}`
        : active.rightWing.label;
      tree.rightWingLabel.style_class =
        active.rightWing.accent === 'warning'
          ? 'nasu-activity-wing nasu-activity--warning'
          : 'nasu-activity-wing';
      tree.rightWingLabel.visible = true;
    } else {
      tree.islandCore.style_class = 'nasu-island-core';
      tree.leftWingLabel.text = '';
      tree.leftWingLabel.visible = false;
      tree.coreLabel.text = state.nook.router.isOpen ? 'nasuIsland ▾' : 'nasuIsland';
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

    const root = new modules.St.BoxLayout({
      style_class: 'nasu-nook-panel',
      orientation: verticalOrientation,
      reactive: true,
      can_focus: false,
    });
    const tabsRow = new modules.St.BoxLayout({
      style_class: 'nasu-nook-tabs',
      can_focus: false,
    });
    const gridBox = new modules.St.BoxLayout({
      style_class: 'nasu-nook-grid',
      orientation: verticalOrientation,
      can_focus: false,
    });

    const tabButtons = new Map<OpenNookMode, GjsActorLike>();
    const tabSignals: { readonly actor: GjsActorLike; readonly id: number }[] = [];
    const ButtonCtor = modules.St.Button;

    for (const tab of NOOK_TAB_MODES) {
      const tabActor = ButtonCtor
        ? new ButtonCtor({
            style_class: 'nasu-nook-tab',
            label: translate(tab.labelKey),
            reactive: true,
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
        tabSignals.push({ actor: tabActor, id: sigId });
      }
      tabButtons.set(tab.mode, tabActor);
      tabsRow.add_child?.(tabActor);
    }

    root.add_child?.(tabsRow);
    root.add_child?.(gridBox);
    modules.Main.layoutManager.addChrome(root, {
      affectsStruts: false,
      trackFullscreen: true,
    });

    nookTree = {
      root,
      tabsRow,
      gridBox,
      tabButtons,
      tabSignals,
    };
    return nookTree;
  };

  const renderNookPanel = (state: ShellRenderState): void => {
    const LabelCtor = modules.St.Label;
    if (!canBuildRichTree || !LabelCtor || !state.nook.router.isOpen) {
      destroyNookPanel();
      return;
    }

    const activeLayout = pickActiveMonitorLayout(state);
    if (!activeLayout) {
      destroyNookPanel();
      return;
    }

    const panel = ensureNookTree();
    if (!panel) {
      return;
    }

    const panelWidth = Math.min(640, Math.max(320, activeLayout.monitor.width - 24));
    const panelHeight = Math.min(360, Math.max(220, Math.round(activeLayout.monitor.height * 0.34)));
    const panelX = Math.max(
      activeLayout.monitor.x + 12,
      Math.round(activeLayout.centerSlot.centerX - panelWidth / 2),
    );
    const panelY = activeLayout.barBounds.y + activeLayout.barBounds.height + 6;

    panel.root.style_class =
      activeLayout.material === 'classic'
        ? 'nasu-nook-panel nasu-top-bar--classic'
        : 'nasu-nook-panel nasu-top-bar--liquid-glass';
    panel.root.set_position(panelX, panelY);
    panel.root.set_size(panelWidth, panelHeight);
    panel.root.visible = true;

    const currentMode = state.nook.router.mode;
    for (const [tabMode, tabActor] of panel.tabButtons.entries()) {
      tabActor.style_class =
        tabMode === currentMode ? 'nasu-nook-tab nasu-nook-tab--active' : 'nasu-nook-tab';
    }

    panel.gridBox.style_class = state.nook.grid.editMode
      ? 'nasu-nook-grid nasu-nook-grid--edit'
      : 'nasu-nook-grid';
    panel.gridBox.remove_all_children?.();

    const visibleItems = state.nook.grid.items.filter(
      (item) => item.visible || state.nook.grid.editMode,
    );
    for (const item of visibleItems) {
      const cardClasses = ['nasu-nook-widget-card'];
      if (state.nook.grid.draggingId === item.id) {
        cardClasses.push('nasu-nook-widget-card--dragging');
      }
      if (!item.visible) {
        cardClasses.push('nasu-nook-widget-card--hidden');
      }
      const card = new modules.St.BoxLayout({
        style_class: cardClasses.join(' '),
        orientation: verticalOrientation,
        can_focus: false,
      });
      const titleLabel = new LabelCtor({
        style_class: 'nasu-nook-widget-title',
        text: translate(item.titleKey),
      });
      const summaryText = options.getWidgetSummary?.(item.id) ?? (item.mounted ? translate('Active') : '');
      const summaryLabel = new LabelCtor({
        style_class: 'nasu-nook-widget-summary',
        text: summaryText,
      });
      card.add_child?.(titleLabel);
      card.add_child?.(summaryLabel);
      panel.gridBox.add_child?.(card);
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

    destroyHudActor();
    const pill = new modules.St.BoxLayout({
      style_class: 'nasu-hud-pill',
      reactive: false,
      can_focus: false,
    });

    if (activeHud.kind === 'volume') {
      const heading = activeHud.muted
        ? translate('Muted')
        : (activeHud.outputLabel ?? translate('Volume'));
      pill.add_child?.(new LabelCtor({ style_class: 'nasu-hud-label', text: heading }));

      const pillsBox = new modules.St.BoxLayout({
        style_class: 'nasu-hud-volume-pills',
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
      track.set_size(trackWidth, 6);
      const fill = new modules.St.BoxLayout({
        style_class: 'nasu-hud-brightness-fill',
        can_focus: false,
      });
      fill.set_size(Math.max(0, Math.round(trackWidth * activeHud.level)), 6);
      track.add_child?.(fill);
      pill.add_child?.(track);
      pill.add_child?.(
        new LabelCtor({
          style_class: 'nasu-hud-value',
          text: `${activeHud.displayPercent}%`,
        }),
      );
    }

    const hudWidth = 300;
    const hudHeight = 34;
    const hudX = Math.round(targetLayout.centerSlot.centerX - hudWidth / 2);
    const hudY = targetLayout.barBounds.y + targetLayout.barBounds.height + 10;
    pill.set_position(hudX, hudY);
    pill.set_size(hudWidth, hudHeight);
    pill.visible = true;

    modules.Main.layoutManager.addChrome(pill, {
      affectsStruts: false,
      trackFullscreen: true,
    });
    hudActor = pill;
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
        }
        tree.root.style_class = layout.styleClasses.join(' ');
        tree.root.set_position(layout.barBounds.x, layout.barBounds.y);
        tree.root.set_size(layout.barBounds.width, layout.barBounds.height);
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
      destroyNookPanel();
      for (const connector of [...barTrees.keys()]) {
        destroyConnectorActor(connector);
      }
    },
  };
}
