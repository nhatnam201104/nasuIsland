import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_SETTINGS_SNAPSHOT,
  SimpleIslandStateBus,
  WidgetRegistry,
} from '../../src/contracts.js';
import { LifecycleScope, type TimerDriver } from '../../src/core/lifecycle.js';
import { createIpcClientHandle } from '../../src/ipc/index.js';
import {
  classifyPointerZone,
  computeMonitorShellLayout,
  createGjsShellSurfaceAdapter,
  createHeadlessShellSurfaceAdapter,
  createShellCoordinator,
  DEFAULT_DUAL_MONITORS,
  resolveEnabledMonitors,
  SEAMLESS_TOP_BAR_HEIGHT_PX,
  SEAMLESS_TOP_BAR_SIDE_MARGIN_PX,
  type GjsActorLike,
  type GjsShellRuntimeModules,
} from '../../src/shell/index.js';
import { registerDefaultWidgets } from '../../src/widgets/index.js';

class ControlledTimerDriver implements TimerDriver {
  private nextId = 1;
  public readonly timeouts = new Map<number, { readonly delayMs: number; readonly cb: () => void }>();
  public readonly intervals = new Map<number, { readonly intervalMs: number; readonly cb: () => void }>();
  public readonly cancelled: number[] = [];

  public scheduleTimeout(delayMs: number, callback: () => void): number {
    const id = this.nextId++;
    this.timeouts.set(id, { delayMs, cb: callback });
    return id;
  }

  public cancelTimeout(handleId: number): void {
    this.timeouts.delete(handleId);
    this.cancelled.push(handleId);
  }

  public scheduleInterval(intervalMs: number, callback: () => void): number {
    const id = this.nextId++;
    this.intervals.set(id, { intervalMs, cb: callback });
    return id;
  }

  public cancelInterval(handleId: number): void {
    this.intervals.delete(handleId);
    this.cancelled.push(handleId);
  }

  public fireNextTimeout(): number | null {
    const first = this.timeouts.entries().next();
    if (first.done) {
      return null;
    }
    const [id, entry] = first.value;
    this.timeouts.delete(id);
    entry.cb();
    return id;
  }
}

test('Shell multi-monitor: resolves eDP-1 and DP-2 and computes seamless 32px continuous top bar', () => {
  const all = resolveEnabledMonitors(DEFAULT_DUAL_MONITORS, []);
  assert.deepEqual(
    all.map((m) => m.connector),
    ['eDP-1', 'DP-2'],
  );

  const dpOnly = resolveEnabledMonitors(DEFAULT_DUAL_MONITORS, ['DP-2']);
  assert.deepEqual(
    dpOnly.map((m) => m.connector),
    ['DP-2'],
  );

  const primary = DEFAULT_DUAL_MONITORS[0]!;
  const layout = computeMonitorShellLayout(primary, DEFAULT_SETTINGS_SNAPSHOT, 'idle', false);
  assert.equal(layout.continuousSingleBar, true);
  assert.equal(layout.barVisible, true);
  assert.equal(layout.barBounds.height, SEAMLESS_TOP_BAR_HEIGHT_PX);
  assert.equal(layout.barBounds.x, SEAMLESS_TOP_BAR_SIDE_MARGIN_PX);
  assert.equal(layout.barBounds.width, primary.width - SEAMLESS_TOP_BAR_SIDE_MARGIN_PX * 2);
  assert.equal(layout.centerSlot.centerX, 960);
  assert.equal(layout.centerSlot.hoverMinX, 960 - 130);
  assert.equal(layout.centerSlot.hoverMaxX, 960 + 130);
  assert.equal(layout.centerSlot.embeddedInBar, true);
  assert.deepEqual(layout.leftSlot.elements, ['workspace', 'active-app']);
  assert.deepEqual(layout.rightSlot.elements, [
    'clock',
    'input-source',
    'wifi',
    'bluetooth',
    'volume',
    'battery',
  ]);
  assert.ok(layout.styleClasses.includes('nasu-top-bar--seamless-full-width'));
  assert.ok(layout.styleClasses.includes('nasu-top-bar--liquid-glass'));

  const classicAutoHide = computeMonitorShellLayout(
    primary,
    { ...DEFAULT_SETTINGS_SNAPSHOT, material: 'classic', topBarMode: 'auto-hide' },
    'idle',
    false,
  );
  assert.equal(classicAutoHide.barVisible, false);
  assert.ok(classicAutoHide.styleClasses.includes('nasu-top-bar--classic'));
  assert.ok(classicAutoHide.styleClasses.includes('nasu-top-bar--hidden'));
});

test('Hover zone v3: side hover reveals seamless bar without Nook, center dwell 120ms opens Nook, early exit cancels timer', () => {
  const timerDriver = new ControlledTimerDriver();
  const scope = new LifecycleScope(timerDriver);
  const bus = new SimpleIslandStateBus({
    ...DEFAULT_SETTINGS_SNAPSHOT,
    topBarMode: 'auto-hide',
    hoverCenterHalfWidthPx: 130,
    hoverDelayMs: 120,
  });
  const ipc = scope.track(createIpcClientHandle());
  const registry = scope.track(new WidgetRegistry());
  registerDefaultWidgets(registry);
  const surfaceAdapter = createHeadlessShellSurfaceAdapter(DEFAULT_DUAL_MONITORS);

  const coordinator = scope.track(
    createShellCoordinator({
      scope,
      bus,
      ipc,
      registry,
      translate: (k) => k,
      surfaceAdapter,
      osdManager: null,
      autoConnectIpc: false,
    }),
  );
  coordinator.start();

  // Classification checks on eDP-1 (center 960) and DP-2 (center 1920 + 960 = 2880).
  const settings = bus.getSnapshot().settings;
  assert.equal(classifyPointerZone(200, 10, DEFAULT_DUAL_MONITORS, settings).zone, 'side');
  assert.equal(classifyPointerZone(830, 10, DEFAULT_DUAL_MONITORS, settings).zone, 'center');
  assert.equal(classifyPointerZone(1090, 10, DEFAULT_DUAL_MONITORS, settings).zone, 'center');
  assert.equal(classifyPointerZone(1091, 10, DEFAULT_DUAL_MONITORS, settings).zone, 'side');
  assert.equal(classifyPointerZone(960, 40, DEFAULT_DUAL_MONITORS, settings).zone, 'outside');
  const dp2Center = classifyPointerZone(2880, 12, DEFAULT_DUAL_MONITORS, settings);
  assert.equal(dp2Center.zone, 'center');
  assert.equal(dp2Center.monitor?.connector, 'DP-2');

  // 1. Hover side -> reveals seamless bar, no dwell timer, Nook stays closed.
  const sideSnap = coordinator.handlePointerMove(120, 12);
  assert.equal(sideSnap.zone, 'side');
  assert.equal(sideSnap.activeMonitor, 'eDP-1');
  assert.equal(sideSnap.seamlessBarRevealed, true);
  assert.equal(sideSnap.centerDwellPending, false);
  assert.equal(timerDriver.timeouts.size, 0);
  assert.equal(coordinator.nook.getMode(), 'closed');
  const edpLayout = coordinator.getMonitorLayouts().find((l) => l.monitor.connector === 'eDP-1');
  assert.equal(edpLayout?.barVisible, true);

  // 2. Enter center zone -> starts 120ms dwell timer, leave to side before 120ms -> cancels timer cleanly.
  const centerPending = coordinator.handlePointerMove(960, 10);
  assert.equal(centerPending.zone, 'center');
  assert.equal(centerPending.centerDwellPending, true);
  assert.equal(timerDriver.timeouts.size, 1);
  const scheduled = [...timerDriver.timeouts.values()][0];
  assert.equal(scheduled?.delayMs, 120);
  assert.equal(coordinator.nook.getMode(), 'closed');

  const abortedToSide = coordinator.handlePointerMove(1300, 10);
  assert.equal(abortedToSide.zone, 'side');
  assert.equal(abortedToSide.centerDwellPending, false);
  assert.equal(timerDriver.timeouts.size, 0);
  assert.equal(coordinator.nook.getMode(), 'closed');

  // 3. Re-enter center on DP-2 and allow 120ms dwell to fire -> opens Nook.
  coordinator.handlePointerMove(2880, 8);
  assert.equal(timerDriver.timeouts.size, 1);
  timerDriver.fireNextTimeout();
  assert.equal(coordinator.nook.getMode(), 'nook');
  assert.equal(bus.getSnapshot().mode, 'nook');
  assert.equal(coordinator.hover.getSnapshot().nookExpandedByHover, true);

  // 4. Escape closes Nook cleanly.
  assert.equal(coordinator.handleKeyPress('Escape'), true);
  assert.equal(coordinator.nook.getMode(), 'closed');
  assert.equal(bus.getSnapshot().mode, 'idle');

  scope.dispose();
  assert.equal(scope.activeCount, 0);
  assert.equal(timerDriver.timeouts.size, 0);
});

test('GjsShellSurfaceAdapter: creates, updates, removes chrome actors cleanly on monitor change and dispose', () => {
  const chromeActors = new Set<GjsActorLike>();
  const destroyedActors: GjsActorLike[] = [];

  class FakeBoxLayout implements GjsActorLike {
    public style_class: string;
    public visible = true;
    public x = 0;
    public y = 0;
    public width = 0;
    public height = 0;
    public constructor(params?: Record<string, unknown>) {
      this.style_class = typeof params?.['style_class'] === 'string' ? params['style_class'] : '';
    }
    public set_position(x: number, y: number): void {
      this.x = x;
      this.y = y;
    }
    public set_size(width: number, height: number): void {
      this.width = width;
      this.height = height;
    }
    public destroy(): void {
      destroyedActors.push(this);
    }
  }

  const modules: GjsShellRuntimeModules = {
    St: { BoxLayout: FakeBoxLayout },
    Main: {
      layoutManager: {
        primaryIndex: 0,
        monitors: [
          { index: 0, x: 0, y: 0, width: 1920, height: 1080, geometry_scale: 1 },
          { index: 1, x: 1920, y: 0, width: 1920, height: 1080, geometry_scale: 1 },
        ],
        addChrome(actor: GjsActorLike): void {
          chromeActors.add(actor);
        },
        removeChrome(actor: GjsActorLike): void {
          chromeActors.delete(actor);
        },
      },
    },
  };

  const adapter = createGjsShellSurfaceAdapter(modules);
  const detected = adapter.getMonitors();
  assert.deepEqual(
    detected.map((m) => m.connector),
    ['eDP-1', 'DP-2'],
  );

  const layouts = detected.map((m) =>
    computeMonitorShellLayout(m, DEFAULT_SETTINGS_SNAPSHOT, 'idle', false),
  );
  adapter.render({
    mode: 'idle',
    monitors: layouts,
    hover: {
      zone: 'outside',
      activeMonitor: null,
      seamlessBarRevealed: false,
      centerDwellPending: false,
      nookExpandedByHover: false,
    },
    nook: {
      router: { mode: 'closed', isOpen: false, lastOpenMode: 'nook' },
      grid: { editMode: false, columns: 2, items: [], enabledIds: [], draggingId: null },
    },
    activities: { enabled: true, active: null, queue: [] },
    hud: { ready: true, visible: false, style: 'classic', active: null, osdIntercepted: false },
    ipcConnected: false,
  });

  assert.equal(chromeActors.size, 2);
  assert.deepEqual(adapter.getMountedConnectors(), ['eDP-1', 'DP-2']);

  // Unplug DP-2 -> actor removed and destroyed.
  adapter.render({
    mode: 'idle',
    monitors: [layouts[0]!],
    hover: {
      zone: 'outside',
      activeMonitor: null,
      seamlessBarRevealed: false,
      centerDwellPending: false,
      nookExpandedByHover: false,
    },
    nook: {
      router: { mode: 'closed', isOpen: false, lastOpenMode: 'nook' },
      grid: { editMode: false, columns: 2, items: [], enabledIds: [], draggingId: null },
    },
    activities: { enabled: true, active: null, queue: [] },
    hud: { ready: true, visible: false, style: 'classic', active: null, osdIntercepted: false },
    ipcConnected: false,
  });
  assert.equal(chromeActors.size, 1);
  assert.equal(destroyedActors.length, 1);

  // Idempotent dispose destroys remaining actors.
  adapter.dispose();
  adapter.dispose();
  assert.equal(chromeActors.size, 0);
  assert.equal(destroyedActors.length, 2);
  assert.deepEqual(adapter.getMountedConnectors(), []);
});

test('Slide-below mode: shifts primary barY, nookY & hoverZone below Main.panel while keeping secondary monitor and other modes at monitor.y', () => {
  const primary = DEFAULT_DUAL_MONITORS[0]!;
  const secondary = DEFAULT_DUAL_MONITORS[1]!;

  const slideBelowSettings = {
    ...DEFAULT_SETTINGS_SNAPSHOT,
    topBarMode: 'slide-below' as const,
  };
  const seamlessSettings = {
    ...DEFAULT_SETTINGS_SNAPSHOT,
    topBarMode: 'seamless-full-width' as const,
  };
  const autoHideSettings = {
    ...DEFAULT_SETTINGS_SNAPSHOT,
    topBarMode: 'auto-hide' as const,
  };

  // Primary monitor shifts down by panelHeight (32px); secondary monitor has no stock panel so stays at monitor.y.
  const primarySlide = computeMonitorShellLayout(primary, slideBelowSettings, 'idle', false, 32);
  const secondarySlide = computeMonitorShellLayout(secondary, slideBelowSettings, 'idle', false, 32);
  assert.equal(primarySlide.barBounds.y, primary.y + 32);
  assert.equal(primarySlide.leftSlot.bounds.y, primary.y + 32);
  assert.equal(primarySlide.centerSlot.bounds.y, primary.y + 32);
  assert.equal(primarySlide.rightSlot.bounds.y, primary.y + 32);
  assert.equal(secondarySlide.barBounds.y, secondary.y);

  // Hover zone on primary follows barY (32..64), NOT GNOME Main.panel (0..31); secondary stays at 0..32.
  assert.equal(
    classifyPointerZone(960, 12, DEFAULT_DUAL_MONITORS, slideBelowSettings, SEAMLESS_TOP_BAR_HEIGHT_PX, 32).zone,
    'outside',
  );
  assert.equal(
    classifyPointerZone(960, 44, DEFAULT_DUAL_MONITORS, slideBelowSettings, SEAMLESS_TOP_BAR_HEIGHT_PX, 32).zone,
    'center',
  );
  assert.equal(
    classifyPointerZone(1920 + 960, 12, DEFAULT_DUAL_MONITORS, slideBelowSettings, SEAMLESS_TOP_BAR_HEIGHT_PX, 32).zone,
    'center',
  );

  // Seamless-full-width and auto-hide always remain at monitor.y even when panelHeight=32 is reported.
  assert.equal(
    computeMonitorShellLayout(primary, seamlessSettings, 'idle', false, 32).barBounds.y,
    primary.y,
  );
  assert.equal(
    computeMonitorShellLayout(primary, autoHideSettings, 'idle', true, 32).barBounds.y,
    primary.y,
  );

  // Verify GJS surface adapter renders Nook panel below shifted bar (nookY >= barY + barHeight) and uses St-18 orientation (no deprecated vertical: true).
  const createdBoxParams: Record<string, unknown>[] = [];
  const chromeActors = new Set<GjsActorLike>();

  class RichFakeActor implements GjsActorLike {
    public style_class = '';
    public visible = true;
    public text?: string;
    public reactive?: boolean;
    public can_focus?: boolean;
    public x = 0;
    public y = 0;
    public width = 0;
    public height = 0;
    public readonly children: GjsActorLike[] = [];

    public constructor(params?: Record<string, unknown>) {
      if (params) {
        createdBoxParams.push(params);
        if (typeof params['style_class'] === 'string') {
          this.style_class = params['style_class'];
        }
      }
    }
    public set_position(x: number, y: number): void {
      this.x = x;
      this.y = y;
    }
    public set_size(width: number, height: number): void {
      this.width = width;
      this.height = height;
    }
    public add_child(child: GjsActorLike): void {
      this.children.push(child);
    }
    public remove_all_children(): void {
      this.children.length = 0;
    }
    public destroy(): void {
      // No-op.
    }
  }

  const reportedNookBoundsHistory: { readonly y: number }[] = [];
  const gjsModules: GjsShellRuntimeModules = {
    St: { BoxLayout: RichFakeActor, Label: RichFakeActor, Button: RichFakeActor },
    Clutter: { Orientation: { HORIZONTAL: 0, VERTICAL: 1 } },
    Main: {
      layoutManager: {
        primaryIndex: 0,
        panelBox: { height: 32 },
        monitors: [
          { index: 0, connector: 'eDP-1', x: 0, y: 0, width: 1920, height: 1080, geometry_scale: 1 },
          { index: 1, connector: 'DP-2', x: 1920, y: 0, width: 1920, height: 1080, geometry_scale: 1 },
        ],
        addChrome(actor: GjsActorLike): void {
          chromeActors.add(actor);
        },
        removeChrome(actor: GjsActorLike): void {
          chromeActors.delete(actor);
        },
      },
    },
  };

  const adapter = createGjsShellSurfaceAdapter(gjsModules, {
    onNookBoundsChange: (bounds) => {
      if (bounds) {
        reportedNookBoundsHistory.push(bounds);
      }
    },
  });
  assert.equal(adapter.getTopPanelHeight?.(), 32);

  adapter.render({
    mode: 'nook',
    monitors: [primarySlide, secondarySlide],
    hover: {
      zone: 'center',
      activeMonitor: 'eDP-1',
      seamlessBarRevealed: true,
      centerDwellPending: false,
      nookExpandedByHover: true,
    },
    nook: {
      router: { mode: 'nook', isOpen: true, lastOpenMode: 'nook' },
      grid: {
        editMode: false,
        columns: 2,
        items: [
          {
            id: 'media',
            titleKey: 'Media',
            order: 0,
            row: 0,
            col: 0,
            visible: true,
            registered: true,
            mounted: true,
          },
        ],
        enabledIds: ['media'],
        draggingId: null,
      },
    },
    activities: { enabled: true, active: null, queue: [] },
    hud: { ready: true, visible: false, style: 'classic', active: null, osdIntercepted: false },
    ipcConnected: true,
  });

  const reportedNookBounds = reportedNookBoundsHistory.at(-1);
  assert.ok(reportedNookBounds);
  assert.equal(
    reportedNookBounds.y,
    primarySlide.barBounds.y + primarySlide.barBounds.height,
    `Expected flush nookY (${reportedNookBounds.y}) === barY + barHeight (${primarySlide.barBounds.y + primarySlide.barBounds.height})`,
  );

  // St-18 hardening: zero deprecated `vertical` property passed, vertical BoxLayouts use orientation: 1.
  assert.equal(
    createdBoxParams.some((p) => Object.prototype.hasOwnProperty.call(p, 'vertical')),
    false,
  );
  const verticalBoxes = createdBoxParams.filter((p) => p['orientation'] === 1);
  assert.ok(verticalBoxes.length >= 3);

  adapter.dispose();
});
