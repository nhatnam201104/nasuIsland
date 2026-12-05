import type { IslandStateBus, TopBarMode, TranslatorFn } from '../contracts.js';
import type { Disposable, LifecycleScope, SignalTarget } from '../core/lifecycle.js';
import type { OsdWindowManagerLike } from '../hud/index.js';
import {
  createGjsShellSurfaceAdapter,
  DEFAULT_HOVER_LEAVE_GRACE_MS,
  SEAMLESS_TOP_BAR_HEIGHT_PX,
  type GjsClutterActorAlignLike,
  type GjsClutterAnimationModeLike,
  type GjsClutterOrientationLike,
  type GjsGioLike,
  type GjsGrapheneLike,
  type GjsLayoutManagerLike,
  type GjsPangoLike,
  type GjsShellBlurLike,
  type GjsShellRuntimeModules,
  type NookWidgetSurfaceProvider,
  type SeamlessBarSlotLayout,
  type ShellCoordinator,
  type ShellSurfaceAdapter,
  type StatusBarRuntimeInfo,
} from '../shell/index.js';
import { GSETTINGS_SCHEMA_KEYS, type GSettingsLike } from './gsettings-bridge.js';

export interface GnomePanelLike {
  visible?: boolean;
  opacity?: number;
  reactive?: boolean;
  height?: number;
  style_class?: string;
  readonly statusArea?: {
    readonly quickSettings?: {
      readonly menu?: {
        toggle?(): void;
      } | null;
    } | null;
  } | null;
}

export interface GnomeOverviewLike {
  toggle?(): void;
}

export interface GnomeWmLike {
  addKeybinding(
    name: string,
    settings: GSettingsLike,
    flags: number,
    modes: number,
    handler: () => void,
  ): void;
  removeKeybinding(name: string): void;
}

export interface GnomeClutterEventLike {
  type?(): number;
  get_coords?(): readonly [number, number];
  get_key_symbol?(): number;
  get_scroll_direction?(): number;
  get_scroll_delta?(): readonly [number, number];
}

export interface GnomeClutterLike {
  readonly EventType?: {
    readonly MOTION?: number;
    readonly KEY_PRESS?: number;
    readonly BUTTON_PRESS?: number;
    readonly BUTTON_RELEASE?: number;
    readonly SCROLL?: number;
  };
  readonly ScrollDirection?: {
    readonly UP?: number;
    readonly DOWN?: number;
    readonly SMOOTH?: number;
  };
  readonly Orientation?: GjsClutterOrientationLike;
  readonly AnimationMode?: GjsClutterAnimationModeLike;
  readonly ActorAlign?: GjsClutterActorAlignLike;
  readonly KEY_Escape?: number;
  readonly KEY_Left?: number;
  readonly KEY_Right?: number;
  readonly KEY_Delete?: number;
  readonly KEY_BackSpace?: number;
  readonly EVENT_STOP?: boolean;
  readonly EVENT_PROPAGATE?: boolean;
}

export interface GnomeMetaLike {
  readonly KeyBindingFlags?: {
    readonly NONE?: number;
  };
}

export interface GnomeShellLike extends GjsShellBlurLike {
  readonly ActionMode?: {
    readonly NORMAL?: number;
    readonly OVERVIEW?: number;
  };
  readonly WindowTracker?: {
    get_default?(): {
      readonly focus_app?: { get_name?(): string | null } | null;
    } | null;
  };
}

export interface GnomePhysicalMonitorLike {
  get_connector?(): string | null;
}

export interface GnomeLogicalMonitorLike {
  get_number?(): number;
  get_monitors?(): readonly GnomePhysicalMonitorLike[];
}

export interface GnomeMonitorManagerLike {
  get_logical_monitors?(): readonly GnomeLogicalMonitorLike[];
  get_monitors?(): readonly GnomePhysicalMonitorLike[];
  get_monitor_for_connector?(connector: string): number;
}

export interface GnomeBackendLike {
  get_monitor_manager?(): GnomeMonitorManagerLike | null;
}

export interface GnomeFocusWindowLike extends Partial<SignalTarget> {
  is_fullscreen?(): boolean;
  readonly fullscreen?: boolean;
}

export interface GnomeDisplayLike extends Partial<SignalTarget> {
  get_monitor_name?(index: number): string | null;
  get_focus_window?(): GnomeFocusWindowLike | null;
  readonly focus_window?: GnomeFocusWindowLike | null;
}

export interface GnomeGlobalLike {
  readonly stage?: SignalTarget | null;
  readonly backend?: GnomeBackendLike | null;
  readonly display?: GnomeDisplayLike | null;
  readonly workspace_manager?:
    | ({
        get_active_workspace_index?(): number;
        get_n_workspaces?(): number;
      } & Partial<SignalTarget>)
    | null;
}

export interface GnomeInputSourceLike {
  readonly id?: string;
  readonly shortName?: string;
}

export interface GnomeInputSourceManagerLike {
  readonly currentSource?: GnomeInputSourceLike | null;
}

export interface GnomeRuntimeModules extends GjsShellRuntimeModules {
  readonly Main: {
    readonly layoutManager: GjsLayoutManagerLike & {
      readonly panelBox?: GnomePanelLike | null;
    };
    readonly osdWindowManager?: OsdWindowManagerLike | null;
    readonly panel?: GnomePanelLike | null;
    readonly overview?: GnomeOverviewLike | null;
    readonly wm?: GnomeWmLike | null;
    readonly xdndHandler?: Partial<SignalTarget> | null;
  };
  readonly Clutter?: GnomeClutterLike;
  readonly Meta?: GnomeMetaLike;
  readonly Shell?: GnomeShellLike;
  readonly Graphene?: GjsGrapheneLike;
  readonly Pango?: GjsPangoLike;
  readonly Gio?: GjsGioLike;
  readonly inputSourceManager?: GnomeInputSourceManagerLike;
  readonly global?: GnomeGlobalLike;
}

export interface GnomeRuntimeAttachContext {
  readonly scope: LifecycleScope;
  readonly bus: IslandStateBus;
  readonly coordinator: ShellCoordinator;
  readonly settings?: GSettingsLike | null;
  readonly getWidgetSummary?: (widgetId: string) => string;
  readonly widgetProvider?: NookWidgetSurfaceProvider;
  readonly getStatusBarExtras?: () => Partial<StatusBarRuntimeInfo>;
  readonly openPreferences?: () => void;
  readonly translate?: TranslatorFn;
}

export interface GnomeRuntimeBridge extends Disposable {
  readonly surfaceAdapter: ShellSurfaceAdapter;
  readonly osdManager: OsdWindowManagerLike | null;
  attach(context: GnomeRuntimeAttachContext): void;
  isAttached(): boolean;
  isDisposed(): boolean;
}

interface SavedPanelState {
  readonly target: GnomePanelLike;
  readonly hasVisible: boolean;
  readonly visible: boolean | undefined;
  readonly hasOpacity: boolean;
  readonly opacity: number | undefined;
  readonly hasReactive: boolean;
  readonly reactive: boolean | undefined;
}

const DEFAULT_CLUTTER_MOTION = 3;
const DEFAULT_CLUTTER_KEY_PRESS = 1;
const DEFAULT_CLUTTER_BUTTON_PRESS = 6;
const DEFAULT_CLUTTER_BUTTON_RELEASE = 7;
const DEFAULT_CLUTTER_SCROLL = 8;
const DEFAULT_KEY_ESCAPE = 0xff1b;
const CLOCK_REFRESH_INTERVAL_MS = 15_000;
const NOOK_BRIDGE_VERTICAL_PADDING_PX = 12;

export function formatInputSourceShortCode(rawId: string | null | undefined, fallback: string): string {
  if (!rawId || rawId.trim().length === 0) {
    return fallback;
  }
  const normalized = rawId.trim().toLowerCase();
  if (
    normalized.includes('unikey') ||
    normalized.includes('bamboo') ||
    normalized.includes('telex') ||
    normalized === 'vn' ||
    normalized === 'vi' ||
    normalized.startsWith('vi+') ||
    normalized.startsWith('vn+')
  ) {
    return 'vi';
  }
  if (normalized === 'us' || normalized.startsWith('us+') || normalized.startsWith('en')) {
    return 'en';
  }
  const base = normalized.split(/[+:/_-]/)[0] ?? normalized;
  return base.slice(0, 3) || fallback;
}

function isSignalTarget(value: unknown): value is SignalTarget {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Partial<SignalTarget>).connect === 'function' &&
    typeof (value as Partial<SignalTarget>).disconnect === 'function'
  );
}

function readFocusedWindow(display: GnomeDisplayLike | null | undefined): GnomeFocusWindowLike | null {
  if (!display) {
    return null;
  }
  try {
    if (typeof display.get_focus_window === 'function') {
      return display.get_focus_window() ?? null;
    }
    return display.focus_window ?? null;
  } catch {
    return null;
  }
}

function isWindowFullscreen(win: GnomeFocusWindowLike | null | undefined): boolean {
  if (!win) {
    return false;
  }
  try {
    if (typeof win.is_fullscreen === 'function') {
      return win.is_fullscreen() === true;
    }
    return win.fullscreen === true;
  } catch {
    return false;
  }
}

function pointInBounds(x: number, y: number, bounds: SeamlessBarSlotLayout | null): boolean {
  if (!bounds) {
    return false;
  }
  return (
    x >= bounds.x &&
    x <= bounds.x + bounds.width &&
    y >= bounds.y &&
    y <= bounds.y + bounds.height
  );
}

function pointInNookBridge(
  x: number,
  y: number,
  nookBounds: SeamlessBarSlotLayout | null,
): boolean {
  if (!nookBounds) {
    return false;
  }
  return (
    x >= nookBounds.x &&
    x <= nookBounds.x + nookBounds.width &&
    y >= nookBounds.y - NOOK_BRIDGE_VERTICAL_PADDING_PX &&
    y <= nookBounds.y
  );
}

export function resolveGnomeMonitorConnector(
  modules: GnomeRuntimeModules,
  monitorIndex: number,
): string {
  const monitors = modules.Main.layoutManager.monitors;
  const monitor =
    monitors?.find((candidate, idx) => (candidate.index ?? idx) === monitorIndex) ??
    monitors?.[monitorIndex];
  if (monitor && typeof monitor.connector === 'string' && monitor.connector.trim().length > 0) {
    return monitor.connector.trim();
  }

  try {
    const monitorManager = modules.global?.backend?.get_monitor_manager?.();
    if (monitorManager) {
      const logicalMonitors = monitorManager.get_logical_monitors?.();
      if (Array.isArray(logicalMonitors)) {
        for (const logical of logicalMonitors) {
          if (logical?.get_number?.() !== monitorIndex) {
            continue;
          }
          const attached = logical.get_monitors?.();
          if (Array.isArray(attached)) {
            for (const physical of attached) {
              const connector = physical?.get_connector?.();
              if (typeof connector === 'string' && connector.trim().length > 0) {
                return connector.trim();
              }
            }
          }
        }
      }

      const physicalMonitors = monitorManager.get_monitors?.();
      if (
        Array.isArray(physicalMonitors) &&
        typeof monitorManager.get_monitor_for_connector === 'function'
      ) {
        for (const physical of physicalMonitors) {
          const connector = physical?.get_connector?.();
          if (
            typeof connector === 'string' &&
            connector.trim().length > 0 &&
            monitorManager.get_monitor_for_connector(connector) === monitorIndex
          ) {
            return connector.trim();
          }
        }
      }
    }
  } catch {
    // Fallback below if Meta.MonitorManager lookup fails.
  }

  try {
    const displayName = modules.global?.display?.get_monitor_name?.(monitorIndex);
    if (typeof displayName === 'string' && displayName.trim().length > 0) {
      return displayName.trim();
    }
  } catch {
    // Fallback below if Mutter display lookup fails.
  }
  if (monitorIndex === 0) {
    return 'eDP-1';
  }
  if (monitorIndex === 1) {
    return 'DP-2';
  }
  return `monitor-${monitorIndex}`;
}

export async function loadGnomeRuntimeModules(): Promise<GnomeRuntimeModules | null> {
  const stSpecifier = ['gi:', '//St'].join('');
  const clutterSpecifier = ['gi:', '//Clutter'].join('');
  const metaSpecifier = ['gi:', '//Meta'].join('');
  const shellSpecifier = ['gi:', '//Shell'].join('');
  const grapheneSpecifier = ['gi:', '//Graphene'].join('');
  const pangoSpecifier = ['gi:', '//Pango'].join('');
  const gioSpecifier = ['gi:', '//Gio'].join('');
  const inputSourceSpecifier = [
    'resource:',
    '///org/gnome/shell/ui/status/keyboard.js',
  ].join('');
  const mainSpecifier = ['resource:', '///org/gnome/shell/ui/main.js'].join('');

  try {
    const stMod = (await import(stSpecifier)) as { default?: GnomeRuntimeModules['St'] };
    const mainMod = (await import(mainSpecifier)) as Partial<GnomeRuntimeModules['Main']>;
    if (!stMod.default || !mainMod.layoutManager) {
      return null;
    }

    const [clutterMod, metaMod, shellMod, grapheneMod, pangoMod, gioMod, keyboardMod] =
      await Promise.all([
        import(clutterSpecifier)
          .then((mod) => (mod as { default?: GnomeClutterLike }).default)
          .catch(() => undefined),
        import(metaSpecifier)
          .then((mod) => (mod as { default?: GnomeMetaLike }).default)
          .catch(() => undefined),
        import(shellSpecifier)
          .then((mod) => (mod as { default?: GnomeShellLike }).default)
          .catch(() => undefined),
        import(grapheneSpecifier)
          .then((mod) => (mod as { default?: GjsGrapheneLike }).default)
          .catch(() => undefined),
        import(pangoSpecifier)
          .then((mod) => (mod as { default?: GjsPangoLike }).default)
          .catch(() => undefined),
        import(gioSpecifier)
          .then((mod) => (mod as { default?: GjsGioLike }).default)
          .catch(() => undefined),
        import(inputSourceSpecifier)
          .then(
            (mod) =>
              (mod as { getInputSourceManager?: () => GnomeInputSourceManagerLike })
                .getInputSourceManager?.(),
          )
          .catch(() => undefined),
      ]);

    const shellGlobal = (globalThis as { global?: GnomeGlobalLike }).global;

    return {
      St: stMod.default,
      Main: {
        layoutManager: mainMod.layoutManager,
        ...(mainMod.osdWindowManager !== undefined
          ? { osdWindowManager: mainMod.osdWindowManager }
          : {}),
        ...(mainMod.panel !== undefined ? { panel: mainMod.panel } : {}),
        ...(mainMod.overview !== undefined ? { overview: mainMod.overview } : {}),
        ...(mainMod.wm !== undefined ? { wm: mainMod.wm } : {}),
        ...(mainMod.xdndHandler !== undefined ? { xdndHandler: mainMod.xdndHandler } : {}),
      },
      ...(clutterMod ? { Clutter: clutterMod } : {}),
      ...(metaMod ? { Meta: metaMod } : {}),
      ...(shellMod ? { Shell: shellMod } : {}),
      ...(grapheneMod ? { Graphene: grapheneMod } : {}),
      ...(pangoMod ? { Pango: pangoMod } : {}),
      ...(gioMod ? { Gio: gioMod } : {}),
      ...(keyboardMod ? { inputSourceManager: keyboardMod } : {}),
      ...(shellGlobal ? { global: shellGlobal } : {}),
      hasShellGlobal: Boolean(shellGlobal?.stage),
    };
  } catch (err) {
    console.warn(
      '[nasuIsland]',
      'Failed to load GNOME Shell runtime modules:',
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

function capturePanelTargets(modules: GnomeRuntimeModules): readonly SavedPanelState[] {
  const uniqueTargets: GnomePanelLike[] = [];
  const pushUnique = (target: GnomePanelLike | null | undefined): void => {
    if (!target || uniqueTargets.includes(target)) {
      return;
    }
    uniqueTargets.push(target);
  };
  pushUnique(modules.Main.panel);
  pushUnique(modules.Main.layoutManager.panelBox);

  return uniqueTargets.map((target) => ({
    target,
    hasVisible: Object.prototype.hasOwnProperty.call(target, 'visible') || target.visible !== undefined,
    visible: target.visible,
    hasOpacity: Object.prototype.hasOwnProperty.call(target, 'opacity') || target.opacity !== undefined,
    opacity: target.opacity,
    hasReactive:
      Object.prototype.hasOwnProperty.call(target, 'reactive') || target.reactive !== undefined,
    reactive: target.reactive,
  }));
}

function applyPanelTopBarMode(savedTargets: readonly SavedPanelState[], mode: TopBarMode): void {
  for (const saved of savedTargets) {
    if (mode === 'slide-below') {
      if (saved.hasVisible && saved.visible !== undefined) {
        saved.target.visible = saved.visible;
      }
      if (saved.hasOpacity && saved.opacity !== undefined) {
        saved.target.opacity = saved.opacity;
      }
      if (saved.hasReactive && saved.reactive !== undefined) {
        saved.target.reactive = saved.reactive;
      }
    } else {
      saved.target.visible = false;
    }
  }
}

function restorePanelTargets(savedTargets: readonly SavedPanelState[]): void {
  for (const saved of savedTargets) {
    if (saved.hasVisible && saved.visible !== undefined) {
      saved.target.visible = saved.visible;
    }
    if (saved.hasOpacity && saved.opacity !== undefined) {
      saved.target.opacity = saved.opacity;
    }
    if (saved.hasReactive && saved.reactive !== undefined) {
      saved.target.reactive = saved.reactive;
    }
  }
}

export function createGnomeRuntimeBridge(modules: GnomeRuntimeModules): GnomeRuntimeBridge {
  let bridgeScope: LifecycleScope | null = null;
  let attachContext: GnomeRuntimeAttachContext | null = null;
  let savedPanelTargets: readonly SavedPanelState[] = [];
  let currentNookBounds: SeamlessBarSlotLayout | null = null;
  let externalFileDragActive = false;
  let keybindingRegistered = false;
  let attached = false;
  let disposed = false;

  const translate = (msgid: string): string => attachContext?.translate?.(msgid) ?? msgid;

  const readInputSourceLabel = (fallbackLanguage: string): string => {
    try {
      const current = modules.inputSourceManager?.currentSource;
      if (current) {
        return formatInputSourceShortCode(current.shortName ?? current.id, fallbackLanguage);
      }
    } catch {
      // Fall through to GSettings lookup.
    }
    try {
      const gio = modules.Gio as
        | {
            SettingsSchemaSource?: {
              get_default?(): { lookup?(id: string, recursive: boolean): unknown };
            };
            Settings?: new (params: { schema_id: string }) => {
              get_value?(key: string): { deepUnpack?(): unknown };
              get_uint?(key: string): number;
            };
          }
        | undefined;
      const schemaExists =
        gio?.SettingsSchemaSource?.get_default?.()?.lookup?.(
          'org.gnome.desktop.input-sources',
          true,
        ) != null;
      if (schemaExists && gio?.Settings) {
        const inputSettings = new gio.Settings({
          schema_id: 'org.gnome.desktop.input-sources',
        });
        const mru = inputSettings.get_value?.('mru-sources')?.deepUnpack?.();
        if (Array.isArray(mru) && mru.length > 0 && Array.isArray(mru[0])) {
          const id = String(mru[0][1] ?? '');
          if (id.length > 0) {
            return formatInputSourceShortCode(id, fallbackLanguage);
          }
        }
        const sources = inputSettings.get_value?.('sources')?.deepUnpack?.();
        const currentIdx = inputSettings.get_uint?.('current') ?? 0;
        if (Array.isArray(sources) && Array.isArray(sources[currentIdx])) {
          const id = String(sources[currentIdx][1] ?? '');
          if (id.length > 0) {
            return formatInputSourceShortCode(id, fallbackLanguage);
          }
        }
      }
    } catch {
      // Ignore if input-sources schema is unavailable.
    }
    return fallbackLanguage;
  };

  const readStatusBarInfo = (): StatusBarRuntimeInfo => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const wsIndex = modules.global?.workspace_manager?.get_active_workspace_index?.() ?? 0;
    const wsCountRaw = modules.global?.workspace_manager?.get_n_workspaces?.() ?? 4;
    const wsCount = Math.max(3, Math.min(6, Math.round(wsCountRaw)));
    const focusAppName =
      modules.Shell?.WindowTracker?.get_default?.()?.focus_app?.get_name?.() ?? null;
    const languageLabel = attachContext?.bus.getSnapshot().settings.language ?? 'vi';
    const inputSourceLabel = readInputSourceLabel(languageLabel);
    const extras = attachContext?.getStatusBarExtras?.() ?? {};
    return {
      workspaceLabel: `WS ${Math.max(1, wsIndex + 1)}`,
      workspaceIndex: Math.max(0, wsIndex),
      workspaceCount: wsCount,
      activeAppLabel:
        focusAppName && focusAppName.trim().length > 0 ? focusAppName.trim() : translate('Desktop'),
      clockLabel: `${hh}:${mm}`,
      languageLabel,
      inputSourceLabel,
      statusSummary: 'Wi-Fi · BT · Vol · Bat',
      ...extras,
    };
  };

  const readTopPanelHeight = (): number => {
    const panelHeight = modules.Main.layoutManager.panelBox?.height ?? modules.Main.panel?.height;
    if (typeof panelHeight === 'number' && Number.isFinite(panelHeight) && panelHeight > 0) {
      return Math.round(panelHeight);
    }
    if (modules.Main.layoutManager.panelBox || modules.Main.panel) {
      return attachContext?.bus.getSnapshot().settings.topBarMode === 'slide-below'
        ? SEAMLESS_TOP_BAR_HEIGHT_PX
        : 0;
    }
    return 0;
  };

  const proxyWidgetProvider: NookWidgetSurfaceProvider = {
    getMediaView: () => attachContext?.widgetProvider?.getMediaView() ?? null,
    getVolumeMixerView: () => attachContext?.widgetProvider?.getVolumeMixerView() ?? null,
    getPulseView: () => attachContext?.widgetProvider?.getPulseView() ?? null,
    getTimerView: () => attachContext?.widgetProvider?.getTimerView() ?? null,
    getBluetoothView: () => attachContext?.widgetProvider?.getBluetoothView() ?? null,
    getFileTrayView: () => attachContext?.widgetProvider?.getFileTrayView() ?? null,
  };

  const surfaceAdapter = createGjsShellSurfaceAdapter(modules, {
    connectorResolver: (index) => resolveGnomeMonitorConnector(modules, index),
    getTopPanelHeight: readTopPanelHeight,
    getStatusBarInfo: readStatusBarInfo,
    getWidgetSummary: (widgetId) => attachContext?.getWidgetSummary?.(widgetId) ?? '',
    widgetProvider: proxyWidgetProvider,
    translate,
    onSelectNookMode: (mode) => {
      if (!disposed) {
        attachContext?.coordinator.setNookMode(mode);
      }
    },
    onToggleNookFromPill: () => {
      if (!disposed) {
        attachContext?.coordinator.toggleNookFromPill();
      }
    },
    onScrollCenterPill: (direction) => {
      if (!disposed) {
        attachContext?.coordinator.handleCenterScroll(direction);
      }
    },
    onToggleEditMode: () => {
      if (!disposed) {
        attachContext?.coordinator.nook.toggleEditMode();
        attachContext?.coordinator.requestRender();
      }
    },
    onToggleWidgetVisible: (widgetId) => {
      if (!disposed) {
        attachContext?.coordinator.nook.toggleWidgetVisible(widgetId);
        attachContext?.coordinator.requestRender();
      }
    },
    onReorderWidget: (widgetId, toIndex) => {
      if (!disposed) {
        attachContext?.coordinator.nook.reorderWidget(widgetId, toIndex);
        attachContext?.coordinator.requestRender();
      }
    },
    onBeginWidgetDrag: (widgetId) => {
      if (!disposed) {
        attachContext?.coordinator.nook.beginDrag(widgetId);
        attachContext?.coordinator.requestRender();
      }
    },
    onHoverWidgetDragTarget: (targetIndex) => {
      if (!disposed) {
        attachContext?.coordinator.nook.setProposedDragIndex(targetIndex);
        attachContext?.coordinator.requestRender();
      }
    },
    onCommitWidgetDrop: (targetIndex) => {
      if (!disposed) {
        attachContext?.coordinator.nook.commitDropAt(targetIndex);
        attachContext?.coordinator.requestRender();
      }
    },
    onCancelWidgetDrag: () => {
      if (!disposed) {
        attachContext?.coordinator.nook.cancelDrag();
        attachContext?.coordinator.requestRender();
      }
    },
    onTopEdgeFileDragOver: (active) => {
      if (disposed || !attachContext) {
        return;
      }
      if (active) {
        attachContext.coordinator.cancelHoverLeaveCollapse();
        if (attachContext.coordinator.nook.getMode() !== 'tray') {
          attachContext.coordinator.setNookMode('tray');
        }
      }
      attachContext.widgetProvider?.getFileTrayView()?.onDragOverChange(active);
      attachContext.coordinator.requestRender();
    },
    onTopEdgeFileDrop: (paths) => {
      if (disposed || !attachContext || paths.length === 0) {
        return;
      }
      attachContext.coordinator.cancelHoverLeaveCollapse();
      if (attachContext.coordinator.nook.getMode() !== 'tray') {
        attachContext.coordinator.setNookMode('tray');
      }
      const trayView = attachContext.widgetProvider?.getFileTrayView();
      trayView?.onDragOverChange(false);
      trayView?.onDropFiles(paths);
      attachContext.coordinator.requestRender();
    },
    onCloseNook: () => {
      if (!disposed) {
        attachContext?.coordinator.closeNook('close-button');
      }
    },
    onOutsideClick: () => {
      if (!disposed) {
        attachContext?.coordinator.handleOutsideClick();
      }
    },
    onTopBarPointerLeave: () => {
      if (!disposed) {
        attachContext?.coordinator.handleTopBarPointerLeave();
      }
    },
    onOpenPreferences: () => {
      if (!disposed) {
        attachContext?.coordinator.closeNook('programmatic');
        attachContext?.openPreferences?.();
      }
    },
    onToggleOverview: () => {
      if (!disposed) {
        attachContext?.coordinator.closeNook('programmatic');
        try {
          modules.Main.overview?.toggle?.();
        } catch {
          // Ignore if Main.overview is unavailable.
        }
      }
    },
    onToggleQuickSettings: () => {
      if (!disposed) {
        attachContext?.coordinator.closeNook('programmatic');
        try {
          modules.Main.panel?.statusArea?.quickSettings?.menu?.toggle?.();
        } catch {
          // Ignore if Quick Settings menu is unavailable.
        }
      }
    },
    onNookBoundsChange: (bounds) => {
      currentNookBounds = bounds;
    },
  });

  const unregisterKeybinding = (): void => {
    if (!keybindingRegistered) {
      return;
    }
    keybindingRegistered = false;
    try {
      modules.Main.wm?.removeKeybinding(GSETTINGS_SCHEMA_KEYS.toggleNookShortcut);
    } catch {
      // Ignore if keybinding was already removed during GNOME Shell shutdown.
    }
  };

  const handleStageEvent = (_actor: unknown, rawEvent: unknown): boolean => {
    const propagate = modules.Clutter?.EVENT_PROPAGATE ?? false;
    const stop = modules.Clutter?.EVENT_STOP ?? true;
    if (disposed || !attachContext || !rawEvent || typeof rawEvent !== 'object') {
      return propagate;
    }

    const event = rawEvent as GnomeClutterEventLike;
    const eventType = event.type?.();
    if (eventType === undefined) {
      return propagate;
    }

    const motionType = modules.Clutter?.EventType?.MOTION ?? DEFAULT_CLUTTER_MOTION;
    const keyPressType = modules.Clutter?.EventType?.KEY_PRESS ?? DEFAULT_CLUTTER_KEY_PRESS;
    const buttonPressType =
      modules.Clutter?.EventType?.BUTTON_PRESS ?? DEFAULT_CLUTTER_BUTTON_PRESS;
    const buttonReleaseType =
      modules.Clutter?.EventType?.BUTTON_RELEASE ?? DEFAULT_CLUTTER_BUTTON_RELEASE;
    const scrollType = modules.Clutter?.EventType?.SCROLL ?? DEFAULT_CLUTTER_SCROLL;
    const keyEscape = modules.Clutter?.KEY_Escape ?? DEFAULT_KEY_ESCAPE;

    const { coordinator } = attachContext;
    if (coordinator.isFullscreenHidden()) {
      return propagate;
    }

    if (eventType === motionType) {
      const coords = event.get_coords?.();
      if (!coords) {
        return propagate;
      }
      const [pointerX, pointerY] = coords;
      if (externalFileDragActive) {
        const nearTopEdge = coordinator.getMonitorLayouts().some((layout) => {
          const topY = layout.monitor.y;
          const edgeHeight = layout.barBounds.height + 16;
          return (
            pointerX >= layout.monitor.x &&
            pointerX <= layout.monitor.x + layout.monitor.width &&
            pointerY >= topY &&
            pointerY <= topY + edgeHeight
          );
        });
        if (nearTopEdge) {
          coordinator.cancelHoverLeaveCollapse();
          if (coordinator.nook.getMode() !== 'tray') {
            coordinator.setNookMode('tray');
          }
          attachContext.widgetProvider?.getFileTrayView()?.onDragOverChange(true);
          coordinator.requestRender();
          return propagate;
        }
      }
      if (coordinator.nook.isOpen()) {
        const insideNook = pointInBounds(pointerX, pointerY, currentNookBounds);
        const insideBridge = pointInNookBridge(pointerX, pointerY, currentNookBounds);
        const insideAnyBar = coordinator
          .getMonitorLayouts()
          .some((layout) => pointInBounds(pointerX, pointerY, layout.barBounds));
        if (insideNook || insideBridge) {
          coordinator.cancelHoverLeaveCollapse();
          return propagate;
        }
        if (insideAnyBar) {
          coordinator.cancelHoverLeaveCollapse();
          coordinator.handlePointerMove(pointerX, pointerY);
          return propagate;
        }
        if (coordinator.hover.getSnapshot().nookExpandedByHover) {
          coordinator.scheduleHoverLeaveCollapse(DEFAULT_HOVER_LEAVE_GRACE_MS);
        } else {
          coordinator.handlePointerMove(pointerX, pointerY);
        }
        return propagate;
      }

      coordinator.handlePointerMove(pointerX, pointerY);
      return propagate;
    }

    if (eventType === keyPressType) {
      if (coordinator.nook.isOpen() && event.get_key_symbol?.() === keyEscape) {
        if (coordinator.handleKeyPress('Escape')) {
          return stop;
        }
      }
      return propagate;
    }

    if (eventType === buttonPressType) {
      const coords = event.get_coords?.();
      if (!coordinator.nook.isOpen()) {
        if (coords) {
          const [clickX, clickY] = coords;
          const insideAnyBar = coordinator
            .getMonitorLayouts()
            .some((layout) => pointInBounds(clickX, clickY, layout.barBounds));
          if (insideAnyBar) {
            coordinator.hover.cancelPendingDwell();
          }
        }
        return propagate;
      }
      if (!coords) {
        return propagate;
      }
      const [clickX, clickY] = coords;
      const insideNook = pointInBounds(clickX, clickY, currentNookBounds);
      const insideAnyBar = coordinator
        .getMonitorLayouts()
        .some((layout) => pointInBounds(clickX, clickY, layout.barBounds));
      if (!insideNook && !insideAnyBar) {
        coordinator.handleOutsideClick();
      }
      return propagate;
    }

    if (eventType === buttonReleaseType) {
      const gridSnap = coordinator.nook.getSnapshot().grid;
      if (gridSnap.editMode && gridSnap.draggingId !== null) {
        if (gridSnap.proposedIndex !== null && gridSnap.proposedIndex !== undefined) {
          coordinator.nook.commitDropAt(gridSnap.proposedIndex);
        } else {
          coordinator.nook.cancelDrag();
        }
        coordinator.requestRender();
      }
      return propagate;
    }

    if (eventType === scrollType) {
      const coords = event.get_coords?.();
      if (!coords) {
        return propagate;
      }
      const [scrollX, scrollY] = coords;
      const inCenterBar = coordinator
        .getMonitorLayouts()
        .some((layout) => pointInBounds(scrollX, scrollY, layout.centerSlot.bounds));
      if (!inCenterBar) {
        return propagate;
      }
      const dir = event.get_scroll_direction?.();
      const up = modules.Clutter?.ScrollDirection?.UP ?? 0;
      const down = modules.Clutter?.ScrollDirection?.DOWN ?? 1;
      const smooth = modules.Clutter?.ScrollDirection?.SMOOTH ?? 4;
      if (dir === down) {
        coordinator.handleCenterScroll('open');
        return stop;
      }
      if (dir === up) {
        coordinator.handleCenterScroll('close');
        return stop;
      }
      if (dir === smooth) {
        const delta = event.get_scroll_delta?.();
        const dy = delta?.[1] ?? 0;
        if (dy > 0.15) {
          coordinator.handleCenterScroll('open');
          return stop;
        }
        if (dy < -0.15) {
          coordinator.handleCenterScroll('close');
          return stop;
        }
      }
      return propagate;
    }

    return propagate;
  };

  const bridge: GnomeRuntimeBridge = {
    surfaceAdapter,
    osdManager: modules.Main.osdWindowManager ?? null,

    attach(context: GnomeRuntimeAttachContext): void {
      if (disposed || attached) {
        return;
      }
      attached = true;
      attachContext = context;
      bridgeScope = context.scope.createChild();

      context.coordinator.attachSurfaceAdapter(surfaceAdapter);
      if (modules.Main.osdWindowManager) {
        context.coordinator.hud.attachOsdManager(modules.Main.osdWindowManager);
      }

      // 1. Track monitor hot-plugging via Main.layoutManager monitors-changed signal.
      const layoutManager = modules.Main.layoutManager;
      if (isSignalTarget(layoutManager)) {
        bridgeScope.connectSignal(layoutManager, 'monitors-changed', () => {
          if (!disposed) {
            context.coordinator.setMonitors(surfaceAdapter.getMonitors());
          }
        });
      }

      // 2. Coordinate Main.panel visibility according to top-bar-mode with guaranteed 100% restore.
      savedPanelTargets = capturePanelTargets(modules);
      applyPanelTopBarMode(savedPanelTargets, context.bus.getSnapshot().settings.topBarMode);
      bridgeScope.track(
        context.bus.subscribe('settings.changed', (nextSettings) => {
          if (disposed) {
            return;
          }
          applyPanelTopBarMode(savedPanelTargets, nextSettings.topBarMode);
          context.coordinator.requestRender();
        }),
      );
      bridgeScope.onDispose(() => {
        restorePanelTargets(savedPanelTargets);
        savedPanelTargets = [];
      });

      // 3. Register global toggle-nook-shortcut keybinding.
      if (modules.Main.wm && context.settings) {
        const flags = modules.Meta?.KeyBindingFlags?.NONE ?? 0;
        const modes =
          (modules.Shell?.ActionMode?.NORMAL ?? 1) | (modules.Shell?.ActionMode?.OVERVIEW ?? 2);
        try {
          modules.Main.wm.addKeybinding(
            GSETTINGS_SCHEMA_KEYS.toggleNookShortcut,
            context.settings,
            flags,
            modes,
            () => {
              if (!disposed) {
                context.coordinator.handleToggleShortcut();
              }
            },
          );
          keybindingRegistered = true;
        } catch {
          keybindingRegistered = false;
        }
        bridgeScope.onDispose(unregisterKeybinding);
      }

      // 4. Observe stage pointer motion, Escape, and outside click without grabbing focus on hover.
      const stage = modules.global?.stage;
      if (stage && isSignalTarget(stage)) {
        bridgeScope.connectSignal(stage, 'captured-event', handleStageEvent);
      }

      // 4b. Observe GNOME Shell Main.xdndHandler (when available) so dragging external files
      // near the top edge auto-opens File Tray in dragActive state with 0 leaks on disable().
      const xdndHandler = modules.Main.xdndHandler;
      if (xdndHandler && isSignalTarget(xdndHandler)) {
        bridgeScope.connectSignal(xdndHandler, 'drag-begin', () => {
          if (!disposed) {
            externalFileDragActive = true;
          }
        });
        bridgeScope.connectSignal(xdndHandler, 'drag-end', () => {
          externalFileDragActive = false;
          if (!disposed) {
            attachContext?.widgetProvider?.getFileTrayView()?.onDragOverChange(false);
            context.coordinator.requestRender();
          }
        });
      }
      bridgeScope.onDispose(() => {
        externalFileDragActive = false;
      });

      // 5. Auto-close Nook, track fullscreen auto-hide, and refresh focused app label when focus changes.
      const display = modules.global?.display;
      let focusWindowScope: LifecycleScope | null = null;
      const syncFocusedWindowFullscreen = (): boolean => {
        if (focusWindowScope && !focusWindowScope.isDisposed) {
          focusWindowScope.dispose();
        }
        focusWindowScope = null;
        if (disposed || !bridgeScope || bridgeScope.isDisposed) {
          return false;
        }
        const focusWin = readFocusedWindow(display);
        if (focusWin && isSignalTarget(focusWin)) {
          focusWindowScope = bridgeScope.createChild();
          focusWindowScope.connectSignal(focusWin, 'notify::fullscreen', () => {
            if (!disposed) {
              context.coordinator.setFullscreenHidden(isWindowFullscreen(focusWin));
            }
          });
        }
        return context.coordinator.setFullscreenHidden(isWindowFullscreen(focusWin));
      };
      bridgeScope.onDispose(() => {
        if (focusWindowScope && !focusWindowScope.isDisposed) {
          focusWindowScope.dispose();
        }
        focusWindowScope = null;
      });
      syncFocusedWindowFullscreen();
      if (display && isSignalTarget(display)) {
        bridgeScope.connectSignal(display, 'notify::focus-window', () => {
          if (disposed) {
            return;
          }
          const fullscreenChanged = syncFocusedWindowFullscreen();
          const closed = context.coordinator.handleFocusWindowChanged();
          if (!fullscreenChanged && !closed) {
            context.coordinator.requestRender();
          }
        });
      }

      // 6. Refresh top-bar workspace label and clock via LifecycleScope.
      const wsManager = modules.global?.workspace_manager;
      if (wsManager && isSignalTarget(wsManager)) {
        bridgeScope.connectSignal(wsManager, 'active-workspace-changed', () => {
          if (!disposed) {
            context.coordinator.requestRender();
          }
        });
      }
      try {
        bridgeScope.addInterval(CLOCK_REFRESH_INTERVAL_MS, () => {
          if (!disposed) {
            context.coordinator.requestRender();
          }
        });
      } catch {
        // Scope without TimerDriver in minimal tests skips clock interval safely.
      }

      bridgeScope.onDispose(() => {
        bridge.dispose();
      });
    },

    isAttached(): boolean {
      return attached;
    },

    isDisposed(): boolean {
      return disposed;
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      attached = false;
      currentNookBounds = null;
      unregisterKeybinding();
      restorePanelTargets(savedPanelTargets);
      savedPanelTargets = [];
      surfaceAdapter.dispose();
      if (bridgeScope && !bridgeScope.isDisposed) {
        bridgeScope.dispose();
      }
      bridgeScope = null;
      attachContext = null;
    },
  };

  return bridge;
}
