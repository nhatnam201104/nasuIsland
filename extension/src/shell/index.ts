import type {
  IslandStateBus,
  IpcClientHandle,
  TranslatorFn,
  WidgetRegistry,
} from '../contracts.js';
import type { Disposable, LifecycleScope } from '../core/lifecycle.js';
import { createLiveActivitiesController } from '../activities/index.js';
import { createHudController } from '../hud/index.js';
import { createNookController } from '../nook/index.js';

export interface ShellCoordinatorDeps {
  readonly scope: LifecycleScope;
  readonly bus: IslandStateBus;
  readonly ipc: IpcClientHandle;
  readonly registry: WidgetRegistry;
  readonly translate: TranslatorFn;
}

export interface ShellCoordinator extends Disposable {
  start(): void;
}

export function createShellCoordinator(deps: ShellCoordinatorDeps): ShellCoordinator {
  const nook = deps.scope.track(createNookController(deps.bus, deps.registry));
  const activities = deps.scope.track(createLiveActivitiesController(deps.bus));
  const hud = deps.scope.track(createHudController(deps.bus));

  return {
    start(): void {
      const settings = deps.bus.getSnapshot().settings;
      deps.registry.mountEnabled(settings.nookWidgets, {
        scope: deps.scope,
        bus: deps.bus,
        ipc: deps.ipc,
        translate: deps.translate,
      });
      nook.sync();
      activities.sync();
      hud.sync();
    },
    dispose(): void {
      hud.dispose();
      activities.dispose();
      nook.dispose();
    },
  };
}
