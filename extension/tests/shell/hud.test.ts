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
  createOsdInterceptorAdapter,
  HUD_DEFAULT_HIDE_DELAY_MS,
  snapBrightnessToFineGrid,
  stepBrightness,
  VOLUME_PILL_COUNT,
  type GIconLike,
  type InterceptedOsdEvent,
  type OsdMonitorLevelsMap,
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

test('OSD adapter GNOME Shell 50.1: intercepts 3-arg show(icon, label, levels) and showOne() without double-triggering, and restores all methods', () => {
  const timerDriver = new HudTimerDriver();
  const scope = new LifecycleScope(timerDriver);
  const bus = new SimpleIslandStateBus(DEFAULT_SETTINGS_SNAPSHOT);

  const originalShowCalls: unknown[][] = [];
  const originalShowOneCalls: unknown[][] = [];
  let hideAllCount = 0;

  class Gnome50OsdManager implements OsdWindowManagerLike {
    public show(
      icon: number | GIconLike | string | null,
      label?: GIconLike | string | null,
      levels?: string | OsdMonitorLevelsMap | null,
    ): void {
      originalShowCalls.push([icon, label, levels]);
    }

    public showOne(
      monitorIndex: number,
      icon: GIconLike | string | null,
      label?: string | null,
      level?: number | null,
      maxLevel?: number | null,
    ): void {
      originalShowOneCalls.push([monitorIndex, icon, label, level, maxLevel]);
      // Real GNOME Shell 50.1 osdWindow.js delegates showOne -> this.show(icon, label, { [monitorIndex]: ... }).
      this.show(icon, label ?? null, { [monitorIndex]: { level: level ?? null, maxLevel: maxLevel ?? null } });
    }

    public showAll(
      _icon: GIconLike | string | null,
      _label?: string | null,
      _level?: number | null,
      _maxLevel?: number | null,
    ): void {
      // Unused in this test.
    }

    public hideAll(): void {
      hideAllCount += 1;
    }
  }

  const osdManager = new Gnome50OsdManager();
  const originalShow = osdManager.show;
  const originalShowOne = osdManager.showOne;
  const originalShowAll = osdManager.showAll;

  // 1. Direct adapter test: verify exact event payload & single-call guarantee on showOne delegation.
  const interceptedEvents: InterceptedOsdEvent[] = [];
  const adapter = createOsdInterceptorAdapter(osdManager);
  assert.equal(
    adapter.install((event) => {
      interceptedEvents.push(event);
      return true;
    }),
    true,
  );

  // GNOME Shell 50.1 brightnessManager.js style: show(gicon, null, { 0: { level: 0.65, maxLevel: 1 } }).
  const brightnessIcon: GIconLike = { to_string: () => 'display-brightness-symbolic' };
  osdManager.show(brightnessIcon, null, { 0: { level: 0.65, maxLevel: 1 } });
  assert.equal(originalShowCalls.length, 0);
  assert.equal(hideAllCount, 1);
  assert.equal(interceptedEvents.length, 1);
  assert.equal(interceptedEvents[0]?.kind, 'brightness');
  assert.equal(interceptedEvents[0]?.monitorIndex, 0);
  assert.equal(interceptedEvents[0]?.level, 0.65);
  assert.equal(interceptedEvents[0]?.maxLevel, 1);

  // Empty levels map or null passes straight through to originalShow.
  osdManager.show(brightnessIcon, null, {});
  osdManager.show(brightnessIcon, null, null);
  assert.equal(originalShowCalls.length, 2);
  assert.equal(interceptedEvents.length, 1);

  // GNOME Shell 50.1 showOne(1, gicon, null, 0.4, 1) -> intercepted exactly ONCE (no double call via this.show).
  osdManager.showOne(1, brightnessIcon, null, 0.4, 1);
  assert.equal(originalShowOneCalls.length, 0);
  assert.equal(originalShowCalls.length, 2);
  assert.equal(hideAllCount, 2);
  assert.equal(interceptedEvents.length, 2);
  assert.equal(interceptedEvents[1]?.kind, 'brightness');
  assert.equal(interceptedEvents[1]?.monitorIndex, 1);
  assert.equal(interceptedEvents[1]?.level, 0.4);

  // Unrelated OSD via showOne passes through originalShowOne -> originalShow cleanly without triggering onIntercept.
  const kbdIcon: GIconLike = { to_string: () => 'input-keyboard-symbolic' };
  osdManager.showOne(1, kbdIcon, 'vi', null, null);
  assert.equal(originalShowOneCalls.length, 1);
  assert.equal(originalShowCalls.length, 3);
  assert.equal(interceptedEvents.length, 2);

  // restore() returns exact original prototype methods with zero wrapper own-properties left behind.
  adapter.restore();
  assert.equal(adapter.isInstalled(), false);
  assert.equal(Object.prototype.hasOwnProperty.call(osdManager, 'show'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(osdManager, 'showOne'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(osdManager, 'showAll'), false);
  assert.equal(osdManager.show, originalShow);
  assert.equal(osdManager.showOne, originalShowOne);
  assert.equal(osdManager.showAll, originalShowAll);

  // 2. End-to-end HudController check with GNOME Shell 50.1 brightnessManager.js call.
  const hud = scope.track(
    createHudController(bus, {
      scope,
      osdManager,
      hideDelayMs: HUD_DEFAULT_HIDE_DELAY_MS,
    }),
  );
  hud.sync();
  const callsBeforeHud = originalShowCalls.length;
  osdManager.show(brightnessIcon, null, { 0: { level: 0.65, maxLevel: 1 } });
  assert.equal(originalShowCalls.length, callsBeforeHud);
  const active = hud.getActiveHud();
  assert.equal(active?.kind, 'brightness');
  if (active?.kind === 'brightness') {
    assert.equal(active.level, snapBrightnessToFineGrid(0.65));
  }

  hud.dispose();
  assert.equal(osdManager.show, originalShow);
  assert.equal(osdManager.showOne, originalShowOne);
  assert.equal(osdManager.showAll, originalShowAll);
  scope.dispose();
});
