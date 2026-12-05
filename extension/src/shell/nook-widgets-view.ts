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

export interface MediaPlayerChipSnapshot {
  readonly playerId: string;
  readonly identity: string;
  readonly isSelected: boolean;
  readonly isPlaying: boolean;
}

export interface LyricsLineSnapshot {
  readonly timeMs: number;
  readonly text: string;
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
  readonly players?: readonly MediaPlayerChipSnapshot[];
  readonly lyricsPrevLine: string | null;
  readonly lyricsActiveLine: string | null;
  readonly lyricsNextLine: string | null;
  readonly lyricsLoading?: boolean;
  readonly lyricsLoadingLabel?: string;
  readonly lyricsLines?: readonly LyricsLineSnapshot[];
  readonly lyricsActiveIndex?: number;
  readonly lyricsPlainText?: string | null;
  readonly lyricsEmptyLabel: string;
  readonly lyricsOpen: boolean;
  readonly lyricsExpanded?: boolean;
  readonly onControl: (action: 'previous' | 'playPause' | 'next') => void;
  readonly onSeekRatio: (ratio: number) => void;
  readonly onSelectPlayer?: (playerId: string) => void;
  readonly onOpenMixer?: () => void;
  readonly onToggleLyrics: () => void;
  readonly onToggleLyricsExpanded?: () => void;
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
  readonly id: 'cpu' | 'ram' | 'gpu' | 'disk' | 'battery' | 'net-rx' | 'net-tx' | 'power';
  readonly label: string;
  readonly valueLabel: string;
}

export interface PulseSurfaceSnapshot {
  readonly viewMode: PulseViewMode;
  readonly cpuPercent: number;
  readonly ramPercent: number;
  readonly ramLabel: string;
  readonly gpuPercent: number | null;
  readonly diskPercent?: number | null;
  readonly diskLabel?: string;
  readonly batteryPercent?: number | null;
  readonly batteryCharging?: boolean;
  readonly batteryLabel?: string;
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
  readonly phase?: 'work' | 'short-break' | 'long-break';
  readonly phaseLabel: string;
  readonly status: 'idle' | 'running' | 'paused' | 'completed';
  readonly doneLabel?: string;
  readonly formattedTime: string;
  readonly progressRatio: number;
  readonly quickMinutes: number;
  readonly rulerTicks: readonly TimerRulerTickSnapshot[];
  readonly canStart: boolean;
  readonly canPause: boolean;
  readonly canResume: boolean;
  readonly canReset: boolean;
  readonly canSkipPhase?: boolean;
  readonly onSetMode: (mode: 'quick-timer' | 'pomodoro') => void;
  readonly onSetQuickMinutes: (minutes: number) => void;
  readonly onScrollMinutes: (deltaMinutes: number) => void;
  readonly onStart: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onReset: () => void;
  readonly onSkipPhase?: () => void;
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
  readonly directoryPath?: string;
  readonly sizeBytes?: number | null;
  readonly sizeLabel?: string;
}

export interface DownloadEntrySnapshot {
  readonly id: string;
  readonly fileName: string;
  readonly path: string;
  readonly status?: 'active' | 'completed' | 'failed' | 'paused';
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

export interface InteractiveWidgetCardHandle {
  readonly widgetId: string;
  readonly actor: GjsActorLike;
  update(provider: NookWidgetSurfaceProvider): void;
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

interface InteractiveScrubberHandle {
  readonly actor: GjsActorLike;
  updateRatio(ratio: number): void;
}

function createInteractiveScrubber(
  env: NookWidgetRenderEnv,
  ratio: number,
  options: {
    readonly widthPx: number;
    readonly onSeekRatio: (ratio: number) => void;
    readonly enabled: boolean;
  },
): InteractiveScrubberHandle {
  const { modules, signals } = env;
  const widthPx = Math.max(60, Math.round(options.widthPx));
  let currentRatio = clampUnit(ratio);
  let hovered = false;
  let dragging = false;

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

  const fill = new modules.St.BoxLayout({
    style_class: 'nasu-media-progress-fill',
    can_focus: false,
  });
  track.add_child?.(fill);
  wrapper.add_child?.(track);

  const syncVisuals = (): void => {
    const isThick = hovered || dragging;
    const heightPx = isThick ? 8 : 4;
    const fillWidth = Math.round(widthPx * currentRatio);
    wrapper.style_class = isThick
      ? 'nasu-media-scrubber nasu-media-scrubber--hover'
      : 'nasu-media-scrubber';
    track.set_size(widthPx, heightPx);
    fill.visible = fillWidth >= 1;
    fill.set_size(Math.max(2, fillWidth), heightPx);
  };

  syncVisuals();

  if (options.enabled) {
    const stop = modules.Clutter?.EVENT_STOP ?? true;
    const propagate = modules.Clutter?.EVENT_PROPAGATE ?? false;

    connectSignal(wrapper, signals, 'enter-event', () => {
      hovered = true;
      syncVisuals();
      return propagate;
    });
    connectSignal(wrapper, signals, 'button-press-event', (_actor, rawEvent) => {
      dragging = true;
      syncVisuals();
      const nextRatio = computePointerRatioX(wrapper, rawEvent, widthPx);
      if (nextRatio !== null) {
        currentRatio = nextRatio;
        syncVisuals();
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
        currentRatio = nextRatio;
        syncVisuals();
        options.onSeekRatio(nextRatio);
      }
      return stop;
    });
    connectSignal(wrapper, signals, 'button-release-event', () => {
      dragging = false;
      syncVisuals();
      return propagate;
    });
    connectSignal(wrapper, signals, 'leave-event', () => {
      hovered = false;
      dragging = false;
      syncVisuals();
      return propagate;
    });
  }

  return {
    actor: wrapper,
    updateRatio(nextRatio: number): void {
      currentRatio = clampUnit(nextRatio);
      syncVisuals();
    },
  };
}

export function createLocalCoverImageActor(
  modules: GjsShellRuntimeModules,
  artUrl: string | undefined,
  sizePx: number,
  baseStyleClass: string,
  radiusPx: number,
): GjsActorLike | null {
  const safeArtUrl = sanitizeLocalArtUrl(artUrl);
  if (!safeArtUrl) {
    return null;
  }

  const gioFileFactory = modules.Gio?.File;
  if (gioFileFactory?.new_for_uri) {
    try {
      const gfile = gioFileFactory.new_for_uri(safeArtUrl);
      if (!gfile) {
        return null;
      }
      if (typeof gfile.query_exists === 'function' && !gfile.query_exists(null)) {
        return null;
      }
      const FileIconCtor = modules.Gio?.FileIcon;
      const IconCtor = modules.St.Icon;
      if (FileIconCtor && IconCtor) {
        const gicon = new FileIconCtor({ file: gfile });
        const alignCenter = modules.Clutter?.ActorAlign?.CENTER;
        const frame = new modules.St.BoxLayout({
          style_class: `${baseStyleClass} ${baseStyleClass}--image`,
          clip_to_allocation: true,
          can_focus: false,
          ...(alignCenter !== undefined ? { x_align: alignCenter, y_align: alignCenter } : {}),
        });
        frame.set_size(sizePx, sizePx);
        frame.style = `border-radius: ${radiusPx}px;`;
        const icon = new IconCtor({
          gicon,
          icon_size: sizePx,
          style_class: 'nasu-media-cover-icon',
        });
        icon.set_size(sizePx, sizePx);
        frame.add_child?.(icon);
        return frame;
      }
    } catch {
      return null;
    }
  }

  // Fallback for headless test mocks that omit Gio.FileIcon while validating sanitized file:// art URLs.
  const cover = new modules.St.BoxLayout({
    style_class: `${baseStyleClass} ${baseStyleClass}--image`,
    clip_to_allocation: true,
    can_focus: false,
  });
  cover.set_size(sizePx, sizePx);
  cover.style = `background-image: url("${safeArtUrl}"); background-size: ${sizePx}px ${sizePx}px; border-radius: ${radiusPx}px;`;
  return cover;
}

function createAlbumCoverActor(
  env: NookWidgetRenderEnv,
  artUrl: string | undefined,
  sizePx: number,
  isPlaying: boolean,
): GjsActorLike {
  const radiusPx = sizePx >= 64 ? 12 : 8;
  const localCover = createLocalCoverImageActor(
    env.modules,
    artUrl,
    sizePx,
    'nasu-media-cover',
    radiusPx,
  );
  if (localCover) {
    return localCover;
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
  badgeExtraClass?: string,
): GjsActorLike | null {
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

  let badgeLabel: GjsActorLike | null = null;
  if (LabelCtor) {
    header.add_child?.(
      new LabelCtor({
        style_class: 'nasu-nook-widget-title',
        text: titleText,
        x_expand: true,
      }),
    );

    if (badgeText !== undefined) {
      badgeLabel = new LabelCtor({
        style_class: badgeExtraClass ? `nasu-card-badge ${badgeExtraClass}` : 'nasu-card-badge',
        text: badgeText,
      });
      badgeLabel.visible = badgeText.length > 0;
      header.add_child?.(badgeLabel);
    }
  }

  card.add_child?.(header);
  return badgeLabel;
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

interface FftStripHandle {
  readonly actor: GjsActorLike;
  update(bands: readonly number[], isPlaying: boolean): void;
}

function buildFftStrip(
  env: NookWidgetRenderEnv,
  bands: readonly number[],
  barCount: number,
  maxHeightPx: number,
  isPlaying: boolean,
): FftStripHandle {
  const { modules } = env;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const alignEnd = modules.Clutter?.ActorAlign?.END;

  const fftRow = new modules.St.BoxLayout({
    style_class: 'nasu-fft-row',
    orientation: horizontal,
    can_focus: false,
    ...(alignEnd !== undefined ? { y_align: alignEnd } : {}),
  });

  const barWidth = barCount > 10 ? 4 : 3;
  const bars: GjsActorLike[] = [];
  for (let i = 0; i < barCount; i += 1) {
    const bar = new modules.St.BoxLayout({
      style_class: 'nasu-fft-bar',
      can_focus: false,
      ...(alignEnd !== undefined ? { y_align: alignEnd } : {}),
    });
    fftRow.add_child?.(bar);
    bars.push(bar);
  }

  const update = (nextBands: readonly number[], playing: boolean): void => {
    const sampled =
      nextBands.length > 0
        ? downsampleFftBands(nextBands, barCount)
        : new Array<number>(barCount).fill(0);
    const minH = playing ? 4 : 3;
    const dynamicSpan = Math.max(4, maxHeightPx - minH);
    for (let i = 0; i < bars.length; i += 1) {
      const level = clampUnit(sampled[i] ?? 0);
      const perceptual = level > 0.001 ? Math.pow(level, 0.78) : 0;
      const heightPx = Math.max(minH, Math.round(minH + perceptual * dynamicSpan));
      bars[i]?.set_size(barWidth, heightPx);
    }
  };

  update(bands, isPlaying);

  return {
    actor: fftRow,
    update,
  };
}

interface LyricsColumnHandle {
  readonly actor: GjsActorLike;
  update(view: MediaSurfaceSnapshot): void;
}

function resolveLyricsActiveIndex(view: MediaSurfaceSnapshot): number {
  const lines = view.lyricsLines ?? [];
  if (lines.length === 0) {
    return -1;
  }
  if (typeof view.lyricsActiveIndex === 'number' && Number.isFinite(view.lyricsActiveIndex)) {
    return Math.max(0, Math.min(lines.length - 1, Math.round(view.lyricsActiveIndex)));
  }
  return 0;
}

function buildLyricsColumn(
  env: NookWidgetRenderEnv,
  view: MediaSurfaceSnapshot,
  maxChars: number,
): LyricsColumnHandle {
  const { modules, translate } = env;
  const LabelCtor = modules.St.Label;
  const ScrollViewCtor = modules.St.ScrollView;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const vertical = modules.Clutter?.Orientation?.VERTICAL ?? 1;
  const alignCenter = modules.Clutter?.ActorAlign?.CENTER;

  const pane = new modules.St.BoxLayout({
    style_class: view.lyricsExpanded
      ? 'nasu-lyrics-pane nasu-lyrics-pane--expanded'
      : 'nasu-lyrics-pane',
    orientation: vertical,
    x_expand: true,
    can_focus: false,
  });

  if (!LabelCtor) {
    return { actor: pane, update: () => {} };
  }

  const headerRow = new modules.St.BoxLayout({
    style_class: 'nasu-lyrics-header',
    orientation: horizontal,
    x_expand: true,
    can_focus: false,
    ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
  });
  headerRow.add_child?.(
    new LabelCtor({
      style_class: 'nasu-section-caption',
      text: translate('Lyrics'),
      x_expand: true,
    }),
  );
  if (view.onToggleLyricsExpanded) {
    const toggleExpand = view.onToggleLyricsExpanded;
    headerRow.add_child?.(
      createActionButton(env, {
        styleClass: view.lyricsExpanded
          ? 'nasu-lyrics-expand-btn nasu-lyrics-expand-btn--active'
          : 'nasu-lyrics-expand-btn',
        label: view.lyricsExpanded ? translate('Collapse') : translate('Expand'),
        accessibleName: view.lyricsExpanded ? translate('Collapse') : translate('Expand'),
        onClick: () => toggleExpand(),
      }),
    );
  }
  pane.add_child?.(headerRow);

  if (view.lyricsLoading) {
    pane.add_child?.(
      new LabelCtor({
        style_class: 'nasu-lyrics-loading',
        text: view.lyricsLoadingLabel ?? translate('Querying lrclib…'),
      }),
    );
    return { actor: pane, update: () => {} };
  }

  const syncedLines = view.lyricsLines ?? [];
  const hasSynced = syncedLines.length > 0 || view.lyricsActiveLine !== null;

  if (hasSynced) {
    if (view.lyricsExpanded && syncedLines.length > 0) {
      const listBox = new modules.St.BoxLayout({
        style_class: 'nasu-lyrics-list',
        orientation: vertical,
        x_expand: true,
        can_focus: false,
      });
      const activeIdx = resolveLyricsActiveIndex(view);
      const lineLabels: GjsActorLike[] = [];
      for (let idx = 0; idx < syncedLines.length; idx += 1) {
        const line = syncedLines[idx];
        const cls =
          idx === activeIdx
            ? 'nasu-lyrics-active'
            : idx < activeIdx
              ? 'nasu-lyrics-prev'
              : 'nasu-lyrics-next';
        const lbl = new LabelCtor({
          style_class: cls,
          text: clampText(line?.text ?? '', maxChars + 10),
        });
        listBox.add_child?.(lbl);
        lineLabels.push(lbl);
      }

      if (ScrollViewCtor) {
        const policyNever = modules.St.PolicyType?.NEVER ?? 2;
        const policyAuto = modules.St.PolicyType?.AUTOMATIC ?? 1;
        const scroller = new ScrollViewCtor({
          style_class: 'nasu-lyrics-scroll',
          x_expand: true,
          y_expand: true,
          hscrollbar_policy: policyNever,
          vscrollbar_policy: policyAuto,
          can_focus: false,
        });
        scroller.set_size(Math.max(180, maxChars * 7), 152);
        setButtonChild(scroller, listBox);
        pane.add_child?.(scroller);
      } else {
        pane.add_child?.(listBox);
      }

      return {
        actor: pane,
        update(nextView: MediaSurfaceSnapshot): void {
          const nextIdx = resolveLyricsActiveIndex(nextView);
          for (let idx = 0; idx < lineLabels.length; idx += 1) {
            const lbl = lineLabels[idx];
            if (!lbl) {
              continue;
            }
            lbl.style_class =
              idx === nextIdx
                ? 'nasu-lyrics-active'
                : idx < nextIdx
                  ? 'nasu-lyrics-prev'
                  : 'nasu-lyrics-next';
          }
        },
      };
    }

    const prevLabel = new LabelCtor({
      style_class: 'nasu-lyrics-prev',
      text: '',
    });
    const activeLabel = new LabelCtor({
      style_class: 'nasu-lyrics-active',
      text: '',
    });
    const nextLabel = new LabelCtor({
      style_class: 'nasu-lyrics-next',
      text: '',
    });
    pane.add_child?.(prevLabel);
    pane.add_child?.(activeLabel);
    pane.add_child?.(nextLabel);

    const syncThreeTier = (nextView: MediaSurfaceSnapshot): void => {
      const nextLines = nextView.lyricsLines ?? [];
      let prevText = nextView.lyricsPrevLine;
      let activeText = nextView.lyricsActiveLine;
      let nextText = nextView.lyricsNextLine;
      if (nextLines.length > 0 && activeText === null) {
        const idx = resolveLyricsActiveIndex(nextView);
        prevText = idx > 0 ? (nextLines[idx - 1]?.text ?? null) : null;
        activeText = nextLines[idx]?.text ?? null;
        nextText = nextLines[idx + 1]?.text ?? null;
      }

      if (prevText && prevText.trim().length > 0) {
        prevLabel.text = clampText(prevText, maxChars);
        prevLabel.visible = true;
      } else {
        prevLabel.text = '';
        prevLabel.visible = false;
      }

      activeLabel.text = clampText(activeText ?? nextView.lyricsEmptyLabel, maxChars);
      activeLabel.visible = true;

      if (nextText && nextText.trim().length > 0) {
        nextLabel.text = clampText(nextText, maxChars);
        nextLabel.visible = true;
      } else {
        nextLabel.text = '';
        nextLabel.visible = false;
      }
    };

    syncThreeTier(view);
    return {
      actor: pane,
      update: syncThreeTier,
    };
  }

  if (view.lyricsPlainText && view.lyricsPlainText.trim().length > 0) {
    const plainLines = view.lyricsPlainText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const visibleLines = view.lyricsExpanded ? plainLines : plainLines.slice(0, 3);
    for (let i = 0; i < visibleLines.length; i += 1) {
      pane.add_child?.(
        new LabelCtor({
          style_class: i === 0 ? 'nasu-lyrics-active' : 'nasu-lyrics-next',
          text: clampText(visibleLines[i] ?? '', maxChars),
        }),
      );
    }
    return { actor: pane, update: () => {} };
  }

  pane.add_child?.(
    new LabelCtor({
      style_class: 'nasu-lyrics-empty',
      text: view.lyricsEmptyLabel,
    }),
  );

  return { actor: pane, update: () => {} };
}

function populateMediaCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: MediaSurfaceSnapshot,
): (nextView: MediaSurfaceSnapshot) => void {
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

  // Top row: Square album cover (or monochrome vinyl) + track title + "L" lyrics toggle + artist + compact FFT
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

  // Title row with compact "L" lyrics button right next to the Media title
  const titleRow = new modules.St.BoxLayout({
    style_class: 'nasu-media-title-row',
    orientation: horizontal,
    x_expand: true,
    can_focus: false,
    ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
  });

  if (LabelCtor) {
    titleRow.add_child?.(
      new LabelCtor({
        style_class: view.hasTrack
          ? expanded
            ? 'nasu-media-title nasu-media-title--expanded'
            : 'nasu-media-title'
          : 'nasu-nook-widget-summary',
        text: clampText(view.title, expanded ? (view.lyricsOpen ? 24 : 44) : 18),
        x_expand: true,
      }),
    );
  }
  titleRow.add_child?.(
    createActionButton(env, {
      styleClass: view.lyricsOpen
        ? 'nasu-lyrics-toggle-btn nasu-lyrics-toggle-btn--active'
        : 'nasu-lyrics-toggle-btn',
      label: 'L',
      accessibleName: translate('Lyrics'),
      onClick: () => view.onToggleLyrics(),
    }),
  );
  metaCol.add_child?.(titleRow);

  if (LabelCtor && view.artist.trim().length > 0) {
    metaCol.add_child?.(
      new LabelCtor({
        style_class: expanded
          ? 'nasu-media-artist nasu-media-artist--expanded'
          : 'nasu-media-artist',
        text: clampText(view.artist, expanded ? (view.lyricsOpen ? 28 : 48) : 20),
      }),
    );
  }

  let fftHandle: FftStripHandle | null = null;
  if (!expanded && (view.hasTrack || isPlaying || view.fftBands.some((b) => b > 0.02))) {
    fftHandle = buildFftStrip(env, view.fftBands, 8, 16, isPlaying);
    metaCol.add_child?.(fftHandle.actor);
  }

  topRow.add_child?.(metaCol);
  playerCol.add_child?.(topRow);

  // Expanded MPRIS player switcher chips + quick Mixer / Output picker shortcut
  if (expanded) {
    const players = view.players ?? [];
    if (players.length > 0 || view.onOpenMixer) {
      const chipsRow = new modules.St.BoxLayout({
        style_class: 'nasu-media-players-row',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
        ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
      });
      for (const player of players.slice(0, 4)) {
        const pid = player.playerId;
        chipsRow.add_child?.(
          createActionButton(env, {
            styleClass: player.isSelected
              ? 'nasu-player-chip nasu-player-chip--active'
              : 'nasu-player-chip',
            label: clampText(player.identity, 14),
            accessibleName: player.identity,
            onClick: () => {
              if (players.length >= 2) {
                view.onSelectPlayer?.(pid);
              }
            },
          }),
        );
      }
      if (view.onOpenMixer) {
        const openMixer = view.onOpenMixer;
        const spacer = new modules.St.BoxLayout({ x_expand: true, can_focus: false });
        chipsRow.add_child?.(spacer);
        chipsRow.add_child?.(
          createActionButton(env, {
            styleClass: 'nasu-chip-btn nasu-media-output-btn',
            iconName: 'audio-speakers-symbolic',
            label: translate('Audio Output'),
            iconSize: 12,
            onClick: () => openMixer(),
          }),
        );
      }
      playerCol.add_child?.(chipsRow);
    }
  }

  // Scrubber + time labels (hover 4px -> 8px, click/drag seek, in-place progress update)
  const scrubberWidth = expanded ? (view.lyricsOpen ? 280 : 540) : 220;
  const scrubberHandle = createInteractiveScrubber(env, view.progressRatio, {
    widthPx: scrubberWidth,
    onSeekRatio: view.onSeekRatio,
    enabled: view.hasTrack,
  });
  playerCol.add_child?.(scrubberHandle.actor);

  let elapsedLabelActor: GjsActorLike | null = null;
  let durationLabelActor: GjsActorLike | null = null;
  if (LabelCtor && (view.hasTrack || expanded)) {
    const timeRow = new modules.St.BoxLayout({
      style_class: 'nasu-meta-row',
      orientation: horizontal,
      x_expand: true,
      can_focus: false,
    });
    elapsedLabelActor = new LabelCtor({
      style_class: 'nasu-meta-caption',
      text: view.elapsedLabel,
      x_expand: true,
    });
    durationLabelActor = new LabelCtor({
      style_class: 'nasu-meta-caption',
      text: view.durationLabel,
    });
    timeRow.add_child?.(elapsedLabelActor);
    timeRow.add_child?.(durationLabelActor);
    playerCol.add_child?.(timeRow);
  }

  if (expanded) {
    fftHandle = buildFftStrip(env, view.fftBands, 16, 24, isPlaying);
    playerCol.add_child?.(fftHandle.actor);
  }

  // Controls row: Prev | Play/Pause | Next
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
  playerCol.add_child?.(controls);

  let lyricsHandle: LyricsColumnHandle | null = null;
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
    vdiv.set_size(1, view.lyricsExpanded ? 196 : 148);
    splitRow.add_child?.(vdiv);

    lyricsHandle = buildLyricsColumn(env, view, 34);
    splitRow.add_child?.(lyricsHandle.actor);
    card.add_child?.(splitRow);
  } else {
    card.add_child?.(playerCol);
    if (!expanded && view.lyricsOpen) {
      lyricsHandle = buildLyricsColumn(env, view, 28);
      card.add_child?.(lyricsHandle.actor);
    }
  }

  return (nextView: MediaSurfaceSnapshot): void => {
    scrubberHandle.updateRatio(nextView.progressRatio);
    if (elapsedLabelActor) {
      elapsedLabelActor.text = nextView.elapsedLabel;
    }
    if (durationLabelActor) {
      durationLabelActor.text = nextView.durationLabel;
    }
    fftHandle?.update(nextView.fftBands, nextView.playbackStatus === 'playing');
    lyricsHandle?.update(nextView);
  };
}

function populateLyricsCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: MediaSurfaceSnapshot,
): (nextView: MediaSurfaceSnapshot) => void {
  const { translate, expanded } = env;
  appendCardHeader(env, card, 'format-justify-left-symbolic', translate('Lyrics'));
  const lyricsHandle = buildLyricsColumn(env, view, expanded ? 72 : 34);
  card.add_child?.(lyricsHandle.actor);
  return (nextView: MediaSurfaceSnapshot): void => {
    lyricsHandle.update(nextView);
  };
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

interface SparklineHandle {
  readonly actor: GjsActorLike;
  update(series: readonly number[]): void;
}

export function normalizeSparklineSeries(series: readonly number[]): readonly number[] {
  const raw = series.length >= 2 ? series.map((v) => clampUnit(v)) : [0, ...series.map((v) => clampUnit(v)), 0];
  let maxVal = 0;
  let minNonZero = 1;
  let nonZeroCount = 0;
  for (const v of raw) {
    if (v > maxVal) {
      maxVal = v;
    }
    if (v > 0.0005) {
      nonZeroCount += 1;
      if (v < minNonZero) {
        minNonZero = v;
      }
    }
  }
  if (nonZeroCount === 0 || maxVal <= 0.0005) {
    return raw.map(() => 0.05);
  }

  // Auto-scale with a sensible minimum span so realistic CPU/RAM/GPU curves remain legible
  const span = maxVal - minNonZero;
  const domainMin = span < 0.14 && minNonZero > 0.18 ? Math.max(0, minNonZero - 0.12) : 0;
  const domainMax = Math.min(1, Math.max(domainMin + 0.24, maxVal * 1.18));
  const range = Math.max(0.1, domainMax - domainMin);

  return raw.map((v) => {
    if (v <= 0.0005 && domainMin > 0) {
      return 0.05;
    }
    return clampUnit(0.06 + ((v - domainMin) / range) * 0.90);
  });
}

function createPulseSparklineArea(
  env: NookWidgetRenderEnv,
  initialSeries: readonly number[],
  widthPx: number,
  heightPx: number,
  brightStroke: boolean,
): SparklineHandle {
  let activeSeries = initialSeries;
  const area = createCairoDrawingArea(
    env,
    'nasu-pulse-sparkline',
    widthPx,
    heightPx,
    (cr, w, h) => {
      const padTop = 2.5;
      const padBottom = 2;
      const usableH = Math.max(4, h - padTop - padBottom);
      const points = normalizeSparklineSeries(activeSeries);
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
        brightStroke ? 0.95 : 0.84,
      );
      cr.setLineWidth(1.62);
      cr.moveTo(xAt(0), yAt(points[0] ?? 0));
      for (let i = 1; i < count; i += 1) {
        cr.lineTo(xAt(i), yAt(points[i] ?? 0));
      }
      cr.stroke();
    },
  );

  return {
    actor: area,
    update(nextSeries: readonly number[]): void {
      activeSeries = nextSeries;
      area.queue_repaint?.();
    },
  };
}

interface PulseRingHandle {
  readonly actor: GjsActorLike;
  update(fraction: number, strokeColorRgba: readonly [number, number, number, number]): void;
}

function createPulseRingArea(
  env: NookWidgetRenderEnv,
  initialFraction: number,
  sizePx: number,
  initialColorRgba: readonly [number, number, number, number],
): PulseRingHandle {
  let clamped = clampUnit(initialFraction);
  let strokeColorRgba = initialColorRgba;

  const area = createCairoDrawingArea(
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

  return {
    actor: area,
    update(nextFraction: number, nextColor: readonly [number, number, number, number]): void {
      clamped = clampUnit(nextFraction);
      strokeColorRgba = nextColor;
      area.queue_repaint?.();
    },
  };
}

function formatPulseHeaderBadge(view: PulseSurfaceSnapshot): string {
  const badgeParts: string[] = [];
  if (view.temperatureC !== null) {
    badgeParts.push(`${Math.round(view.temperatureC)}°C`);
  }
  if (view.gpuPercent !== null) {
    badgeParts.push(`GPU ${Math.round(view.gpuPercent)}%`);
  } else if (badgeParts.length === 0 && view.powerWatts !== null && view.powerWatts > 0) {
    badgeParts.push(`${view.powerWatts.toFixed(1)}W`);
  }
  return badgeParts.join(' · ');
}

function resolvePulseRingColor(
  id: 'cpu' | 'ram' | 'gpu',
  fraction: number,
): readonly [number, number, number, number] {
  if (fraction >= 0.88) {
    return [0.96, 0.62, 0.04, 0.96];
  }
  if (id === 'cpu') {
    return [0.96, 0.96, 0.97, 0.95];
  }
  if (id === 'gpu') {
    return [0.29, 0.87, 0.50, 0.92];
  }
  return [0.83, 0.84, 0.86, 0.88];
}

function buildCompactPulseListEntries(
  translate: (msgid: string) => string,
  view: PulseSurfaceSnapshot,
): readonly { readonly id: string; readonly label: string; readonly valueLabel: string }[] {
  const byId = new Map(view.listRows.map((row) => [row.id, row]));
  const cpuVal = byId.get('cpu')?.valueLabel ?? `${clampPercent(view.cpuPercent)}%`;
  const ramVal = byId.get('ram')?.valueLabel ?? `${clampPercent(view.ramPercent)}%`;
  const gpuVal =
    byId.get('gpu')?.valueLabel ??
    (view.gpuPercent !== null ? `${clampPercent(view.gpuPercent)}%` : '—');
  const diskVal = byId.get('disk')?.valueLabel ?? view.diskLabel ?? '—';
  const batVal =
    byId.get('battery')?.valueLabel ??
    view.batteryLabel ??
    (view.powerWatts !== null ? `${view.powerWatts.toFixed(1)} W` : '—');
  const netRx = byId.get('net-rx')?.valueLabel;
  const netTx = byId.get('net-tx')?.valueLabel;
  const netVal = netRx && netTx ? `↓${netRx} ↑${netTx}` : view.networkLabel;

  return [
    { id: 'cpu', label: translate('CPU'), valueLabel: cpuVal },
    { id: 'ram', label: translate('Memory'), valueLabel: ramVal },
    { id: 'gpu', label: translate('GPU'), valueLabel: gpuVal },
    { id: 'disk', label: translate('Disk'), valueLabel: diskVal },
    { id: 'battery', label: translate('Battery'), valueLabel: batVal },
    { id: 'network', label: translate('Network'), valueLabel: netVal },
  ];
}

function populatePulseCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: PulseSurfaceSnapshot,
): (nextView: PulseSurfaceSnapshot) => void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const vertical = modules.Clutter?.Orientation?.VERTICAL ?? 1;
  const alignCenter = modules.Clutter?.ActorAlign?.CENTER;

  const badgeLabel = appendCardHeader(
    env,
    card,
    'utilities-system-monitor-symbolic',
    translate('System Pulse'),
    formatPulseHeaderBadge(view),
  );

  const syncHeaderBadge = (nextView: PulseSurfaceSnapshot): void => {
    if (!badgeLabel) {
      return;
    }
    const nextText = formatPulseHeaderBadge(nextView);
    badgeLabel.text = nextText;
    badgeLabel.visible = nextText.length > 0;
  };

  if (view.viewMode === 'rings') {
    const ringsRow = new modules.St.BoxLayout({
      style_class: 'nasu-pulse-rings-row',
      orientation: horizontal,
      x_expand: true,
      can_focus: false,
      ...(alignCenter !== undefined ? { x_align: alignCenter, y_align: alignCenter } : {}),
    });

    const resolveRings = (src: PulseSurfaceSnapshot): readonly PulseRingMetricSnapshot[] =>
      src.rings.length > 0
        ? src.rings
        : [
            {
              id: 'cpu',
              label: translate('CPU'),
              fraction: clampPercent(src.cpuPercent) / 100,
              valueLabel: `${clampPercent(src.cpuPercent)}%`,
            },
            {
              id: 'ram',
              label: translate('Memory'),
              fraction: clampPercent(src.ramPercent) / 100,
              valueLabel: `${clampPercent(src.ramPercent)}%`,
            },
            {
              id: 'gpu',
              label: translate('GPU'),
              fraction: src.gpuPercent !== null ? clampPercent(src.gpuPercent) / 100 : 0,
              valueLabel: src.gpuPercent !== null ? `${clampPercent(src.gpuPercent)}%` : '—',
            },
          ];

    const ringItems = resolveRings(view).slice(0, 3);
    const ringSize = ringItems.length >= 3 && !expanded ? 44 : 54;
    const ringBindings: {
      readonly id: 'cpu' | 'ram' | 'gpu';
      readonly canvas: PulseRingHandle;
      readonly valueLabel: GjsActorLike | null;
    }[] = [];

    for (const ring of ringItems) {
      const col = new modules.St.BoxLayout({
        style_class: 'nasu-pulse-ring-item',
        orientation: vertical,
        x_expand: true,
        can_focus: false,
        ...(alignCenter !== undefined ? { x_align: alignCenter } : {}),
      });
      const canvas = createPulseRingArea(
        env,
        ring.fraction,
        ringSize,
        resolvePulseRingColor(ring.id, ring.fraction),
      );
      col.add_child?.(canvas.actor);
      let valLbl: GjsActorLike | null = null;
      if (LabelCtor) {
        valLbl = new LabelCtor({
          style_class: 'nasu-pulse-ring-value',
          text: ring.valueLabel,
        });
        col.add_child?.(valLbl);
        col.add_child?.(
          new LabelCtor({
            style_class: 'nasu-meta-caption',
            text: clampText(ring.label, 8),
          }),
        );
      }
      ringsRow.add_child?.(col);
      ringBindings.push({ id: ring.id, canvas, valueLabel: valLbl });
    }
    card.add_child?.(ringsRow);

    return (nextView: PulseSurfaceSnapshot): void => {
      syncHeaderBadge(nextView);
      const nextRings = resolveRings(nextView);
      for (const binding of ringBindings) {
        const match = nextRings.find((r) => r.id === binding.id);
        if (!match) {
          continue;
        }
        binding.canvas.update(match.fraction, resolvePulseRingColor(match.id, match.fraction));
        if (binding.valueLabel) {
          binding.valueLabel.text = match.valueLabel;
        }
      }
    };
  }

  if (view.viewMode === 'list') {
    const listBox = new modules.St.BoxLayout({
      style_class: 'nasu-pulse-list',
      orientation: vertical,
      x_expand: true,
      can_focus: false,
    });
    const resolveList = (src: PulseSurfaceSnapshot) =>
      expanded && src.listRows.length > 0
        ? src.listRows.slice(0, 7)
        : buildCompactPulseListEntries(translate, src);

    const initialRows = resolveList(view);
    const rowValueLabels = new Map<string, GjsActorLike>();

    for (const rowItem of initialRows) {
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
        const valLbl = new LabelCtor({
          style_class: 'nasu-item-value',
          text: rowItem.valueLabel,
        });
        row.add_child?.(valLbl);
        rowValueLabels.set(rowItem.id, valLbl);
      }
      listBox.add_child?.(row);
    }
    card.add_child?.(listBox);

    return (nextView: PulseSurfaceSnapshot): void => {
      syncHeaderBadge(nextView);
      for (const nextRow of resolveList(nextView)) {
        const lbl = rowValueLabels.get(nextRow.id);
        if (lbl) {
          lbl.text = nextRow.valueLabel;
        }
      }
    };
  }

  // Default 'cards' mode: 40-sample Cairo sparklines + large % for CPU, RAM, and GPU (always visible)
  const sparkWidth = expanded ? 520 : 172;
  const sparkHeight = expanded ? 30 : 18;

  const extractCardMetrics = (src: PulseSurfaceSnapshot) => {
    const cpuCard = src.cards.find((c) => c.id === 'cpu');
    const ramCard = src.cards.find((c) => c.id === 'ram');
    const gpuCard = src.cards.find((c) => c.id === 'gpu');
    return [
      {
        id: 'cpu' as const,
        label: translate('CPU'),
        value: `${clampPercent(src.cpuPercent)}%`,
        subCaption: src.temperatureC !== null ? `${Math.round(src.temperatureC)}°C` : '',
        series: cpuCard?.series ?? [clampPercent(src.cpuPercent) / 100],
        bright: true,
      },
      {
        id: 'ram' as const,
        label: translate('Memory'),
        value: `${clampPercent(src.ramPercent)}%`,
        subCaption: expanded ? (ramCard?.valueLabel ?? src.ramLabel) : '',
        series: ramCard?.series ?? [clampPercent(src.ramPercent) / 100],
        bright: false,
      },
      {
        id: 'gpu' as const,
        label: translate('GPU'),
        value: src.gpuPercent !== null ? `${clampPercent(src.gpuPercent)}%` : '—',
        subCaption: '',
        series: gpuCard?.series ?? (src.gpuPercent !== null ? [clampPercent(src.gpuPercent) / 100] : [0]),
        bright: false,
      },
    ];
  };

  const bindings: {
    readonly id: 'cpu' | 'ram' | 'gpu';
    readonly valueLabel: GjsActorLike | null;
    readonly subLabel: GjsActorLike | null;
    readonly spark: SparklineHandle;
  }[] = [];

  for (const metric of extractCardMetrics(view)) {
    const metricBox = new modules.St.BoxLayout({
      style_class: expanded
        ? 'nasu-pulse-metric-card nasu-pulse-metric-card--expanded'
        : 'nasu-pulse-metric-card',
      orientation: vertical,
      x_expand: true,
      can_focus: false,
    });
    let valueLabel: GjsActorLike | null = null;
    let subLabel: GjsActorLike | null = null;
    if (LabelCtor) {
      const row = new modules.St.BoxLayout({
        style_class: 'nasu-pulse-metric-head',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
        ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
      });
      row.add_child?.(
        new LabelCtor({
          style_class: 'nasu-pulse-metric-label',
          text: metric.label,
          x_expand: true,
        }),
      );
      subLabel = new LabelCtor({
        style_class: 'nasu-meta-caption',
        text: metric.subCaption,
      });
      subLabel.visible = metric.subCaption.length > 0;
      row.add_child?.(subLabel);
      valueLabel = new LabelCtor({
        style_class: expanded
          ? 'nasu-pulse-metric-value nasu-pulse-metric-value--large'
          : 'nasu-pulse-metric-value',
        text: metric.value,
      });
      row.add_child?.(valueLabel);
      metricBox.add_child?.(row);
    }
    const spark = createPulseSparklineArea(
      env,
      metric.series,
      sparkWidth,
      sparkHeight,
      metric.bright,
    );
    metricBox.add_child?.(spark.actor);
    card.add_child?.(metricBox);
    bindings.push({ id: metric.id, valueLabel, subLabel, spark });
  }

  return (nextView: PulseSurfaceSnapshot): void => {
    syncHeaderBadge(nextView);
    const nextMetrics = extractCardMetrics(nextView);
    for (const binding of bindings) {
      const match = nextMetrics.find((m) => m.id === binding.id);
      if (!match) {
        continue;
      }
      if (binding.valueLabel) {
        binding.valueLabel.text = match.value;
      }
      if (binding.subLabel) {
        binding.subLabel.text = match.subCaption;
        binding.subLabel.visible = match.subCaption.length > 0;
      }
      binding.spark.update(match.series);
    }
  };
}

interface TimerRulerHandle {
  readonly actor: GjsActorLike;
  update(selectedMinutes: number, isRest: boolean): void;
}

const TIMER_RULER_MILESTONES_EXPANDED = new Set([5, 10, 15, 20, 25, 30, 45, 60]);
const TIMER_RULER_MILESTONES_COMPACT = new Set([5, 15, 30, 45, 60]);

function createTimerRulerActor(
  env: NookWidgetRenderEnv,
  view: TimerSurfaceSnapshot,
  widthPx: number,
  heightPx: number,
  initialIsRest: boolean,
): TimerRulerHandle {
  const { modules, signals } = env;
  const safeW = Math.max(80, Math.round(widthPx));
  const safeH = Math.max(24, Math.round(heightPx));
  let selectedMin = Math.max(1, Math.min(TIMER_RULER_MAX_MINUTES, Math.round(view.quickMinutes)));
  let isRest = initialIsRest;

  const ruler = createCairoDrawingArea(
    env,
    isRest ? 'nasu-timer-ruler nasu-timer-ruler--rest' : 'nasu-timer-ruler nasu-timer-ruler--focus',
    safeW,
    safeH,
    (cr, w, h) => {
      const padX = 10;
      const usableW = Math.max(10, w - padX * 2);
      const tickCount = TIMER_RULER_MAX_MINUTES;
      const labelBandH = w >= 260 ? 14 : 11;
      const tickZoneH = Math.max(10, h - labelBandH - 2);
      const milestones =
        w >= 260 ? TIMER_RULER_MILESTONES_EXPANDED : TIMER_RULER_MILESTONES_COMPACT;

      // Draw minute numerals clearly along the upper ruler band
      cr.selectFontFace?.('Sans', 0, 1);
      cr.setFontSize?.(w >= 260 ? 9.5 : 8.2);
      for (let m = 1; m <= tickCount; m += 1) {
        if (!milestones.has(m)) {
          continue;
        }
        const x = padX + ((m - 1) / (tickCount - 1)) * usableW;
        const label = String(m);
        const nearSelected = Math.abs(m - selectedMin) <= 1;
        if (nearSelected) {
          if (isRest) {
            cr.setSourceRGBA(0.29, 0.87, 0.50, 0.98);
          } else {
            cr.setSourceRGBA(0.96, 0.62, 0.04, 0.98);
          }
        } else {
          cr.setSourceRGBA(0.94, 0.95, 0.97, 0.62);
        }
        const measuredW = cr.textExtents?.(label)?.width ?? label.length * (w >= 260 ? 5.6 : 4.8);
        const textX = Math.max(2, Math.min(w - measuredW - 2, x - measuredW / 2));
        cr.moveTo(textX, labelBandH - 2);
        cr.showText?.(label);
      }

      // Draw 1..60 ticks with highlighted Focus (#f59e0b) or Rest (#4ade80) selected marker
      for (let m = 1; m <= tickCount; m += 1) {
        const x = padX + ((m - 1) / (tickCount - 1)) * usableW;
        const isSelected = m === selectedMin;
        const isMajor = m === 1 || m % 5 === 0;
        const tickH = isSelected
          ? tickZoneH
          : isMajor
            ? tickZoneH * 0.68
            : tickZoneH * 0.36;
        const yTop = h - 1 - tickH;

        if (isSelected) {
          if (isRest) {
            cr.setSourceRGBA(0.29, 0.87, 0.50, 1);
          } else {
            cr.setSourceRGBA(0.96, 0.62, 0.04, 1);
          }
          cr.setLineWidth(2.4);
        } else if (isMajor) {
          cr.setSourceRGBA(1, 1, 1, 0.44);
          cr.setLineWidth(1.3);
        } else {
          cr.setSourceRGBA(1, 1, 1, 0.16);
          cr.setLineWidth(1.0);
        }
        cr.moveTo(x, yTop);
        cr.lineTo(x, h - 1);
        cr.stroke();
      }
    },
    true,
  );

  const stop = modules.Clutter?.EVENT_STOP ?? true;
  const propagate = modules.Clutter?.EVENT_PROPAGATE ?? false;
  let dragging = false;

  const applyPointerMinute = (rawEvent: unknown): boolean => {
    const ratio = computePointerRatioX(ruler, rawEvent, safeW);
    if (ratio === null) {
      return false;
    }
    const nextMin = Math.max(
      1,
      Math.min(TIMER_RULER_MAX_MINUTES, Math.round(1 + ratio * (TIMER_RULER_MAX_MINUTES - 1))),
    );
    selectedMin = nextMin;
    ruler.queue_repaint?.();
    view.onSetQuickMinutes(nextMin);
    return true;
  };

  connectSignal(ruler, signals, 'button-press-event', (_actor, rawEvent) => {
    dragging = true;
    return applyPointerMinute(rawEvent) ? stop : propagate;
  });

  connectSignal(ruler, signals, 'motion-event', (_actor, rawEvent) => {
    if (!dragging) {
      return propagate;
    }
    return applyPointerMinute(rawEvent) ? stop : propagate;
  });

  connectSignal(ruler, signals, 'button-release-event', () => {
    dragging = false;
    return propagate;
  });

  connectSignal(ruler, signals, 'leave-event', () => {
    dragging = false;
    return propagate;
  });

  connectSignal(ruler, signals, 'scroll-event', (_actor, rawEvent) => {
    const delta = resolveScrollDelta(modules, rawEvent);
    if (delta === 0) {
      return propagate;
    }
    view.onScrollMinutes(delta);
    return stop;
  });

  return {
    actor: ruler,
    update(nextMin: number, nextIsRest: boolean): void {
      selectedMin = Math.max(1, Math.min(TIMER_RULER_MAX_MINUTES, Math.round(nextMin)));
      isRest = nextIsRest;
      ruler.style_class = isRest
        ? 'nasu-timer-ruler nasu-timer-ruler--rest'
        : 'nasu-timer-ruler nasu-timer-ruler--focus';
      ruler.queue_repaint?.();
    },
  };
}

function resolveCompactTimerBadge(
  translate: (msgid: string) => string,
  view: TimerSurfaceSnapshot,
): string {
  if (view.status === 'completed') {
    return view.doneLabel ?? translate('Timer Done');
  }
  if (view.mode === 'quick-timer') {
    return translate('Quick');
  }
  return view.phase === 'short-break' || view.phase === 'long-break'
    ? translate('Rest')
    : translate('Focus');
}

function populateTimerCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: TimerSurfaceSnapshot,
): (nextView: TimerSurfaceSnapshot) => void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const alignCenter = modules.Clutter?.ActorAlign?.CENTER;

  const isDone = view.status === 'completed';
  const isRest =
    view.mode === 'pomodoro' && (view.phase === 'short-break' || view.phase === 'long-break');
  const toneSuffix = isDone ? 'done' : isRest ? 'rest' : 'focus';
  const headerBadgeText = expanded
    ? isDone
      ? (view.doneLabel ?? translate('Timer Done'))
      : view.phaseLabel
    : resolveCompactTimerBadge(translate, view);

  appendCardHeader(
    env,
    card,
    'alarm-symbolic',
    expanded ? translate('Timer & Pomodoro') : translate('Timer'),
    headerBadgeText,
    `nasu-card-badge--${toneSuffix}`,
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
          view.mode === 'quick-timer'
            ? 'nasu-chip-btn nasu-chip-btn--active nasu-chip-btn--focus'
            : 'nasu-chip-btn',
        label: translate('Quick Timer'),
        onClick: () => view.onSetMode('quick-timer'),
      }),
    );
    modeRow.add_child?.(
      createActionButton(env, {
        styleClass:
          view.mode === 'pomodoro'
            ? isRest
              ? 'nasu-chip-btn nasu-chip-btn--active nasu-chip-btn--rest'
              : 'nasu-chip-btn nasu-chip-btn--active nasu-chip-btn--focus'
            : 'nasu-chip-btn',
        label: translate('Pomodoro'),
        onClick: () => view.onSetMode('pomodoro'),
      }),
    );
    card.add_child?.(modeRow);
  }

  let readoutLabel: GjsActorLike | null = null;
  if (LabelCtor) {
    const readoutRow = new modules.St.BoxLayout({
      style_class: 'nasu-timer-readout-row',
      orientation: horizontal,
      x_expand: true,
      can_focus: false,
      ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
    });
    readoutLabel = new LabelCtor({
      style_class: expanded
        ? `nasu-timer-readout nasu-timer-readout--large nasu-timer-readout--${toneSuffix}`
        : `nasu-timer-readout nasu-timer-readout--${toneSuffix}`,
      text: view.formattedTime,
    });
    readoutRow.add_child?.(readoutLabel);
    if (isDone) {
      readoutRow.add_child?.(
        new LabelCtor({
          style_class: 'nasu-timer-done-banner',
          text: view.doneLabel ?? translate('Timer Done'),
        }),
      );
    }
    card.add_child?.(readoutRow);
  }

  // Slim live countdown progress bar (Focus #f59e0b vs Rest #4ade80)
  const progressBarWidth = expanded ? 540 : 156;
  const progressTrack = new modules.St.BoxLayout({
    style_class: 'nasu-timer-progress-track',
    x_expand: true,
    can_focus: false,
  });
  progressTrack.set_size(progressBarWidth, 3);
  const progressFill = new modules.St.BoxLayout({
    style_class: `nasu-timer-progress-fill nasu-timer-progress-fill--${toneSuffix}`,
    can_focus: false,
  });
  const syncProgressBar = (ratio: number): void => {
    const fillW = Math.round(progressBarWidth * clampUnit(ratio));
    progressFill.visible = fillW >= 1;
    progressFill.set_size(Math.max(2, fillW), 3);
  };
  syncProgressBar(view.progressRatio);
  progressTrack.add_child?.(progressFill);
  card.add_child?.(progressTrack);

  // Interactive numbered TimerRuler (1-60 minutes with Focus amber / Rest green marker)
  const rulerHandle = createTimerRulerActor(
    env,
    view,
    expanded ? 540 : 156,
    expanded ? 40 : 28,
    isRest,
  );
  card.add_child?.(rulerHandle.actor);

  const actionsRow = new modules.St.BoxLayout({
    style_class: 'nasu-pill-group',
    orientation: horizontal,
    can_focus: false,
  });
  const primaryToneClass = isRest ? 'nasu-chip-btn--rest' : 'nasu-chip-btn--focus';
  if (isDone) {
    actionsRow.add_child?.(
      createActionButton(env, {
        styleClass: `nasu-chip-btn nasu-chip-btn--primary ${primaryToneClass}`,
        iconName: 'view-refresh-symbolic',
        label: translate('Reset'),
        accessibleName: translate('Reset'),
        onClick: () => view.onReset(),
      }),
    );
    actionsRow.add_child?.(
      createActionButton(env, {
        styleClass: 'nasu-chip-btn',
        iconName: 'media-playback-start-symbolic',
        ...(expanded ? { label: translate('Start') } : {}),
        accessibleName: translate('Start'),
        onClick: () => view.onStart(),
      }),
    );
  } else {
    if (view.canPause) {
      actionsRow.add_child?.(
        createActionButton(env, {
          styleClass: `nasu-chip-btn nasu-chip-btn--primary ${primaryToneClass}`,
          iconName: 'media-playback-pause-symbolic',
          label: translate('Pause'),
          onClick: () => view.onPause(),
        }),
      );
    } else if (view.canResume) {
      actionsRow.add_child?.(
        createActionButton(env, {
          styleClass: `nasu-chip-btn nasu-chip-btn--primary ${primaryToneClass}`,
          iconName: 'media-playback-start-symbolic',
          label: translate('Resume'),
          onClick: () => view.onResume(),
        }),
      );
    } else {
      actionsRow.add_child?.(
        createActionButton(env, {
          styleClass: `nasu-chip-btn nasu-chip-btn--primary ${primaryToneClass}`,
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
    if (expanded && view.canSkipPhase && view.onSkipPhase) {
      const skip = view.onSkipPhase;
      actionsRow.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-chip-btn',
          iconName: 'media-skip-forward-symbolic',
          label: translate('Skip'),
          accessibleName: translate('Skip'),
          onClick: () => skip(),
        }),
      );
    }
  }
  card.add_child?.(actionsRow);

  return (nextView: TimerSurfaceSnapshot): void => {
    if (readoutLabel) {
      readoutLabel.text = nextView.formattedTime;
    }
    syncProgressBar(nextView.progressRatio);
    const nextIsRest =
      nextView.mode === 'pomodoro' &&
      (nextView.phase === 'short-break' || nextView.phase === 'long-break');
    rulerHandle.update(nextView.quickMinutes, nextIsRest);
  };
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

export function resolveFileTypeIconName(fileName: string): string {
  const lower = fileName.trim().toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lower.slice(dotIdx + 1) : '';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'heic', 'avif'].includes(ext)) {
    return 'image-x-generic-symbolic';
  }
  if (['mp3', 'flac', 'wav', 'ogg', 'm4a', 'aac', 'opus'].includes(ext)) {
    return 'audio-x-generic-symbolic';
  }
  if (['mp4', 'mkv', 'webm', 'mov', 'avi'].includes(ext)) {
    return 'video-x-generic-symbolic';
  }
  if (['zip', 'tar', 'gz', 'tgz', 'xz', 'bz2', '7z', 'rar', 'deb', 'rpm', 'iso'].includes(ext)) {
    return 'package-x-generic-symbolic';
  }
  if (['pdf', 'doc', 'docx', 'odt', 'rtf', 'ppt', 'pptx', 'xls', 'xlsx'].includes(ext)) {
    return 'x-office-document-symbolic';
  }
  return 'text-x-generic-symbolic';
}

function toFileUri(filePath: string): string {
  if (filePath.startsWith('file://')) {
    return filePath;
  }
  return `file://${encodeURI(filePath)}`;
}

function shortenDirectoryPath(dirPath: string | undefined): string {
  if (!dirPath) {
    return '';
  }
  const homeMatch = dirPath.match(/^\/home\/[^/]+(\/.*)?$/);
  if (homeMatch) {
    return `~${homeMatch[1] ?? ''}`;
  }
  return dirPath;
}

interface DownloadProgressVisualHandle {
  readonly ringActor: GjsActorLike;
  readonly shimmerActor?: GjsActorLike;
  readonly metaLabel?: GjsActorLike;
  update(dl: DownloadEntrySnapshot): void;
}

function createDownloadProgressRingActor(
  env: NookWidgetRenderEnv,
  initial: DownloadEntrySnapshot,
): { readonly actor: GjsActorLike; update: (dl: DownloadEntrySnapshot) => void } {
  let current = initial;
  let pulseStep = 0;

  const actor = createCairoDrawingArea(
    env,
    current.status === 'active'
      ? 'nasu-download-progress-ring nasu-download-progress-ring--active'
      : 'nasu-download-progress-ring',
    20,
    20,
    (cr, w, h) => {
      if (w < 2 || h < 2) {
        return;
      }
      const cx = w / 2;
      const cy = h / 2;
      const radius = Math.max(3, Math.min(w, h) / 2 - 2.4);
      cr.setLineCap?.(1);
      cr.setLineWidth(2.2);
      cr.setSourceRGBA(1, 1, 1, 0.14);
      cr.arc(cx, cy, radius, 0, Math.PI * 2);
      cr.stroke();

      const status = current.status ?? (current.progressRatio === 1 ? 'completed' : 'active');
      const ratio = current.progressRatio;

      if (status === 'completed') {
        cr.setSourceRGBA(74 / 255, 222 / 255, 128 / 255, 0.96);
        cr.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2);
        cr.stroke();
        // Crisp monochrome checkmark inside completed ring
        cr.setLineWidth(1.6);
        cr.moveTo(cx - radius * 0.42, cy + 0.5);
        cr.lineTo(cx - radius * 0.08, cy + radius * 0.36);
        cr.lineTo(cx + radius * 0.44, cy - radius * 0.32);
        cr.stroke();
        return;
      }

      if (status === 'failed') {
        cr.setSourceRGBA(239 / 255, 68 / 255, 68 / 255, 0.96);
      } else if (status === 'paused') {
        cr.setSourceRGBA(161 / 255, 161 / 255, 170 / 255, 0.72);
      } else {
        cr.setSourceRGBA(0.96, 0.96, 0.98, 0.96);
      }

      if (ratio !== null && Number.isFinite(ratio)) {
        const clamped = clampUnit(ratio);
        const sweep = Math.max(0.08, clamped) * Math.PI * 2;
        cr.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + sweep);
        cr.stroke();
      } else {
        const startAngle = -Math.PI / 2 + ((pulseStep % 12) / 12) * Math.PI * 2;
        cr.arc(cx, cy, radius, startAngle, startAngle + Math.PI * 0.78);
        cr.stroke();
      }
    },
    false,
  );

  return {
    actor,
    update(next: DownloadEntrySnapshot): void {
      current = next;
      pulseStep += 1;
      actor.style_class =
        next.status === 'active'
          ? 'nasu-download-progress-ring nasu-download-progress-ring--active'
          : 'nasu-download-progress-ring';
      actor.queue_repaint?.();
    },
  };
}

function createDownloadShimmerBarActor(
  env: NookWidgetRenderEnv,
  initial: DownloadEntrySnapshot,
  widthPx: number,
): { readonly actor: GjsActorLike; update: (dl: DownloadEntrySnapshot) => void } {
  let current = initial;
  let shimmerPhase = 0.28;

  const actor = createCairoDrawingArea(
    env,
    current.status === 'active'
      ? 'nasu-download-shimmer-bar nasu-download-shimmer-bar--active'
      : 'nasu-download-shimmer-bar',
    widthPx,
    5,
    (cr, w, h) => {
      if (w < 2 || h < 2) {
        return;
      }
      const cy = h / 2;
      const lineW = Math.max(2, h - 1);
      cr.setLineCap?.(1);
      cr.setLineWidth(lineW);

      // Neutral monochrome groove
      cr.setSourceRGBA(1, 1, 1, 0.12);
      cr.moveTo(lineW / 2, cy);
      cr.lineTo(w - lineW / 2, cy);
      cr.stroke();

      const status = current.status ?? (current.progressRatio === 1 ? 'completed' : 'active');
      const ratio = current.progressRatio;
      const fillRatio =
        status === 'completed'
          ? 1
          : ratio !== null && Number.isFinite(ratio)
            ? clampUnit(ratio)
            : 0.42;
      const usableW = Math.max(2, w - lineW);
      const fillW = Math.max(lineW, usableW * fillRatio);

      if (status === 'completed') {
        cr.setSourceRGBA(74 / 255, 222 / 255, 128 / 255, 0.9);
      } else if (status === 'failed') {
        cr.setSourceRGBA(239 / 255, 68 / 255, 68 / 255, 0.88);
      } else if (status === 'paused') {
        cr.setSourceRGBA(161 / 255, 161 / 255, 170 / 255, 0.56);
      } else {
        cr.setSourceRGBA(228 / 255, 228 / 255, 231 / 255, 0.86);
      }

      cr.moveTo(lineW / 2, cy);
      cr.lineTo(lineW / 2 + fillW, cy);
      cr.stroke();

      // Neutral monochrome shimmer highlight band sweeping across active download fill
      if (status === 'active' && fillW > 12) {
        const bandW = Math.max(10, Math.min(34, fillW * 0.34));
        const centerX = lineW / 2 + fillW * shimmerPhase;
        const xStart = Math.max(lineW / 2, centerX - bandW / 2);
        const xEnd = Math.min(lineW / 2 + fillW, centerX + bandW / 2);
        if (xEnd - xStart > 2) {
          cr.setSourceRGBA(1, 1, 1, 0.95);
          cr.moveTo(xStart, cy);
          cr.lineTo(xEnd, cy);
          cr.stroke();
        }
      }
    },
    false,
  );

  return {
    actor,
    update(next: DownloadEntrySnapshot): void {
      current = next;
      shimmerPhase = (shimmerPhase + 0.17) % 1;
      actor.style_class =
        next.status === 'active'
          ? 'nasu-download-shimmer-bar nasu-download-shimmer-bar--active'
          : 'nasu-download-shimmer-bar';
      actor.queue_repaint?.();
    },
  };
}

function createFileTrayDropZone(
  env: NookWidgetRenderEnv,
  view: FileTraySurfaceSnapshot,
): { readonly actor: GjsActorLike; update: (next: FileTraySurfaceSnapshot) => void } {
  const { modules, expanded } = env;
  const LabelCtor = modules.St.Label;
  const IconCtor = modules.St.Icon;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const alignCenter = modules.Clutter?.ActorAlign?.CENTER;

  let currentView = view;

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
  let hintLabel: GjsActorLike | undefined;
  if (LabelCtor) {
    hintLabel = new LabelCtor({
      style_class: 'nasu-dropzone-label',
      text: clampText(view.dropHintLabel, expanded ? 64 : 26),
    });
    dropZone.add_child?.(hintLabel);
  }

  // GNOME Shell DND target delegate supporting file drops (text/uri-list / source.uris / filePath).
  dropZone._delegate = {
    handleDragOver(source: unknown): number {
      const paths = parseDroppedUriList(source);
      const acceptable = paths.length > 0;
      currentView.onDragOverChange(acceptable);
      return acceptable ? 2 : 0;
    },
    acceptDrop(source: unknown): boolean {
      const paths = parseDroppedUriList(source);
      currentView.onDragOverChange(false);
      if (paths.length === 0) {
        return false;
      }
      currentView.onDropFiles(paths);
      return true;
    },
  };

  connectSignal(dropZone, env.signals, 'leave-event', () => {
    if (currentView.isDragOver) {
      currentView.onDragOverChange(false);
    }
    return modules.Clutter?.EVENT_PROPAGATE ?? false;
  });

  return {
    actor: dropZone,
    update(next: FileTraySurfaceSnapshot): void {
      currentView = next;
      dropZone.style_class = next.isDragOver
        ? 'nasu-tray-dropzone nasu-tray-dropzone--active'
        : 'nasu-tray-dropzone';
      if (hintLabel) {
        hintLabel.text = clampText(next.dropHintLabel, expanded ? 64 : 26);
      }
    },
  };
}

function populateFileTrayCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: FileTraySurfaceSnapshot,
): (next: FileTraySurfaceSnapshot) => void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const IconCtor = modules.St.Icon;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const vertical = modules.Clutter?.Orientation?.VERTICAL ?? 1;
  const alignCenter = modules.Clutter?.ActorAlign?.CENTER;

  const badgeText =
    view.trayItems.length > 0 && view.downloads.length > 0
      ? `${view.trayItems.length} · ${view.downloads.length}`
      : view.trayItems.length > 0
        ? `${view.trayItems.length} ${translate('files')}`
        : view.downloads.length > 0
          ? `${view.downloads.length}`
          : undefined;

  appendCardHeader(env, card, 'folder-download-symbolic', translate('File Tray'), badgeText);

  // Dashed DropArea for DND
  const dropZoneHandle = createFileTrayDropZone(env, view);
  card.add_child?.(dropZoneHandle.actor);

  const maxItems = expanded ? 5 : 1;
  if (view.trayItems.length > 0) {
    const chipsList = new modules.St.BoxLayout({
      style_class: 'nasu-tray-chips-list',
      orientation: vertical,
      x_expand: true,
      can_focus: false,
    });
    for (const item of view.trayItems.slice(0, maxItems)) {
      const chip = new modules.St.BoxLayout({
        style_class: 'nasu-tray-file-chip',
        orientation: horizontal,
        reactive: true,
        track_hover: true,
        x_expand: true,
        can_focus: false,
        ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
      });

      // Expose file URI delegate for drag-out to external applications when DND is active.
      const fileUri = toFileUri(item.path);
      chip._delegate = {
        filePath: item.path,
        uri: fileUri,
        uris: [fileUri],
        uriList: `${fileUri}\r\n`,
        getDragActor(): GjsActorLike {
          const dragLabel = LabelCtor
            ? new LabelCtor({
                style_class: 'nasu-tray-drag-ghost',
                text: clampText(item.name, 28),
              })
            : new modules.St.BoxLayout({ style_class: 'nasu-tray-drag-ghost' });
          return dragLabel;
        },
      };

      if (IconCtor) {
        chip.add_child?.(
          new IconCtor({
            icon_name: resolveFileTypeIconName(item.name),
            style_class: 'nasu-tray-chip-icon',
            icon_size: expanded ? 16 : 13,
          }),
        );
      }

      const infoCol = new modules.St.BoxLayout({
        style_class: 'nasu-tray-chip-info',
        orientation: vertical,
        x_expand: true,
        can_focus: false,
      });
      if (LabelCtor) {
        infoCol.add_child?.(
          new LabelCtor({
            style_class: 'nasu-tray-chip-name nasu-item-title',
            text: clampText(item.name, expanded ? 32 : 16),
            x_expand: true,
          }),
        );
        const shortDir = shortenDirectoryPath(item.directoryPath);
        const metaParts = [item.sizeLabel, shortDir].filter(
          (part): part is string => typeof part === 'string' && part.length > 0,
        );
        if (expanded && metaParts.length > 0) {
          infoCol.add_child?.(
            new LabelCtor({
              style_class: 'nasu-tray-chip-meta',
              text: clampText(metaParts.join(' · '), 44),
              x_expand: true,
            }),
          );
        }
      }
      chip.add_child?.(infoCol);

      chip.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-mini-btn',
          iconName: 'document-open-symbolic',
          accessibleName: translate('Open'),
          onClick: () => view.onOpenPath(item.path),
        }),
      );
      if (expanded) {
        chip.add_child?.(
          createActionButton(env, {
            styleClass: 'nasu-mini-btn',
            iconName: 'folder-open-symbolic',
            accessibleName: translate('Open folder'),
            onClick: () => view.onOpenFolder(item.path),
          }),
        );
      }
      chip.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-mini-btn',
          iconName: 'edit-delete-symbolic',
          accessibleName: translate('Remove'),
          onClick: () => view.onRemoveTrayFile(item.path),
        }),
      );
      chipsList.add_child?.(chip);
    }
    card.add_child?.(chipsList);
  }

  const downloadHandles = new Map<string, DownloadProgressVisualHandle>();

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
    const downloadsList = new modules.St.BoxLayout({
      style_class: 'nasu-downloads-list',
      orientation: vertical,
      x_expand: true,
      can_focus: false,
    });
    for (const dl of view.downloads.slice(0, maxItems)) {
      const isActive =
        dl.status === 'active' || (dl.status === undefined && dl.progressRatio !== 1);
      const row = new modules.St.BoxLayout({
        style_class: isActive
          ? 'nasu-device-row nasu-download-row nasu-download-row--active'
          : 'nasu-device-row nasu-download-row',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
        ...(alignCenter !== undefined ? { y_align: alignCenter } : {}),
      });

      if (IconCtor) {
        row.add_child?.(
          new IconCtor({
            icon_name: resolveFileTypeIconName(dl.fileName),
            style_class: 'nasu-download-file-icon',
            icon_size: expanded ? 15 : 13,
          }),
        );
      }

      const ring = createDownloadProgressRingActor(env, dl);
      row.add_child?.(ring.actor);

      const metaCol = new modules.St.BoxLayout({
        style_class: 'nasu-download-meta-col',
        orientation: vertical,
        x_expand: true,
        can_focus: false,
      });

      let metaLabel: GjsActorLike | undefined;
      if (LabelCtor) {
        const titleRow = new modules.St.BoxLayout({
          style_class: 'nasu-download-title-row',
          orientation: horizontal,
          x_expand: true,
          can_focus: false,
        });
        titleRow.add_child?.(
          new LabelCtor({
            style_class: 'nasu-item-title',
            text: clampText(dl.fileName, expanded ? 30 : 14),
            x_expand: true,
          }),
        );
        const pctSuffix =
          dl.progressRatio !== null && Number.isFinite(dl.progressRatio)
            ? `${Math.round(clampUnit(dl.progressRatio) * 100)}%`
            : dl.statusLabel;
        metaLabel = new LabelCtor({
          style_class: 'nasu-download-progress-label',
          text: expanded ? `${pctSuffix} · ${dl.progressLabel}` : pctSuffix,
        });
        titleRow.add_child?.(metaLabel);
        metaCol.add_child?.(titleRow);
      }

      const shimmerWidth = expanded ? 280 : 96;
      const shimmer = createDownloadShimmerBarActor(env, dl, shimmerWidth);
      metaCol.add_child?.(shimmer.actor);

      row.add_child?.(metaCol);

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
      downloadsList.add_child?.(row);

      downloadHandles.set(dl.id, {
        ringActor: ring.actor,
        shimmerActor: shimmer.actor,
        ...(metaLabel ? { metaLabel } : {}),
        update(nextDl: DownloadEntrySnapshot): void {
          ring.update(nextDl);
          shimmer.update(nextDl);
          if (metaLabel) {
            const pct =
              nextDl.progressRatio !== null && Number.isFinite(nextDl.progressRatio)
                ? `${Math.round(clampUnit(nextDl.progressRatio) * 100)}%`
                : nextDl.statusLabel;
            metaLabel.text = expanded ? `${pct} · ${nextDl.progressLabel}` : pct;
          }
        },
      });
    }
    card.add_child?.(downloadsList);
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

  return (nextView: FileTraySurfaceSnapshot): void => {
    dropZoneHandle.update(nextView);
    for (const dl of nextView.downloads) {
      downloadHandles.get(dl.id)?.update(dl);
    }
  };
}

export function createInteractiveWidgetCard(
  env: NookWidgetRenderEnv,
  provider: NookWidgetSurfaceProvider,
  widgetId: string,
  cardClasses: readonly string[],
): InteractiveWidgetCardHandle | null {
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
      const updateMedia = populateMediaCard(env, card, view);
      return {
        widgetId,
        actor: card,
        update(nextProvider: NookWidgetSurfaceProvider): void {
          const next = nextProvider.getMediaView();
          if (next) {
            updateMedia(next);
          }
        },
      };
    }
    case 'lyrics': {
      const view = provider.getMediaView();
      if (!view) {
        return null;
      }
      const updateLyrics = populateLyricsCard(env, card, view);
      return {
        widgetId,
        actor: card,
        update(nextProvider: NookWidgetSurfaceProvider): void {
          const next = nextProvider.getMediaView();
          if (next) {
            updateLyrics(next);
          }
        },
      };
    }
    case 'volume-mixer': {
      const view = provider.getVolumeMixerView();
      if (!view) {
        return null;
      }
      populateVolumeMixerCard(env, card, view);
      return { widgetId, actor: card, update: () => {} };
    }
    case 'pulse': {
      const view = provider.getPulseView();
      if (!view) {
        return null;
      }
      const updatePulse = populatePulseCard(env, card, view);
      return {
        widgetId,
        actor: card,
        update(nextProvider: NookWidgetSurfaceProvider): void {
          const next = nextProvider.getPulseView();
          if (next) {
            updatePulse(next);
          }
        },
      };
    }
    case 'timer': {
      const view = provider.getTimerView();
      if (!view) {
        return null;
      }
      const updateTimer = populateTimerCard(env, card, view);
      return {
        widgetId,
        actor: card,
        update(nextProvider: NookWidgetSurfaceProvider): void {
          const next = nextProvider.getTimerView();
          if (next) {
            updateTimer(next);
          }
        },
      };
    }
    case 'bluetooth': {
      const view = provider.getBluetoothView();
      if (!view) {
        return null;
      }
      populateBluetoothCard(env, card, view);
      return { widgetId, actor: card, update: () => {} };
    }
    case 'downloads': {
      const view = provider.getFileTrayView();
      if (!view) {
        return null;
      }
      const updateTray = populateFileTrayCard(env, card, view);
      return {
        widgetId,
        actor: card,
        update(nextProvider: NookWidgetSurfaceProvider): void {
          const next = nextProvider.getFileTrayView();
          if (next) {
            updateTray(next);
          }
        },
      };
    }
    default:
      return null;
  }
}

export function buildInteractiveWidgetCard(
  env: NookWidgetRenderEnv,
  provider: NookWidgetSurfaceProvider,
  widgetId: string,
  cardClasses: readonly string[],
): GjsActorLike | null {
  return createInteractiveWidgetCard(env, provider, widgetId, cardClasses)?.actor ?? null;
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
