import type { PulseSample } from '../../../protocol/ts/index.js';
import type {
  PulseViewMode,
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

export const SYSTEM_PULSE_WIDGET_ID = 'pulse' as const;
export const PULSE_HISTORY_LIMIT = 40 as const;

export interface SystemPulseState {
  readonly viewMode: PulseViewMode;
  readonly latestSample: PulseSample | null;
  readonly history: readonly PulseSample[];
  readonly subscribed: boolean;
  readonly lastError: string | null;
}

export interface PulseCardViewModel {
  readonly id: 'cpu' | 'ram' | 'gpu' | 'network' | 'power';
  readonly label: string;
  readonly valueLabel: string;
  readonly series: readonly number[];
  readonly barColor: string;
  readonly styleClass: string;
}

export interface PulseRingViewModel {
  readonly id: 'cpu' | 'ram' | 'gpu';
  readonly label: string;
  readonly fraction: number;
  readonly valueLabel: string;
  readonly strokeColor: string;
  readonly trackColor: string;
  readonly styleClass: string;
}

export interface PulseListRowViewModel {
  readonly id: 'cpu' | 'ram' | 'gpu' | 'disk' | 'battery' | 'net-rx' | 'net-tx' | 'power';
  readonly label: string;
  readonly valueLabel: string;
  readonly styleClass: string;
}

export interface SystemPulseViewModel {
  readonly widgetId: string;
  readonly title: string;
  readonly viewMode: PulseViewMode;
  readonly surface: WidgetSurfaceStyle;
  readonly sampleCount: number;
  readonly cards: readonly PulseCardViewModel[];
  readonly rings: readonly PulseRingViewModel[];
  readonly listRows: readonly PulseListRowViewModel[];
}

export interface SystemPulseWidgetHandle extends WidgetHandle {
  getState(): SystemPulseState;
  getViewModel(): SystemPulseViewModel;
  subscribe(listener: (state: SystemPulseState) => void): Disposable;
  open(): void;
  close(): void;
  setViewMode(mode: PulseViewMode): void;
  refreshSnapshot(): Promise<PulseSample | null>;
}

export function formatBytesPerSecond(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) {
    return '0 B/s';
  }
  if (bps < 1024) {
    return `${Math.round(bps)} B/s`;
  }
  if (bps < 1024 * 1024) {
    return `${(bps / 1024).toFixed(1)} KB/s`;
  }
  return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
}

export function computeRamPercent(sample: PulseSample | null): number {
  if (!sample || sample.ramTotalMb <= 0) {
    return 0;
  }
  return clampUnit(sample.ramUsedMb / sample.ramTotalMb) * 100;
}

export function appendPulseSample(
  history: readonly PulseSample[],
  sample: PulseSample,
  limit: number = PULSE_HISTORY_LIMIT,
): readonly PulseSample[] {
  const next = [...history, sample];
  if (next.length <= limit) {
    return next;
  }
  return next.slice(next.length - limit);
}

function padSeriesToLimit(values: readonly number[], limit: number = PULSE_HISTORY_LIMIT): readonly number[] {
  if (values.length >= limit) {
    return values.slice(values.length - limit);
  }
  const padCount = limit - values.length;
  return [...Array.from({ length: padCount }, () => 0), ...values];
}

class SystemPulseController {
  private readonly context: WidgetMountContext;
  private readonly emitter = new StateEmitter<SystemPulseState>();

  private state: SystemPulseState;
  private pulseChannelSub: Disposable | null = null;
  private pulseEventSub: Disposable | null = null;
  private settingsSub: Disposable | null = null;
  private disposed = false;

  public constructor(context: WidgetMountContext) {
    this.context = context;
    const initialMode = context.bus.getSnapshot().settings.pulseViewMode;
    this.state = {
      viewMode: initialMode,
      latestSample: null,
      history: [],
      subscribed: false,
      lastError: null,
    };

    this.pulseEventSub = context.ipc.onEvent('pulse.sample', (sample) => {
      this.pushSample(sample);
    });

    this.settingsSub = context.bus.subscribe('settings.changed', (settings) => {
      if (this.disposed) {
        return;
      }
      if (settings.pulseViewMode !== this.state.viewMode) {
        this.setState({
          ...this.state,
          viewMode: settings.pulseViewMode,
        });
      } else {
        this.emitter.emit(this.state);
      }
    });

    context.scope.onDispose(() => {
      this.dispose();
    });
  }

  public getState(): SystemPulseState {
    return this.state;
  }

  public subscribe(listener: (state: SystemPulseState) => void): Disposable {
    return this.emitter.subscribe(listener);
  }

  public open(): void {
    if (this.disposed || this.pulseChannelSub !== null) {
      return;
    }
    this.pulseChannelSub = this.context.ipc.subscribeChannel('pulse');
    this.setState({
      ...this.state,
      subscribed: true,
    });
  }

  public close(): void {
    if (this.pulseChannelSub === null) {
      return;
    }
    const sub = this.pulseChannelSub;
    this.pulseChannelSub = null;
    sub.dispose();
    if (!this.disposed) {
      this.setState({
        ...this.state,
        subscribed: false,
      });
    }
  }

  public setViewMode(mode: PulseViewMode): void {
    if (this.disposed || this.state.viewMode === mode) {
      return;
    }
    this.setState({
      ...this.state,
      viewMode: mode,
    });
  }

  public async refreshSnapshot(): Promise<PulseSample | null> {
    if (this.disposed) {
      return this.state.latestSample;
    }
    try {
      const sample = await this.context.ipc.call('pulse.getSnapshot', {});
      if (this.disposed) {
        return null;
      }
      this.pushSample(sample);
      return sample;
    } catch (err) {
      if (!this.disposed) {
        this.setState({
          ...this.state,
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
      return null;
    }
  }

  public getViewModel(): SystemPulseViewModel {
    const t = this.context.translate;
    const material = this.context.bus.getSnapshot().settings.material;
    const latest = this.state.latestSample;
    const history = this.state.history;

    const cpuPercent = latest ? clampUnit(latest.cpuPercent / 100) * 100 : 0;
    const ramPercent = computeRamPercent(latest);
    const gpuPercent =
      latest?.gpuPercent !== undefined ? clampUnit(latest.gpuPercent / 100) * 100 : undefined;

    const cpuSeries = padSeriesToLimit(history.map((s) => clampUnit(s.cpuPercent / 100)));
    const ramSeries = padSeriesToLimit(history.map((s) => clampUnit(computeRamPercent(s) / 100)));
    const maxNet = Math.max(
      1,
      ...history.map((s) => Math.max(s.netRxBps, s.netTxBps)),
    );
    const netSeries = padSeriesToLimit(
      history.map((s) => clampUnit((s.netRxBps + s.netTxBps) / (maxNet * 2))),
    );

    const gpuSeries = padSeriesToLimit(history.map((s) => clampUnit((s.gpuPercent ?? 0) / 100)));
    const cards: PulseCardViewModel[] = [
      {
        id: 'cpu',
        label: t('CPU'),
        valueLabel: `${Math.round(cpuPercent)}%`,
        series: cpuSeries,
        barColor: AESTHETIC_V3_TOKENS.monochromeBar,
        styleClass: WIDGET_STYLE_CLASSES.pulseChart,
      },
      {
        id: 'ram',
        label: t('Memory'),
        valueLabel: latest
          ? `${(latest.ramUsedMb / 1024).toFixed(1)} / ${(latest.ramTotalMb / 1024).toFixed(1)} GB`
          : '0.0 / 0.0 GB',
        series: ramSeries,
        barColor: AESTHETIC_V3_TOKENS.monochromeBar,
        styleClass: WIDGET_STYLE_CLASSES.pulseChart,
      },
      {
        id: 'gpu',
        label: t('GPU'),
        valueLabel: gpuPercent !== undefined ? `${Math.round(gpuPercent)}%` : '—',
        series: gpuSeries,
        barColor: AESTHETIC_V3_TOKENS.monochromeBar,
        styleClass: WIDGET_STYLE_CLASSES.pulseChart,
      },
      {
        id: 'network',
        label: t('Network'),
        valueLabel: latest
          ? `↓ ${formatBytesPerSecond(latest.netRxBps)} · ↑ ${formatBytesPerSecond(latest.netTxBps)}`
          : '↓ 0 B/s · ↑ 0 B/s',
        series: netSeries,
        barColor: AESTHETIC_V3_TOKENS.monochromeBar,
        styleClass: WIDGET_STYLE_CLASSES.pulseChart,
      },
    ];

    if (latest?.powerWatts !== undefined) {
      const maxPower = Math.max(10, ...history.map((s) => s.powerWatts ?? 0));
      cards.push({
        id: 'power',
        label: t('Power'),
        valueLabel: `${latest.powerWatts.toFixed(1)} W`,
        series: padSeriesToLimit(history.map((s) => clampUnit((s.powerWatts ?? 0) / maxPower))),
        barColor: AESTHETIC_V3_TOKENS.monochromeBar,
        styleClass: WIDGET_STYLE_CLASSES.pulseChart,
      });
    }

    const rings: PulseRingViewModel[] = [
      {
        id: 'cpu',
        label: t('CPU'),
        fraction: clampUnit(cpuPercent / 100),
        valueLabel: `${Math.round(cpuPercent)}%`,
        strokeColor: AESTHETIC_V3_TOKENS.monochromePrimary,
        trackColor: AESTHETIC_V3_TOKENS.trackBackground,
        styleClass: WIDGET_STYLE_CLASSES.pulseRing,
      },
      {
        id: 'ram',
        label: t('Memory'),
        fraction: clampUnit(ramPercent / 100),
        valueLabel: `${Math.round(ramPercent)}%`,
        strokeColor: AESTHETIC_V3_TOKENS.monochromePrimary,
        trackColor: AESTHETIC_V3_TOKENS.trackBackground,
        styleClass: WIDGET_STYLE_CLASSES.pulseRing,
      },
      {
        id: 'gpu',
        label: t('GPU'),
        fraction: gpuPercent !== undefined ? clampUnit(gpuPercent / 100) : 0,
        valueLabel: gpuPercent !== undefined ? `${Math.round(gpuPercent)}%` : '—',
        strokeColor: AESTHETIC_V3_TOKENS.monochromePrimary,
        trackColor: AESTHETIC_V3_TOKENS.trackBackground,
        styleClass: WIDGET_STYLE_CLASSES.pulseRing,
      },
    ];

    const listRows: PulseListRowViewModel[] = [
      {
        id: 'cpu',
        label: t('CPU'),
        valueLabel: `${Math.round(cpuPercent)}%`,
        styleClass: WIDGET_STYLE_CLASSES.pulseListRow,
      },
      {
        id: 'ram',
        label: t('Memory'),
        valueLabel: latest
          ? `${Math.round(ramPercent)}% (${(latest.ramUsedMb / 1024).toFixed(1)} GB)`
          : '0%',
        styleClass: WIDGET_STYLE_CLASSES.pulseListRow,
      },
      {
        id: 'gpu',
        label: t('GPU'),
        valueLabel: gpuPercent !== undefined ? `${Math.round(gpuPercent)}%` : '—',
        styleClass: WIDGET_STYLE_CLASSES.pulseListRow,
      },
      {
        id: 'net-rx',
        label: t('Download'),
        valueLabel: formatBytesPerSecond(latest?.netRxBps ?? 0),
        styleClass: WIDGET_STYLE_CLASSES.pulseListRow,
      },
      {
        id: 'net-tx',
        label: t('Upload'),
        valueLabel: formatBytesPerSecond(latest?.netTxBps ?? 0),
        styleClass: WIDGET_STYLE_CLASSES.pulseListRow,
      },
    ];

    if (latest?.powerWatts !== undefined) {
      listRows.push({
        id: 'power',
        label: t('Power'),
        valueLabel: `${latest.powerWatts.toFixed(1)} W`,
        styleClass: WIDGET_STYLE_CLASSES.pulseListRow,
      });
    }

    return {
      widgetId: SYSTEM_PULSE_WIDGET_ID,
      title: t('System Pulse'),
      viewMode: this.state.viewMode,
      surface: resolveWidgetSurfaceStyle(material),
      sampleCount: history.length,
      cards,
      rings,
      listRows,
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.close();
    this.pulseEventSub?.dispose();
    this.pulseEventSub = null;
    this.settingsSub?.dispose();
    this.settingsSub = null;
    this.emitter.clear();
  }

  private pushSample(sample: PulseSample): void {
    if (this.disposed) {
      return;
    }
    this.setState({
      ...this.state,
      latestSample: sample,
      history: appendPulseSample(this.state.history, sample, PULSE_HISTORY_LIMIT),
      lastError: null,
    });
  }

  private setState(next: SystemPulseState): void {
    this.state = next;
    this.emitter.emit(this.state);
  }
}

export function createSystemPulseWidgetPlugin(): TypedWidgetPlugin<SystemPulseWidgetHandle> {
  return {
    id: SYSTEM_PULSE_WIDGET_ID,
    titleKey: 'System Pulse',
    requiredChannels: [],
    mount(context: WidgetMountContext): SystemPulseWidgetHandle {
      const controller = new SystemPulseController(context);
      return {
        widgetId: SYSTEM_PULSE_WIDGET_ID,
        getState: () => controller.getState(),
        getViewModel: () => controller.getViewModel(),
        subscribe: (listener) => controller.subscribe(listener),
        open: () => controller.open(),
        close: () => controller.close(),
        setViewMode: (mode) => controller.setViewMode(mode),
        refreshSnapshot: () => controller.refreshSnapshot(),
        dispose: () => controller.dispose(),
      };
    },
  };
}
