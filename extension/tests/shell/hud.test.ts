import assert from 'node:assert/strict';
import test from 'node:test';

import { DEFAULT_SETTINGS_SNAPSHOT, SimpleIslandStateBus } from '../../src/contracts.js';
import { LifecycleScope, type TimerDriver } from '../../src/core/lifecycle.js';
import {
  BRIGHTNESS_COARSE_STEP,
  BRIGHTNESS_FINE_STEP,
  computeBrightnessHudState,
  computeVolumeHudState,
  createHudController,
  HUD_DEFAULT_HIDE_DELAY_MS,
  stepBrightness,
  VOLUME_PILL_COUNT,
  type GIconLike,
  type OsdWindowManagerLike,
} from '../../src/hud/index.js';

class HudTimerDriver implements TimerDriver {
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
    // Unused.
  }

  public fireAll(): void {
    for (const [id, entry] of [...this.timeouts.entries()]) {
      this.timeouts.delete(id);
      entry.cb();
    }
  }
}

test('System HUD Volume: renders 16 monochrome pills and boost overflow warning above 100%', () => {
  const half = computeVolumeHudState(0.5, false, 'Built-in Audio');
  assert.equal(half.pills.length, VOLUME_PILL_COUNT);
  assert.equal(half.activePillCount, 8);
  assert.equal(half.isBoosted, false);
  assert.equal(half.warning, 'none');
  assert.equal(half.pills.filter((p) => p.active).length, 8);
  assert.equal(half.pills.some((p) => p.overflow), false);

  const muted = computeVolumeHudState(0.75, true);
  assert.equal(muted.activePillCount, 0);
  assert.equal(muted.displayPercent, 0);
  assert.equal(muted.isBoosted, false);

  const boosted = computeVolumeHudState(1.25, false);
  assert.equal(boosted.activePillCount, 16);
  assert.equal(boosted.displayPercent, 125);
  assert.equal(boosted.isBoosted, true);
  assert.equal(boosted.overflowPercent, 25);
  assert.equal(boosted.warning, 'boost-overflow');
  assert.equal(boosted.pills.filter((p) => p.overflow).length, 4);
});

test('System HUD Brightness: supports exact 1/16 coarse and 1/64 fine adjustments with clamping', () => {
  assert.equal(BRIGHTNESS_COARSE_STEP, 1 / 16);
  assert.equal(BRIGHTNESS_FINE_STEP, 1 / 64);

  const upCoarse = stepBrightness(0.5, 1, 'coarse');
  assert.equal(upCoarse, 36 / 64);

  const upFine = stepBrightness(upCoarse, 1, 'fine');
  assert.equal(upFine, 37 / 64);

  const downFine = stepBrightness(upFine, -1, 'fine');
  assert.equal(downFine, 36 / 64);

  assert.equal(stepBrightness(0, -1, 'fine'), 0);
  assert.equal(stepBrightness(1, 1, 'coarse'), 1);

  const state = computeBrightnessHudState(37 / 64, 'fine', 'eDP-1');
  assert.equal(state.fineUnits64, 37);
  assert.equal(state.precision, 'fine');
  assert.equal(state.monitorConnector, 'eDP-1');
});

test('HudController OSD adapter: intercepts volume/brightness, passes other OSDs through, and restores Main.osdWindowManager 100%', () => {
  const timerDriver = new HudTimerDriver();
  const scope = new LifecycleScope(timerDriver);
  const bus = new SimpleIslandStateBus(DEFAULT_SETTINGS_SNAPSHOT);

  const passthroughCalls: string[] = [];
  let hideAllCount = 0;

  class PrototypeOsdManager implements OsdWindowManagerLike {
    public show(
      _monitorIndex: number,
      icon: GIconLike | string | null,
      label?: string | null,
      _level?: number | null,
      _maxLevel?: number | null,
    ): void {
      passthroughCalls.push(`${typeof icon === 'string' ? icon : icon?.to_string?.() ?? ''}:${label ?? ''}`);
    }
    public showAll(
      icon: GIconLike | string | null,
      label?: string | null,
      _level?: number | null,
      _maxLevel?: number | null,
    ): void {
      passthroughCalls.push(`all:${typeof icon === 'string' ? icon : ''}:${label ?? ''}`);
    }
    public hideAll(): void {
      hideAllCount += 1;
    }
  }

  const osdManager = new PrototypeOsdManager();
  const originalShow = osdManager.show;
  const originalShowAll = osdManager.showAll;

  const hud = scope.track(
    createHudController(bus, {
      scope,
      osdManager,
      hideDelayMs: HUD_DEFAULT_HIDE_DELAY_MS,
    }),
  );
  hud.sync();

  assert.equal(hud.isOsdIntercepted(), true);
  assert.notEqual(osdManager.show, originalShow);

  // Volume OSD intercepted -> routed to System HUD, GNOME OSD hidden.
  osdManager.show(0, { get_names: () => ['audio-volume-high-symbolic'] }, 'Speakers', 1.25, 1.5);
  assert.equal(hideAllCount, 1);
  assert.equal(passthroughCalls.length, 0);
  const volumeHud = hud.getActiveHud();
  assert.equal(volumeHud?.kind, 'volume');
  if (volumeHud?.kind === 'volume') {
    assert.equal(volumeHud.isBoosted, true);
  }
  assert.equal(timerDriver.timeouts.size, 1);

  // Brightness OSD intercepted.
  osdManager.showAll('display-brightness-symbolic', 'eDP-1', 0.75, 1.0);
  assert.equal(hideAllCount, 2);
  const brightnessHud = hud.getActiveHud();
  assert.equal(brightnessHud?.kind, 'brightness');
  if (brightnessHud?.kind === 'brightness') {
    assert.equal(brightnessHud.coarseUnits16, 12);
  }
  assert.equal(timerDriver.timeouts.size, 1);

  // Unrelated OSD passes cleanly through to original GNOME OSD.
  osdManager.show(0, 'input-keyboard-symbolic', 'vi', null, null);
  assert.deepEqual(passthroughCalls, ['input-keyboard-symbolic:vi']);

  // Auto-hide timer hides HUD cleanly.
  timerDriver.fireAll();
  assert.equal(hud.getActiveHud(), null);

  // Adjust brightness via controller API (1/64 fine step).
  const fine = hud.adjustBrightness(1, 'fine', 'DP-2');
  assert.equal(fine.fineUnits64, 49);

  // Idempotent dispose restores prototype methods identically (no own-property shadow left behind).
  hud.dispose();
  hud.dispose();
  assert.equal(hud.isOsdIntercepted(), false);
  assert.equal(Object.prototype.hasOwnProperty.call(osdManager, 'show'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(osdManager, 'showAll'), false);
  assert.equal(osdManager.show, originalShow);
  assert.equal(osdManager.showAll, originalShowAll);

  // Subsequent OSD calls go straight to original GNOME OSD.
  osdManager.show(0, 'audio-volume-medium-symbolic', 'Speakers', 0.5, 1.0);
  assert.equal(passthroughCalls.length, 2);

  scope.dispose();
  assert.equal(scope.activeCount, 0);
  assert.equal(timerDriver.timeouts.size, 0);
});
