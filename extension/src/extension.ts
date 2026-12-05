import Gio from 'gi://Gio';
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
import { resolveRuntimeSocketPath } from './ipc/index.js';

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

function decodeAsciiBytes(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i] ?? 0);
  }
  return out;
}

function createThermalTempReader(): () => number | null {
  let cachedTempPath: string | null | undefined;
  const preferredTypes = ['x86_pkg_temp', 'tcpu', 'coretemp', 'k10temp', 'acpitz'];

  const resolveTempPath = (): string | null => {
    if (typeof GLib.file_get_contents !== 'function') {
      return null;
    }
    let fallbackPath: string | null = null;
    for (let idx = 0; idx < 12; idx += 1) {
      const base = `/sys/class/thermal/thermal_zone${idx}`;
      try {
        const [ok, rawType] = GLib.file_get_contents(`${base}/type`);
        if (!ok) {
          continue;
        }
        const zoneType = decodeAsciiBytes(rawType).trim().toLowerCase();
        const tempPath = `${base}/temp`;
        if (preferredTypes.some((hint) => zoneType.includes(hint))) {
          return tempPath;
        }
        if (!fallbackPath) {
          fallbackPath = tempPath;
        }
      } catch {
        // Stop scanning silently on missing thermal zones.
      }
    }
    return fallbackPath;
  };

  return (): number | null => {
    if (typeof GLib.file_get_contents !== 'function') {
      return null;
    }
    if (cachedTempPath === undefined) {
      cachedTempPath = resolveTempPath();
    }
    if (!cachedTempPath) {
      return null;
    }
    try {
      const [ok, rawTemp] = GLib.file_get_contents(cachedTempPath);
      if (!ok) {
        return null;
      }
      const milliC = Number.parseInt(decodeAsciiBytes(rawTemp).trim(), 10);
      if (!Number.isFinite(milliC) || milliC <= 0 || milliC > 150_000) {
        return null;
      }
      return milliC / 1000;
    } catch {
      return null;
    }
  };
}

function createDiskUsageReader(): () => { readonly usedGb: number; readonly totalGb: number; readonly percent: number } | null {
  let lastReadMs = 0;
  let cached: { readonly usedGb: number; readonly totalGb: number; readonly percent: number } | null = null;
  const CACHE_TTL_MS = 15_000;

  return () => {
    const nowMs = Date.now();
    if (cached !== null && nowMs - lastReadMs < CACHE_TTL_MS) {
      return cached;
    }
    try {
      const root = Gio.File.new_for_path('/');
      const info = root.query_filesystem_info?.('filesystem::size,filesystem::free', null);
      if (!info || typeof info.get_attribute_uint64 !== 'function') {
        return cached;
      }
      const totalBytes = info.get_attribute_uint64('filesystem::size');
      const freeBytes = info.get_attribute_uint64('filesystem::free');
      if (!Number.isFinite(totalBytes) || totalBytes <= 0 || !Number.isFinite(freeBytes)) {
        return cached;
      }
      const usedBytes = Math.max(0, totalBytes - freeBytes);
      const gbDiv = 1024 * 1024 * 1024;
      cached = {
        usedGb: usedBytes / gbDiv,
        totalGb: totalBytes / gbDiv,
        percent: Math.max(0, Math.min(100, (usedBytes / totalBytes) * 100)),
      };
      lastReadMs = nowMs;
      return cached;
    } catch {
      return cached;
    }
  };
}

function createFileSizeReader(): (filePath: string) => number | null {
  return (filePath: string): number | null => {
    try {
      if (!filePath || !filePath.startsWith('/')) {
        return null;
      }
      const file = Gio.File.new_for_path(filePath);
      const info = file.query_info?.('standard::size', 0, null);
      const size = info?.get_size?.();
      if (typeof size === 'number' && Number.isFinite(size) && size >= 0) {
        return size;
      }
      return null;
    } catch {
      return null;
    }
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
    } catch (err) {
      console.warn(
        '[nasuIsland]',
        'Failed to load GSettings schema:',
        err instanceof Error ? err.message : String(err),
      );
      settings = null;
    }

    const socketPath = resolveRuntimeSocketPath(undefined, GLib);
    let downloadsDirPath: string | null = null;
    try {
      if (
        typeof GLib.get_user_special_dir === 'function' &&
        GLib.UserDirectory?.DIRECTORY_DOWNLOAD !== undefined
      ) {
        downloadsDirPath = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD);
      }
    } catch {
      downloadsDirPath = null;
    }

    const app = createIntegratedNasuIslandApp({
      scope,
      settings,
      socketPath,
      downloadsDirPath,
      readCpuTemperatureC: createThermalTempReader(),
      readDiskUsage: createDiskUsageReader(),
      readFileSize: createFileSizeReader(),
      translate: (msgid) => this.gettext(msgid),
      openPreferences: () => {
        try {
          this.openPreferences();
        } catch (err) {
          console.warn(
            '[nasuIsland]',
            'Failed to open preferences window:',
            err instanceof Error ? err.message : String(err),
          );
        }
      },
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
      .catch((err) => {
        console.warn(
          '[nasuIsland]',
          'Runtime bridge attachment failed:',
          err instanceof Error ? err.message : String(err),
        );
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
