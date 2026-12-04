import GLib from 'gi://GLib';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

import { LifecycleScope, type TimerDriver } from './core/lifecycle.js';
import {
  createGnomeRuntimeBridge,
  createIntegratedNasuIslandApp,
  loadGnomeRuntimeModules,
  type GSettingsLike,
  type IntegratedNasuIslandApp,
} from './integration/index.js';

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
  private app: IntegratedNasuIslandApp | null = null;

  public override enable(): void {
    if (this.scope) {
      this.disable();
    }

    const scope = new LifecycleScope(createGjsTimerDriver());
    let settings: GSettingsLike | null = null;
    try {
      settings = this.getSettings();
    } catch {
      settings = null;
    }

    const app = createIntegratedNasuIslandApp({
      scope,
      settings,
      translate: (msgid) => this.gettext(msgid),
      autoConnectIpc: true,
    });
    app.start();

    this.scope = scope;
    this.app = app;

    void loadGnomeRuntimeModules()
      .then((modules) => {
        if (!modules || scope.isDisposed || app.isDisposed()) {
          return;
        }
        const bridge = createGnomeRuntimeBridge(modules);
        if (scope.isDisposed || app.isDisposed()) {
          bridge.dispose();
          return;
        }
        app.attachRuntimeBridge(bridge);
      })
      .catch(() => {
        // Stay gracefully in headless fallback if GNOME Shell runtime modules are unavailable.
      });
  }

  public override disable(): void {
    const activeApp = this.app;
    const activeScope = this.scope;
    this.app = null;
    this.scope = null;
    activeApp?.dispose();
    activeScope?.dispose();
  }
}
