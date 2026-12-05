import {
  DEFAULT_SETTINGS_SNAPSHOT,
  type ExtensionSettingsSnapshot,
  type HudStyle,
  type IslandStateBus,
  type PulseViewMode,
  type SurfaceMaterial,
  type TopBarMode,
  type UiLanguage,
} from '../contracts.js';
import type { Disposable, LifecycleScope, SignalTarget } from '../core/lifecycle.js';

export const GSETTINGS_SCHEMA_ID = 'org.gnome.shell.extensions.nasu-island' as const;

export const GSETTINGS_SCHEMA_KEYS = {
  material: 'material',
  topBarMode: 'top-bar-mode',
  enabledMonitors: 'enabled-monitors',
  language: 'language',
  hoverCenterHalfWidthPx: 'hover-center-half-width-px',
  hoverDelayMs: 'hover-delay-ms',
  nookWidgets: 'nook-widgets',
  liveActivitiesEnabled: 'live-activities-enabled',
  pulseViewMode: 'pulse-view-mode',
  hudStyle: 'hud-style',
  toggleNookShortcut: 'toggle-nook-shortcut',
} as const;

export type GSettingsSchemaKey =
  (typeof GSETTINGS_SCHEMA_KEYS)[keyof typeof GSETTINGS_SCHEMA_KEYS];

export const ALL_GSETTINGS_SCHEMA_KEYS: readonly GSettingsSchemaKey[] = [
  GSETTINGS_SCHEMA_KEYS.material,
  GSETTINGS_SCHEMA_KEYS.topBarMode,
  GSETTINGS_SCHEMA_KEYS.enabledMonitors,
  GSETTINGS_SCHEMA_KEYS.language,
  GSETTINGS_SCHEMA_KEYS.hoverCenterHalfWidthPx,
  GSETTINGS_SCHEMA_KEYS.hoverDelayMs,
  GSETTINGS_SCHEMA_KEYS.nookWidgets,
  GSETTINGS_SCHEMA_KEYS.liveActivitiesEnabled,
  GSETTINGS_SCHEMA_KEYS.pulseViewMode,
  GSETTINGS_SCHEMA_KEYS.hudStyle,
  GSETTINGS_SCHEMA_KEYS.toggleNookShortcut,
] as const;

export const HOVER_CENTER_HALF_WIDTH_RANGE = { min: 60, max: 320 } as const;
export const HOVER_DELAY_MS_RANGE = { min: 0, max: 1000 } as const;

export interface GSettingsLike extends SignalTarget {
  get_string(key: string): string;
  get_int(key: string): number;
  get_boolean(key: string): boolean;
  get_strv(key: string): string[];
  set_strv?(key: string, value: readonly string[]): boolean;
}

export interface GSettingsBridgeOptions {
  readonly scope: LifecycleScope;
  readonly settings: GSettingsLike;
  readonly bus: IslandStateBus;
  readonly syncBackNookWidgets?: boolean;
}

export interface GSettingsBridge extends Disposable {
  getSnapshot(): ExtensionSettingsSnapshot;
  refresh(): ExtensionSettingsSnapshot;
  isDisposed(): boolean;
}

function isSurfaceMaterial(value: string): value is SurfaceMaterial {
  return value === 'liquid-glass' || value === 'classic';
}

function isTopBarMode(value: string): value is TopBarMode {
  return value === 'seamless-full-width' || value === 'slide-below' || value === 'auto-hide';
}

function isUiLanguage(value: string): value is UiLanguage {
  return value === 'vi' || value === 'en';
}

function isPulseViewMode(value: string): value is PulseViewMode {
  return value === 'cards' || value === 'rings' || value === 'list';
}

function isHudStyle(value: string): value is HudStyle {
  return value === 'classic' || value === 'inline';
}

function clampInteger(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

function normalizeUniqueStringList(values: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of values) {
    if (typeof item !== 'string') {
      continue;
    }
    const trimmed = item.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function safeReadString(settings: GSettingsLike, key: string, fallback: string): string {
  try {
    const raw = settings.get_string(key);
    return typeof raw === 'string' ? raw : fallback;
  } catch {
    return fallback;
  }
}

function safeReadInt(settings: GSettingsLike, key: string, fallback: number): number {
  try {
    const raw = settings.get_int(key);
    return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
  } catch {
    return fallback;
  }
}

function safeReadBoolean(settings: GSettingsLike, key: string, fallback: boolean): boolean {
  try {
    const raw = settings.get_boolean(key);
    return typeof raw === 'boolean' ? raw : fallback;
  } catch {
    return fallback;
  }
}

function safeReadStrv(
  settings: GSettingsLike,
  key: string,
  fallback: readonly string[],
): readonly string[] {
  try {
    const raw = settings.get_strv(key);
    if (!Array.isArray(raw)) {
      return [...fallback];
    }
    return normalizeUniqueStringList(raw);
  } catch {
    return [...fallback];
  }
}

export function sameStringList(a: readonly string[], b: readonly string[]): boolean {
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

export function areSettingsSnapshotsEqual(
  a: ExtensionSettingsSnapshot,
  b: ExtensionSettingsSnapshot,
): boolean {
  return (
    a.material === b.material &&
    a.topBarMode === b.topBarMode &&
    a.language === b.language &&
    a.hoverCenterHalfWidthPx === b.hoverCenterHalfWidthPx &&
    a.hoverDelayMs === b.hoverDelayMs &&
    a.liveActivitiesEnabled === b.liveActivitiesEnabled &&
    a.pulseViewMode === b.pulseViewMode &&
    a.hudStyle === b.hudStyle &&
    sameStringList(a.enabledMonitors, b.enabledMonitors) &&
    sameStringList(a.nookWidgets, b.nookWidgets) &&
    sameStringList(a.toggleNookShortcut, b.toggleNookShortcut)
  );
}

export function readSettingsSnapshot(settings: GSettingsLike): ExtensionSettingsSnapshot {
  const rawMaterial = safeReadString(
    settings,
    GSETTINGS_SCHEMA_KEYS.material,
    DEFAULT_SETTINGS_SNAPSHOT.material,
  );
  const rawTopBarMode = safeReadString(
    settings,
    GSETTINGS_SCHEMA_KEYS.topBarMode,
    DEFAULT_SETTINGS_SNAPSHOT.topBarMode,
  );
  const rawLanguage = safeReadString(
    settings,
    GSETTINGS_SCHEMA_KEYS.language,
    DEFAULT_SETTINGS_SNAPSHOT.language,
  );
  const rawPulseViewMode = safeReadString(
    settings,
    GSETTINGS_SCHEMA_KEYS.pulseViewMode,
    DEFAULT_SETTINGS_SNAPSHOT.pulseViewMode,
  );
  const rawHudStyle = safeReadString(
    settings,
    GSETTINGS_SCHEMA_KEYS.hudStyle,
    DEFAULT_SETTINGS_SNAPSHOT.hudStyle,
  );

  const hoverCenterHalfWidthPx = clampInteger(
    safeReadInt(
      settings,
      GSETTINGS_SCHEMA_KEYS.hoverCenterHalfWidthPx,
      DEFAULT_SETTINGS_SNAPSHOT.hoverCenterHalfWidthPx,
    ),
    HOVER_CENTER_HALF_WIDTH_RANGE.min,
    HOVER_CENTER_HALF_WIDTH_RANGE.max,
    DEFAULT_SETTINGS_SNAPSHOT.hoverCenterHalfWidthPx,
  );

  const hoverDelayMs = clampInteger(
    safeReadInt(
      settings,
      GSETTINGS_SCHEMA_KEYS.hoverDelayMs,
      DEFAULT_SETTINGS_SNAPSHOT.hoverDelayMs,
    ),
    HOVER_DELAY_MS_RANGE.min,
    HOVER_DELAY_MS_RANGE.max,
    DEFAULT_SETTINGS_SNAPSHOT.hoverDelayMs,
  );

  const enabledMonitors = safeReadStrv(
    settings,
    GSETTINGS_SCHEMA_KEYS.enabledMonitors,
    DEFAULT_SETTINGS_SNAPSHOT.enabledMonitors,
  );
  const nookWidgets = safeReadStrv(
    settings,
    GSETTINGS_SCHEMA_KEYS.nookWidgets,
    DEFAULT_SETTINGS_SNAPSHOT.nookWidgets,
  );
  const liveActivitiesEnabled = safeReadBoolean(
    settings,
    GSETTINGS_SCHEMA_KEYS.liveActivitiesEnabled,
    DEFAULT_SETTINGS_SNAPSHOT.liveActivitiesEnabled,
  );
  const toggleNookShortcut = safeReadStrv(
    settings,
    GSETTINGS_SCHEMA_KEYS.toggleNookShortcut,
    DEFAULT_SETTINGS_SNAPSHOT.toggleNookShortcut,
  );

  return {
    material: isSurfaceMaterial(rawMaterial) ? rawMaterial : DEFAULT_SETTINGS_SNAPSHOT.material,
    topBarMode: isTopBarMode(rawTopBarMode) ? rawTopBarMode : DEFAULT_SETTINGS_SNAPSHOT.topBarMode,
    enabledMonitors,
    language: isUiLanguage(rawLanguage) ? rawLanguage : DEFAULT_SETTINGS_SNAPSHOT.language,
    hoverCenterHalfWidthPx,
    hoverDelayMs,
    nookWidgets,
    liveActivitiesEnabled,
    pulseViewMode: isPulseViewMode(rawPulseViewMode)
      ? rawPulseViewMode
      : DEFAULT_SETTINGS_SNAPSHOT.pulseViewMode,
    hudStyle: isHudStyle(rawHudStyle) ? rawHudStyle : DEFAULT_SETTINGS_SNAPSHOT.hudStyle,
    toggleNookShortcut,
  };
}

export function createGSettingsBridge(options: GSettingsBridgeOptions): GSettingsBridge {
  const bridgeScope = options.scope.createChild();
  const syncBackNookWidgets = options.syncBackNookWidgets ?? true;
  let lastSnapshot = readSettingsSnapshot(options.settings);
  let writingBack = false;
  let disposed = false;

  if (!areSettingsSnapshotsEqual(options.bus.getSnapshot().settings, lastSnapshot)) {
    options.bus.updateSettings(lastSnapshot);
  }

  const refresh = (): ExtensionSettingsSnapshot => {
    if (disposed) {
      return lastSnapshot;
    }
    const next = readSettingsSnapshot(options.settings);
    if (!areSettingsSnapshotsEqual(lastSnapshot, next)) {
      lastSnapshot = next;
      options.bus.updateSettings(next);
    } else if (!areSettingsSnapshotsEqual(options.bus.getSnapshot().settings, next)) {
      options.bus.updateSettings(next);
    }
    return lastSnapshot;
  };

  bridgeScope.connectSignal(options.settings, 'changed', () => {
    if (disposed || writingBack) {
      return;
    }
    refresh();
  });

  if (syncBackNookWidgets && typeof options.settings.set_strv === 'function') {
    const setStrv = options.settings.set_strv.bind(options.settings);
    bridgeScope.track(
      options.bus.subscribe('settings.changed', (nextSettings) => {
        if (disposed || writingBack) {
          return;
        }
        if (sameStringList(lastSnapshot.nookWidgets, nextSettings.nookWidgets)) {
          lastSnapshot = nextSettings;
          return;
        }
        writingBack = true;
        try {
          setStrv(GSETTINGS_SCHEMA_KEYS.nookWidgets, [...nextSettings.nookWidgets]);
          lastSnapshot = nextSettings;
        } catch {
          // Ignore write-back failure when GSettings backend is read-only.
        } finally {
          writingBack = false;
        }
      }),
    );
  }

  const bridge: GSettingsBridge = {
    getSnapshot(): ExtensionSettingsSnapshot {
      return lastSnapshot;
    },

    refresh,

    isDisposed(): boolean {
      return disposed;
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      if (!bridgeScope.isDisposed) {
        bridgeScope.dispose();
      }
    },
  };

  bridgeScope.onDispose(() => {
    disposed = true;
  });

  return bridge;
}
