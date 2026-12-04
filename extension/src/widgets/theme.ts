import type {
  SurfaceMaterial,
  WidgetHandle,
  WidgetMountContext,
  WidgetPlugin,
} from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';

export interface TypedWidgetPlugin<THandle extends WidgetHandle> extends WidgetPlugin {
  mount(context: WidgetMountContext): THandle;
}

/**
 * Aesthetic v3 design tokens: neutral frosted glass and flat monochrome surfaces only.
 * Multi-color gradients are strictly forbidden across all widget surfaces and meters.
 */
export const AESTHETIC_V3_TOKENS = {
  surfaceLiquidGlass: 'rgba(16, 18, 22, 0.84)',
  surfaceClassic: 'rgba(14, 15, 18, 0.94)',
  cardBackground: 'rgba(255, 255, 255, 0.05)',
  cardBackgroundHover: 'rgba(255, 255, 255, 0.09)',
  cardBorder: 'rgba(255, 255, 255, 0.12)',
  textPrimary: 'rgba(244, 246, 250, 0.94)',
  textSecondary: 'rgba(244, 246, 250, 0.64)',
  textMuted: 'rgba(244, 246, 250, 0.40)',
  monochromePrimary: 'rgba(244, 246, 250, 0.92)',
  monochromeBar: 'rgba(244, 246, 250, 0.88)',
  monochromeBoost: 'rgba(244, 246, 250, 0.72)',
  monochromeReferenceMark: 'rgba(244, 246, 250, 0.56)',
  trackBackground: 'rgba(255, 255, 255, 0.18)',
  mutedFill: 'rgba(255, 255, 255, 0.28)',
} as const;

export const WIDGET_STYLE_CLASSES = {
  nookPanel: 'nasu-nook-panel',
  hudPill: 'nasu-hud-pill',
  fftBar: 'nasu-fft-bar',
  mediaProgressTrack: 'nasu-media-progress-track',
  mediaProgressFill: 'nasu-media-progress-fill',
  widgetCard: 'nasu-widget-card',
  widgetCardClassic: 'nasu-widget-card--classic',
  lyricsActiveLine: 'nasu-lyrics-line--active',
  lyricsInactiveLine: 'nasu-lyrics-line',
  mixerSliderTrack: 'nasu-mixer-slider-track',
  mixerSliderFill: 'nasu-mixer-slider-fill',
  mixerReferenceMark: 'nasu-mixer-reference-mark',
  pulseChart: 'nasu-pulse-chart',
  pulseRing: 'nasu-pulse-ring',
  pulseListRow: 'nasu-pulse-list-row',
  trayDropZone: 'nasu-tray-drop-zone',
  trayDropZoneActive: 'nasu-tray-drop-zone--active',
  timerRuler: 'nasu-timer-ruler',
} as const;

export interface WidgetSurfaceStyle {
  readonly material: SurfaceMaterial;
  readonly backgroundColor: string;
  readonly borderColor: string;
  readonly textColor: string;
  readonly accentColor: string;
  readonly styleClass: string;
}

export function resolveWidgetSurfaceStyle(material: SurfaceMaterial): WidgetSurfaceStyle {
  const isClassic = material === 'classic';
  return {
    material,
    backgroundColor: isClassic
      ? AESTHETIC_V3_TOKENS.surfaceClassic
      : AESTHETIC_V3_TOKENS.surfaceLiquidGlass,
    borderColor: AESTHETIC_V3_TOKENS.cardBorder,
    textColor: AESTHETIC_V3_TOKENS.textPrimary,
    accentColor: AESTHETIC_V3_TOKENS.monochromePrimary,
    styleClass: isClassic
      ? `${WIDGET_STYLE_CLASSES.widgetCard} ${WIDGET_STYLE_CLASSES.widgetCardClassic}`
      : WIDGET_STYLE_CLASSES.widgetCard,
  };
}

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

export class StateEmitter<TState> {
  private readonly listeners = new Set<(state: TState) => void>();

  public subscribe(listener: (state: TState) => void): Disposable {
    this.listeners.add(listener);
    let active = true;
    return {
      dispose: () => {
        if (!active) {
          return;
        }
        active = false;
        this.listeners.delete(listener);
      },
    };
  }

  public emit(state: TState): void {
    for (const listener of [...this.listeners]) {
      listener(state);
    }
  }

  public clear(): void {
    this.listeners.clear();
  }

  public get size(): number {
    return this.listeners.size;
  }
}
