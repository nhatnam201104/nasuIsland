import type { LiveActivitiesSnapshot } from '../activities/index.js';
import type { IslandMode } from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';
import type { HudControllerSnapshot } from '../hud/index.js';
import type { NookControllerSnapshot } from '../nook/index.js';
import type { HoverZoneSnapshot } from './hover-zone.js';
import { DEFAULT_DUAL_MONITORS, type MonitorGeometry, type MonitorShellLayout } from './monitors.js';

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
  set_position(x: number, y: number): void;
  set_size(width: number, height: number): void;
  add_child?(child: GjsActorLike): void;
  destroy(): void;
}

export interface GjsLayoutManagerLike {
  readonly monitors: readonly {
    readonly index?: number;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly geometry_scale?: number;
  }[];
  readonly primaryIndex: number;
  addChrome(actor: GjsActorLike, params?: Record<string, boolean>): void;
  removeChrome(actor: GjsActorLike): void;
}

export interface GjsStBoxLayoutCtor {
  new (params?: Record<string, unknown>): GjsActorLike;
}

export interface GjsShellRuntimeModules {
  readonly St: {
    readonly BoxLayout: GjsStBoxLayoutCtor;
  };
  readonly Main: {
    readonly layoutManager: GjsLayoutManagerLike;
  };
}

export async function loadGjsShellRuntimeModules(): Promise<GjsShellRuntimeModules | null> {
  const stSpecifier = ['gi:', '//St'].join('');
  const mainSpecifier = ['resource:', '///org/gnome/shell/ui/main.js'].join('');
  try {
    const stMod = (await import(stSpecifier)) as { default?: GjsShellRuntimeModules['St'] };
    const mainMod = (await import(mainSpecifier)) as Partial<GjsShellRuntimeModules['Main']>;
    if (!stMod.default || !mainMod.layoutManager) {
      return null;
    }
    return {
      St: stMod.default,
      Main: { layoutManager: mainMod.layoutManager },
    };
  } catch {
    return null;
  }
}

export function createGjsShellSurfaceAdapter(
  modules: GjsShellRuntimeModules,
  connectorResolver?: (monitorIndex: number) => string,
): ShellSurfaceAdapter {
  const barActors = new Map<string, GjsActorLike>();
  let disposed = false;

  const destroyConnectorActor = (connector: string): void => {
    const actor = barActors.get(connector);
    if (!actor) {
      return;
    }
    barActors.delete(connector);
    try {
      modules.Main.layoutManager.removeChrome(actor);
    } catch {
      // Ignore if actor was already removed from chrome.
    }
    actor.destroy();
  };

  return {
    getMonitors(): readonly MonitorGeometry[] {
      const rawMonitors = modules.Main.layoutManager.monitors ?? [];
      return rawMonitors.map((monitor, idx) => {
        const index = monitor.index ?? idx;
        const connector =
          connectorResolver?.(index) ??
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

    render(state: ShellRenderState): void {
      if (disposed) {
        return;
      }
      const nextConnectors = new Set<string>();
      for (const layout of state.monitors) {
        const connector = layout.monitor.connector;
        nextConnectors.add(connector);
        let actor = barActors.get(connector);
        if (!actor) {
          actor = new modules.St.BoxLayout({
            style_class: layout.styleClasses.join(' '),
            reactive: true,
            track_hover: true,
            x_expand: true,
          });
          modules.Main.layoutManager.addChrome(actor, {
            affectsStruts: layout.topBarMode === 'seamless-full-width',
            trackFullscreen: true,
          });
          barActors.set(connector, actor);
        }
        actor.style_class = layout.styleClasses.join(' ');
        actor.set_position(layout.barBounds.x, layout.barBounds.y);
        actor.set_size(layout.barBounds.width, layout.barBounds.height);
        actor.visible = layout.barVisible;
      }

      for (const existing of [...barActors.keys()]) {
        if (!nextConnectors.has(existing)) {
          destroyConnectorActor(existing);
        }
      }
    },

    getMountedConnectors(): readonly string[] {
      return [...barActors.keys()];
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const connector of [...barActors.keys()]) {
        destroyConnectorActor(connector);
      }
    },
  };
}
