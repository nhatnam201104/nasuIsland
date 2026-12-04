import type { IslandStateBus } from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';

export interface HudController extends Disposable {
  sync(): void;
}

export function createHudController(bus: IslandStateBus): HudController {
  let ready = false;

  return {
    sync(): void {
      ready = bus.getSnapshot().settings.topBarMode.length > 0;
    },
    dispose(): void {
      ready = false;
      void ready;
    },
  };
}
