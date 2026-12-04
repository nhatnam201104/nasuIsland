import assert from 'node:assert/strict';
import test from 'node:test';

import {
  LifecycleScope,
  type SignalTarget,
  type TimerDriver,
} from '../../src/core/lifecycle.js';

class FakeTimerDriver implements TimerDriver {
  private nextId = 1;
  public readonly activeTimeouts = new Map<number, () => void>();
  public readonly activeIntervals = new Map<number, () => void>();
  public readonly cancelledTimeouts: number[] = [];
  public readonly cancelledIntervals: number[] = [];

  public scheduleTimeout(_delayMs: number, callback: () => void): number {
    const id = this.nextId++;
    this.activeTimeouts.set(id, callback);
    return id;
  }

  public cancelTimeout(handleId: number): void {
    this.activeTimeouts.delete(handleId);
    this.cancelledTimeouts.push(handleId);
  }

  public scheduleInterval(_intervalMs: number, callback: () => void): number {
    const id = this.nextId++;
    this.activeIntervals.set(id, callback);
    return id;
  }

  public cancelInterval(handleId: number): void {
    this.activeIntervals.delete(handleId);
    this.cancelledIntervals.push(handleId);
  }

  public fireTimeout(handleId: number): void {
    const cb = this.activeTimeouts.get(handleId);
    if (cb) {
      this.activeTimeouts.delete(handleId);
      cb();
    }
  }
}

class FakeSignalTarget implements SignalTarget {
  private nextId = 100;
  public readonly activeConnections = new Map<number, string>();
  public readonly disconnectedIds: number[] = [];

  public connect(signalName: string, _handler: (...args: unknown[]) => unknown): number {
    const id = this.nextId++;
    this.activeConnections.set(id, signalName);
    return id;
  }

  public disconnect(connectionId: number): void {
    this.activeConnections.delete(connectionId);
    this.disconnectedIds.push(connectionId);
  }
}

test('LifecycleScope: cleans up 100% of timers, signals, child scopes, and disposables on dispose()', () => {
  const timerDriver = new FakeTimerDriver();
  const signalTarget = new FakeSignalTarget();
  const scope = new LifecycleScope(timerDriver);
  const teardownOrder: string[] = [];

  const timeoutId = scope.addTimeout(250, () => {
    teardownOrder.push('timeout-fired');
  });
  const intervalId = scope.addInterval(500, () => {
    teardownOrder.push('interval-fired');
  });
  const signalId = scope.connectSignal(signalTarget, 'notify::mode', () => undefined);

  scope.onDispose(() => teardownOrder.push('first'));
  const child = scope.createChild();
  const childTimeoutId = child.addTimeout(100, () => undefined);
  const childSignalId = child.connectSignal(signalTarget, 'changed', () => undefined);
  child.onDispose(() => teardownOrder.push('child'));
  scope.onDispose(() => teardownOrder.push('last'));

  assert.equal(scope.activeCount, 6);
  assert.equal(timerDriver.activeTimeouts.size, 2);
  assert.equal(timerDriver.activeIntervals.size, 1);
  assert.equal(signalTarget.activeConnections.size, 2);

  scope.dispose();
  scope.dispose();

  assert.equal(scope.isDisposed, true);
  assert.equal(scope.activeCount, 0);
  assert.equal(child.isDisposed, true);
  assert.equal(child.activeCount, 0);
  assert.equal(timerDriver.activeTimeouts.size, 0);
  assert.equal(timerDriver.activeIntervals.size, 0);
  assert.equal(signalTarget.activeConnections.size, 0);
  assert.deepEqual(timerDriver.cancelledTimeouts.sort((a, b) => a - b), [timeoutId, childTimeoutId]);
  assert.deepEqual(timerDriver.cancelledIntervals, [intervalId]);
  assert.deepEqual(signalTarget.disconnectedIds.sort((a, b) => a - b), [signalId, childSignalId]);
  assert.deepEqual(teardownOrder, ['last', 'child', 'first']);
});

test('LifecycleScope: removes fired timeouts automatically and rejects post-dispose registrations', () => {
  const timerDriver = new FakeTimerDriver();
  const signalTarget = new FakeSignalTarget();
  const scope = new LifecycleScope(timerDriver);

  let fired = 0;
  const timeoutId = scope.addTimeout(50, () => {
    fired += 1;
  });

  timerDriver.fireTimeout(timeoutId);
  assert.equal(fired, 1);
  assert.equal(scope.getStats().timeouts, 0);

  scope.dispose();

  assert.throws(() => scope.addTimeout(10, () => undefined));
  assert.throws(() => scope.addInterval(10, () => undefined));
  assert.throws(() => scope.connectSignal(signalTarget, 'changed', () => undefined));

  let orphanedDisposed = false;
  assert.throws(() =>
    scope.track({
      dispose: () => {
        orphanedDisposed = true;
      },
    }),
  );
  assert.equal(orphanedDisposed, true);
});
