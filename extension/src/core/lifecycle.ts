export interface Disposable {
  dispose(): void;
}

export interface TimerDriver {
  scheduleTimeout(delayMs: number, callback: () => void): number;
  cancelTimeout(handleId: number): void;
  scheduleInterval(intervalMs: number, callback: () => void): number;
  cancelInterval(handleId: number): void;
}

export interface SignalTarget {
  connect(signalName: string, handler: (...args: unknown[]) => unknown): number;
  disconnect(connectionId: number): void;
}

interface TrackedSignal {
  readonly target: SignalTarget;
  readonly connectionId: number;
}

export interface LifecycleScopeStats {
  readonly timeouts: number;
  readonly intervals: number;
  readonly signals: number;
  readonly disposables: number;
  readonly disposed: boolean;
}

export class LifecycleScope implements Disposable {
  private readonly timerDriver: TimerDriver | undefined;
  private readonly timeouts = new Set<number>();
  private readonly intervals = new Set<number>();
  private readonly signals = new Set<TrackedSignal>();
  private readonly disposables: Disposable[] = [];
  private disposed = false;

  public constructor(timerDriver?: TimerDriver) {
    this.timerDriver = timerDriver;
  }

  public get isDisposed(): boolean {
    return this.disposed;
  }

  public get activeCount(): number {
    return this.timeouts.size + this.intervals.size + this.signals.size + this.disposables.length;
  }

  public getStats(): LifecycleScopeStats {
    return {
      timeouts: this.timeouts.size,
      intervals: this.intervals.size,
      signals: this.signals.size,
      disposables: this.disposables.length,
      disposed: this.disposed,
    };
  }

  public addTimeout(delayMs: number, callback: () => void): number {
    this.assertActive('addTimeout');
    if (!this.timerDriver) {
      throw new Error('LifecycleScope requires a TimerDriver to register timeouts');
    }
    if (!Number.isFinite(delayMs) || delayMs < 0) {
      throw new RangeError(`Timeout delayMs must be >= 0, received ${delayMs}`);
    }
    let handleId = 0;
    handleId = this.timerDriver.scheduleTimeout(delayMs, () => {
      this.timeouts.delete(handleId);
      if (!this.disposed) {
        callback();
      }
    });
    this.timeouts.add(handleId);
    return handleId;
  }

  public removeTimeout(handleId: number): void {
    if (!this.timeouts.delete(handleId)) {
      return;
    }
    this.timerDriver?.cancelTimeout(handleId);
  }

  public addInterval(intervalMs: number, callback: () => void): number {
    this.assertActive('addInterval');
    if (!this.timerDriver) {
      throw new Error('LifecycleScope requires a TimerDriver to register intervals');
    }
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
      throw new RangeError(`Interval intervalMs must be > 0, received ${intervalMs}`);
    }
    const handleId = this.timerDriver.scheduleInterval(intervalMs, () => {
      if (!this.disposed) {
        callback();
      }
    });
    this.intervals.add(handleId);
    return handleId;
  }

  public removeInterval(handleId: number): void {
    if (!this.intervals.delete(handleId)) {
      return;
    }
    this.timerDriver?.cancelInterval(handleId);
  }

  public connectSignal(
    target: SignalTarget,
    signalName: string,
    handler: (...args: unknown[]) => unknown,
  ): number {
    this.assertActive('connectSignal');
    const connectionId = target.connect(signalName, handler);
    this.signals.add({ target, connectionId });
    return connectionId;
  }

  public disconnectSignal(target: SignalTarget, connectionId: number): void {
    for (const entry of this.signals) {
      if (entry.target === target && entry.connectionId === connectionId) {
        this.signals.delete(entry);
        target.disconnect(connectionId);
        return;
      }
    }
  }

  public track<T extends Disposable>(disposable: T): T {
    if (this.disposed) {
      disposable.dispose();
      throw new Error('Cannot track disposable on a disposed LifecycleScope');
    }
    this.disposables.push(disposable);
    return disposable;
  }

  public onDispose(fn: () => void): Disposable {
    return this.track({ dispose: fn });
  }

  public createChild(): LifecycleScope {
    const child = new LifecycleScope(this.timerDriver);
    return this.track(child);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (const handleId of [...this.timeouts]) {
      this.timeouts.delete(handleId);
      this.timerDriver?.cancelTimeout(handleId);
    }

    for (const handleId of [...this.intervals]) {
      this.intervals.delete(handleId);
      this.timerDriver?.cancelInterval(handleId);
    }

    for (const entry of [...this.signals]) {
      this.signals.delete(entry);
      entry.target.disconnect(entry.connectionId);
    }

    while (this.disposables.length > 0) {
      const item = this.disposables.pop();
      item?.dispose();
    }
  }

  private assertActive(operation: string): void {
    if (this.disposed) {
      throw new Error(`Cannot call ${operation} on a disposed LifecycleScope`);
    }
  }
}
