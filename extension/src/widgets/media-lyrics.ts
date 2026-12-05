import {
  FFT_BAND_COUNT,
  type FftFrame,
  type LyricsLine,
  type LyricsResponse,
  type MediaAction,
  type MediaPlayerState,
} from '../../../protocol/ts/index.js';
import type {
  WidgetHandle,
  WidgetMountContext,
} from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';
import {
  AESTHETIC_V3_TOKENS,
  StateEmitter,
  WIDGET_STYLE_CLASSES,
  clampUnit,
  resolveWidgetSurfaceStyle,
  type TypedWidgetPlugin,
  type WidgetSurfaceStyle,
} from './theme.js';

export const MEDIA_WIDGET_ID = 'media' as const;
export const LYRICS_WIDGET_ID = 'lyrics' as const;

export interface MediaLyricsState {
  readonly players: readonly MediaPlayerState[];
  readonly selectedPlayerId: string | null;
  readonly activePlayer: MediaPlayerState | null;
  readonly fftBands: readonly number[];
  readonly fftSubscribed: boolean;
  readonly lyrics: LyricsResponse | null;
  readonly lyricsLoading: boolean;
  readonly lyricsTrackKey: string | null;
  readonly activeLyricIndex: number;
  readonly progressRatio: number;
  readonly lastError: string | null;
}

export interface FftBarViewModel {
  readonly index: number;
  readonly value: number;
  readonly heightPercent: number;
  readonly color: string;
  readonly styleClass: string;
}

export interface LyricsLineViewModel {
  readonly index: number;
  readonly timeMs: number;
  readonly text: string;
  readonly isActive: boolean;
  readonly isPast: boolean;
  readonly styleClass: string;
  readonly color: string;
}

export interface MediaLyricsViewModel {
  readonly widgetId: string;
  readonly title: string;
  readonly surface: WidgetSurfaceStyle;
  readonly players: readonly {
    readonly playerId: string;
    readonly identity: string;
    readonly isSelected: boolean;
    readonly isPlaying: boolean;
  }[];
  readonly track: {
    readonly title: string;
    readonly artist: string;
    readonly album: string;
    readonly artUrl?: string;
    readonly playbackStatus: MediaPlayerState['playbackStatus'] | 'stopped';
    readonly canControl: boolean;
    readonly hasTrack: boolean;
  };
  readonly seekBar: {
    readonly ratio: number;
    readonly elapsedLabel: string;
    readonly durationLabel: string;
    readonly trackClass: string;
    readonly fillClass: string;
    readonly trackColor: string;
    readonly fillColor: string;
  };
  readonly fftBars: readonly FftBarViewModel[];
  readonly lyrics: {
    readonly loading: boolean;
    readonly source: LyricsResponse['source'];
    readonly activeIndex: number;
    readonly lines: readonly LyricsLineViewModel[];
    readonly plainText: string | null;
    readonly emptyLabel: string;
  };
}

export interface MediaWidgetHandle extends WidgetHandle {
  getState(): MediaLyricsState;
  getViewModel(): MediaLyricsViewModel;
  subscribe(listener: (state: MediaLyricsState) => void): Disposable;
  open(): void;
  close(): void;
  refreshPlayers(): Promise<readonly MediaPlayerState[]>;
  selectPlayer(playerId: string): void;
  control(action: MediaAction): Promise<boolean>;
  seek(positionMs: number): Promise<number>;
  seekByRatio(ratio: number): Promise<number>;
  fetchLyricsForActiveTrack(): Promise<LyricsResponse | null>;
}

export interface LyricsWidgetHandle extends WidgetHandle {
  getState(): MediaLyricsState;
  getViewModel(): MediaLyricsViewModel;
  subscribe(listener: (state: MediaLyricsState) => void): Disposable;
  refreshPlayers(): Promise<readonly MediaPlayerState[]>;
  fetchLyricsForActiveTrack(): Promise<LyricsResponse | null>;
}

export function createZeroFftBands(): readonly number[] {
  return Array.from({ length: FFT_BAND_COUNT }, () => 0);
}

export function normalizeFftBands(bands: readonly number[]): readonly number[] {
  const normalized: number[] = [];
  for (let i = 0; i < FFT_BAND_COUNT; i += 1) {
    normalized.push(clampUnit(bands[i] ?? 0));
  }
  return normalized;
}

export function findActiveLyricsLineIndex(
  syncedLines: readonly LyricsLine[],
  positionMs: number,
): number {
  if (syncedLines.length === 0 || !Number.isFinite(positionMs)) {
    return -1;
  }

  const ordered = syncedLines
    .map((line, originalIndex) => ({ timeMs: line.timeMs, originalIndex }))
    .sort((a, b) => a.timeMs - b.timeMs || a.originalIndex - b.originalIndex);

  let activeOriginalIndex = -1;
  for (const entry of ordered) {
    if (entry.timeMs <= positionMs) {
      activeOriginalIndex = entry.originalIndex;
    } else {
      break;
    }
  }
  return activeOriginalIndex;
}

export function formatMediaTimeMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return '0:00';
  }
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function buildLyricsTrackKey(player: MediaPlayerState | null): string | null {
  if (!player) {
    return null;
  }
  const artist = player.artist.trim();
  const title = player.title.trim();
  if (artist.length === 0 || title.length === 0) {
    return null;
  }
  const durationSec = Math.max(0, Math.round(player.durationMs / 1000));
  return `${artist}\u0000${title}\u0000${player.album.trim()}\u0000${durationSec}`;
}

function selectPreferredPlayerId(
  players: readonly MediaPlayerState[],
  currentId: string | null,
): string | null {
  if (currentId && players.some((p) => p.playerId === currentId)) {
    return currentId;
  }
  const playing = players.find((p) => p.playbackStatus === 'playing');
  if (playing) {
    return playing.playerId;
  }
  return players[0]?.playerId ?? null;
}

function computeProgressRatio(player: MediaPlayerState | null): number {
  if (!player || player.durationMs <= 0) {
    return 0;
  }
  return clampUnit(player.positionMs / player.durationMs);
}

class MediaLyricsController {
  private readonly widgetId: string;
  private readonly titleKey: string;
  private readonly context: WidgetMountContext;
  private readonly includeFft: boolean;
  private readonly emitter = new StateEmitter<MediaLyricsState>();

  private state: MediaLyricsState;
  private isOpenView = false;
  private hasLoadedPlayers = false;
  private fftSubscription: Disposable | null = null;
  private mediaEventSub: Disposable | null = null;
  private fftEventSub: Disposable | null = null;
  private settingsSub: Disposable | null = null;
  private lyricsRequestToken = 0;
  private disposed = false;

  public constructor(
    widgetId: string,
    titleKey: string,
    context: WidgetMountContext,
    includeFft: boolean,
  ) {
    this.widgetId = widgetId;
    this.titleKey = titleKey;
    this.context = context;
    this.includeFft = includeFft;
    this.state = {
      players: [],
      selectedPlayerId: null,
      activePlayer: null,
      fftBands: createZeroFftBands(),
      fftSubscribed: false,
      lyrics: null,
      lyricsLoading: false,
      lyricsTrackKey: null,
      activeLyricIndex: -1,
      progressRatio: 0,
      lastError: null,
    };

    this.mediaEventSub = context.ipc.onEvent('media.state', (playerState) => {
      this.handleMediaState(playerState);
    });
    if (includeFft) {
      this.fftEventSub = context.ipc.onEvent('fft.frame', (frame) => {
        this.handleFftFrame(frame);
      });
    }
    this.settingsSub = context.bus.subscribe('settings.changed', () => {
      if (!this.disposed) {
        this.emitter.emit(this.state);
      }
    });

    context.scope.onDispose(() => {
      this.dispose();
    });
  }

  public getState(): MediaLyricsState {
    return this.state;
  }

  public subscribe(listener: (state: MediaLyricsState) => void): Disposable {
    return this.emitter.subscribe(listener);
  }

  public open(): void {
    if (this.disposed) {
      return;
    }
    this.isOpenView = true;
    this.syncFftSubscription();
  }

  public close(): void {
    this.isOpenView = false;
    this.syncFftSubscription();
  }

  private syncFftSubscription(): void {
    if (!this.includeFft) {
      return;
    }
    const playbackStatus = this.state.activePlayer?.playbackStatus;
    const shouldSubscribe =
      !this.disposed &&
      this.isOpenView &&
      (!this.hasLoadedPlayers || playbackStatus === 'playing');

    if (shouldSubscribe) {
      if (this.fftSubscription === null) {
        this.fftSubscription = this.context.ipc.subscribeChannel('fft');
        this.setState({ ...this.state, fftSubscribed: true });
      }
      return;
    }

    if (this.fftSubscription !== null) {
      const sub = this.fftSubscription;
      this.fftSubscription = null;
      sub.dispose();
      if (!this.disposed) {
        this.setState({
          ...this.state,
          fftSubscribed: false,
          fftBands: createZeroFftBands(),
        });
      }
    }
  }

  public async refreshPlayers(): Promise<readonly MediaPlayerState[]> {
    if (this.disposed) {
      return this.state.players;
    }
    try {
      const result = await this.context.ipc.call('media.listPlayers', {});
      if (this.disposed) {
        return this.state.players;
      }
      this.applyPlayers(result.players);
      return this.state.players;
    } catch (err) {
      if (!this.disposed) {
        this.setState({
          ...this.state,
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
      return this.state.players;
    }
  }

  public selectPlayer(playerId: string): void {
    if (this.disposed) {
      return;
    }
    if (!this.state.players.some((p) => p.playerId === playerId)) {
      return;
    }
    const activePlayer = this.state.players.find((p) => p.playerId === playerId) ?? null;
    this.updateActivePlayer(this.state.players, playerId, activePlayer);
  }

  public async control(action: MediaAction): Promise<boolean> {
    if (this.disposed) {
      return false;
    }
    const active = this.state.activePlayer;
    if (!active || !active.canControl) {
      return false;
    }
    const res = await this.context.ipc.call('media.control', {
      playerId: active.playerId,
      action,
    });
    return res.accepted;
  }

  public async seek(positionMs: number): Promise<number> {
    if (this.disposed) {
      return 0;
    }
    const active = this.state.activePlayer;
    if (!active) {
      return 0;
    }
    const bounded = Math.round(
      Math.min(
        active.durationMs > 0 ? active.durationMs : Math.max(0, positionMs),
        Math.max(0, Number.isFinite(positionMs) ? positionMs : 0),
      ),
    );
    const res = await this.context.ipc.call('media.seek', {
      playerId: active.playerId,
      positionMs: bounded,
    });
    if (!this.disposed) {
      const updatedPlayer: MediaPlayerState = { ...active, positionMs: res.positionMs };
      const players = this.state.players.map((p) =>
        p.playerId === updatedPlayer.playerId ? updatedPlayer : p,
      );
      const activeLyricIndex = this.state.lyrics
        ? findActiveLyricsLineIndex(this.state.lyrics.syncedLines, updatedPlayer.positionMs)
        : -1;
      this.setState({
        ...this.state,
        players,
        activePlayer: updatedPlayer,
        progressRatio: computeProgressRatio(updatedPlayer),
        activeLyricIndex,
      });
    }
    return res.positionMs;
  }

  public async seekByRatio(ratio: number): Promise<number> {
    const active = this.state.activePlayer;
    if (!active || active.durationMs <= 0) {
      return 0;
    }
    return this.seek(Math.round(clampUnit(ratio) * active.durationMs));
  }

  public async fetchLyricsForActiveTrack(): Promise<LyricsResponse | null> {
    if (this.disposed) {
      return null;
    }
    const active = this.state.activePlayer;
    const trackKey = buildLyricsTrackKey(active);
    if (!active || trackKey === null) {
      this.setState({
        ...this.state,
        lyrics: null,
        lyricsLoading: false,
        lyricsTrackKey: null,
        activeLyricIndex: -1,
      });
      return null;
    }

    const token = ++this.lyricsRequestToken;
    this.setState({
      ...this.state,
      lyricsLoading: true,
      lyricsTrackKey: trackKey,
      lastError: null,
    });

    try {
      const durationSec =
        active.durationMs > 0 ? Math.round(active.durationMs / 1000) : undefined;
      const response = await this.context.ipc.call('lyrics.get', {
        artist: active.artist.trim(),
        title: active.title.trim(),
        ...(active.album.trim().length > 0 ? { album: active.album.trim() } : {}),
        ...(durationSec !== undefined ? { durationSec } : {}),
      });
      if (this.disposed || token !== this.lyricsRequestToken) {
        return null;
      }
      const currentPos = this.state.activePlayer?.positionMs ?? active.positionMs;
      const activeLyricIndex = findActiveLyricsLineIndex(response.syncedLines, currentPos);
      this.setState({
        ...this.state,
        lyrics: response,
        lyricsLoading: false,
        lyricsTrackKey: trackKey,
        activeLyricIndex,
      });
      return response;
    } catch (err) {
      if (this.disposed || token !== this.lyricsRequestToken) {
        return null;
      }
      this.setState({
        ...this.state,
        lyrics: null,
        lyricsLoading: false,
        activeLyricIndex: -1,
        lastError: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }

  public getViewModel(): MediaLyricsViewModel {
    const t = this.context.translate;
    const material = this.context.bus.getSnapshot().settings.material;
    const active = this.state.activePlayer;
    const syncedLines = this.state.lyrics?.syncedLines ?? [];
    const activeIndex = this.state.activeLyricIndex;

    const fftBars: FftBarViewModel[] = this.state.fftBands.map((value, index) => ({
      index,
      value,
      heightPercent: Math.round(clampUnit(value) * 100),
      color: AESTHETIC_V3_TOKENS.monochromeBar,
      styleClass: WIDGET_STYLE_CLASSES.fftBar,
    }));

    const lines: LyricsLineViewModel[] = syncedLines.map((line, index) => {
      const isActive = index === activeIndex;
      const isPast = activeIndex >= 0 && index < activeIndex;
      return {
        index,
        timeMs: line.timeMs,
        text: line.text,
        isActive,
        isPast,
        styleClass: isActive
          ? WIDGET_STYLE_CLASSES.lyricsActiveLine
          : WIDGET_STYLE_CLASSES.lyricsInactiveLine,
        color: isActive
          ? AESTHETIC_V3_TOKENS.textPrimary
          : isPast
            ? AESTHETIC_V3_TOKENS.textMuted
            : AESTHETIC_V3_TOKENS.textSecondary,
      };
    });

    return {
      widgetId: this.widgetId,
      title: t(this.titleKey),
      surface: resolveWidgetSurfaceStyle(material),
      players: this.state.players.map((player) => ({
        playerId: player.playerId,
        identity: player.identity,
        isSelected: player.playerId === this.state.selectedPlayerId,
        isPlaying: player.playbackStatus === 'playing',
      })),
      track: {
        title: active?.title || t('Nothing playing'),
        artist: active?.artist || '',
        album: active?.album || '',
        ...(active?.artUrl ? { artUrl: active.artUrl } : {}),
        playbackStatus: active?.playbackStatus ?? 'stopped',
        canControl: active?.canControl ?? false,
        hasTrack: active !== null && active.title.trim().length > 0,
      },
      seekBar: {
        ratio: this.state.progressRatio,
        elapsedLabel: formatMediaTimeMs(active?.positionMs ?? 0),
        durationLabel: formatMediaTimeMs(active?.durationMs ?? 0),
        trackClass: WIDGET_STYLE_CLASSES.mediaProgressTrack,
        fillClass: WIDGET_STYLE_CLASSES.mediaProgressFill,
        trackColor: AESTHETIC_V3_TOKENS.trackBackground,
        fillColor: AESTHETIC_V3_TOKENS.monochromePrimary,
      },
      fftBars,
      lyrics: {
        loading: this.state.lyricsLoading,
        source: this.state.lyrics?.source ?? 'none',
        activeIndex,
        lines,
        plainText: this.state.lyrics?.plainLyrics ?? null,
        emptyLabel: t('No synced lyrics available'),
      },
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.lyricsRequestToken += 1;
    this.close();
    this.mediaEventSub?.dispose();
    this.mediaEventSub = null;
    this.fftEventSub?.dispose();
    this.fftEventSub = null;
    this.settingsSub?.dispose();
    this.settingsSub = null;
    this.emitter.clear();
  }

  private handleMediaState(playerState: MediaPlayerState): void {
    if (this.disposed) {
      return;
    }
    const existingIdx = this.state.players.findIndex((p) => p.playerId === playerState.playerId);
    const nextPlayers =
      existingIdx >= 0
        ? this.state.players.map((p, idx) => (idx === existingIdx ? playerState : p))
        : [...this.state.players, playerState];
    this.applyPlayers(nextPlayers);
  }

  private applyPlayers(players: readonly MediaPlayerState[]): void {
    const selectedPlayerId = selectPreferredPlayerId(players, this.state.selectedPlayerId);
    const activePlayer =
      selectedPlayerId !== null
        ? (players.find((p) => p.playerId === selectedPlayerId) ?? null)
        : null;
    this.updateActivePlayer(players, selectedPlayerId, activePlayer);
  }

  private updateActivePlayer(
    players: readonly MediaPlayerState[],
    selectedPlayerId: string | null,
    activePlayer: MediaPlayerState | null,
  ): void {
    const nextTrackKey = buildLyricsTrackKey(activePlayer);
    const trackChanged = nextTrackKey !== this.state.lyricsTrackKey;
    const lyrics = trackChanged ? null : this.state.lyrics;
    const activeLyricIndex =
      lyrics && activePlayer
        ? findActiveLyricsLineIndex(lyrics.syncedLines, activePlayer.positionMs)
        : -1;

    this.hasLoadedPlayers = true;
    this.setState({
      ...this.state,
      players,
      selectedPlayerId,
      activePlayer,
      lyrics,
      lyricsTrackKey: trackChanged ? null : this.state.lyricsTrackKey,
      lyricsLoading: trackChanged ? false : this.state.lyricsLoading,
      activeLyricIndex,
      progressRatio: computeProgressRatio(activePlayer),
    });
    this.syncFftSubscription();

    if (trackChanged && nextTrackKey !== null) {
      void this.fetchLyricsForActiveTrack();
    }
  }

  private handleFftFrame(frame: FftFrame): void {
    if (this.disposed) {
      return;
    }
    this.setState({
      ...this.state,
      fftBands: normalizeFftBands(frame.bands),
    });
  }

  private setState(next: MediaLyricsState): void {
    this.state = next;
    this.emitter.emit(this.state);
  }
}

export function createMediaWidgetPlugin(): TypedWidgetPlugin<MediaWidgetHandle> {
  return {
    id: MEDIA_WIDGET_ID,
    titleKey: 'Media',
    requiredChannels: ['media'],
    mount(context: WidgetMountContext): MediaWidgetHandle {
      const controller = new MediaLyricsController(MEDIA_WIDGET_ID, 'Media', context, true);
      return {
        widgetId: MEDIA_WIDGET_ID,
        getState: () => controller.getState(),
        getViewModel: () => controller.getViewModel(),
        subscribe: (listener) => controller.subscribe(listener),
        open: () => controller.open(),
        close: () => controller.close(),
        refreshPlayers: () => controller.refreshPlayers(),
        selectPlayer: (playerId) => controller.selectPlayer(playerId),
        control: (action) => controller.control(action),
        seek: (positionMs) => controller.seek(positionMs),
        seekByRatio: (ratio) => controller.seekByRatio(ratio),
        fetchLyricsForActiveTrack: () => controller.fetchLyricsForActiveTrack(),
        dispose: () => controller.dispose(),
      };
    },
  };
}

export function createLyricsWidgetPlugin(): TypedWidgetPlugin<LyricsWidgetHandle> {
  return {
    id: LYRICS_WIDGET_ID,
    titleKey: 'Lyrics',
    requiredChannels: ['media'],
    mount(context: WidgetMountContext): LyricsWidgetHandle {
      const controller = new MediaLyricsController(LYRICS_WIDGET_ID, 'Lyrics', context, false);
      return {
        widgetId: LYRICS_WIDGET_ID,
        getState: () => controller.getState(),
        getViewModel: () => controller.getViewModel(),
        subscribe: (listener) => controller.subscribe(listener),
        refreshPlayers: () => controller.refreshPlayers(),
        fetchLyricsForActiveTrack: () => controller.fetchLyricsForActiveTrack(),
        dispose: () => controller.dispose(),
      };
    },
  };
}
