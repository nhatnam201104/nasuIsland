import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FFT_BAND_COUNT,
  type AudioOutput,
  type AudioStream,
  type DownloadItem,
  type IpcEventName,
  type IpcEventPayloadMap,
  type IpcMethodName,
  type IpcMethodParamsMap,
  type IpcMethodResultMap,
  type LyricsResponse,
  type MediaPlayerState,
  type PulseSample,
  type StreamChannel,
} from '../../../protocol/ts/index.js';
import {
  DEFAULT_SETTINGS_SNAPSHOT,
  SimpleIslandStateBus,
  type IpcClientHandle,
  type WidgetMountContext,
} from '../../src/contracts.js';
import { LifecycleScope, type TimerDriver } from '../../src/core/lifecycle.js';
import { normalizeSparklineSeries } from '../../src/shell/index.js';
import {
  AESTHETIC_V3_TOKENS,
  PULSE_HISTORY_LIMIT,
  clampAudioVolume,
  createBluetoothWidgetPlugin,
  createFileTrayWidgetPlugin,
  createLyricsWidgetPlugin,
  createMediaWidgetPlugin,
  createSystemPulseWidgetPlugin,
  createTimerPomodoroWidgetPlugin,
  createVolumeMixerWidgetPlugin,
  findActiveLyricsLineIndex,
  formatBluezDeviceObjectPath,
  formatCountdownMs,
  type TimerFinishedEvent,
  type TimerLiveActivityEvent,
} from '../../src/widgets/index.js';

interface RecordedRpcCall {
  readonly method: IpcMethodName;
  readonly params: unknown;
}

class FakeIpcClient {
  public readonly activeChannels = new Map<StreamChannel, number>();
  public readonly calls: RecordedRpcCall[] = [];
  private readonly handlers = new Map<IpcEventName, Set<(payload: unknown) => void>>();
  private readonly rpcResponder: <M extends IpcMethodName>(
    method: M,
    params: IpcMethodParamsMap[M],
  ) => Promise<IpcMethodResultMap[M]>;

  public constructor(
    responder?: <M extends IpcMethodName>(
      method: M,
      params: IpcMethodParamsMap[M],
    ) => Promise<IpcMethodResultMap[M]>,
  ) {
    this.rpcResponder =
      responder ??
      (async (method) => {
        throw new Error(`No mock handler for ${method}`);
      });
  }

  public readonly handle: IpcClientHandle = {
    call: async <M extends IpcMethodName>(
      method: M,
      params: IpcMethodParamsMap[M],
    ): Promise<IpcMethodResultMap[M]> => {
      this.calls.push({ method, params });
      return this.rpcResponder(method, params);
    },
    subscribeChannel: (channel: StreamChannel) => {
      this.activeChannels.set(channel, (this.activeChannels.get(channel) ?? 0) + 1);
      let active = true;
      return {
        dispose: () => {
          if (!active) {
            return;
          }
          active = false;
          const next = (this.activeChannels.get(channel) ?? 1) - 1;
          if (next <= 0) {
            this.activeChannels.delete(channel);
          } else {
            this.activeChannels.set(channel, next);
          }
        },
      };
    },
    onEvent: <E extends IpcEventName>(
      event: E,
      listener: (payload: IpcEventPayloadMap[E]) => void,
    ) => {
      let set = this.handlers.get(event);
      if (!set) {
        set = new Set();
        this.handlers.set(event, set);
      }
      const wrapped = listener as (payload: unknown) => void;
      set.add(wrapped);
      return {
        dispose: () => {
          set?.delete(wrapped);
        },
      };
    },
    dispose: () => {
      this.activeChannels.clear();
      this.handlers.clear();
    },
  };

  public emit<E extends IpcEventName>(event: E, payload: IpcEventPayloadMap[E]): void {
    const set = this.handlers.get(event);
    if (!set) {
      return;
    }
    for (const listener of [...set]) {
      listener(payload);
    }
  }

  public listenerCount(event: IpcEventName): number {
    return this.handlers.get(event)?.size ?? 0;
  }
}

class FakeTimerDriver implements TimerDriver {
  private nextId = 1;
  private readonly timeouts = new Map<number, () => void>();
  private readonly intervals = new Map<number, () => void>();

  public scheduleTimeout(_delayMs: number, callback: () => void): number {
    const id = this.nextId++;
    this.timeouts.set(id, callback);
    return id;
  }

  public cancelTimeout(handleId: number): void {
    this.timeouts.delete(handleId);
  }

  public scheduleInterval(_intervalMs: number, callback: () => void): number {
    const id = this.nextId++;
    this.intervals.set(id, callback);
    return id;
  }

  public cancelInterval(handleId: number): void {
    this.intervals.delete(handleId);
  }

  public tickIntervals(times = 1): void {
    for (let i = 0; i < times; i += 1) {
      for (const callback of [...this.intervals.values()]) {
        callback();
      }
    }
  }

  public get activeIntervalCount(): number {
    return this.intervals.size;
  }

  public get activeTimeoutCount(): number {
    return this.timeouts.size;
  }
}

function createContext(
  ipc: FakeIpcClient,
  timerDriver?: FakeTimerDriver,
): { readonly scope: LifecycleScope; readonly bus: SimpleIslandStateBus; readonly ctx: WidgetMountContext } {
  const scope = new LifecycleScope(timerDriver);
  const bus = new SimpleIslandStateBus(DEFAULT_SETTINGS_SNAPSHOT);
  return {
    scope,
    bus,
    ctx: {
      scope,
      bus,
      ipc: ipc.handle,
      translate: (key) => key,
    },
  };
}

test('Media & Synced Lyrics (#6/#7): MPRIS2 controls, 16-band flat FFT subscribe/unsubscribe, and LRCLIB active line sync', async () => {
  const lyricsFixture: LyricsResponse = {
    kind: 'lyrics.response',
    source: 'lrclib',
    syncedLines: [
      { timeMs: 10_000, text: 'First verse line' },
      { timeMs: 25_000, text: 'Chorus rises' },
      { timeMs: 42_000, text: 'Final refrain' },
    ],
  };

  const playerSpotify: MediaPlayerState = {
    playerId: 'org.mpris.MediaPlayer2.spotify',
    identity: 'Spotify',
    playbackStatus: 'playing',
    title: 'Midnight Rain',
    artist: 'Nasu Ensemble',
    album: 'Glass Sessions',
    positionMs: 12_500,
    durationMs: 180_000,
    canControl: true,
  };

  const playerFirefox: MediaPlayerState = {
    playerId: 'org.mpris.MediaPlayer2.firefox',
    identity: 'Firefox',
    playbackStatus: 'paused',
    title: 'Ambient Tape',
    artist: 'LoFi Lab',
    album: 'Focus',
    positionMs: 5_000,
    durationMs: 200_000,
    canControl: true,
  };

  const ipc = new FakeIpcClient(async (method, params) => {
    switch (method) {
      case 'media.listPlayers':
        return { players: [playerFirefox, playerSpotify] } as never;
      case 'media.control':
        return {
          playerId: (params as IpcMethodParamsMap['media.control']).playerId,
          accepted: true,
        } as never;
      case 'media.seek':
        return {
          playerId: (params as IpcMethodParamsMap['media.seek']).playerId,
          positionMs: (params as IpcMethodParamsMap['media.seek']).positionMs,
        } as never;
      case 'lyrics.get':
        return lyricsFixture as never;
      default:
        throw new Error(`Unexpected method ${method}`);
    }
  });

  const { scope, ctx } = createContext(ipc);
  const media = createMediaWidgetPlugin().mount(ctx);

  // Auto-selects playing player (Spotify)
  await media.refreshPlayers();
  await media.fetchLyricsForActiveTrack();
  assert.equal(media.getState().selectedPlayerId, playerSpotify.playerId);
  assert.equal(media.getState().activeLyricIndex, 0);

  // Opening subscribes to FFT exactly once; repeated open is idempotent
  assert.equal(ipc.activeChannels.get('fft'), undefined);
  media.open();
  media.open();
  assert.equal(ipc.activeChannels.get('fft'), 1);

  ipc.emit('fft.frame', {
    timestampMs: 1_000,
    bands: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.4, -0.2, 0.5, 0.4, 0.3, 0.2, 0.1],
  });
  const vm = media.getViewModel();
  assert.equal(vm.fftBars.length, FFT_BAND_COUNT);
  assert.equal(vm.fftBars[9]?.value, 1);
  assert.equal(vm.fftBars[10]?.value, 0);
  assert.equal(vm.fftBars[0]?.color, AESTHETIC_V3_TOKENS.monochromeBar);
  assert.equal(vm.seekBar.fillColor, AESTHETIC_V3_TOKENS.monochromePrimary);
  assert.equal(vm.lyrics.lines[0]?.isActive, true);
  assert.equal(vm.lyrics.lines[1]?.isActive, false);

  // Advancing media position highlights second lyric line
  ipc.emit('media.state', { ...playerSpotify, positionMs: 28_000 });
  assert.equal(media.getState().activeLyricIndex, 1);
  assert.equal(media.getViewModel().lyrics.lines[1]?.isActive, true);
  assert.equal(media.getViewModel().lyrics.lines[0]?.isPast, true);

  // Controls and seek clamping
  assert.equal(await media.control('playPause'), true);
  const seeked = await media.seek(999_999);
  assert.equal(seeked, playerSpotify.durationMs);
  assert.equal(media.getState().activeLyricIndex, 2);

  // Switch player manually to paused Firefox -> FFT unsubscribes automatically to keep idle CPU ~0
  media.selectPlayer(playerFirefox.playerId);
  assert.equal(media.getState().selectedPlayerId, playerFirefox.playerId);
  assert.equal(ipc.activeChannels.has('fft'), false);

  // Opening while paused stays unsubscribed; switching back to playing Spotify re-subscribes FFT
  media.close();
  media.close();
  assert.equal(ipc.activeChannels.has('fft'), false);
  assert.deepEqual(media.getState().fftBands, Array.from({ length: 16 }, () => 0));

  media.open();
  assert.equal(ipc.activeChannels.has('fft'), false);
  media.selectPlayer(playerSpotify.playerId);
  assert.equal(ipc.activeChannels.get('fft'), 1);

  // Strictly idempotent dispose cleans up active FFT subscription
  media.dispose();
  media.dispose();
  assert.equal(ipc.activeChannels.has('fft'), false);
  assert.equal(ipc.listenerCount('media.state'), 0);
  assert.equal(ipc.listenerCount('fft.frame'), 0);

  // Pure helper check for before-first-line & unsorted lyrics
  assert.equal(findActiveLyricsLineIndex(lyricsFixture.syncedLines, 2_000), -1);
  assert.equal(
    findActiveLyricsLineIndex(
      [
        { timeMs: 30_000, text: 'B' },
        { timeMs: 10_000, text: 'A' },
      ],
      15_000,
    ),
    1,
  );

  // Standalone lyrics widget plugin mounts and disposes cleanly
  const lyricsWidget = createLyricsWidgetPlugin().mount(ctx);
  ipc.emit('media.state', playerSpotify);
  await lyricsWidget.fetchLyricsForActiveTrack();
  assert.equal(lyricsWidget.getState().activeLyricIndex, 0);
  lyricsWidget.dispose();
  lyricsWidget.dispose();

  scope.dispose();
  assert.equal(scope.activeCount, 0);
});

test('Per-App Volume Mixer (#5): strict [0.0, 2.0] clamp, 100% benchmark mark, mute toggle, and output switch', async () => {
  const streamsFixture: AudioStream[] = [
    { id: 101, appName: 'Spotify', mediaName: 'Playback', volume: 1.0, muted: false },
    { id: 102, appName: 'Firefox', mediaName: 'YouTube', volume: 1.5, muted: false },
  ];
  const outputsFixture: AudioOutput[] = [
    {
      id: 1,
      name: 'alsa_output.pci',
      description: 'Built-in Speakers',
      isDefault: true,
      volume: 0.8,
      muted: false,
    },
    {
      id: 2,
      name: 'bluez_output.wh1000',
      description: 'WH-1000XM5',
      isDefault: false,
      volume: 0.7,
      muted: false,
    },
  ];

  const ipc = new FakeIpcClient(async (method, params) => {
    switch (method) {
      case 'audio.listStreams':
        return { streams: streamsFixture } as never;
      case 'audio.listOutputs':
        return { outputs: outputsFixture } as never;
      case 'audio.setStreamVolume':
        return params as never;
      case 'audio.setStreamMuted':
        return params as never;
      case 'audio.setDefaultOutput':
        return params as never;
      default:
        throw new Error(`Unexpected method ${method}`);
    }
  });

  const { scope, ctx } = createContext(ipc);
  const mixer = createVolumeMixerWidgetPlugin().mount(ctx);

  await mixer.refresh();
  assert.equal(mixer.getState().streams.length, 2);
  assert.equal(mixer.getState().defaultOutputId, 1);

  // Clamping boundaries
  assert.equal(clampAudioVolume(-0.4), 0.0);
  assert.equal(clampAudioVolume(2.9), 2.0);
  assert.equal(clampAudioVolume(Number.NaN), 1.0);

  assert.equal(await mixer.setStreamVolume(101, 2.75), 2.0);
  assert.equal(await mixer.setStreamVolume(101, -0.5), 0.0);
  assert.equal(await mixer.setStreamVolumePercent(101, 160), 1.6);

  const vm = mixer.getViewModel();
  const spotifyRow = vm.streams.find((s) => s.id === 101);
  assert.ok(spotifyRow);
  assert.equal(spotifyRow.percent, 160);
  assert.equal(spotifyRow.standardMarkFraction, 0.5);
  assert.equal(spotifyRow.isBoosted, true);
  assert.equal(vm.standardMarkLabel, '100%');

  // Mute toggle & output switch
  assert.equal(await mixer.toggleStreamMuted(101), true);
  assert.equal(mixer.getState().streams[0]?.muted, true);
  assert.equal(await mixer.setDefaultOutput(2), 2);
  assert.equal(mixer.getState().defaultOutputId, 2);
  assert.equal(mixer.getState().outputs.find((o) => o.id === 2)?.isDefault, true);
  assert.equal(mixer.getState().outputs.find((o) => o.id === 1)?.isDefault, false);

  mixer.dispose();
  mixer.dispose();
  assert.equal(ipc.listenerCount('audio.changed'), 0);
  scope.dispose();
});

test('System Pulse (#9): cards (40-sample cap), rings, list modes synced from settings and ref-counted subscribe/unsubscribe to 0', () => {
  const ipc = new FakeIpcClient();
  const { scope, bus, ctx } = createContext(ipc);
  const pulse = createSystemPulseWidgetPlugin().mount(ctx);

  // Demand-driven subscribe/unsubscribe ref-count returns cleanly to 0
  assert.equal(ipc.activeChannels.has('pulse'), false);
  pulse.open();
  pulse.open();
  assert.equal(ipc.activeChannels.get('pulse'), 1);
  assert.equal(pulse.getState().subscribed, true);

  // Push 50 samples -> capped strictly at 40
  for (let i = 1; i <= 50; i += 1) {
    const sample: PulseSample = {
      timestampMs: i * 1000,
      cpuPercent: (i * 2) % 100,
      ramUsedMb: 8192,
      ramTotalMb: 16384,
      gpuPercent: 35,
      netRxBps: 512_000,
      netTxBps: 128_000,
      powerWatts: 18.5,
    };
    ipc.emit('pulse.sample', sample);
  }

  assert.equal(pulse.getState().history.length, PULSE_HISTORY_LIMIT);
  const cardsVm = pulse.getViewModel();
  assert.equal(cardsVm.viewMode, 'cards');
  assert.equal(cardsVm.cards[0]?.series.length, PULSE_HISTORY_LIMIT);

  // Settings sync switches mode to rings, then list
  bus.updateSettings({ ...DEFAULT_SETTINGS_SNAPSHOT, pulseViewMode: 'rings' });
  assert.equal(pulse.getViewModel().viewMode, 'rings');
  assert.equal(pulse.getViewModel().rings.length, 3);
  assert.equal(pulse.getViewModel().rings[1]?.fraction, 0.5);

  bus.updateSettings({ ...DEFAULT_SETTINGS_SNAPSHOT, pulseViewMode: 'list' });
  assert.equal(pulse.getViewModel().viewMode, 'list');
  assert.ok(pulse.getViewModel().listRows.some((row) => row.id === 'power'));

  pulse.close();
  assert.equal(ipc.activeChannels.has('pulse'), false);
  assert.equal(pulse.getState().subscribed, false);

  // Dispose while open drops ref-count cleanly to 0 and stays idempotent
  pulse.open();
  assert.equal(ipc.activeChannels.get('pulse'), 1);
  pulse.dispose();
  pulse.dispose();
  assert.equal(ipc.activeChannels.has('pulse'), false);
  assert.equal(ipc.listenerCount('pulse.sample'), 0);

  scope.dispose();
});

test('File Tray & Drop Zone (#10): drop, dedup, drag-out selection, compressZip, openPath, and downloads.update', async () => {
  const downloadsFixture: DownloadItem[] = [
    {
      id: 'dl-1',
      fileName: 'ubuntu-26.04.iso',
      path: '/home/nhatnam/Downloads/ubuntu-26.04.iso',
      bytesReceived: 512 * 1024 * 1024,
      bytesTotal: 1024 * 1024 * 1024,
      status: 'active',
      updatedAtMs: 1_700_000_000,
    },
  ];

  const ipc = new FakeIpcClient(async (method, params) => {
    switch (method) {
      case 'tray.compressZip': {
        const p = params as IpcMethodParamsMap['tray.compressZip'];
        return { archivePath: p.outputPath, itemCount: p.paths.length } as never;
      }
      case 'tray.openPath':
        return { opened: true } as never;
      case 'downloads.list':
        return { items: downloadsFixture } as never;
      default:
        throw new Error(`Unexpected method ${method}`);
    }
  });

  const { scope, ctx } = createContext(ipc);
  const tray = createFileTrayWidgetPlugin({ now: () => 1_700_000_000_000 }).mount(ctx);

  // Rejects compressZip on empty tray
  await assert.rejects(() => tray.compressZip());

  tray.setDragOver(true);
  assert.equal(tray.getViewModel().dropZone.isDragOver, true);

  tray.dropFiles(['/home/nhatnam/Docs/spec.md', '/home/nhatnam/Docs/spec.md/', '/home/nhatnam/Docs/notes.txt']);
  assert.equal(tray.getState().trayItems.length, 2);
  assert.equal(tray.getState().isDragOver, false);

  // Drag-out defaults to all, or narrows to selected items
  assert.deepEqual(tray.getDragOutPaths(), ['/home/nhatnam/Docs/spec.md', '/home/nhatnam/Docs/notes.txt']);
  tray.toggleSelect('/home/nhatnam/Docs/spec.md');
  assert.deepEqual(tray.getDragOutPaths(), ['/home/nhatnam/Docs/spec.md']);

  // Compress ZIP & Open Folder actions
  const zipRes = await tray.compressZip();
  assert.equal(zipRes.itemCount, 1);
  assert.equal(zipRes.archivePath, '/home/nhatnam/Docs/nasu-tray-1700000000000.zip');
  assert.equal(await tray.openContainingFolder('/home/nhatnam/Docs/spec.md'), true);
  assert.deepEqual(ipc.calls.at(-1), {
    method: 'tray.openPath',
    params: { path: '/home/nhatnam/Docs' },
  });

  // Live downloads.update event
  ipc.emit('downloads.update', { items: downloadsFixture });
  const vm = tray.getViewModel();
  assert.equal(vm.downloads.length, 1);
  assert.equal(vm.downloads[0]?.progressRatio, 0.5);

  assert.equal(tray.removeFile('/home/nhatnam/Docs/notes.txt'), true);
  assert.equal(tray.getState().trayItems.length, 1);
  tray.clearTray();
  assert.equal(tray.getState().trayItems.length, 0);

  tray.dispose();
  tray.dispose();
  assert.equal(ipc.listenerCount('downloads.update'), 0);
  scope.dispose();
});

test('Timer & Pomodoro (#11): state machine, minute scroll ruler, Live Activity & finish events, and strictly idempotent dispose', () => {
  const ipc = new FakeIpcClient();
  const timerDriver = new FakeTimerDriver();
  const { scope, ctx } = createContext(ipc, timerDriver);

  const widget = createTimerPomodoroWidgetPlugin({
    tickIntervalMs: 60_000,
    initialQuickMinutes: 2,
    pomodoroConfig: {
      workMinutes: 2,
      shortBreakMinutes: 1,
      longBreakMinutes: 3,
      cyclesBeforeLongBreak: 2,
    },
  }).mount(ctx);

  const liveEvents: TimerLiveActivityEvent[] = [];
  const finishedEvents: TimerFinishedEvent[] = [];
  widget.onLiveActivity((ev) => liveEvents.push(ev));
  widget.onFinished((ev) => finishedEvents.push(ev));

  // Scroll ruler adjusts quick minutes within [1, 180]
  widget.scrollMinutes(1);
  assert.equal(widget.getState().quickMinutes, 3);
  widget.setQuickMinutes(999);
  assert.equal(widget.getState().quickMinutes, 180);
  widget.setQuickMinutes(2);
  assert.equal(formatCountdownMs(widget.getState().remainingMs), '02:00');

  // Start -> tick -> pause -> resume -> finish
  widget.start();
  assert.equal(widget.getState().status, 'running');
  assert.equal(timerDriver.activeIntervalCount, 1);

  timerDriver.tickIntervals(1);
  assert.equal(widget.getState().remainingMs, 60_000);
  assert.equal(liveEvents.at(-1)?.active, true);
  assert.equal(liveEvents.at(-1)?.formattedTime, '01:00');

  widget.pause();
  assert.equal(widget.getState().status, 'paused');
  assert.equal(timerDriver.activeIntervalCount, 0);

  widget.resume();
  assert.equal(widget.getState().status, 'running');
  assert.equal(timerDriver.activeIntervalCount, 1);

  timerDriver.tickIntervals(1);
  assert.equal(widget.getState().status, 'completed');
  assert.equal(timerDriver.activeIntervalCount, 0);
  assert.equal(finishedEvents.length, 1);
  assert.equal(finishedEvents[0]?.chime, true);

  // Switch to Pomodoro mode: Work #1 -> Short Break -> Work #2 -> Long Break
  widget.setMode('pomodoro');
  assert.equal(widget.getState().phase, 'work');
  widget.start();
  timerDriver.tickIntervals(2);
  assert.equal(widget.getState().completedWorkSessions, 1);
  assert.equal(widget.getState().phase, 'short-break');

  widget.skipPhase();
  assert.equal(widget.getState().phase, 'work');
  widget.start();
  timerDriver.tickIntervals(2);
  assert.equal(widget.getState().completedWorkSessions, 2);
  assert.equal(widget.getState().phase, 'long-break');

  // Start long break then dispose multiple times (strictly idempotent, zero timer leaks)
  widget.start();
  assert.equal(timerDriver.activeIntervalCount, 1);
  widget.dispose();
  widget.dispose();
  widget.engine.dispose();
  assert.equal(timerDriver.activeIntervalCount, 0);
  assert.equal(timerDriver.activeTimeoutCount, 0);

  scope.dispose();
  assert.equal(scope.activeCount, 0);
});

test('Timer & Pomodoro (#11): skipPhase while idle does not increment completedWorkSessions', () => {
  const ipc = new FakeIpcClient();
  const timerDriver = new FakeTimerDriver();
  const { scope, ctx } = createContext(ipc, timerDriver);

  const widget = createTimerPomodoroWidgetPlugin({
    tickIntervalMs: 60_000,
    initialMode: 'pomodoro',
    pomodoroConfig: {
      workMinutes: 2,
      shortBreakMinutes: 1,
      longBreakMinutes: 3,
      cyclesBeforeLongBreak: 2,
    },
  }).mount(ctx);

  // Idle work phase skipped before starting: transitions phase without counting a completed work session
  assert.equal(widget.getState().phase, 'work');
  assert.equal(widget.getState().status, 'idle');
  assert.equal(widget.getState().completedWorkSessions, 0);

  widget.skipPhase();
  assert.equal(widget.getState().phase, 'short-break');
  assert.equal(widget.getState().status, 'idle');
  assert.equal(widget.getState().completedWorkSessions, 0);

  // Skipping break returns to idle work without changing count
  widget.skipPhase();
  assert.equal(widget.getState().phase, 'work');
  assert.equal(widget.getState().completedWorkSessions, 0);

  // Running work session skipped manually DOES count as completed
  widget.start();
  assert.equal(widget.getState().status, 'running');
  widget.skipPhase();
  assert.equal(widget.getState().phase, 'short-break');
  assert.equal(widget.getState().completedWorkSessions, 1);

  // Paused work session skipped manually DOES count and reaches long-break at cycle 2
  widget.skipPhase();
  assert.equal(widget.getState().phase, 'work');
  widget.start();
  widget.pause();
  assert.equal(widget.getState().status, 'paused');
  widget.skipPhase();
  assert.equal(widget.getState().completedWorkSessions, 2);
  assert.equal(widget.getState().phase, 'long-break');

  // After returning to idle work at 2 completed sessions, skipping idle work still must not increment or jump to long-break
  widget.skipPhase();
  assert.equal(widget.getState().phase, 'work');
  assert.equal(widget.getState().status, 'idle');
  widget.skipPhase();
  assert.equal(widget.getState().completedWorkSessions, 2);
  assert.equal(widget.getState().phase, 'short-break');

  widget.dispose();
  scope.dispose();
  assert.equal(timerDriver.activeIntervalCount, 0);
  assert.equal(scope.activeCount, 0);
});

test('Aesthetic v3 guard: widget color tokens contain zero AI neon hues or CSS gradients', () => {
  const serialized = JSON.stringify(AESTHETIC_V3_TOKENS);
  assert.equal(/#(a855f7|ec4899|8b5cf6|d946ef|c026d3|9333ea|7c3aed|f472b6)/i.test(serialized), false);
  assert.equal(/\b(linear|radial|conic)-gradient\s*\(/i.test(serialized), false);
});

test('Bluetooth widget: validates MAC path, lists paired devices sorted connected-first, and connects/disconnects via driver', async () => {
  assert.equal(
    formatBluezDeviceObjectPath('64:68:76:5f:7f:34'),
    '/org/bluez/hci0/dev_64_68_76_5F_7F_34',
  );
  assert.equal(formatBluezDeviceObjectPath('../evil/path'), null);
  assert.equal(formatBluezDeviceObjectPath('ZZ:BB:CC:DD:EE:FF'), null);

  let devices = [
    {
      address: '64:68:76:5F:7F:34',
      name: 'EDIFIER W820NB Plus',
      connected: false,
      icon: 'audio-headset',
    },
    {
      address: 'C6:54:46:0C:CB:4D',
      name: 'MX Master 3S',
      connected: true,
      batteryPercent: 77,
      icon: 'input-mouse',
    },
  ];
  const driverCalls: string[] = [];

  const ipc = new FakeIpcClient(async (method) => {
    if (method === 'bluetooth.listDevices') {
      return { devices } as never;
    }
    if (method === 'battery.getState') {
      return { percentage: 80, state: 'pending-charge', lowSticky: false } as never;
    }
    throw new Error(`Unexpected method ${method}`);
  });

  const { scope, ctx } = createContext(ipc);
  const bt = createBluetoothWidgetPlugin({
    controlDriver: {
      async connect(address: string): Promise<boolean> {
        driverCalls.push(`connect:${address}`);
        devices = devices.map((d) => (d.address === address ? { ...d, connected: true } : d));
        return true;
      },
      async disconnect(address: string): Promise<boolean> {
        driverCalls.push(`disconnect:${address}`);
        devices = devices.map((d) => (d.address === address ? { ...d, connected: false } : d));
        return true;
      },
    },
  }).mount(ctx);

  await bt.refresh();
  const vmBefore = bt.getViewModel();
  assert.equal(vmBefore.devices.length, 2);
  assert.equal(vmBefore.devices[0]?.name, 'MX Master 3S');
  assert.equal(vmBefore.devices[1]?.name, 'EDIFIER W820NB Plus');

  assert.equal(await bt.connectDevice('64:68:76:5F:7F:34'), true);
  assert.deepEqual(driverCalls, ['connect:64:68:76:5F:7F:34']);
  assert.equal(bt.getViewModel().connectedDevices.length, 2);

  assert.equal(await bt.disconnectDevice('C6:54:46:0C:CB:4D'), true);
  assert.deepEqual(driverCalls, ['connect:64:68:76:5F:7F:34', 'disconnect:C6:54:46:0C:CB:4D']);
  assert.equal(bt.getViewModel().connectedDevices.length, 1);

  assert.equal(await bt.connectDevice('invalid-mac'), false);

  bt.dispose();
  scope.dispose();
  assert.equal(scope.activeCount, 0);
});

test('PR #8 P2/4 widgets (#10/#11): Pulse always retains GPU card/ring/list with auto-scaled sparkline and Timer Focus/Rest v3 accent colors', () => {
  const ipc = new FakeIpcClient();
  const timerDriver = new FakeTimerDriver();
  const { scope, ctx } = createContext(ipc, timerDriver);

  // 1. System Pulse without GPU telemetry still exposes GPU card/ring/list with clean dash fallback
  const pulse = createSystemPulseWidgetPlugin().mount(ctx);
  pulse.open();
  ipc.emit('pulse.sample', {
    timestampMs: 1_000,
    cpuPercent: 12,
    ramUsedMb: 4_096,
    ramTotalMb: 16_384,
    netRxBps: 1024,
    netTxBps: 512,
  });
  const vmNoGpu = pulse.getViewModel();
  const gpuCardMissing = vmNoGpu.cards.find((c) => c.id === 'gpu');
  assert.ok(gpuCardMissing);
  assert.equal(gpuCardMissing.valueLabel, '—');
  assert.equal(vmNoGpu.rings.length, 3);
  assert.equal(vmNoGpu.rings[2]?.id, 'gpu');
  assert.equal(vmNoGpu.rings[2]?.valueLabel, '—');
  assert.equal(vmNoGpu.listRows.find((r) => r.id === 'gpu')?.valueLabel, '—');

  // Auto-scale sparkline lifts realistic low CPU utilization (4%..14%) into a clearly visible curve
  const scaledLow = normalizeSparklineSeries([0.04, 0.06, 0.08, 0.14, 0.09, 0.11]);
  assert.equal(scaledLow.length, 6);
  assert.ok((scaledLow[3] ?? 0) >= 0.55, `Expected auto-scaled peak >= 0.55, got ${scaledLow[3]}`);
  assert.ok((scaledLow[3] ?? 0) > (scaledLow[0] ?? 0) + 0.25);
  const scaledZero = normalizeSparklineSeries([0, 0, 0, 0]);
  assert.ok(scaledZero.every((v) => v <= 0.1));

  // 2. Timer Pomodoro distinguishes Focus (#f59e0b) vs Rest (#4ade80)
  const timer = createTimerPomodoroWidgetPlugin({
    tickIntervalMs: 1_000,
    initialMode: 'pomodoro',
    pomodoroConfig: { workMinutes: 1, shortBreakMinutes: 1, longBreakMinutes: 2, cyclesBeforeLongBreak: 2 },
  }).mount(ctx);
  assert.equal(timer.getViewModel().progressFillColor, '#f59e0b');
  timer.skipPhase();
  assert.equal(timer.getState().phase, 'short-break');
  assert.equal(timer.getViewModel().progressFillColor, '#4ade80');

  pulse.dispose();
  timer.dispose();
  scope.dispose();
  assert.equal(scope.activeCount, 0);
});
