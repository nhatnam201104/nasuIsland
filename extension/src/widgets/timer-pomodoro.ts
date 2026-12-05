import type {
  TranslatorFn,
  WidgetHandle,
  WidgetMountContext,
} from '../contracts.js';
import type { Disposable, LifecycleScope } from '../core/lifecycle.js';
import {
  AESTHETIC_V3_TOKENS,
  StateEmitter,
  WIDGET_STYLE_CLASSES,
  clampUnit,
  resolveWidgetSurfaceStyle,
  type TypedWidgetPlugin,
  type WidgetSurfaceStyle,
} from './theme.js';

export const TIMER_WIDGET_ID = 'timer' as const;

export const MIN_QUICK_TIMER_MINUTES = 1 as const;
export const MAX_QUICK_TIMER_MINUTES = 180 as const;
export const DEFAULT_QUICK_TIMER_MINUTES = 15 as const;

export type TimerMode = 'quick-timer' | 'pomodoro';
export type PomodoroPhase = 'work' | 'short-break' | 'long-break';
export type TimerRunStatus = 'idle' | 'running' | 'paused' | 'completed';

export interface PomodoroConfig {
  readonly workMinutes: number;
  readonly shortBreakMinutes: number;
  readonly longBreakMinutes: number;
  readonly cyclesBeforeLongBreak: number;
}

export const DEFAULT_POMODORO_CONFIG: PomodoroConfig = {
  workMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  cyclesBeforeLongBreak: 4,
};

export interface TimerPomodoroState {
  readonly mode: TimerMode;
  readonly phase: PomodoroPhase;
  readonly status: TimerRunStatus;
  readonly quickMinutes: number;
  readonly pomodoroConfig: PomodoroConfig;
  readonly completedWorkSessions: number;
  readonly totalMs: number;
  readonly remainingMs: number;
  readonly progressRatio: number;
}

export interface TimerLiveActivityEvent {
  readonly active: boolean;
  readonly mode: TimerMode;
  readonly phase: PomodoroPhase;
  readonly status: TimerRunStatus;
  readonly remainingMs: number;
  readonly totalMs: number;
  readonly progressRatio: number;
  readonly formattedTime: string;
  readonly label: string;
}

export interface TimerFinishedEvent {
  readonly mode: TimerMode;
  readonly completedPhase: PomodoroPhase;
  readonly nextPhase: PomodoroPhase;
  readonly completedWorkSessions: number;
  readonly chime: boolean;
}

export interface TimerPomodoroEngineOptions {
  readonly scope: LifecycleScope;
  readonly tickIntervalMs?: number;
  readonly translate?: TranslatorFn;
  readonly initialMode?: TimerMode;
  readonly initialQuickMinutes?: number;
  readonly pomodoroConfig?: Partial<PomodoroConfig>;
}

export interface TimerRulerTickViewModel {
  readonly minutes: number;
  readonly isMajor: boolean;
  readonly isSelected: boolean;
}

export interface TimerPomodoroViewModel {
  readonly widgetId: string;
  readonly title: string;
  readonly surface: WidgetSurfaceStyle;
  readonly mode: TimerMode;
  readonly phase: PomodoroPhase;
  readonly phaseLabel: string;
  readonly status: TimerRunStatus;
  readonly formattedTime: string;
  readonly progressRatio: number;
  readonly progressTrackColor: string;
  readonly progressFillColor: string;
  readonly ruler: {
    readonly selectedMinutes: number;
    readonly minMinutes: number;
    readonly maxMinutes: number;
    readonly styleClass: string;
    readonly ticks: readonly TimerRulerTickViewModel[];
  };
  readonly controls: {
    readonly canStart: boolean;
    readonly canPause: boolean;
    readonly canResume: boolean;
    readonly canReset: boolean;
    readonly canSkipPhase: boolean;
  };
  readonly completedWorkSessions: number;
}

export interface TimerPomodoroWidgetHandle extends WidgetHandle {
  readonly engine: TimerPomodoroEngine;
  getState(): TimerPomodoroState;
  getViewModel(): TimerPomodoroViewModel;
  subscribe(listener: (state: TimerPomodoroState) => void): Disposable;
  onLiveActivity(listener: (event: TimerLiveActivityEvent) => void): Disposable;
  onFinished(listener: (event: TimerFinishedEvent) => void): Disposable;
  setMode(mode: TimerMode): void;
  setQuickMinutes(minutes: number): void;
  scrollMinutes(deltaMinutes: number): void;
  configurePomodoro(config: Partial<PomodoroConfig>): void;
  start(): void;
  pause(): void;
  resume(): void;
  reset(): void;
  skipPhase(): void;
}

export function clampQuickMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) {
    return DEFAULT_QUICK_TIMER_MINUTES;
  }
  return Math.min(MAX_QUICK_TIMER_MINUTES, Math.max(MIN_QUICK_TIMER_MINUTES, Math.round(minutes)));
}

export function normalizePomodoroConfig(
  partial?: Partial<PomodoroConfig>,
  base: PomodoroConfig = DEFAULT_POMODORO_CONFIG,
): PomodoroConfig {
  const clampMin = (val: number | undefined, fallback: number, max = 120): number => {
    if (val === undefined || !Number.isFinite(val)) {
      return fallback;
    }
    return Math.min(max, Math.max(1, Math.round(val)));
  };
  return {
    workMinutes: clampMin(partial?.workMinutes, base.workMinutes),
    shortBreakMinutes: clampMin(partial?.shortBreakMinutes, base.shortBreakMinutes, 60),
    longBreakMinutes: clampMin(partial?.longBreakMinutes, base.longBreakMinutes, 90),
    cyclesBeforeLongBreak: clampMin(partial?.cyclesBeforeLongBreak, base.cyclesBeforeLongBreak, 12),
  };
}

export function formatCountdownMs(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000) * 1000) : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function durationMsFor(
  mode: TimerMode,
  phase: PomodoroPhase,
  quickMinutes: number,
  config: PomodoroConfig,
): number {
  if (mode === 'quick-timer') {
    return quickMinutes * 60_000;
  }
  switch (phase) {
    case 'work':
      return config.workMinutes * 60_000;
    case 'short-break':
      return config.shortBreakMinutes * 60_000;
    case 'long-break':
      return config.longBreakMinutes * 60_000;
  }
}

function resolveNextPomodoroPhase(
  currentPhase: PomodoroPhase,
  completedWorkSessionsAfter: number,
  config: PomodoroConfig,
): PomodoroPhase {
  if (currentPhase === 'work') {
    return completedWorkSessionsAfter > 0 &&
      completedWorkSessionsAfter % config.cyclesBeforeLongBreak === 0
      ? 'long-break'
      : 'short-break';
  }
  return 'work';
}

export class TimerPomodoroEngine implements Disposable {
  private readonly scope: LifecycleScope;
  private readonly tickIntervalMs: number;
  private readonly translate: TranslatorFn;
  private readonly stateEmitter = new StateEmitter<TimerPomodoroState>();
  private readonly liveActivityEmitter = new StateEmitter<TimerLiveActivityEvent>();
  private readonly finishedEmitter = new StateEmitter<TimerFinishedEvent>();

  private state: TimerPomodoroState;
  private intervalHandle: number | null = null;
  private disposed = false;

  public constructor(options: TimerPomodoroEngineOptions) {
    this.scope = options.scope;
    this.tickIntervalMs =
      options.tickIntervalMs !== undefined &&
      Number.isFinite(options.tickIntervalMs) &&
      options.tickIntervalMs > 0
        ? Math.round(options.tickIntervalMs)
        : 1000;
    this.translate = options.translate ?? ((key) => key);

    const mode: TimerMode = options.initialMode ?? 'quick-timer';
    const quickMinutes = clampQuickMinutes(options.initialQuickMinutes ?? DEFAULT_QUICK_TIMER_MINUTES);
    const pomodoroConfig = normalizePomodoroConfig(options.pomodoroConfig);
    const phase: PomodoroPhase = 'work';
    const totalMs = durationMsFor(mode, phase, quickMinutes, pomodoroConfig);

    this.state = {
      mode,
      phase,
      status: 'idle',
      quickMinutes,
      pomodoroConfig,
      completedWorkSessions: 0,
      totalMs,
      remainingMs: totalMs,
      progressRatio: 0,
    };

    this.scope.onDispose(() => {
      this.dispose();
    });
  }

  public get isDisposed(): boolean {
    return this.disposed;
  }

  public getState(): TimerPomodoroState {
    return this.state;
  }

  public subscribe(listener: (state: TimerPomodoroState) => void): Disposable {
    return this.stateEmitter.subscribe(listener);
  }

  public onLiveActivity(listener: (event: TimerLiveActivityEvent) => void): Disposable {
    return this.liveActivityEmitter.subscribe(listener);
  }

  public onFinished(listener: (event: TimerFinishedEvent) => void): Disposable {
    return this.finishedEmitter.subscribe(listener);
  }

  public setMode(mode: TimerMode): void {
    if (this.disposed || this.state.mode === mode) {
      return;
    }
    this.stopInterval();
    const phase: PomodoroPhase = 'work';
    const totalMs = durationMsFor(mode, phase, this.state.quickMinutes, this.state.pomodoroConfig);
    this.commitState(
      {
        ...this.state,
        mode,
        phase,
        status: 'idle',
        totalMs,
        remainingMs: totalMs,
        progressRatio: 0,
      },
      true,
    );
  }

  public setQuickMinutes(minutes: number): void {
    if (this.disposed) {
      return;
    }
    const quickMinutes = clampQuickMinutes(minutes);
    const shouldUpdateDuration =
      this.state.mode === 'quick-timer' &&
      (this.state.status === 'idle' || this.state.status === 'completed');
    const totalMs = shouldUpdateDuration ? quickMinutes * 60_000 : this.state.totalMs;
    const remainingMs = shouldUpdateDuration ? totalMs : this.state.remainingMs;
    this.commitState(
      {
        ...this.state,
        quickMinutes,
        status: shouldUpdateDuration ? 'idle' : this.state.status,
        totalMs,
        remainingMs,
        progressRatio: shouldUpdateDuration ? 0 : this.state.progressRatio,
      },
      false,
    );
  }

  public scrollMinutes(deltaMinutes: number): void {
    if (!Number.isFinite(deltaMinutes) || deltaMinutes === 0) {
      return;
    }
    this.setQuickMinutes(this.state.quickMinutes + Math.round(deltaMinutes));
  }

  public configurePomodoro(config: Partial<PomodoroConfig>): void {
    if (this.disposed) {
      return;
    }
    const nextConfig = normalizePomodoroConfig(config, this.state.pomodoroConfig);
    const shouldRefresh =
      this.state.mode === 'pomodoro' &&
      (this.state.status === 'idle' || this.state.status === 'completed');
    const totalMs = shouldRefresh
      ? durationMsFor('pomodoro', this.state.phase, this.state.quickMinutes, nextConfig)
      : this.state.totalMs;
    this.commitState(
      {
        ...this.state,
        pomodoroConfig: nextConfig,
        totalMs,
        remainingMs: shouldRefresh ? totalMs : this.state.remainingMs,
        progressRatio: shouldRefresh ? 0 : this.state.progressRatio,
      },
      false,
    );
  }

  public start(): void {
    if (this.disposed || this.state.status === 'running') {
      return;
    }
    const totalMs = durationMsFor(
      this.state.mode,
      this.state.phase,
      this.state.quickMinutes,
      this.state.pomodoroConfig,
    );
    const remainingMs =
      this.state.status === 'paused' && this.state.remainingMs > 0
        ? this.state.remainingMs
        : totalMs;
    const progressRatio = totalMs > 0 ? clampUnit(1 - remainingMs / totalMs) : 0;

    this.commitState(
      {
        ...this.state,
        status: 'running',
        totalMs,
        remainingMs,
        progressRatio,
      },
      true,
    );
    this.ensureInterval();
  }

  public pause(): void {
    if (this.disposed || this.state.status !== 'running') {
      return;
    }
    this.stopInterval();
    this.commitState(
      {
        ...this.state,
        status: 'paused',
      },
      true,
    );
  }

  public resume(): void {
    if (this.disposed || this.state.status !== 'paused') {
      return;
    }
    this.commitState(
      {
        ...this.state,
        status: 'running',
      },
      true,
    );
    this.ensureInterval();
  }

  public reset(): void {
    if (this.disposed) {
      return;
    }
    this.stopInterval();
    const totalMs = durationMsFor(
      this.state.mode,
      this.state.phase,
      this.state.quickMinutes,
      this.state.pomodoroConfig,
    );
    this.commitState(
      {
        ...this.state,
        status: 'idle',
        totalMs,
        remainingMs: totalMs,
        progressRatio: 0,
      },
      true,
    );
  }

  public skipPhase(): void {
    if (this.disposed || this.state.mode !== 'pomodoro') {
      return;
    }
    this.stopInterval();
    const didRunWorkSession =
      this.state.phase === 'work' &&
      (this.state.status === 'running' || this.state.status === 'paused');
    const completedWorkSessions = didRunWorkSession
      ? this.state.completedWorkSessions + 1
      : this.state.completedWorkSessions;
    const nextPhase =
      this.state.phase === 'work' && !didRunWorkSession
        ? 'short-break'
        : resolveNextPomodoroPhase(
            this.state.phase,
            completedWorkSessions,
            this.state.pomodoroConfig,
          );
    const totalMs = durationMsFor(
      'pomodoro',
      nextPhase,
      this.state.quickMinutes,
      this.state.pomodoroConfig,
    );
    this.commitState(
      {
        ...this.state,
        phase: nextPhase,
        status: 'idle',
        completedWorkSessions,
        totalMs,
        remainingMs: totalMs,
        progressRatio: 0,
      },
      true,
    );
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopInterval();
    this.stateEmitter.clear();
    this.liveActivityEmitter.clear();
    this.finishedEmitter.clear();
  }

  private ensureInterval(): void {
    if (this.intervalHandle !== null || this.disposed) {
      return;
    }
    this.intervalHandle = this.scope.addInterval(this.tickIntervalMs, () => {
      this.handleTick();
    });
  }

  private stopInterval(): void {
    if (this.intervalHandle === null) {
      return;
    }
    const handleId = this.intervalHandle;
    this.intervalHandle = null;
    this.scope.removeInterval(handleId);
  }

  private handleTick(): void {
    if (this.disposed || this.state.status !== 'running') {
      return;
    }
    const nextRemaining = Math.max(0, this.state.remainingMs - this.tickIntervalMs);
    if (nextRemaining > 0) {
      const progressRatio =
        this.state.totalMs > 0 ? clampUnit(1 - nextRemaining / this.state.totalMs) : 1;
      this.commitState(
        {
          ...this.state,
          remainingMs: nextRemaining,
          progressRatio,
        },
        true,
      );
      return;
    }

    this.stopInterval();
    const completedPhase = this.state.phase;
    if (this.state.mode === 'pomodoro') {
      const completedWorkSessions =
        completedPhase === 'work'
          ? this.state.completedWorkSessions + 1
          : this.state.completedWorkSessions;
      const nextPhase = resolveNextPomodoroPhase(
        completedPhase,
        completedWorkSessions,
        this.state.pomodoroConfig,
      );
      const nextTotalMs = durationMsFor(
        'pomodoro',
        nextPhase,
        this.state.quickMinutes,
        this.state.pomodoroConfig,
      );

      this.commitState(
        {
          ...this.state,
          phase: nextPhase,
          status: 'completed',
          completedWorkSessions,
          totalMs: nextTotalMs,
          remainingMs: 0,
          progressRatio: 1,
        },
        true,
      );
      this.finishedEmitter.emit({
        mode: 'pomodoro',
        completedPhase,
        nextPhase,
        completedWorkSessions,
        chime: true,
      });
      return;
    }

    this.commitState(
      {
        ...this.state,
        status: 'completed',
        remainingMs: 0,
        progressRatio: 1,
      },
      true,
    );
    this.finishedEmitter.emit({
      mode: 'quick-timer',
      completedPhase: 'work',
      nextPhase: 'work',
      completedWorkSessions: this.state.completedWorkSessions,
      chime: true,
    });
  }

  private commitState(next: TimerPomodoroState, emitLiveActivity: boolean): void {
    this.state = next;
    this.stateEmitter.emit(this.state);
    if (emitLiveActivity) {
      this.liveActivityEmitter.emit(this.buildLiveActivityEvent(this.state));
    }
  }

  private buildLiveActivityEvent(state: TimerPomodoroState): TimerLiveActivityEvent {
    const label =
      state.mode === 'quick-timer'
        ? this.translate('Timer')
        : state.phase === 'work'
          ? this.translate('Focus')
          : state.phase === 'short-break'
            ? this.translate('Short Break')
            : this.translate('Long Break');

    return {
      active: state.status === 'running' || state.status === 'paused',
      mode: state.mode,
      phase: state.phase,
      status: state.status,
      remainingMs: state.remainingMs,
      totalMs: state.totalMs,
      progressRatio: state.progressRatio,
      formattedTime: formatCountdownMs(state.remainingMs),
      label,
    };
  }
}

function buildRulerTicks(selectedMinutes: number): readonly TimerRulerTickViewModel[] {
  const start = Math.max(MIN_QUICK_TIMER_MINUTES, selectedMinutes - 10);
  const end = Math.min(MAX_QUICK_TIMER_MINUTES, start + 20);
  const ticks: TimerRulerTickViewModel[] = [];
  for (let minute = start; minute <= end; minute += 1) {
    ticks.push({
      minutes: minute,
      isMajor: minute % 5 === 0,
      isSelected: minute === selectedMinutes,
    });
  }
  return ticks;
}

export interface TimerWidgetPluginOptions {
  readonly tickIntervalMs?: number;
  readonly initialMode?: TimerMode;
  readonly initialQuickMinutes?: number;
  readonly pomodoroConfig?: Partial<PomodoroConfig>;
  readonly onActivityChange?: (event: TimerLiveActivityEvent) => void;
  readonly onFinished?: (event: TimerFinishedEvent) => void;
}

export function createTimerPomodoroWidgetPlugin(
  options?: TimerWidgetPluginOptions,
): TypedWidgetPlugin<TimerPomodoroWidgetHandle> {
  return {
    id: TIMER_WIDGET_ID,
    titleKey: 'Timer & Pomodoro',
    requiredChannels: [],
    mount(context: WidgetMountContext): TimerPomodoroWidgetHandle {
      const engine = new TimerPomodoroEngine({
        scope: context.scope,
        translate: context.translate,
        ...(options?.tickIntervalMs !== undefined ? { tickIntervalMs: options.tickIntervalMs } : {}),
        ...(options?.initialMode !== undefined ? { initialMode: options.initialMode } : {}),
        ...(options?.initialQuickMinutes !== undefined
          ? { initialQuickMinutes: options.initialQuickMinutes }
          : {}),
        ...(options?.pomodoroConfig !== undefined ? { pomodoroConfig: options.pomodoroConfig } : {}),
      });

      const viewEmitter = new StateEmitter<TimerPomodoroState>();
      const engineSub = engine.subscribe((next) => viewEmitter.emit(next));
      const activityOptionSub = options?.onActivityChange
        ? engine.onLiveActivity(options.onActivityChange)
        : null;
      const finishedOptionSub = options?.onFinished
        ? engine.onFinished(options.onFinished)
        : null;
      const settingsSub = context.bus.subscribe('settings.changed', () => {
        if (!engine.isDisposed) {
          viewEmitter.emit(engine.getState());
        }
      });

      let disposed = false;
      const dispose = (): void => {
        if (disposed) {
          return;
        }
        disposed = true;
        const prevState = engine.getState();
        const wasActive = prevState.status === 'running' || prevState.status === 'paused';
        activityOptionSub?.dispose();
        finishedOptionSub?.dispose();
        engineSub.dispose();
        settingsSub.dispose();
        viewEmitter.clear();
        engine.dispose();
        if (wasActive && options?.onActivityChange) {
          options.onActivityChange({
            active: false,
            mode: prevState.mode,
            phase: prevState.phase,
            status: 'idle',
            remainingMs: 0,
            totalMs: prevState.totalMs,
            progressRatio: 0,
            formattedTime: formatCountdownMs(0),
            label: context.translate('Timer'),
          });
        }
      };
      context.scope.onDispose(dispose);

      const getViewModel = (): TimerPomodoroViewModel => {
        const t = context.translate;
        const material = context.bus.getSnapshot().settings.material;
        const st = engine.getState();
        const phaseLabel =
          st.mode === 'quick-timer'
            ? t('Quick Timer')
            : st.phase === 'work'
              ? t('Focus')
              : st.phase === 'short-break'
                ? t('Short Break')
                : t('Long Break');

        const isRestPhase = st.mode === 'pomodoro' && st.phase !== 'work';
        const progressFillColor = isRestPhase ? '#4ade80' : '#f59e0b';

        return {
          widgetId: TIMER_WIDGET_ID,
          title: t('Timer & Pomodoro'),
          surface: resolveWidgetSurfaceStyle(material),
          mode: st.mode,
          phase: st.phase,
          phaseLabel,
          status: st.status,
          formattedTime: formatCountdownMs(st.remainingMs),
          progressRatio: st.progressRatio,
          progressTrackColor: AESTHETIC_V3_TOKENS.trackBackground,
          progressFillColor,
          ruler: {
            selectedMinutes: st.quickMinutes,
            minMinutes: MIN_QUICK_TIMER_MINUTES,
            maxMinutes: MAX_QUICK_TIMER_MINUTES,
            styleClass: WIDGET_STYLE_CLASSES.timerRuler,
            ticks: buildRulerTicks(st.quickMinutes),
          },
          controls: {
            canStart: st.status === 'idle' || st.status === 'completed',
            canPause: st.status === 'running',
            canResume: st.status === 'paused',
            canReset: st.status !== 'idle' || st.remainingMs !== st.totalMs,
            canSkipPhase: st.mode === 'pomodoro',
          },
          completedWorkSessions: st.completedWorkSessions,
        };
      };

      return {
        widgetId: TIMER_WIDGET_ID,
        engine,
        getState: () => engine.getState(),
        getViewModel,
        subscribe: (listener) => viewEmitter.subscribe(listener),
        onLiveActivity: (listener) => engine.onLiveActivity(listener),
        onFinished: (listener) => engine.onFinished(listener),
        setMode: (mode) => engine.setMode(mode),
        setQuickMinutes: (minutes) => engine.setQuickMinutes(minutes),
        scrollMinutes: (deltaMinutes) => engine.scrollMinutes(deltaMinutes),
        configurePomodoro: (config) => engine.configurePomodoro(config),
        start: () => engine.start(),
        pause: () => engine.pause(),
        resume: () => engine.resume(),
        reset: () => engine.reset(),
        skipPhase: () => engine.skipPhase(),
        dispose,
      };
    },
  };
}
