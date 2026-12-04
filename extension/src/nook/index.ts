import type { IslandStateBus, WidgetRegistry } from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';

export interface NookController extends Disposable {
  sync(): void;
  toggle(): void;
}

export function createNookController(
  bus: IslandStateBus,
  registry: WidgetRegistry,
): NookController {
  return {
    sync(): void {
      void registry.getMountedIds();
    },
    toggle(): void {
      const current = bus.getSnapshot().mode;
      bus.setMode(current === 'nook' ? 'idle' : 'nook');
    },
    dispose(): void {
      if (bus.getSnapshot().mode === 'nook') {
        bus.setMode('idle');
      }
    },
  };
}
