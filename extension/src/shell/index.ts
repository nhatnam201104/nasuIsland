import {
  createLiveActivitiesController,
  type LiveActivitiesController,
} from '../activities/index.js';
import type {
  ExtensionSettingsSnapshot,
  IpcClientHandle,
  IslandStateBus,
  TranslatorFn,
  WidgetHandle,
  WidgetRegistry,
} from '../contracts.js';
import type { Disposable, LifecycleScope } from '../core/lifecycle.js';
import {
  createHudController,
  type HudController,
  type OsdWindowManagerLike,
} from '../hud/index.js';
import { isNasuIpcClient } from '../ipc/index.js';
import {
  createNookController,
  type NookController,
  type NookMode,
  type OpenNookMode,
} from '../nook/index.js';
import {
  createHoverZoneController,
  type HoverZoneController,
  type HoverZoneSnapshot,
} from './hover-zone.js';
import {
  computeMonitorShellLayout,
  DEFAULT_DUAL_MONITORS,
  resolveEnabledMonitors,
  type MonitorGeometry,
  type MonitorShellLayout,
} from './monitors.js';
import {
  createGjsShellSurfaceAdapter,
  createHeadlessShellSurfaceAdapter,
  loadGjsShellRuntimeModules,
  type ShellRenderState,
  type ShellSurfaceAdapter,
} from './surface-adapter.js';

export {
  classifyPointerZone,
  createHoverZoneController,
  type HoverZone,
  type HoverZoneController,
  type HoverZoneControllerOptions,
  type HoverZoneSnapshot,
  type PointerClassification,
} from './hover-zone.js';
export {
  computeMonitorShellLayout,
  DEFAULT_DUAL_MONITORS,
  DEFAULT_ISLAND_CORE_WIDTH_PX,
  DEFAULT_SLIDE_BELOW_PANEL_HEIGHT_PX,
  findMonitorAtPoint,
  resolveEnabledMonitors,
  resolveMonitorTopBarOffsetY,
  SEAMLESS_TOP_BAR_HEIGHT_PX,
  SEAMLESS_TOP_BAR_SIDE_MARGIN_PX,
  type MonitorGeometry,
  type MonitorShellLayout,
  type SeamlessBarSlotLayout,
} from './monitors.js';
export {
  createGjsShellSurfaceAdapter,
  createHeadlessShellSurfaceAdapter,
  loadGjsShellRuntimeModules,
  type GjsActorLike,
  type GjsClutterOrientationLike,
  type GjsLayoutManagerLike,
  type GjsShellRuntimeModules,
  type GjsStBoxLayoutCtor,
  type GjsStButtonCtor,
  type GjsStLabelCtor,
  type GjsSurfaceAdapterOptions,
  type HeadlessShellSurfaceAdapter,
  type ShellRenderState,
  type ShellSurfaceAdapter,
  type StatusBarRuntimeInfo,
} from './surface-adapter.js';

export interface ShellCoordinatorDeps {
  readonly scope: LifecycleScope;
  readonly bus: IslandStateBus;
  readonly ipc: IpcClientHandle;
  readonly registry: WidgetRegistry;
  readonly translate: TranslatorFn;
  readonly monitors?: readonly MonitorGeometry[];
  readonly surfaceAdapter?: ShellSurfaceAdapter;
  readonly osdManager?: OsdWindowManagerLike | null;
  readonly now?: () => number;
  readonly autoConnectIpc?: boolean;
  readonly autoUpgradeGjsSurface?: boolean;
  readonly onWidgetsMounted?: (handles: ReadonlyMap<string, WidgetHandle>) => void;
}

export interface ShellCoordinator extends Disposable {
  start(): void;
  getMonitorLayouts(): readonly MonitorShellLayout[];
  getRenderState(): ShellRenderState;
  getMountedWidgetHandles(): ReadonlyMap<string, WidgetHandle>;
  attachSurfaceAdapter(adapter: ShellSurfaceAdapter): void;
  requestRender(): void;
  setMonitors(monitors: readonly MonitorGeometry[]): void;
  handlePointerMove(pointerX: number, pointerY: number): HoverZoneSnapshot;
  handlePointerLeave(): HoverZoneSnapshot;
  handleKeyPress(keyName: string): boolean;
  handleOutsideClick(): boolean;
  handleToggleShortcut(): NookMode;
  setNookMode(mode: NookMode): NookMode;
  toggleNook(target?: OpenNookMode): void;
  readonly nook: NookController;
  readonly activities: LiveActivitiesController;
  readonly hud: HudController;
  readonly hover: HoverZoneController;
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

export function createShellCoordinator(deps: ShellCoordinatorDeps): ShellCoordinator {
  const coordinatorScope = deps.scope.createChild();
  let widgetMountScope: LifecycleScope | null = null;
  let lastMountedWidgetIds: readonly string[] = [];
  let mountedWidgetHandles = new Map<string, WidgetHandle>();
  let ipcConnected = false;
  let started = false;
  let disposed = false;

  let surfaceAdapter: ShellSurfaceAdapter =
    deps.surfaceAdapter ??
    createHeadlessShellSurfaceAdapter(deps.monitors ?? DEFAULT_DUAL_MONITORS);
  let allMonitors: readonly MonitorGeometry[] = [
    ...(deps.monitors ?? surfaceAdapter.getMonitors()),
  ];

  const getEnabledMonitors = (): readonly MonitorGeometry[] => {
    const settings = deps.bus.getSnapshot().settings;
    return resolveEnabledMonitors(allMonitors, settings.enabledMonitors);
  };

  const remountWidgets = (widgetIds: readonly string[]): void => {
    if (disposed) {
      return;
    }
    if (widgetMountScope && sameStringList(lastMountedWidgetIds, widgetIds)) {
      return;
    }
    mountedWidgetHandles.clear();
    deps.registry.disposeMounted();
    if (widgetMountScope && !widgetMountScope.isDisposed) {
      widgetMountScope.dispose();
    }
    widgetMountScope = coordinatorScope.createChild();
    lastMountedWidgetIds = [...widgetIds];
    const handles = deps.registry.mountEnabled(widgetIds, {
      scope: widgetMountScope,
      bus: deps.bus,
      ipc: deps.ipc,
      translate: deps.translate,
    });
    mountedWidgetHandles = new Map(handles.map((handle) => [handle.widgetId, handle]));
    deps.onWidgetsMounted?.(mountedWidgetHandles);
  };

  const nook = coordinatorScope.track(
    createNookController(deps.bus, deps.registry, {
      onWidgetsChanged: (enabledWidgetIds) => {
        remountWidgets(enabledWidgetIds);
        renderAll();
      },
    }),
  );

  const activities = coordinatorScope.track(
    createLiveActivitiesController(deps.bus, {
      scope: coordinatorScope,
      ...(deps.now ? { now: deps.now } : {}),
    }),
  );

  const hud = coordinatorScope.track(
    createHudController(deps.bus, {
      scope: coordinatorScope,
      ...(deps.osdManager !== undefined ? { osdManager: deps.osdManager } : {}),
    }),
  );

  const hover = coordinatorScope.track(
    createHoverZoneController({
      scope: coordinatorScope,
      getSettings: () => deps.bus.getSnapshot().settings,
      getMonitors: getEnabledMonitors,
      getTopPanelHeight: () => surfaceAdapter.getTopPanelHeight?.(),
      onExpandNook: () => {
        if (!disposed) {
          nook.setMode('nook', 'hover');
        }
      },
      onCollapseNook: () => {
        if (!disposed && nook.isOpen() && !nook.isEditMode()) {
          nook.close('hover');
        }
      },
      onChange: () => {
        renderAll();
      },
    }),
  );

  const computeLayouts = (settings: ExtensionSettingsSnapshot): readonly MonitorShellLayout[] => {
    const enabled = resolveEnabledMonitors(allMonitors, settings.enabledMonitors);
    const mode = deps.bus.getSnapshot().mode;
    const hoverSnap = hover.getSnapshot();
    const topPanelHeight = surfaceAdapter.getTopPanelHeight?.();
    return enabled.map((monitor) => {
      const revealedForMonitor =
        hoverSnap.seamlessBarRevealed &&
        (hoverSnap.activeMonitor === null || hoverSnap.activeMonitor === monitor.connector);
      return computeMonitorShellLayout(monitor, settings, mode, revealedForMonitor, topPanelHeight);
    });
  };

  const buildRenderState = (): ShellRenderState => {
    const busSnap = deps.bus.getSnapshot();
    return {
      mode: busSnap.mode,
      monitors: computeLayouts(busSnap.settings),
      hover: hover.getSnapshot(),
      nook: nook.getSnapshot(),
      activities: activities.getSnapshot(),
      hud: hud.getSnapshot(),
      ipcConnected,
    };
  };

  const renderAll = (): void => {
    if (disposed || !started) {
      return;
    }
    surfaceAdapter.render(buildRenderState());
  };

  coordinatorScope.track(
    deps.bus.subscribe('settings.changed', (settings) => {
      if (disposed) {
        return;
      }
      remountWidgets(settings.nookWidgets);
      renderAll();
    }),
  );

  coordinatorScope.track(
    deps.bus.subscribe('mode.changed', () => {
      if (disposed) {
        return;
      }
      hover.syncNookOpenState(nook.isOpen());
      renderAll();
    }),
  );

  coordinatorScope.track(
    nook.onModeChange(() => {
      hover.syncNookOpenState(nook.isOpen());
      renderAll();
    }),
  );

  coordinatorScope.track(
    nook.onGridChange(() => {
      renderAll();
    }),
  );

  coordinatorScope.track(
    activities.onChange(() => {
      renderAll();
    }),
  );

  coordinatorScope.track(
    hud.onChange(() => {
      renderAll();
    }),
  );

  const wireIpcBridge = (): void => {
    if (isNasuIpcClient(deps.ipc)) {
      deps.ipc.attachLifecycle(coordinatorScope);
      coordinatorScope.track(
        deps.ipc.onAnyEvent((event) => {
          if (!disposed) {
            deps.bus.emit('ipc.event', event);
          }
        }),
      );
      coordinatorScope.track(
        deps.ipc.onConnectionChange((connected) => {
          ipcConnected = connected;
          if (!disposed) {
            deps.bus.emit('ipc.connection', { connected });
            renderAll();
          }
        }),
      );
      if (deps.autoConnectIpc !== false) {
        void deps.ipc.connect();
      }
    }
  };

  const maybeUpgradeToGjsSurface = (): void => {
    if (deps.surfaceAdapter || deps.monitors || deps.autoUpgradeGjsSurface === false) {
      return;
    }
    void loadGjsShellRuntimeModules()
      .then((modules) => {
        if (disposed || !modules) {
          return;
        }
        const gjsAdapter = createGjsShellSurfaceAdapter(modules);
        const previousAdapter = surfaceAdapter;
        surfaceAdapter = gjsAdapter;
        previousAdapter.dispose();
        const detected = gjsAdapter.getMonitors();
        if (detected.length > 0) {
          allMonitors = detected;
        }
        renderAll();
      })
      .catch(() => {
        // Stay gracefully on headless adapter when not running inside GNOME Shell.
      });
  };

  const coordinator: ShellCoordinator = {
    nook,
    activities,
    hud,
    hover,

    start(): void {
      if (disposed || started) {
        return;
      }
      started = true;
      const settings = deps.bus.getSnapshot().settings;
      wireIpcBridge();
      remountWidgets(settings.nookWidgets);
      nook.sync();
      activities.sync();
      hud.sync();
      maybeUpgradeToGjsSurface();
      renderAll();
    },

    getMonitorLayouts(): readonly MonitorShellLayout[] {
      return computeLayouts(deps.bus.getSnapshot().settings);
    },

    getRenderState(): ShellRenderState {
      return buildRenderState();
    },

    getMountedWidgetHandles(): ReadonlyMap<string, WidgetHandle> {
      return mountedWidgetHandles;
    },

    attachSurfaceAdapter(adapter: ShellSurfaceAdapter): void {
      if (disposed) {
        adapter.dispose();
        return;
      }
      if (surfaceAdapter === adapter) {
        renderAll();
        return;
      }
      const previousAdapter = surfaceAdapter;
      surfaceAdapter = adapter;
      previousAdapter.dispose();
      const detected = adapter.getMonitors();
      if (detected.length > 0) {
        allMonitors = detected;
      }
      renderAll();
    },

    requestRender(): void {
      renderAll();
    },

    setMonitors(monitors: readonly MonitorGeometry[]): void {
      if (disposed) {
        return;
      }
      allMonitors = [...monitors];
      surfaceAdapter.setMonitors?.(allMonitors);
      renderAll();
    },

    handlePointerMove(pointerX: number, pointerY: number): HoverZoneSnapshot {
      return hover.handlePointerMove(pointerX, pointerY);
    },

    handlePointerLeave(): HoverZoneSnapshot {
      return hover.handlePointerLeave();
    },

    handleKeyPress(keyName: string): boolean {
      const handled = nook.handleKeyPress(keyName);
      if (handled) {
        hover.cancelPendingDwell();
        renderAll();
      }
      return handled;
    },

    handleOutsideClick(): boolean {
      const handled = nook.handleOutsideClick();
      if (handled) {
        hover.cancelPendingDwell();
        renderAll();
      }
      return handled;
    },

    handleToggleShortcut(): NookMode {
      const next = nook.handleShortcut();
      hover.cancelPendingDwell();
      renderAll();
      return next;
    },

    setNookMode(mode: NookMode): NookMode {
      const next = nook.setMode(mode, 'programmatic');
      renderAll();
      return next;
    },

    toggleNook(target?: OpenNookMode): void {
      nook.toggle(target);
      renderAll();
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      started = false;
      hover.dispose();
      hud.dispose();
      activities.dispose();
      nook.dispose();
      deps.registry.disposeMounted();
      mountedWidgetHandles.clear();
      surfaceAdapter.dispose();
      if (widgetMountScope && !widgetMountScope.isDisposed) {
        widgetMountScope.dispose();
      }
      widgetMountScope = null;
      lastMountedWidgetIds = [];
      if (!coordinatorScope.isDisposed) {
        coordinatorScope.dispose();
      }
    },
  };

  coordinatorScope.onDispose(() => {
    coordinator.dispose();
  });

  return coordinator;
}
