import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BATTERY_CHARGE_TRANSIENT_MS,
  BLUETOOTH_EXPANDED_DURATION_MS,
  createLiveActivitiesController,
  MEDIA_QUICK_PEEK_DURATION_MS,
} from '../../src/activities/index.js';
import { DEFAULT_SETTINGS_SNAPSHOT, SimpleIslandStateBus } from '../../src/contracts.js';
import { LifecycleScope, type TimerDriver } from '../../src/core/lifecycle.js';

class ManualTimerDriver implements TimerDriver {
  private nextId = 1;
  public readonly timeouts = new Map<number, { readonly delayMs: number; readonly cb: () => void }>();

  public scheduleTimeout(delayMs: number, callback: () => void): number {
    const id = this.nextId++;
    this.timeouts.set(id, { delayMs, cb: callback });
    return id;
  }

  public cancelTimeout(handleId: number): void {
    this.timeouts.delete(handleId);
  }

  public scheduleInterval(_intervalMs: number, _callback: () => void): number {
    return this.nextId++;
  }

  public cancelInterval(_handleId: number): void {
    // Unused in live activity queue.
  }

  public fireByDelay(delayMs: number): boolean {
    for (const [id, entry] of this.timeouts.entries()) {
      if (entry.delayMs === delayMs) {
        this.timeouts.delete(id);
        entry.cb();
        return true;
      }
    }
    return false;
  }
}

test('LiveActivitiesController: enforces priority queue, sticky low battery, BT 5s expanded->compact, and media 2.5s Quick Peek', () => {
  const timerDriver = new ManualTimerDriver();
  const scope = new LifecycleScope(timerDriver);
  const bus = new SimpleIslandStateBus(DEFAULT_SETTINGS_SNAPSHOT);
  let clockMs = 1_000;

  const activities = scope.track(
    createLiveActivitiesController(bus, {
      scope,
      now: () => {
        clockMs += 10;
        return clockMs;
      },
    }),
  );
  activities.sync();

  // 1. Downloads (priority 50)
  activities.handleDownloadsUpdate([
    {
      id: 'dl-1',
      fileName: 'ubuntu-26.04.iso',
      path: '/home/nhatnam/Downloads/ubuntu-26.04.iso',
      bytesReceived: 500,
      bytesTotal: 1000,
      status: 'active',
      updatedAtMs: 1_000,
    },
  ]);
  assert.equal(activities.getActiveActivity()?.kind, 'downloads');
  assert.equal(activities.getActiveActivity()?.rightWing.label, '50%');
  assert.equal(bus.getSnapshot().mode, 'activity');

  // 2. Timer (priority 60) preempts Downloads
  activities.setTimerActivity({
    id: 'pomodoro-1',
    label: 'Focus',
    remainingSec: 125,
    totalSec: 1500,
    running: true,
  });
  assert.equal(activities.getActiveActivity()?.kind, 'timer');
  assert.equal(activities.getActiveActivity()?.rightWing.label, '02:05');

  // 3. Media track change triggers 2.5s Quick Peek (priority 70)
  activities.handleMediaState({
    playerId: 'spotify',
    identity: 'Spotify',
    playbackStatus: 'playing',
    title: 'Midnight Rain',
    artist: 'Nasu',
    album: 'Glass',
    positionMs: 10_000,
    durationMs: 200_000,
    canControl: true,
  });
  assert.equal(activities.getActiveActivity()?.kind, 'media-peek');
  assert.equal(activities.getActiveActivity()?.leftWing.label, 'Midnight Rain');

  // Same track position tick does not schedule extra timers or re-trigger after dismissal.
  assert.equal(timerDriver.fireByDelay(MEDIA_QUICK_PEEK_DURATION_MS), true);
  assert.equal(activities.getActiveActivity()?.kind, 'timer');
  activities.handleMediaState({
    playerId: 'spotify',
    identity: 'Spotify',
    playbackStatus: 'playing',
    title: 'Midnight Rain',
    artist: 'Nasu',
    album: 'Glass',
    positionMs: 20_000,
    durationMs: 200_000,
    canControl: true,
  });
  assert.equal(activities.getActiveActivity()?.kind, 'timer');

  // 4. Bluetooth connected (priority 80) starts expanded for 5.0s -> transitions to compact.
  activities.handleBluetoothEvent({
    address: 'AA:BB:CC:DD:EE:FF',
    name: 'AirPods Pro',
    connected: true,
    batteryPercent: 84,
    icon: 'audio-headphones-symbolic',
  });
  assert.equal(activities.getActiveActivity()?.kind, 'bluetooth');
  assert.equal(activities.getActiveActivity()?.presentation, 'expanded');
  assert.equal(activities.getActiveActivity()?.rightWing.label, '84%');

  assert.equal(timerDriver.fireByDelay(BLUETOOTH_EXPANDED_DURATION_MS), true);
  assert.equal(activities.getActiveActivity()?.kind, 'bluetooth');
  assert.equal(activities.getActiveActivity()?.presentation, 'compact');

  // 5. Low battery <= 20% (priority 100) is sticky and cannot be dismissed while discharging.
  activities.handleBatteryState({
    percentage: 18,
    state: 'discharging',
    lowSticky: true,
  });
  assert.equal(activities.getActiveActivity()?.kind, 'battery-low');
  assert.equal(activities.getActiveActivity()?.sticky, true);
  assert.equal(activities.getActiveActivity()?.leftWing.accent, 'warning');
  activities.dismiss('battery-low');
  assert.equal(activities.getActiveActivity()?.kind, 'battery-low');

  // 6. Plugging charger clears sticky low battery and shows battery-charge (priority 85).
  activities.handleBatteryState({
    percentage: 19,
    state: 'charging',
    lowSticky: false,
  });
  assert.equal(activities.getActiveActivity()?.kind, 'battery-charge');
  assert.equal(activities.getActiveActivity()?.leftWing.label, 'Charging');

  // Disabling liveActivitiesEnabled hides active activities cleanly and restores idle mode.
  bus.updateSettings({
    ...DEFAULT_SETTINGS_SNAPSHOT,
    liveActivitiesEnabled: false,
  });
  assert.equal(activities.getActiveActivity(), null);
  assert.equal(bus.getSnapshot().mode, 'idle');

  scope.dispose();
  assert.equal(scope.activeCount, 0);
  assert.equal(timerDriver.timeouts.size, 0);
});

test('LiveActivitiesController: triggers Battery Full banner only once across consecutive full events', () => {
  const timerDriver = new ManualTimerDriver();
  const scope = new LifecycleScope(timerDriver);
  const bus = new SimpleIslandStateBus(DEFAULT_SETTINGS_SNAPSHOT);
  let clockMs = 5_000;

  const activities = scope.track(
    createLiveActivitiesController(bus, {
      scope,
      now: () => {
        clockMs += 10;
        return clockMs;
      },
    }),
  );
  activities.sync();

  let fullBannerTriggers = 0;
  let lastFullUpdatedAt: number | null = null;
  activities.onChange((snapshot) => {
    const active = snapshot.active;
    if (active?.id === 'battery-full' && active.updatedAtMs !== lastFullUpdatedAt) {
      lastFullUpdatedAt = active.updatedAtMs;
      fullBannerTriggers += 1;
    }
  });

  // First full event shows Battery Full once and schedules the 4s transient timer.
  activities.handleBatteryState({
    percentage: 100,
    state: 'full',
    lowSticky: false,
  });
  assert.equal(activities.getActiveActivity()?.id, 'battery-full');
  assert.equal(activities.getActiveActivity()?.leftWing.label, 'Battery Full');
  assert.equal(fullBannerTriggers, 1);
  assert.equal(timerDriver.timeouts.size, 1);

  // Second consecutive full event (periodic UPower tick) must NOT re-trigger Battery Full.
  activities.handleBatteryState({
    percentage: 100,
    state: 'full',
    lowSticky: false,
  });
  assert.equal(fullBannerTriggers, 1);
  assert.equal(timerDriver.timeouts.size, 1);

  // After the 4s transient banner expires, another full tick must still stay silent.
  assert.equal(timerDriver.fireByDelay(BATTERY_CHARGE_TRANSIENT_MS), true);
  assert.equal(activities.getActiveActivity(), null);
  activities.handleBatteryState({
    percentage: 100,
    state: 'full',
    lowSticky: false,
  });
  assert.equal(activities.getActiveActivity(), null);
  assert.equal(fullBannerTriggers, 1);
  assert.equal(timerDriver.timeouts.size, 0);

  // Unplugging then reaching full again triggers Battery Full once on the real state transition.
  activities.handleBatteryState({
    percentage: 98,
    state: 'discharging',
    lowSticky: false,
  });
  activities.handleBatteryState({
    percentage: 100,
    state: 'full',
    lowSticky: false,
  });
  assert.equal(activities.getActiveActivity()?.id, 'battery-full');
  assert.equal(fullBannerTriggers, 2);

  scope.dispose();
  assert.equal(scope.activeCount, 0);
  assert.equal(timerDriver.timeouts.size, 0);
});

test('LiveActivitiesController: exposes secondary slot for compact bubble, expanded media Quick Peek, danger/amber tones, and Bluetooth L/R/Case pods', () => {
  const timerDriver = new ManualTimerDriver();
  const scope = new LifecycleScope(timerDriver);
  const bus = new SimpleIslandStateBus(DEFAULT_SETTINGS_SNAPSHOT);
  let clockMs = 10_000;

  const activities = scope.track(
    createLiveActivitiesController(bus, {
      scope,
      now: () => {
        clockMs += 10;
        return clockMs;
      },
    }),
  );
  activities.sync();

  // Start Downloads (priority 50) + Timer (priority 60) -> active=timer (amber), secondary=downloads.
  activities.handleDownloadsUpdate([
    {
      id: 'dl-archive',
      fileName: 'nasu-release.tar.gz',
      path: '/home/nhatnam/Downloads/nasu-release.tar.gz',
      bytesReceived: 750,
      bytesTotal: 1000,
      status: 'active',
      updatedAtMs: 10_000,
    },
  ]);
  activities.setTimerActivity({
    id: 'focus-25',
    label: 'Focus',
    remainingSec: 305,
    totalSec: 1500,
    running: true,
  });

  const timerAndDownload = activities.getSnapshot();
  assert.equal(timerAndDownload.active?.kind, 'timer');
  assert.equal(timerAndDownload.active?.rightWing.tone, 'amber');
  assert.equal(timerAndDownload.active?.rightWing.label, '05:05');
  assert.equal(timerAndDownload.secondary?.kind, 'downloads');
  assert.equal(timerAndDownload.secondary?.rightWing.label, '75%');

  // Media track change triggers expanded 2.5s Quick Peek (priority 70); Timer shifts to secondary compact bubble.
  activities.handleMediaState({
    playerId: 'chromium',
    identity: 'Chromium',
    playbackStatus: 'playing',
    title: 'Glass Horizon',
    artist: 'Nasu Ensemble',
    album: 'Monochrome',
    artUrl: 'file:///tmp/cover.png',
    positionMs: 12_000,
    durationMs: 180_000,
    canControl: true,
  });
  const mediaAndTimer = activities.getSnapshot();
  assert.equal(mediaAndTimer.active?.kind, 'media-peek');
  assert.equal(mediaAndTimer.active?.presentation, 'expanded');
  assert.equal(mediaAndTimer.secondary?.kind, 'timer');

  // Bluetooth connection with L/R/Case pods (priority 80) stays expanded for 5s and exposes all 3 pods.
  activities.handleBluetoothEvent({
    address: '11:22:33:44:55:66',
    name: 'AirPods Pro 2',
    connected: true,
    batteryPercent: 86,
    leftBatteryPercent: 90,
    rightBatteryPercent: 85,
    caseBatteryPercent: 72,
    icon: 'audio-headphones-symbolic',
  });
  const btSnap = activities.getSnapshot();
  assert.equal(btSnap.active?.kind, 'bluetooth');
  assert.equal(btSnap.active?.presentation, 'expanded');
  assert.deepEqual(btSnap.active?.rightWing.batteryPods, [
    { key: 'L', percent: 90 },
    { key: 'R', percent: 85 },
    { key: 'C', percent: 72 },
  ]);
  assert.equal(btSnap.secondary?.kind, 'media-peek');

  // Low battery <= 20% (priority 100) sets danger tone (#ef4444) while keeping warning accent compatibility.
  activities.handleBatteryState({
    percentage: 14,
    state: 'discharging',
    lowSticky: false,
  });
  const lowBatSnap = activities.getSnapshot();
  assert.equal(lowBatSnap.active?.kind, 'battery-low');
  assert.equal(lowBatSnap.active?.leftWing.accent, 'warning');
  assert.equal(lowBatSnap.active?.leftWing.tone, 'danger');
  assert.equal(lowBatSnap.active?.rightWing.tone, 'danger');
  assert.equal(lowBatSnap.active?.rightWing.label, '14%');
  assert.equal(lowBatSnap.secondary?.kind, 'bluetooth');

  scope.dispose();
  assert.equal(scope.activeCount, 0);
  assert.equal(timerDriver.timeouts.size, 0);
});
