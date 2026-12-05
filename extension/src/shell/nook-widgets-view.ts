import type { PulseViewMode } from '../contracts.js';
import type { OpenNookMode } from '../nook/index.js';
import { snapMixerVolumePercent } from '../widgets/volume-mixer.js';
import type {
  GjsActorLike,
  GjsCairoContextLike,
  GjsClutterEventLike,
  GjsShellRuntimeModules,
} from './surface-adapter.js';

export interface TrackedActorSignal {
  readonly actor: GjsActorLike;
  readonly id: number;
}

export interface MediaSurfaceSnapshot {
  readonly title: string;
  readonly artist: string;
  readonly artUrl?: string;
  readonly playbackStatus: 'playing' | 'paused' | 'stopped';
  readonly canControl: boolean;
  readonly hasTrack: boolean;
  readonly progressRatio: number;
  readonly elapsedLabel: string;
  readonly durationLabel: string;
  readonly fftBands: readonly number[];
  readonly lyricsPrevLine: string | null;
  readonly lyricsActiveLine: string | null;
  readonly lyricsNextLine: string | null;
  readonly lyricsEmptyLabel: string;
  readonly lyricsOpen: boolean;
  readonly onControl: (action: 'previous' | 'playPause' | 'next') => void;
  readonly onSeekRatio: (ratio: number) => void;
  readonly onToggleLyrics: () => void;
}

export interface VolumeMixerStreamSnapshot {
  readonly id: number;
  readonly appName: string;
  readonly mediaName: string;
  readonly percent: number;
  readonly muted: boolean;
  readonly isBoosted: boolean;
}

export interface VolumeMixerOutputSnapshot {
  readonly id: number;
  readonly description: string;
  readonly isDefault: boolean;
  readonly volumePercent: number;
  readonly muted: boolean;
}

export interface VolumeMixerSurfaceSnapshot {
  readonly streams: readonly VolumeMixerStreamSnapshot[];
  readonly outputs: readonly VolumeMixerOutputSnapshot[];
  readonly emptyStreamsLabel: string;
  readonly outputSectionLabel: string;
  readonly onToggleMute: (streamId: number) => void;
  readonly onStepVolume: (streamId: number, deltaPercent: number) => void;
  readonly onSetVolumePercent: (streamId: number, percent: number) => void;
  readonly onSelectOutput: (outputId: number) => void;
}

export interface PulseSeriesCardSnapshot {
  readonly id: 'cpu' | 'ram' | 'gpu' | 'network' | 'power';
  readonly label: string;
  readonly valueLabel: string;
  readonly series: readonly number[];
}

export interface PulseRingMetricSnapshot {
  readonly id: 'cpu' | 'ram' | 'gpu';
  readonly label: string;
  readonly fraction: number;
  readonly valueLabel: string;
}

export interface PulseListRowSnapshot {
  readonly id: 'cpu' | 'ram' | 'gpu' | 'net-rx' | 'net-tx' | 'power';
  readonly label: string;
  readonly valueLabel: string;
}

export interface PulseSurfaceSnapshot {
  readonly viewMode: PulseViewMode;
  readonly cpuPercent: number;
  readonly ramPercent: number;
  readonly ramLabel: string;
  readonly gpuPercent: number | null;
  readonly networkLabel: string;
  readonly powerWatts: number | null;
  readonly temperatureC: number | null;
  readonly sampleCount: number;
  readonly cards: readonly PulseSeriesCardSnapshot[];
  readonly rings: readonly PulseRingMetricSnapshot[];
  readonly listRows: readonly PulseListRowSnapshot[];
}

export interface TimerRulerTickSnapshot {
  readonly minutes: number;
  readonly isMajor: boolean;
  readonly isSelected: boolean;
}

export interface TimerSurfaceSnapshot {
  readonly mode: 'quick-timer' | 'pomodoro';
  readonly phaseLabel: string;
  readonly status: 'idle' | 'running' | 'paused' | 'completed';
  readonly formattedTime: string;
  readonly progressRatio: number;
  readonly quickMinutes: number;
  readonly rulerTicks: readonly TimerRulerTickSnapshot[];
  readonly canStart: boolean;
  readonly canPause: boolean;
  readonly canResume: boolean;
  readonly canReset: boolean;
  readonly onSetMode: (mode: 'quick-timer' | 'pomodoro') => void;
  readonly onSetQuickMinutes: (minutes: number) => void;
  readonly onScrollMinutes: (deltaMinutes: number) => void;
  readonly onStart: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onReset: () => void;
}

export interface BluetoothDeviceSnapshot {
  readonly address: string;
  readonly name: string;
  readonly connected: boolean;
  readonly batteryPercent?: number;
  readonly icon: string;
  readonly busy: boolean;
}

export interface BluetoothSurfaceSnapshot {
  readonly devices: readonly BluetoothDeviceSnapshot[];
  readonly emptyLabel: string;
  readonly onConnect: (address: string) => void;
  readonly onDisconnect: (address: string) => void;
}

export interface FileTrayEntrySnapshot {
  readonly id: string;
  readonly name: string;
  readonly path: string;
}

export interface DownloadEntrySnapshot {
  readonly id: string;
  readonly fileName: string;
  readonly path: string;
  readonly statusLabel: string;
  readonly progressRatio: number | null;
  readonly progressLabel: string;
}

export interface FileTraySurfaceSnapshot {
  readonly trayItems: readonly FileTrayEntrySnapshot[];
  readonly downloads: readonly DownloadEntrySnapshot[];
  readonly isDragOver: boolean;
  readonly dropHintLabel: string;
  readonly emptyDownloadsLabel: string;
  readonly downloadsDirPath: string | null;
  readonly onDropFiles: (paths: readonly string[]) => void;
  readonly onDragOverChange: (active: boolean) => void;
  readonly onOpenPath: (path: string) => void;
  readonly onOpenFolder: (path: string) => void;
  readonly onRemoveTrayFile: (path: string) => void;
  readonly onClearTray: () => void;
  readonly onOpenDownloadsDir: () => void;
}

export interface NookWidgetSurfaceProvider {
  getMediaView(): MediaSurfaceSnapshot | null;
  getVolumeMixerView(): VolumeMixerSurfaceSnapshot | null;
  getPulseView(): PulseSurfaceSnapshot | null;
  getTimerView(): TimerSurfaceSnapshot | null;
  getBluetoothView(): BluetoothSurfaceSnapshot | null;
  getFileTrayView(): FileTraySurfaceSnapshot | null;
}

export interface NookWidgetRenderEnv {
  readonly modules: GjsShellRuntimeModules;
  readonly translate: (msgid: string) => string;
  readonly signals: TrackedActorSignal[];
  readonly expanded: boolean;
  readonly compactColumnWidthPx?: number;
}

const DEFAULT_SCROLL_UP = 0;
const DEFAULT_SCROLL_DOWN = 1;
const DEFAULT_SCROLL_SMOOTH = 4;
const TIMER_RULER_MAX_MINUTES = 60;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

function clampText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

export function sanitizeLocalArtUrl(artUrl?: string): string | null {
  if (typeof artUrl !== 'string') {
    return null;
  }
  const trimmed = artUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (/["'()\r\n\\]/.test(trimmed)) {
    return null;
  }
  if (trimmed.startsWith('file:///')) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    return `file://${encodeURI(trimmed)}`;
  }
  return null;
}

export function parseDroppedUriList(input: unknown): readonly string[] {
  const results: string[] = [];
  const pushCandidate = (raw: string): void => {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      return;
    }
    if (trimmed.startsWith('file://')) {
      try {
        const decoded = decodeURIComponent(trimmed.slice('file://'.length));
        if (decoded.startsWith('/')) {
          results.push(decoded);
        }
      } catch {
        // Ignore malformed percent-encoding.
      }
      return;
    }
    if (trimmed.startsWith('/')) {
      results.push(trimmed);
    }
  };

  if (typeof input === 'string') {
    for (const line of input.split(/\r?\n/)) {
      pushCandidate(line);
    }
  } else if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item === 'string') {
        pushCandidate(item);
      }
    }
  } else if (input && typeof input === 'object') {
    const src = input as {
      readonly uri?: unknown;
      readonly uris?: unknown;
      readonly uriList?: unknown;
      readonly filePath?: unknown;
      readonly path?: unknown;
      readonly get_uri?: () => string | null;
      readonly get_path?: () => string | null;
    };
    if (typeof src.uri === 'string') {
      pushCandidate(src.uri);
    }
    if (typeof src.uriList === 'string') {
      for (const line of src.uriList.split(/\r?\n/)) {
        pushCandidate(line);
      }
    }
    if (Array.isArray(src.uris)) {
      for (const item of src.uris) {
        if (typeof item === 'string') {
          pushCandidate(item);
        }
      }
    }
    if (typeof src.filePath === 'string') {
      pushCandidate(src.filePath);
    }
    if (typeof src.path === 'string') {
      pushCandidate(src.path);
    }
    if (typeof src.get_path === 'function') {
      const p = src.get_path();
      if (typeof p === 'string') {
        pushCandidate(p);
      }
    } else if (typeof src.get_uri === 'function') {
      const u = src.get_uri();
      if (typeof u === 'string') {
        pushCandidate(u);
      }
    }
  }

  return [...new Set(results)];
}

export function downsampleFftBands(bands: readonly number[], targetCount: number): readonly number[] {
  if (bands.length === 0 || targetCount <= 0) {
    return [];
  }
  if (bands.length <= targetCount) {
    return bands.map((v) => clampUnit(v));
  }
  const out: number[] = [];
  const step = bands.length / targetCount;
  for (let i = 0; i < targetCount; i += 1) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let peak = 0;
    for (let j = start; j < end && j < bands.length; j += 1) {
      peak = Math.max(peak, clampUnit(bands[j] ?? 0));
    }
    out.push(peak);
  }
  return out;
}

function setButtonChild(button: GjsActorLike, child: GjsActorLike): void {
  if (typeof button.set_child === 'function') {
    button.set_child(child);
  } else {
    button.add_child?.(child);
  }
}

function connectSignal(
  actor: GjsActorLike,
  signals: TrackedActorSignal[],
  signalName: string,
  handler: (...args: unknown[]) => unknown,
): void {
  if (typeof actor.connect !== 'function') {
    return;
  }
  const id = actor.connect(signalName, handler);
  signals.push({ actor, id });
}

function connectClick(
  env: NookWidgetRenderEnv,
  actor: GjsActorLike,
  handler: () => void,
): void {
  const stop = env.modules.Clutter?.EVENT_STOP ?? true;
  const propagate = env.modules.Clutter?.EVENT_PROPAGATE ?? false;
  let handledByPress = false;

  // Fire on St-18 notify::pressed (Clutter.ClickGesture) or primary button-press
  // so high-frequency FFT/telemetry grid rebuilds cannot dispose the St.Button
  // between press and release.
  connectSignal(actor, env.signals, 'notify::pressed', () => {
    const isPressed = (actor as { readonly pressed?: boolean }).pressed === true;
    if (!isPressed || handledByPress) {
      return;
    }
    handledByPress = true;
    handler();
  });

  connectSignal(actor, env.signals, 'button-press-event', (_actor, rawEvent) => {
    const event = rawEvent as { readonly get_button?: () => number } | null | undefined;
    const btn = event?.get_button?.();
    if (typeof btn === 'number' && btn !== 1) {
      return propagate;
    }
    if (handledByPress) {
      return stop;
    }
    handledByPress = true;
    handler();
    return stop;
  });

  connectSignal(actor, env.signals, 'clicked', () => {
    if (handledByPress) {
      handledByPress = false;
      return;
    }
    handler();
  });
}

function computePointerRatioX(
  actor: GjsActorLike,
  rawEvent: unknown,
  fallbackWidthPx: number,
): number | null {
  const event = rawEvent as GjsClutterEventLike | null | undefined;
  const coords = event?.get_coords?.();
  if (!coords) {
    return null;
  }
  const [stageX] = coords;
  const pos = actor.get_transformed_position?.();
  const size = actor.get_size?.();
  const originX = pos ? pos[0] : 0;
  const width = size && Number.isFinite(size[0]) && size[0] > 1 ? size[0] : fallbackWidthPx;
  if (!Number.isFinite(width) || width <= 0) {
    return null;
  }
  return clampUnit((stageX - originX) / width);
}

function resolveScrollDelta(
  modules: GjsShellRuntimeModules,
  rawEvent: unknown,
): number {
  const event = rawEvent as GjsClutterEventLike | null | undefined;
  if (!event) {
    return 0;
  }
  const dir = event.get_scroll_direction?.();
  const up = modules.Clutter?.ScrollDirection?.UP ?? DEFAULT_SCROLL_UP;
  const down = modules.Clutter?.ScrollDirection?.DOWN ?? DEFAULT_SCROLL_DOWN;
  const smooth = modules.Clutter?.ScrollDirection?.SMOOTH ?? DEFAULT_SCROLL_SMOOTH;
  if (dir === up) {
    return 1;
  }
  if (dir === down) {
    return -1;
  }
  if (dir === smooth) {
    const delta = event.get_scroll_delta?.();
    if (delta) {
      const [dx, dy] = delta;
      if (Math.abs(dy) >= Math.abs(dx) && Math.abs(dy) > 0.01) {
        return dy < 0 ? 1 : -1;
      }
      if (Math.abs(dx) > 0.01) {
        return dx > 0 ? 1 : -1;
      }
    }
  }
  return 0;
}

function createCairoDrawingArea(
  env: NookWidgetRenderEnv,
  styleClass: string,
  widthPx: number,
  heightPx: number,
  drawFn: (cr: GjsCairoContextLike, width: number, height: number) => void,
  reactive: boolean = false,
): GjsActorLike {
  const { modules, signals } = env;
  const DrawingAreaCtor = modules.St.DrawingArea;
  const safeW = Math.max(2, Math.round(widthPx));
  const safeH = Math.max(2, Math.round(heightPx));

  if (!DrawingAreaCtor) {
    const fallback = new modules.St.BoxLayout({
      style_class: styleClass,
      reactive,
      track_hover: reactive,
      can_focus: false,
    });
    fallback.set_size(safeW, safeH);
    return fallback;
  }

  const area = new DrawingAreaCtor({
    style_class: styleClass,
    reactive,
    track_hover: reactive,
    can_focus: false,
  });
  area.set_size(safeW, safeH);

  connectSignal(area, signals, 'repaint', () => {
    let cr: GjsCairoContextLike | undefined;
    try {
      const surfaceSize = area.get_surface_size?.();
      const w = surfaceSize ? surfaceSize[0] : safeW;
      const h = surfaceSize ? surfaceSize[1] : safeH;
      if (!Number.isFinite(w) || !Number.isFinite(h) || w < 2 || h < 2) {
        return;
      }
      cr = area.get_context?.();
      if (!cr) {
        return;
      }
      drawFn(cr, w, h);
    } catch {
      // Never crash shell frame loop on Cairo errors in headless/transitional allocations.
    } finally {
      try {
        cr?.$dispose?.();
      } catch {
        // Ignore Cairo context disposal errors.
      }
    }
  });
  area.queue_repaint?.();

  return area;
}

function createActionButton(
  env: NookWidgetRenderEnv,
  options: {
    readonly styleClass: string;
    readonly iconName?: string;
    readonly label?: string;
    readonly accessibleName?: string;
    readonly iconSize?: number;
    readonly onClick: () => void;
  },
): GjsActorLike {
  const { modules } = env;
  const ButtonCtor = modules.St.Button;
  const IconCtor = modules.St.Icon;
  const LabelCtor = modules.St.Label;

  if (!ButtonCtor) {
    return LabelCtor
      ? new LabelCtor({ style_class: options.styleClass, text: options.label ?? '' })
      : new modules.St.BoxLayout({ style_class: options.styleClass, can_focus: false });
  }

  const button = new ButtonCtor({
    style_class: options.styleClass,
    reactive: true,
    track_hover: true,
    can_focus: false,
    ...(options.accessibleName ? { accessible_name: options.accessibleName } : {}),
    ...(!options.iconName && options.label ? { label: options.label } : {}),
  });

  if (options.iconName && IconCtor) {
    if (options.label && LabelCtor) {
      const inner = new modules.St.BoxLayout({
        style_class: 'nasu-btn-content',
        orientation: modules.Clutter?.Orientation?.HORIZONTAL ?? 0,
        can_focus: false,
      });
      inner.add_child?.(
        new IconCtor({
          icon_name: options.iconName,
          style_class: 'nasu-btn-icon',
          icon_size: options.iconSize ?? 13,
        }),
      );
      inner.add_child?.(
        new LabelCtor({
          style_class: 'nasu-btn-label',
          text: options.label,
        }),
      );
      setButtonChild(button, inner);
    } else {
      setButtonChild(
        button,
        new IconCtor({
          icon_name: options.iconName,
          style_class: 'nasu-btn-icon',
          icon_size: options.iconSize ?? 14,
        }),
      );
    }
  } else if (options.label && !options.iconName && typeof button.label !== 'string') {
    button.text = options.label;
  }

  connectClick(env, button, options.onClick);
  return button;
}

function createInteractiveScrubber(
  env: NookWidgetRenderEnv,
  ratio: number,
  options: {
    readonly widthPx: number;
    readonly onSeekRatio: (ratio: number) => void;
    readonly enabled: boolean;
  },
): GjsActorLike {
  const { modules, signals } = env;
  const widthPx = Math.max(60, Math.round(options.widthPx));
  const clampedRatio = clampUnit(ratio);

  const wrapper = new modules.St.BoxLayout({
    style_class: 'nasu-media-scrubber',
    reactive: options.enabled,
    track_hover: options.enabled,
    x_expand: true,
    can_focus: false,
  });

  const track = new modules.St.BoxLayout({
    style_class: 'nasu-media-progress-track',
    x_expand: true,
    can_focus: false,
  });
  track.set_size(widthPx, 5);

  const fillWidth = Math.round(widthPx * clampedRatio);
  if (fillWidth >= 1) {
    const fill = new modules.St.BoxLayout({
      style_class: 'nasu-media-progress-fill',
      can_focus: false,
    });
    fill.set_size(Math.max(2, fillWidth), 5);
    track.add_child?.(fill);
  }
  wrapper.add_child?.(track);

  if (options.enabled) {
    let dragging = false;
    const stop = modules.Clutter?.EVENT_STOP ?? true;
    const propagate = modules.Clutter?.EVENT_PROPAGATE ?? false;

    connectSignal(wrapper, signals, 'button-press-event', (_actor, rawEvent) => {
      dragging = true;
      const nextRatio = computePointerRatioX(wrapper, rawEvent, widthPx);
      if (nextRatio !== null) {
        options.onSeekRatio(nextRatio);
      }
      return stop;
    });
    connectSignal(wrapper, signals, 'motion-event', (_actor, rawEvent) => {
      if (!dragging) {
        return propagate;
      }
      const nextRatio = computePointerRatioX(wrapper, rawEvent, widthPx);
      if (nextRatio !== null) {
        options.onSeekRatio(nextRatio);
      }
      return stop;
    });
    connectSignal(wrapper, signals, 'button-release-event', () => {
      dragging = false;
      return propagate;
    });
    connectSignal(wrapper, signals, 'leave-event', () => {
      dragging = false;
      return propagate;
    });
  }

  return wrapper;
}

function createAlbumCoverActor(
  env: NookWidgetRenderEnv,
  artUrl: string | undefined,
  sizePx: number,
  isPlaying: boolean,
): GjsActorLike {
  const safeArtUrl = sanitizeLocalArtUrl(artUrl);
  if (safeArtUrl) {
    const cover = new env.modules.St.BoxLayout({
      style_class: 'nasu-media-cover nasu-media-cover--image',
      can_focus: false,
    });
    cover.set_size(sizePx, sizePx);
    cover.style = `background-image: url("${safeArtUrl}"); background-size: ${sizePx}px ${sizePx}px; border-radius: ${sizePx >= 64 ? 12 : 8}px;`;
    return cover;
  }

  // Fallback monochrome v3 vinyl disc drawn with Cairo (0 AI gradients).
  return createCairoDrawingArea(
    env,
    'nasu-media-cover nasu-media-cover--vinyl',
    sizePx,
    sizePx,
    (cr, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      const r = Math.min(w, h) / 2 - 1;

      cr.setSourceRGBA(0.10, 0.11, 0.14, 0.96);
      cr.arc(cx, cy, r, 0, Math.PI * 2);
      cr.fill();

      cr.setLineWidth(1);
      for (const factor of [0.84, 0.68, 0.52]) {
        cr.setSourceRGBA(1, 1, 1, isPlaying ? 0.16 : 0.10);
        cr.arc(cx, cy, Math.max(2, r * factor), 0, Math.PI * 2);
        cr.stroke();
      }

      // Outer rim highlight
      cr.setSourceRGBA(1, 1, 1, 0.24);
      cr.arc(cx, cy, r, 0, Math.PI * 2);
      cr.stroke();

      // Neutral silver center label
      cr.setSourceRGBA(0.89, 0.89, 0.91, isPlaying ? 0.92 : 0.64);
      cr.arc(cx, cy, Math.max(3, r * 0.28), 0, Math.PI * 2);
      cr.fill();

      // Spindle hole
      cr.setSourceRGBA(0.06, 0.07, 0.09, 1);
      cr.arc(cx, cy, Math.max(1.5, r * 0.09), 0, Math.PI * 2);
      cr.fill();
    },
  );
}

function appendCardHeader(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  iconName: string,
  titleText: string,
  badgeText?: string,
): void {
  const { modules } = env;
  const LabelCtor = modules.St.Label;
  const IconCtor = modules.St.Icon;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;

  const header = new modules.St.BoxLayout({
    style_class: 'nasu-card-header',
    orientation: horizontal,
    x_expand: true,
    can_focus: false,
  });

  if (IconCtor) {
    header.add_child?.(
      new IconCtor({
        icon_name: iconName,
        style_class: 'nasu-card-icon',
        icon_size: 13,
      }),
    );
  }

  if (LabelCtor) {
    header.add_child?.(
      new LabelCtor({
        style_class: 'nasu-nook-widget-title',
        text: titleText,
        x_expand: true,
      }),
    );

    if (badgeText && badgeText.length > 0) {
      header.add_child?.(
        new LabelCtor({
          style_class: 'nasu-card-badge',
          text: badgeText,
        }),
      );
    }
  }

  card.add_child?.(header);
}

function resolveBluetoothIconName(icon: string): string {
  const normalized = icon.trim().toLowerCase();
  if (normalized.includes('headphone') || normalized.includes('headset')) {
    return 'audio-headphones-symbolic';
  }
  if (normalized.includes('mouse')) {
    return 'input-mouse-symbolic';
  }
  if (normalized.includes('keyboard')) {
    return 'input-keyboard-symbolic';
  }
  if (normalized.includes('speaker') || normalized.includes('audio')) {
    return 'audio-speakers-symbolic';
  }
  return 'bluetooth-active-symbolic';
}

function buildFftStrip(
  env: NookWidgetRenderEnv,
  bands: readonly number[],
  barCount: number,
  maxHeightPx: number,
  isPlaying: boolean,
): GjsActorLike {
  const { modules } = env;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const alignEnd = modules.Clutter?.ActorAlign?.END;

  const sampled =
    bands.length > 0
      ? downsampleFftBands(bands, barCount)
      : new Array<number>(barCount).fill(0);

  const fftRow = new modules.St.BoxLayout({
    style_class: 'nasu-fft-row',
    orientation: horizontal,
    can_focus: false,
    ...(alignEnd !== undefined ? { y_align: alignEnd } : {}),
  });

  const barWidth = barCount > 10 ? 4 : 3;
  for (let i = 0; i < sampled.length; i += 1) {
    const level = sampled[i] ?? 0;
    const minH = isPlaying ? 4 : 3;
    const heightPx = Math.max(minH, Math.round(minH + level * Math.max(4, maxHeightPx - minH)));
    const bar = new modules.St.BoxLayout({
      style_class: 'nasu-fft-bar',
      can_focus: false,
      ...(alignEnd !== undefined ? { y_align: alignEnd } : {}),
    });
    bar.set_size(barWidth, heightPx);
    fftRow.add_child?.(bar);
  }
  return fftRow;
}

function buildLyricsColumn(
  env: NookWidgetRenderEnv,
  view: MediaSurfaceSnapshot,
  maxChars: number,
): GjsActorLike {
  const { modules } = env;
  const LabelCtor = modules.St.Label;
  const vertical = modules.Clutter?.Orientation?.VERTICAL ?? 1;

  const pane = new modules.St.BoxLayout({
    style_class: 'nasu-lyrics-pane',
    orientation: vertical,
    x_expand: true,
    can_focus: false,
  });

  if (!LabelCtor) {
    return pane;
  }

  if (view.lyricsActiveLine) {
    if (view.lyricsPrevLine) {
      pane.add_child?.(
        new LabelCtor({
          style_class: 'nasu-lyrics-prev',
          text: clampText(view.lyricsPrevLine, maxChars),
        }),
      );
    }
    pane.add_child?.(
      new LabelCtor({
        style_class: 'nasu-lyrics-active',
        text: clampText(view.lyricsActiveLine, maxChars),
      }),
    );
    if (view.lyricsNextLine) {
      pane.add_child?.(
        new LabelCtor({
          style_class: 'nasu-lyrics-next',
          text: clampText(view.lyricsNextLine, maxChars),
        }),
      );
    }
  } else {
    pane.add_child?.(
      new LabelCtor({
        style_class: 'nasu-lyrics-empty',
        text: view.lyricsEmptyLabel,
      }),
    );
  }

  return pane;
}

function populateMediaCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: MediaSurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const vertical = modules.Clutter?.Orientation?.VERTICAL ?? 1;
  const alignCenter = modules.Clutter?.ActorAlign?.CENTER;

  const isPlaying = view.playbackStatus === 'playing';

  const playerCol = new modules.St.BoxLayout({
    style_class: 'nasu-media-main-col',
    orientation: vertical,
    x_expand: true,
    can_focus: false,
  });

  // Top row: Square album cover (or monochrome vinyl) + track title/artist + compact FFT strip
  const topRow = new modules.St.BoxLayout({
    style_class: 'nasu-media-top-row',
    orientation: horizontal,
    x_expand: true,
    can_focus: false,
    ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
  });

  const coverSize = expanded ? 72 : 44;
  topRow.add_child?.(createAlbumCoverActor(env, view.artUrl, coverSize, isPlaying));

  const metaCol = new modules.St.BoxLayout({
    style_class: 'nasu-media-meta-col',
    orientation: vertical,
    x_expand: true,
    can_focus: false,
  });

  if (LabelCtor) {
    metaCol.add_child?.(
      new LabelCtor({
        style_class: view.hasTrack ? 'nasu-media-title' : 'nasu-nook-widget-summary',
        text: clampText(view.title, expanded ? (view.lyricsOpen ? 28 : 48) : 22),
      }),
    );
    if (view.artist.trim().length > 0) {
      metaCol.add_child?.(
        new LabelCtor({
          style_class: 'nasu-media-artist',
          text: clampText(view.artist, expanded ? (view.lyricsOpen ? 28 : 48) : 22),
        }),
      );
    }
  }

  if (!expanded && (isPlaying || view.fftBands.some((b) => b > 0.02))) {
    metaCol.add_child?.(buildFftStrip(env, view.fftBands, 8, 16, isPlaying));
  }

  topRow.add_child?.(metaCol);
  playerCol.add_child?.(topRow);

  // Scrubber + time labels (interactive click & drag seek)
  const scrubberWidth = expanded ? (view.lyricsOpen ? 280 : 540) : 228;
  playerCol.add_child?.(
    createInteractiveScrubber(env, view.progressRatio, {
      widthPx: scrubberWidth,
      onSeekRatio: view.onSeekRatio,
      enabled: view.hasTrack,
    }),
  );

  if (LabelCtor && (view.hasTrack || expanded)) {
    const timeRow = new modules.St.BoxLayout({
      style_class: 'nasu-meta-row',
      orientation: horizontal,
      x_expand: true,
      can_focus: false,
    });
    timeRow.add_child?.(
      new LabelCtor({
        style_class: 'nasu-meta-caption',
        text: view.elapsedLabel,
        x_expand: true,
      }),
    );
    timeRow.add_child?.(
      new LabelCtor({
        style_class: 'nasu-meta-caption',
        text: view.durationLabel,
      }),
    );
    playerCol.add_child?.(timeRow);
  }

  if (expanded && (isPlaying || view.fftBands.some((b) => b > 0.02))) {
    playerCol.add_child?.(buildFftStrip(env, view.fftBands, 16, 24, isPlaying));
  }

  // Controls row: Prev | Play/Pause | Next | "L" Lyrics toggle
  const controls = new modules.St.BoxLayout({
    style_class: 'nasu-media-controls',
    orientation: horizontal,
    can_focus: false,
    ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
  });
  controls.add_child?.(
    createActionButton(env, {
      styleClass: 'nasu-icon-pill-btn',
      iconName: 'media-skip-backward-symbolic',
      accessibleName: translate('Previous'),
      iconSize: 13,
      onClick: () => view.onControl('previous'),
    }),
  );
  controls.add_child?.(
    createActionButton(env, {
      styleClass: 'nasu-icon-pill-btn nasu-icon-pill-btn--primary',
      iconName: isPlaying ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic',
      accessibleName: isPlaying ? translate('Pause') : translate('Play'),
      iconSize: 14,
      onClick: () => view.onControl('playPause'),
    }),
  );
  controls.add_child?.(
    createActionButton(env, {
      styleClass: 'nasu-icon-pill-btn',
      iconName: 'media-skip-forward-symbolic',
      accessibleName: translate('Next'),
      iconSize: 13,
      onClick: () => view.onControl('next'),
    }),
  );
  controls.add_child?.(
    createActionButton(env, {
      styleClass: view.lyricsOpen
        ? 'nasu-lyrics-toggle-btn nasu-lyrics-toggle-btn--active'
        : 'nasu-lyrics-toggle-btn',
      label: 'L',
      accessibleName: translate('Lyrics'),
      onClick: () => view.onToggleLyrics(),
    }),
  );
  playerCol.add_child?.(controls);

  if (expanded && view.lyricsOpen) {
    const splitRow = new modules.St.BoxLayout({
      style_class: 'nasu-media-lyrics-split',
      orientation: horizontal,
      x_expand: true,
      can_focus: false,
    });
    splitRow.add_child?.(playerCol);

    const vdiv = new modules.St.BoxLayout({
      style_class: 'nasu-nook-vdivider',
      can_focus: false,
    });
    vdiv.set_size(1, 148);
    splitRow.add_child?.(vdiv);

    splitRow.add_child?.(buildLyricsColumn(env, view, 34));
    card.add_child?.(splitRow);
  } else {
    card.add_child?.(playerCol);
    if (!expanded && view.lyricsOpen) {
      card.add_child?.(buildLyricsColumn(env, view, 30));
    }
  }
}

function populateLyricsCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: MediaSurfaceSnapshot,
): void {
  const { translate, expanded } = env;
  appendCardHeader(env, card, 'format-justify-left-symbolic', translate('Lyrics'));
  card.add_child?.(buildLyricsColumn(env, view, expanded ? 72 : 34));
}

function createVolumeMixerSlider(
  env: NookWidgetRenderEnv,
  stream: VolumeMixerStreamSnapshot,
  widthPx: number,
  onSetVolumePercent: (streamId: number, percent: number) => void,
): GjsActorLike {
  const { modules, signals } = env;
  const safeW = Math.max(80, Math.round(widthPx));
  const safeH = 20;
  const frac = Math.max(0, Math.min(1, stream.percent / 200));

  const slider = createCairoDrawingArea(
    env,
    stream.isBoosted ? 'nasu-mixer-slider nasu-mixer-slider--boost' : 'nasu-mixer-slider',
    safeW,
    safeH,
    (cr, w, h) => {
      const cy = h / 2;
      const trackH = 6;
      const trackY = cy - trackH / 2;
      const padX = 6;
      const usableW = Math.max(10, w - padX * 2);
      const unityX = padX + usableW * 0.5;
      const fillW = usableW * frac;
      const normalFillW = Math.min(fillW, usableW * 0.5);

      // Base track
      cr.setSourceRGBA(1, 1, 1, 0.14);
      cr.rectangle(padX, trackY, usableW, trackH);
      cr.fill();

      // Normal 0-100% fill (flat monochrome white)
      if (!stream.muted && normalFillW > 0.5) {
        cr.setSourceRGBA(0.96, 0.96, 0.97, 0.92);
        cr.rectangle(padX, trackY, normalFillW, trackH);
        cr.fill();
      }

      // Boost >100% fill (amber #f59e0b)
      if (!stream.muted && fillW > usableW * 0.5 + 0.5) {
        cr.setSourceRGBA(0.96, 0.62, 0.04, 0.96);
        cr.rectangle(unityX, trackY, fillW - usableW * 0.5, trackH);
        cr.fill();
      }

      // Center 100% Unity benchmark tick
      cr.setSourceRGBA(1, 1, 1, 0.55);
      cr.setLineWidth(1.5);
      cr.moveTo(unityX, 2);
      cr.lineTo(unityX, h - 2);
      cr.stroke();

      // Thumb knob
      const knobX = padX + fillW;
      cr.setSourceRGBA(
        stream.muted ? 0.55 : stream.isBoosted ? 0.96 : 0.98,
        stream.muted ? 0.56 : stream.isBoosted ? 0.62 : 0.98,
        stream.muted ? 0.60 : stream.isBoosted ? 0.04 : 0.99,
        1,
      );
      cr.arc(knobX, cy, 5.5, 0, Math.PI * 2);
      cr.fill();
    },
    true,
  );

  let dragging = false;
  const stop = modules.Clutter?.EVENT_STOP ?? true;
  const propagate = modules.Clutter?.EVENT_PROPAGATE ?? false;

  const applyEventRatio = (rawEvent: unknown): void => {
    const ratio = computePointerRatioX(slider, rawEvent, safeW);
    if (ratio === null) {
      return;
    }
    const snapped = snapMixerVolumePercent(ratio * 200);
    onSetVolumePercent(stream.id, snapped);
  };

  connectSignal(slider, signals, 'button-press-event', (_actor, rawEvent) => {
    dragging = true;
    applyEventRatio(rawEvent);
    return stop;
  });
  connectSignal(slider, signals, 'motion-event', (_actor, rawEvent) => {
    if (!dragging) {
      return propagate;
    }
    applyEventRatio(rawEvent);
    return stop;
  });
  connectSignal(slider, signals, 'button-release-event', () => {
    dragging = false;
    return propagate;
  });
  connectSignal(slider, signals, 'leave-event', () => {
    dragging = false;
    return propagate;
  });
  connectSignal(slider, signals, 'scroll-event', (_actor, rawEvent) => {
    const delta = resolveScrollDelta(modules, rawEvent);
    if (delta === 0) {
      return propagate;
    }
    const snapped = snapMixerVolumePercent(stream.percent + delta * 5);
    onSetVolumePercent(stream.id, snapped);
    return stop;
  });

  return slider;
}

function populateVolumeMixerCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: VolumeMixerSurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const vertical = modules.Clutter?.Orientation?.VERTICAL ?? 1;
  const alignCenter = modules.Clutter?.ActorAlign?.CENTER;

  appendCardHeader(
    env,
    card,
    'audio-volume-high-symbolic',
    translate('Volume Mixer'),
    view.streams.length > 0 ? `${view.streams.length}` : undefined,
  );

  const maxStreams = expanded ? 5 : 2;
  if (view.streams.length === 0) {
    if (LabelCtor) {
      card.add_child?.(
        new LabelCtor({
          style_class: 'nasu-nook-widget-summary',
          text: view.emptyStreamsLabel,
        }),
      );
    }
  } else {
    for (const stream of view.streams.slice(0, maxStreams)) {
      const streamBox = new modules.St.BoxLayout({
        style_class: 'nasu-mixer-stream',
        orientation: vertical,
        x_expand: true,
        can_focus: false,
      });

      const topRow = new modules.St.BoxLayout({
        style_class: 'nasu-item-row',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
      });
      if (LabelCtor) {
        topRow.add_child?.(
          new LabelCtor({
            style_class: 'nasu-item-title',
            text: clampText(stream.appName, expanded ? 36 : 16),
            x_expand: true,
          }),
        );
        topRow.add_child?.(
          new LabelCtor({
            style_class: stream.isBoosted
              ? 'nasu-item-value nasu-item-value--boost'
              : 'nasu-item-value',
            text: stream.muted ? translate('Muted') : `${stream.percent}%`,
          }),
        );
      }
      streamBox.add_child?.(topRow);

      const ctrlRow = new modules.St.BoxLayout({
        style_class: 'nasu-mixer-controls',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
        ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
      });
      ctrlRow.add_child?.(
        createActionButton(env, {
          styleClass: stream.muted ? 'nasu-mini-btn nasu-mini-btn--active' : 'nasu-mini-btn',
          iconName: stream.muted ? 'audio-volume-muted-symbolic' : 'audio-volume-high-symbolic',
          accessibleName: stream.muted ? translate('Unmute') : translate('Mute'),
          iconSize: 13,
          onClick: () => view.onToggleMute(stream.id),
        }),
      );
      ctrlRow.add_child?.(
        createVolumeMixerSlider(
          env,
          stream,
          expanded ? 460 : 120,
          view.onSetVolumePercent,
        ),
      );
      if (LabelCtor && expanded) {
        ctrlRow.add_child?.(
          new LabelCtor({
            style_class: 'nasu-meta-caption',
            text: '100% | 200%',
          }),
        );
      }
      streamBox.add_child?.(ctrlRow);
      card.add_child?.(streamBox);
    }
  }

  if (view.outputs.length > 0) {
    if (LabelCtor) {
      card.add_child?.(
        new LabelCtor({
          style_class: 'nasu-section-caption',
          text: view.outputSectionLabel,
        }),
      );
    }
    const maxOutputs = expanded ? 4 : 1;
    for (const output of view.outputs.slice(0, maxOutputs)) {
      card.add_child?.(
        createActionButton(env, {
          styleClass: output.isDefault
            ? 'nasu-choice-btn nasu-choice-btn--active'
            : 'nasu-choice-btn',
          iconName: output.isDefault ? 'object-select-symbolic' : 'audio-speakers-symbolic',
          label: clampText(output.description, expanded ? 46 : 20),
          onClick: () => view.onSelectOutput(output.id),
        }),
      );
    }
  }
}

function createPulseSparklineArea(
  env: NookWidgetRenderEnv,
  series: readonly number[],
  widthPx: number,
  heightPx: number,
  brightStroke: boolean,
): GjsActorLike {
  return createCairoDrawingArea(
    env,
    'nasu-pulse-sparkline',
    widthPx,
    heightPx,
    (cr, w, h) => {
      const padTop = 3;
      const padBottom = 2;
      const usableH = Math.max(4, h - padTop - padBottom);
      const points = series.length >= 2 ? series : [0, ...series, 0];
      const count = points.length;

      const xAt = (idx: number): number => (idx / Math.max(1, count - 1)) * (w - 2) + 1;
      const yAt = (val: number): number => padTop + (1 - clampUnit(val)) * usableH;

      // Subtle baseline guide
      cr.setSourceRGBA(1, 1, 1, 0.08);
      cr.setLineWidth(1);
      cr.moveTo(0, h - 1);
      cr.lineTo(w, h - 1);
      cr.stroke();

      // Clipped vertical neutral alpha fill (0.26 -> 0.03) under the 40-sample sparkline
      if (typeof cr.save === 'function' && typeof cr.clip === 'function') {
        cr.save();
        cr.moveTo(xAt(0), h - padBottom);
        for (let i = 0; i < count; i += 1) {
          cr.lineTo(xAt(i), yAt(points[i] ?? 0));
        }
        cr.lineTo(xAt(count - 1), h - padBottom);
        cr.closePath?.();
        cr.clip();

        const bands = 8;
        const bandH = h / bands;
        for (let b = 0; b < bands; b += 1) {
          const alpha = 0.26 - (b / (bands - 1)) * 0.23;
          cr.setSourceRGBA(0.95, 0.96, 0.98, alpha);
          cr.rectangle(0, b * bandH, w, bandH + 0.5);
          cr.fill();
        }
        cr.restore?.();
      }

      // Crisp 1.62px polyline stroke
      cr.setSourceRGBA(
        brightStroke ? 0.96 : 0.83,
        brightStroke ? 0.96 : 0.84,
        brightStroke ? 0.97 : 0.86,
        brightStroke ? 0.95 : 0.82,
      );
      cr.setLineWidth(1.62);
      cr.moveTo(xAt(0), yAt(points[0] ?? 0));
      for (let i = 1; i < count; i += 1) {
        cr.lineTo(xAt(i), yAt(points[i] ?? 0));
      }
      cr.stroke();
    },
  );
}

function createPulseRingArea(
  env: NookWidgetRenderEnv,
  fraction: number,
  sizePx: number,
  strokeColorRgba: readonly [number, number, number, number],
): GjsActorLike {
  const clamped = clampUnit(fraction);
  return createCairoDrawingArea(
    env,
    'nasu-pulse-ring-canvas',
    sizePx,
    sizePx,
    (cr, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      const lineW = 4.0;
      const radius = Math.max(4, Math.min(w, h) / 2 - lineW / 2 - 1);

      // Background ring track (0.09 alpha)
      cr.setLineWidth(lineW);
      cr.setSourceRGBA(1, 1, 1, 0.09);
      cr.arc(cx, cy, radius, 0, Math.PI * 2);
      cr.stroke();

      // Active arc starting from -90 deg (-PI / 2)
      if (clamped > 0.005) {
        cr.setSourceRGBA(
          strokeColorRgba[0],
          strokeColorRgba[1],
          strokeColorRgba[2],
          strokeColorRgba[3],
        );
        cr.setLineCap?.(1);
        cr.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + clamped * Math.PI * 2);
        cr.stroke();
      }
    },
  );
}

function populatePulseCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: PulseSurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const vertical = modules.Clutter?.Orientation?.VERTICAL ?? 1;
  const alignCenter = modules.Clutter?.ActorAlign?.CENTER;

  const badgeParts: string[] = [];
  if (view.temperatureC !== null) {
    badgeParts.push(`${Math.round(view.temperatureC)}°C`);
  }
  if (view.gpuPercent !== null) {
    badgeParts.push(`GPU ${Math.round(view.gpuPercent)}%`);
  } else if (badgeParts.length === 0 && view.powerWatts !== null && view.powerWatts > 0) {
    badgeParts.push(`${view.powerWatts.toFixed(1)}W`);
  }

  appendCardHeader(
    env,
    card,
    'utilities-system-monitor-symbolic',
    translate('System Pulse'),
    badgeParts.length > 0 ? badgeParts.join(' · ') : undefined,
  );

  if (view.viewMode === 'rings') {
    const ringsRow = new modules.St.BoxLayout({
      style_class: 'nasu-pulse-rings-row',
      orientation: horizontal,
      x_expand: true,
      can_focus: false,
      ...(alignCenter !== undefined ? { x_align: alignCenter, y_align: alignCenter } : {}),
    });

    const ringItems =
      view.rings.length > 0
        ? view.rings
        : [
            {
              id: 'cpu' as const,
              label: translate('CPU'),
              fraction: clampPercent(view.cpuPercent) / 100,
              valueLabel: `${clampPercent(view.cpuPercent)}%`,
            },
            {
              id: 'ram' as const,
              label: translate('Memory'),
              fraction: clampPercent(view.ramPercent) / 100,
              valueLabel: `${clampPercent(view.ramPercent)}%`,
            },
          ];

    const ringSize = ringItems.length >= 3 && !expanded ? 46 : 54;
    for (const ring of ringItems.slice(0, 3)) {
      const col = new modules.St.BoxLayout({
        style_class: 'nasu-pulse-ring-item',
        orientation: vertical,
        x_expand: true,
        can_focus: false,
        ...(alignCenter !== undefined ? { x_align: alignCenter } : {}),
      });
      const color: readonly [number, number, number, number] =
        ring.fraction >= 0.88
          ? [0.96, 0.62, 0.04, 0.96]
          : ring.id === 'cpu'
            ? [0.96, 0.96, 0.97, 0.95]
            : ring.id === 'gpu'
              ? [0.29, 0.87, 0.50, 0.92]
              : [0.83, 0.84, 0.86, 0.88];
      col.add_child?.(createPulseRingArea(env, ring.fraction, ringSize, color));
      if (LabelCtor) {
        col.add_child?.(
          new LabelCtor({
            style_class: 'nasu-pulse-ring-value',
            text: ring.valueLabel,
          }),
        );
        col.add_child?.(
          new LabelCtor({
            style_class: 'nasu-meta-caption',
            text: clampText(ring.label, 8),
          }),
        );
      }
      ringsRow.add_child?.(col);
    }
    card.add_child?.(ringsRow);
    return;
  }

  if (view.viewMode === 'list') {
    const listBox = new modules.St.BoxLayout({
      style_class: 'nasu-pulse-list',
      orientation: vertical,
      x_expand: true,
      can_focus: false,
    });
    const rows =
      view.listRows.length > 0
        ? view.listRows
        : [
            { id: 'cpu' as const, label: translate('CPU'), valueLabel: `${clampPercent(view.cpuPercent)}%` },
            { id: 'ram' as const, label: translate('Memory'), valueLabel: view.ramLabel },
          ];
    const maxRows = expanded ? 6 : 4;
    for (const rowItem of rows.slice(0, maxRows)) {
      const row = new modules.St.BoxLayout({
        style_class: 'nasu-pulse-list-row',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
      });
      if (LabelCtor) {
        row.add_child?.(
          new LabelCtor({
            style_class: 'nasu-item-title',
            text: rowItem.label,
            x_expand: true,
          }),
        );
        row.add_child?.(
          new LabelCtor({
            style_class: 'nasu-item-value',
            text: rowItem.valueLabel,
          }),
        );
      }
      listBox.add_child?.(row);
    }
    card.add_child?.(listBox);
    return;
  }

  // Default 'cards' mode: 40-sample Cairo sparklines for CPU + RAM (and GPU when present)
  const sparkWidth = expanded ? 480 : 172;
  const sparkHeight = expanded ? 34 : 24;
  const cpuCard = view.cards.find((c) => c.id === 'cpu');
  const ramCard = view.cards.find((c) => c.id === 'ram');
  const gpuCard = view.cards.find((c) => c.id === 'gpu');

  const sparkMetrics: readonly {
    readonly label: string;
    readonly value: string;
    readonly series: readonly number[];
    readonly bright: boolean;
  }[] = [
    {
      label: translate('CPU'),
      value: cpuCard?.valueLabel ?? `${clampPercent(view.cpuPercent)}%`,
      series: cpuCard?.series ?? [clampPercent(view.cpuPercent) / 100],
      bright: true,
    },
    {
      label: translate('Memory'),
      value: ramCard?.valueLabel ?? view.ramLabel,
      series: ramCard?.series ?? [clampPercent(view.ramPercent) / 100],
      bright: false,
    },
    ...(expanded && gpuCard
      ? [
          {
            label: translate('GPU'),
            value: gpuCard.valueLabel,
            series: gpuCard.series,
            bright: false,
          },
        ]
      : []),
  ];

  for (const metric of sparkMetrics) {
    if (LabelCtor) {
      const row = new modules.St.BoxLayout({
        style_class: 'nasu-item-row',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
      });
      row.add_child?.(
        new LabelCtor({ style_class: 'nasu-item-title', text: metric.label, x_expand: true }),
      );
      row.add_child?.(new LabelCtor({ style_class: 'nasu-item-value', text: metric.value }));
      card.add_child?.(row);
    }
    card.add_child?.(
      createPulseSparklineArea(env, metric.series, sparkWidth, sparkHeight, metric.bright),
    );
  }
}

function createTimerRulerActor(
  env: NookWidgetRenderEnv,
  view: TimerSurfaceSnapshot,
  widthPx: number,
  heightPx: number,
): GjsActorLike {
  const { modules, signals } = env;
  const safeW = Math.max(80, Math.round(widthPx));
  const safeH = Math.max(16, Math.round(heightPx));
  const selectedMin = Math.max(1, Math.min(TIMER_RULER_MAX_MINUTES, Math.round(view.quickMinutes)));

  const ruler = createCairoDrawingArea(
    env,
    'nasu-timer-ruler',
    safeW,
    safeH,
    (cr, w, h) => {
      const padX = 6;
      const usableW = Math.max(10, w - padX * 2);
      const tickCount = TIMER_RULER_MAX_MINUTES;

      for (let m = 1; m <= tickCount; m += 1) {
        const x = padX + ((m - 1) / (tickCount - 1)) * usableW;
        const isSelected = m === selectedMin;
        const isMajor = m === 1 || m % 5 === 0;
        const tickH = isSelected ? h - 2 : isMajor ? h * 0.62 : h * 0.34;
        const yTop = h - tickH;

        if (isSelected) {
          cr.setSourceRGBA(0.96, 0.62, 0.04, 1);
          cr.setLineWidth(2.4);
        } else if (isMajor) {
          cr.setSourceRGBA(1, 1, 1, 0.42);
          cr.setLineWidth(1.3);
        } else {
          cr.setSourceRGBA(1, 1, 1, 0.16);
          cr.setLineWidth(1.0);
        }
        cr.moveTo(x, yTop);
        cr.lineTo(x, h);
        cr.stroke();
      }
    },
    true,
  );

  const stop = modules.Clutter?.EVENT_STOP ?? true;
  const propagate = modules.Clutter?.EVENT_PROPAGATE ?? false;

  connectSignal(ruler, signals, 'button-press-event', (_actor, rawEvent) => {
    const ratio = computePointerRatioX(ruler, rawEvent, safeW);
    if (ratio === null) {
      return propagate;
    }
    const nextMin = Math.max(
      1,
      Math.min(TIMER_RULER_MAX_MINUTES, Math.round(1 + ratio * (TIMER_RULER_MAX_MINUTES - 1))),
    );
    view.onSetQuickMinutes(nextMin);
    return stop;
  });

  connectSignal(ruler, signals, 'scroll-event', (_actor, rawEvent) => {
    const delta = resolveScrollDelta(modules, rawEvent);
    if (delta === 0) {
      return propagate;
    }
    view.onScrollMinutes(delta);
    return stop;
  });

  return ruler;
}

function populateTimerCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: TimerSurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;

  appendCardHeader(
    env,
    card,
    'alarm-symbolic',
    expanded ? translate('Timer & Pomodoro') : translate('Timer'),
    view.phaseLabel,
  );

  if (expanded) {
    const modeRow = new modules.St.BoxLayout({
      style_class: 'nasu-pill-group',
      orientation: horizontal,
      can_focus: false,
    });
    modeRow.add_child?.(
      createActionButton(env, {
        styleClass:
          view.mode === 'quick-timer' ? 'nasu-chip-btn nasu-chip-btn--active' : 'nasu-chip-btn',
        label: translate('Quick Timer'),
        onClick: () => view.onSetMode('quick-timer'),
      }),
    );
    modeRow.add_child?.(
      createActionButton(env, {
        styleClass:
          view.mode === 'pomodoro' ? 'nasu-chip-btn nasu-chip-btn--active' : 'nasu-chip-btn',
        label: translate('Pomodoro'),
        onClick: () => view.onSetMode('pomodoro'),
      }),
    );
    card.add_child?.(modeRow);
  }

  if (LabelCtor) {
    card.add_child?.(
      new LabelCtor({
        style_class: expanded
          ? 'nasu-timer-readout nasu-timer-readout--large'
          : 'nasu-timer-readout',
        text: view.formattedTime,
      }),
    );
  }

  // Interactive TimerRuler (1-60 minutes with amber selected tick)
  card.add_child?.(
    createTimerRulerActor(env, view, expanded ? 540 : 154, expanded ? 28 : 18),
  );

  const actionsRow = new modules.St.BoxLayout({
    style_class: 'nasu-pill-group',
    orientation: horizontal,
    can_focus: false,
  });
  if (view.canPause) {
    actionsRow.add_child?.(
      createActionButton(env, {
        styleClass: 'nasu-chip-btn nasu-chip-btn--primary',
        iconName: 'media-playback-pause-symbolic',
        label: translate('Pause'),
        onClick: () => view.onPause(),
      }),
    );
  } else if (view.canResume) {
    actionsRow.add_child?.(
      createActionButton(env, {
        styleClass: 'nasu-chip-btn nasu-chip-btn--primary',
        iconName: 'media-playback-start-symbolic',
        label: translate('Resume'),
        onClick: () => view.onResume(),
      }),
    );
  } else {
    actionsRow.add_child?.(
      createActionButton(env, {
        styleClass: 'nasu-chip-btn nasu-chip-btn--primary',
        iconName: 'media-playback-start-symbolic',
        label: translate('Start'),
        onClick: () => view.onStart(),
      }),
    );
  }
  actionsRow.add_child?.(
    createActionButton(env, {
      styleClass: 'nasu-chip-btn',
      iconName: 'view-refresh-symbolic',
      ...(expanded ? { label: translate('Reset') } : {}),
      accessibleName: translate('Reset'),
      onClick: () => view.onReset(),
    }),
  );
  card.add_child?.(actionsRow);
}

function populateBluetoothCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: BluetoothSurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const IconCtor = modules.St.Icon;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;

  const connectedCount = view.devices.filter((d) => d.connected).length;
  appendCardHeader(
    env,
    card,
    'bluetooth-active-symbolic',
    translate('Bluetooth'),
    connectedCount > 0 ? `${connectedCount}` : undefined,
  );

  if (view.devices.length === 0) {
    if (LabelCtor) {
      card.add_child?.(
        new LabelCtor({
          style_class: 'nasu-nook-widget-summary',
          text: view.emptyLabel,
        }),
      );
    }
    return;
  }

  const maxDevices = expanded ? 5 : 2;
  for (const device of view.devices.slice(0, maxDevices)) {
    const row = new modules.St.BoxLayout({
      style_class: 'nasu-device-row',
      orientation: horizontal,
      x_expand: true,
      can_focus: false,
    });
    if (IconCtor) {
      row.add_child?.(
        new IconCtor({
          icon_name: resolveBluetoothIconName(device.icon),
          style_class: device.connected ? 'nasu-row-icon nasu-row-icon--active' : 'nasu-row-icon',
          icon_size: 14,
        }),
      );
    }
    if (LabelCtor) {
      const suffix = device.batteryPercent !== undefined ? ` · ${device.batteryPercent}%` : '';
      row.add_child?.(
        new LabelCtor({
          style_class: 'nasu-item-title',
          text: `${clampText(device.name, expanded ? 34 : 14)}${suffix}`,
          x_expand: true,
        }),
      );
    }
    row.add_child?.(
      createActionButton(env, {
        styleClass: device.connected ? 'nasu-chip-btn nasu-chip-btn--active' : 'nasu-chip-btn',
        label: device.connected ? translate('Disconnect') : translate('Connect'),
        onClick: () => {
          if (device.busy) {
            return;
          }
          if (device.connected) {
            view.onDisconnect(device.address);
          } else {
            view.onConnect(device.address);
          }
        },
      }),
    );
    card.add_child?.(row);
  }
}

function createFileTrayDropZone(
  env: NookWidgetRenderEnv,
  view: FileTraySurfaceSnapshot,
): GjsActorLike {
  const { modules, expanded } = env;
  const LabelCtor = modules.St.Label;
  const IconCtor = modules.St.Icon;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const alignCenter = modules.Clutter?.ActorAlign?.CENTER;

  const dropZone = new modules.St.BoxLayout({
    style_class: view.isDragOver
      ? 'nasu-tray-dropzone nasu-tray-dropzone--active'
      : 'nasu-tray-dropzone',
    orientation: horizontal,
    reactive: true,
    track_hover: true,
    x_expand: true,
    can_focus: false,
    ...(alignCenter !== undefined ? { x_align: alignCenter, y_align: alignCenter } : {}),
  });

  if (IconCtor) {
    dropZone.add_child?.(
      new IconCtor({
        icon_name: 'document-save-symbolic',
        style_class: 'nasu-dropzone-icon',
        icon_size: expanded ? 18 : 14,
      }),
    );
  }
  if (LabelCtor) {
    dropZone.add_child?.(
      new LabelCtor({
        style_class: 'nasu-dropzone-label',
        text: clampText(view.dropHintLabel, expanded ? 64 : 26),
      }),
    );
  }

  // GNOME Shell DND target delegate supporting file drops (text/uri-list / source.uris / filePath).
  dropZone._delegate = {
    handleDragOver(source: unknown): number {
      const paths = parseDroppedUriList(source);
      const acceptable = paths.length > 0;
      view.onDragOverChange(acceptable);
      return acceptable ? 2 : 0;
    },
    acceptDrop(source: unknown): boolean {
      const paths = parseDroppedUriList(source);
      view.onDragOverChange(false);
      if (paths.length === 0) {
        return false;
      }
      view.onDropFiles(paths);
      return true;
    },
  };

  return dropZone;
}

function populateFileTrayCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: FileTraySurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;

  appendCardHeader(
    env,
    card,
    'folder-download-symbolic',
    translate('File Tray'),
    view.downloads.length > 0 ? `${view.downloads.length}` : undefined,
  );

  // Dashed DropArea for DND
  card.add_child?.(createFileTrayDropZone(env, view));

  const maxItems = expanded ? 5 : 1;
  if (view.trayItems.length > 0) {
    for (const item of view.trayItems.slice(0, maxItems)) {
      const row = new modules.St.BoxLayout({
        style_class: 'nasu-device-row',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
      });
      if (LabelCtor) {
        row.add_child?.(
          new LabelCtor({
            style_class: 'nasu-item-title',
            text: clampText(item.name, expanded ? 36 : 16),
            x_expand: true,
          }),
        );
      }
      row.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-mini-btn',
          iconName: 'document-open-symbolic',
          accessibleName: translate('Open'),
          onClick: () => view.onOpenPath(item.path),
        }),
      );
      row.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-mini-btn',
          iconName: 'edit-delete-symbolic',
          accessibleName: translate('Remove'),
          onClick: () => view.onRemoveTrayFile(item.path),
        }),
      );
      card.add_child?.(row);
    }
  }

  if (view.downloads.length === 0) {
    if (LabelCtor && expanded) {
      card.add_child?.(
        new LabelCtor({
          style_class: 'nasu-nook-widget-summary',
          text: view.emptyDownloadsLabel,
        }),
      );
    }
  } else {
    for (const dl of view.downloads.slice(0, maxItems)) {
      const row = new modules.St.BoxLayout({
        style_class: 'nasu-device-row',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
      });
      if (LabelCtor) {
        row.add_child?.(
          new LabelCtor({
            style_class: 'nasu-item-title',
            text: clampText(dl.fileName, expanded ? 34 : 15),
            x_expand: true,
          }),
        );
      }
      row.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-mini-btn',
          iconName: 'document-open-symbolic',
          accessibleName: translate('Open'),
          onClick: () => view.onOpenPath(dl.path),
        }),
      );
      row.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-mini-btn',
          iconName: 'folder-open-symbolic',
          accessibleName: translate('Open folder'),
          onClick: () => view.onOpenFolder(dl.path),
        }),
      );
      card.add_child?.(row);
    }
  }

  if (expanded) {
    const footerRow = new modules.St.BoxLayout({
      style_class: 'nasu-pill-group',
      orientation: horizontal,
      can_focus: false,
    });
    footerRow.add_child?.(
      createActionButton(env, {
        styleClass: 'nasu-chip-btn',
        iconName: 'folder-download-symbolic',
        label: translate('Open Downloads'),
        onClick: () => view.onOpenDownloadsDir(),
      }),
    );
    if (view.trayItems.length > 0) {
      footerRow.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-chip-btn',
          iconName: 'edit-clear-all-symbolic',
          label: translate('Clear tray'),
          onClick: () => view.onClearTray(),
        }),
      );
    }
    card.add_child?.(footerRow);
  }
}

export function buildInteractiveWidgetCard(
  env: NookWidgetRenderEnv,
  provider: NookWidgetSurfaceProvider,
  widgetId: string,
  cardClasses: readonly string[],
): GjsActorLike | null {
  const vertical = env.modules.Clutter?.Orientation?.VERTICAL ?? 1;
  const card = new env.modules.St.BoxLayout({
    style_class: cardClasses.join(' '),
    orientation: vertical,
    x_expand: true,
    can_focus: false,
  });

  switch (widgetId) {
    case 'media': {
      const view = provider.getMediaView();
      if (!view) {
        return null;
      }
      populateMediaCard(env, card, view);
      return card;
    }
    case 'lyrics': {
      const view = provider.getMediaView();
      if (!view) {
        return null;
      }
      populateLyricsCard(env, card, view);
      return card;
    }
    case 'volume-mixer': {
      const view = provider.getVolumeMixerView();
      if (!view) {
        return null;
      }
      populateVolumeMixerCard(env, card, view);
      return card;
    }
    case 'pulse': {
      const view = provider.getPulseView();
      if (!view) {
        return null;
      }
      populatePulseCard(env, card, view);
      return card;
    }
    case 'timer': {
      const view = provider.getTimerView();
      if (!view) {
        return null;
      }
      populateTimerCard(env, card, view);
      return card;
    }
    case 'bluetooth': {
      const view = provider.getBluetoothView();
      if (!view) {
        return null;
      }
      populateBluetoothCard(env, card, view);
      return card;
    }
    case 'downloads': {
      const view = provider.getFileTrayView();
      if (!view) {
        return null;
      }
      populateFileTrayCard(env, card, view);
      return card;
    }
    default:
      return null;
  }
}

export function getDedicatedTabWidgetIds(mode: OpenNookMode): readonly string[] {
  switch (mode) {
    case 'music':
      return ['media'];
    case 'tray':
      return ['downloads'];
    case 'mixer':
      return ['volume-mixer'];
    case 'timer':
      return ['timer'];
    case 'bluetooth':
      return ['bluetooth'];
    case 'nook':
      return [];
  }
}
