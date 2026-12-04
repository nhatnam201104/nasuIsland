export const PREFS_SCHEMA_ID = 'org.gnome.shell.extensions.nasu-island' as const;

export const SURFACE_MATERIALS = ['liquid-glass', 'classic'] as const;
export type PrefsSurfaceMaterial = (typeof SURFACE_MATERIALS)[number];

export const TOP_BAR_MODES = ['seamless-full-width', 'slide-below', 'auto-hide'] as const;
export type PrefsTopBarMode = (typeof TOP_BAR_MODES)[number];

export const UI_LANGUAGES = ['vi', 'en'] as const;
export type PrefsLanguage = (typeof UI_LANGUAGES)[number];

export const PULSE_VIEW_MODES = ['cards', 'rings', 'list'] as const;
export type PrefsPulseViewMode = (typeof PULSE_VIEW_MODES)[number];

export interface PrefsDefaults {
  readonly material: PrefsSurfaceMaterial;
  readonly topBarMode: PrefsTopBarMode;
  readonly enabledMonitors: readonly string[];
  readonly language: PrefsLanguage;
  readonly hoverCenterHalfWidthPx: number;
  readonly hoverDelayMs: number;
  readonly nookWidgets: readonly string[];
  readonly liveActivitiesEnabled: boolean;
  readonly pulseViewMode: PrefsPulseViewMode;
  readonly toggleNookShortcut: readonly string[];
}

export const DEFAULT_PREFS: PrefsDefaults = {
  material: 'liquid-glass',
  topBarMode: 'seamless-full-width',
  enabledMonitors: [],
  language: 'vi',
  hoverCenterHalfWidthPx: 130,
  hoverDelayMs: 120,
  nookWidgets: ['media', 'volume-mixer', 'lyrics', 'pulse', 'downloads', 'bluetooth'],
  liveActivitiesEnabled: true,
  pulseViewMode: 'cards',
  toggleNookShortcut: ['<Super>i'],
};

export function clampHoverCenterHalfWidth(px: number): number {
  if (!Number.isFinite(px)) {
    return DEFAULT_PREFS.hoverCenterHalfWidthPx;
  }
  return Math.min(320, Math.max(60, Math.round(px)));
}

export function clampHoverDelayMs(ms: number): number {
  if (!Number.isFinite(ms)) {
    return DEFAULT_PREFS.hoverDelayMs;
  }
  return Math.min(1000, Math.max(0, Math.round(ms)));
}
