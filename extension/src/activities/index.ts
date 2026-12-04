import type { IslandStateBus } from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';

export interface LiveActivitiesController extends Disposable {
  sync(): void;
}

export function createLiveActivitiesController(bus: IslandStateBus): LiveActivitiesController {
  let active = false;

  return {
    sync(): void {
      active = bus.getSnapshot().settings.liveActivitiesEnabled;
    },
    dispose(): void {
      active = false;
      void active;
    },
  };
}
