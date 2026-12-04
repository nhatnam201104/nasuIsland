import GLib from 'gi://GLib';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

import {
  DEFAULT_SETTINGS_SNAPSHOT,
  SimpleIslandStateBus,
  WidgetRegistry,
} from './contracts.js';
import { LifecycleScope, type TimerDriver } from './core/lifecycle.js';
import { createIpcClientHandle } from './ipc/index.js';
import { createShellCoordinator } from './shell/index.js';
import { registerDefaultWidgets } from './widgets/index.js';

function createGjsTimerDriver(): TimerDriver {
  return {
    scheduleTimeout(delayMs: number, callback: () => void): number {
      return GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(0, Math.round(delayMs)), () => {
        callback();
        return GLib.SOURCE_REMOVE;
      });
    },
    cancelTimeout(handleId: number): void {
      GLib.Source.remove(handleId);
    },
    scheduleInterval(intervalMs: number, callback: () => void): number {
      return GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(1, Math.round(intervalMs)), () => {
        callback();
        return GLib.SOURCE_CONTINUE;
      });
    },
    cancelInterval(handleId: number): void {
      GLib.Source.remove(handleId);
    },
  };
}

export default class NasuIslandExtension extends Extension {
  private scope: LifecycleScope | null = null;

  public override enable(): void {
    const scope = new LifecycleScope(createGjsTimerDriver());
    const bus = new SimpleIslandStateBus(DEFAULT_SETTINGS_SNAPSHOT);
    const ipc = scope.track(createIpcClientHandle());
    const registry = scope.track(new WidgetRegistry());

    registerDefaultWidgets(registry);

    const coordinator = scope.track(
      createShellCoordinator({
        scope,
        bus,
        ipc,
        registry,
        translate: (msgid) => this.gettext(msgid),
      }),
    );
    coordinator.start();

    this.scope = scope;
  }

  public override disable(): void {
    this.scope?.dispose();
    this.scope = null;
  }
}
