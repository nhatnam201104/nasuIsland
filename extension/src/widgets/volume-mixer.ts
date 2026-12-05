import {
  AUDIO_VOLUME_MAX,
  AUDIO_VOLUME_MIN,
  type AudioOutput,
  type AudioStream,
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
  resolveWidgetSurfaceStyle,
  type TypedWidgetPlugin,
  type WidgetSurfaceStyle,
} from './theme.js';

export const VOLUME_MIXER_WIDGET_ID = 'volume-mixer' as const;
export const STANDARD_VOLUME_LEVEL = 1.0 as const;
export const STANDARD_VOLUME_PERCENT = 100 as const;
export const VOLUME_UNITY_SNAP_THRESHOLD_PERCENT = 3 as const;

export interface VolumeMixerState {
  readonly streams: readonly AudioStream[];
  readonly outputs: readonly AudioOutput[];
  readonly defaultOutputId: number | null;
  readonly lastError: string | null;
}

export interface MixerStreamRowViewModel {
  readonly id: number;
  readonly appName: string;
  readonly mediaName: string;
  readonly icon?: string;
  readonly volume: number;
  readonly percent: number;
  readonly sliderFraction: number;
  readonly standardMarkFraction: number;
  readonly isBoosted: boolean;
  readonly muted: boolean;
  readonly trackClass: string;
  readonly fillClass: string;
  readonly referenceMarkClass: string;
  readonly trackColor: string;
  readonly fillColor: string;
  readonly referenceMarkColor: string;
}

export interface MixerOutputOptionViewModel {
  readonly id: number;
  readonly name: string;
  readonly description: string;
  readonly isDefault: boolean;
  readonly volumePercent: number;
  readonly muted: boolean;
}

export interface VolumeMixerViewModel {
  readonly widgetId: string;
  readonly title: string;
  readonly surface: WidgetSurfaceStyle;
  readonly streams: readonly MixerStreamRowViewModel[];
  readonly outputs: readonly MixerOutputOptionViewModel[];
  readonly emptyStreamsLabel: string;
  readonly outputSectionLabel: string;
  readonly standardMarkLabel: string;
}

export interface VolumeMixerWidgetHandle extends WidgetHandle {
  getState(): VolumeMixerState;
  getViewModel(): VolumeMixerViewModel;
  subscribe(listener: (state: VolumeMixerState) => void): Disposable;
  refresh(): Promise<VolumeMixerState>;
  setStreamVolume(streamId: number, volume: number): Promise<number>;
  setStreamVolumePercent(streamId: number, percent: number): Promise<number>;
  setStreamMuted(streamId: number, muted: boolean): Promise<boolean>;
  toggleStreamMuted(streamId: number): Promise<boolean>;
  setDefaultOutput(outputId: number): Promise<number>;
}

export function clampAudioVolume(volume: number): number {
  if (!Number.isFinite(volume)) {
    return STANDARD_VOLUME_LEVEL;
  }
  return Math.min(AUDIO_VOLUME_MAX, Math.max(AUDIO_VOLUME_MIN, volume));
}

export function volumeToPercent(volume: number): number {
  return Math.round(clampAudioVolume(volume) * 100);
}

export function percentToVolume(percent: number): number {
  if (!Number.isFinite(percent)) {
    return STANDARD_VOLUME_LEVEL;
  }
  return clampAudioVolume(percent / 100);
}

export function snapMixerVolumePercent(
  rawPercent: number,
  snapThresholdPercent: number = VOLUME_UNITY_SNAP_THRESHOLD_PERCENT,
): number {
  if (!Number.isFinite(rawPercent)) {
    return STANDARD_VOLUME_PERCENT;
  }
  const clamped = Math.max(0, Math.min(200, Math.round(rawPercent)));
  if (Math.abs(clamped - STANDARD_VOLUME_PERCENT) <= Math.max(0, snapThresholdPercent)) {
    return STANDARD_VOLUME_PERCENT;
  }
  return clamped;
}

function normalizeStream(stream: AudioStream): AudioStream {
  return {
    ...stream,
    volume: clampAudioVolume(stream.volume),
  };
}

function resolveDefaultOutputId(outputs: readonly AudioOutput[]): number | null {
  return outputs.find((output) => output.isDefault)?.id ?? outputs[0]?.id ?? null;
}

class VolumeMixerController {
  private readonly context: WidgetMountContext;
  private readonly emitter = new StateEmitter<VolumeMixerState>();
  private state: VolumeMixerState = {
    streams: [],
    outputs: [],
    defaultOutputId: null,
    lastError: null,
  };
  private audioSub: Disposable | null = null;
  private settingsSub: Disposable | null = null;
  private disposed = false;

  public constructor(context: WidgetMountContext) {
    this.context = context;
    this.audioSub = context.ipc.onEvent('audio.changed', (payload) => {
      if (this.disposed) {
        return;
      }
      const streams = payload.streams.map(normalizeStream);
      const outputs = payload.outputs.map((output) => ({
        ...output,
        volume: clampAudioVolume(output.volume),
      }));
      this.setState({
        streams,
        outputs,
        defaultOutputId: resolveDefaultOutputId(outputs),
        lastError: null,
      });
    });

    this.settingsSub = context.bus.subscribe('settings.changed', () => {
      if (!this.disposed) {
        this.emitter.emit(this.state);
      }
    });

    context.scope.onDispose(() => {
      this.dispose();
    });
  }

  public getState(): VolumeMixerState {
    return this.state;
  }

  public subscribe(listener: (state: VolumeMixerState) => void): Disposable {
    return this.emitter.subscribe(listener);
  }

  public async refresh(): Promise<VolumeMixerState> {
    if (this.disposed) {
      return this.state;
    }
    try {
      const [streamsRes, outputsRes] = await Promise.all([
        this.context.ipc.call('audio.listStreams', {}),
        this.context.ipc.call('audio.listOutputs', {}),
      ]);
      if (this.disposed) {
        return this.state;
      }
      const streams = streamsRes.streams.map(normalizeStream);
      const outputs = outputsRes.outputs.map((output) => ({
        ...output,
        volume: clampAudioVolume(output.volume),
      }));
      this.setState({
        streams,
        outputs,
        defaultOutputId: resolveDefaultOutputId(outputs),
        lastError: null,
      });
      return this.state;
    } catch (err) {
      if (!this.disposed) {
        this.setState({
          ...this.state,
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
      return this.state;
    }
  }

  public async setStreamVolume(streamId: number, volume: number): Promise<number> {
    const clamped = clampAudioVolume(volume);
    if (this.disposed) {
      return clamped;
    }
    const res = await this.context.ipc.call('audio.setStreamVolume', {
      streamId,
      volume: clamped,
    });
    const applied = clampAudioVolume(res.volume);
    if (!this.disposed) {
      this.setState({
        ...this.state,
        streams: this.state.streams.map((stream) =>
          stream.id === streamId ? { ...stream, volume: applied } : stream,
        ),
        lastError: null,
      });
    }
    return applied;
  }

  public async setStreamVolumePercent(streamId: number, percent: number): Promise<number> {
    return this.setStreamVolume(streamId, percentToVolume(percent));
  }

  public async setStreamMuted(streamId: number, muted: boolean): Promise<boolean> {
    if (this.disposed) {
      return muted;
    }
    const res = await this.context.ipc.call('audio.setStreamMuted', {
      streamId,
      muted,
    });
    if (!this.disposed) {
      this.setState({
        ...this.state,
        streams: this.state.streams.map((stream) =>
          stream.id === streamId ? { ...stream, muted: res.muted } : stream,
        ),
        lastError: null,
      });
    }
    return res.muted;
  }

  public async toggleStreamMuted(streamId: number): Promise<boolean> {
    const existing = this.state.streams.find((stream) => stream.id === streamId);
    return this.setStreamMuted(streamId, !(existing?.muted ?? false));
  }

  public async setDefaultOutput(outputId: number): Promise<number> {
    if (this.disposed) {
      return outputId;
    }
    const res = await this.context.ipc.call('audio.setDefaultOutput', { outputId });
    if (!this.disposed) {
      this.setState({
        ...this.state,
        outputs: this.state.outputs.map((output) => ({
          ...output,
          isDefault: output.id === res.outputId,
        })),
        defaultOutputId: res.outputId,
        lastError: null,
      });
    }
    return res.outputId;
  }

  public getViewModel(): VolumeMixerViewModel {
    const t = this.context.translate;
    const material = this.context.bus.getSnapshot().settings.material;
    const standardMarkFraction = STANDARD_VOLUME_LEVEL / AUDIO_VOLUME_MAX;

    const streams: MixerStreamRowViewModel[] = this.state.streams.map((stream) => {
      const volume = clampAudioVolume(stream.volume);
      const isBoosted = volume > STANDARD_VOLUME_LEVEL;
      return {
        id: stream.id,
        appName: stream.appName,
        mediaName: stream.mediaName,
        ...(stream.icon ? { icon: stream.icon } : {}),
        volume,
        percent: volumeToPercent(volume),
        sliderFraction: volume / AUDIO_VOLUME_MAX,
        standardMarkFraction,
        isBoosted,
        muted: stream.muted,
        trackClass: WIDGET_STYLE_CLASSES.mixerSliderTrack,
        fillClass: WIDGET_STYLE_CLASSES.mixerSliderFill,
        referenceMarkClass: WIDGET_STYLE_CLASSES.mixerReferenceMark,
        trackColor: AESTHETIC_V3_TOKENS.trackBackground,
        fillColor: stream.muted
          ? AESTHETIC_V3_TOKENS.mutedFill
          : isBoosted
            ? AESTHETIC_V3_TOKENS.monochromeBoost
            : AESTHETIC_V3_TOKENS.monochromePrimary,
        referenceMarkColor: AESTHETIC_V3_TOKENS.monochromeReferenceMark,
      };
    });

    const outputs: MixerOutputOptionViewModel[] = this.state.outputs.map((output) => ({
      id: output.id,
      name: output.name,
      description: output.description,
      isDefault: output.isDefault,
      volumePercent: volumeToPercent(output.volume),
      muted: output.muted,
    }));

    return {
      widgetId: VOLUME_MIXER_WIDGET_ID,
      title: t('Volume Mixer'),
      surface: resolveWidgetSurfaceStyle(material),
      streams,
      outputs,
      emptyStreamsLabel: t('No active audio streams'),
      outputSectionLabel: t('Output device'),
      standardMarkLabel: `${STANDARD_VOLUME_PERCENT}%`,
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.audioSub?.dispose();
    this.audioSub = null;
    this.settingsSub?.dispose();
    this.settingsSub = null;
    this.emitter.clear();
  }

  private setState(next: VolumeMixerState): void {
    this.state = next;
    this.emitter.emit(this.state);
  }
}

export function createVolumeMixerWidgetPlugin(): TypedWidgetPlugin<VolumeMixerWidgetHandle> {
  return {
    id: VOLUME_MIXER_WIDGET_ID,
    titleKey: 'Volume Mixer',
    requiredChannels: ['audio'],
    mount(context: WidgetMountContext): VolumeMixerWidgetHandle {
      const controller = new VolumeMixerController(context);
      return {
        widgetId: VOLUME_MIXER_WIDGET_ID,
        getState: () => controller.getState(),
        getViewModel: () => controller.getViewModel(),
        subscribe: (listener) => controller.subscribe(listener),
        refresh: () => controller.refresh(),
        setStreamVolume: (streamId, volume) => controller.setStreamVolume(streamId, volume),
        setStreamVolumePercent: (streamId, percent) =>
          controller.setStreamVolumePercent(streamId, percent),
        setStreamMuted: (streamId, muted) => controller.setStreamMuted(streamId, muted),
        toggleStreamMuted: (streamId) => controller.toggleStreamMuted(streamId),
        setDefaultOutput: (outputId) => controller.setDefaultOutput(outputId),
        dispose: () => controller.dispose(),
      };
    },
  };
}
