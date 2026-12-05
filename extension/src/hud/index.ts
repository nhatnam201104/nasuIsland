import type { HudStyle, IslandStateBus } from '../contracts.js';
import type { Disposable, LifecycleScope } from '../core/lifecycle.js';
import {
  computeBrightnessHudState,
  computeVolumeHudState,
  HUD_DEFAULT_HIDE_DELAY_MS,
  stepBrightness,
  type BrightnessHudState,
  type BrightnessPrecision,
  type SystemHudState,
  type VolumeHudState,
} from './model.js';
import {
  createOsdInterceptorAdapter,
  resolveGjsOsdWindowManager,
  type InterceptedOsdEvent,
  type OsdInterceptorAdapter,
  type OsdWindowManagerLike,
} from './osd-adapter.js';

export {
  BRIGHTNESS_COARSE_STEP,
  BRIGHTNESS_FINE_STEP,
  clampBrightness,
  computeBrightnessHudState,
  computeVolumeHudState,
  HUD_DEFAULT_HIDE_DELAY_MS,
  snapBrightnessToFineGrid,
  stepBrightness,
  VOLUME_NORMAL_MAX,
  VOLUME_PILL_COUNT,
  type BrightnessHudState,
  type BrightnessPrecision,
  type SystemHudState,
  type VolumeHudState,
  type VolumePillState,
  type VolumeWarningLevel,
} from './model.js';
export {
  createOsdInterceptorAdapter,
  detectOsdKind,
  extractOsdIconName,
  resolveGjsOsdWindowManager,
  type GIconLike,
  type InterceptedOsdEvent,
  type OsdInterceptorAdapter,
  type OsdKind,
  type OsdMonitorLevelEntry,
  type OsdMonitorLevelsMap,
  type OsdWindowManagerLike,
} from './osd-adapter.js';

export interface HudControllerOptions {
  readonly scope?: LifecycleScope;
  readonly osdManager?: OsdWindowManagerLike | null;
  readonly resolveRuntimeOsdManager?: () => Promise<OsdWindowManagerLike | null>;
  readonly hideDelayMs?: number;
  readonly initialBrightness?: number;
}

export interface HudControllerSnapshot {
  readonly ready: boolean;
  readonly visible: boolean;
  readonly style: HudStyle;
  readonly active: SystemHudState | null;
  readonly osdIntercepted: boolean;
}

export interface HudController extends Disposable {
  sync(): void;
  attachOsdManager(manager: OsdWindowManagerLike | null): void;
  showVolume(level: number, muted?: boolean, outputLabel?: string): VolumeHudState;
  showBrightness(
    level: number,
    precision?: BrightnessPrecision,
    monitorConnector?: string,
  ): BrightnessHudState;
  adjustBrightness(
    direction: 1 | -1,
    precision?: BrightnessPrecision,
    monitorConnector?: string,
  ): BrightnessHudState;
  hide(): void;
  getActiveHud(): SystemHudState | null;
  getSnapshot(): HudControllerSnapshot;
  isOsdIntercepted(): boolean;
  onChange(listener: (snapshot: HudControllerSnapshot) => void): Disposable;
}

export function createHudController(
  bus: IslandStateBus,
  options: HudControllerOptions = {},
): HudController {
  const ownScope = options.scope ? options.scope.createChild() : null;
  const hideDelayMs = options.hideDelayMs ?? HUD_DEFAULT_HIDE_DELAY_MS;
  const listeners = new Set<(snapshot: HudControllerSnapshot) => void>();

  let ready = false;
  let disposed = false;
  let activeHud: SystemHudState | null = null;
  let currentBrightness = options.initialBrightness ?? 0.5;
  let hideTimerHandle: number | null = null;
  let osdAdapter: OsdInterceptorAdapter | null =
    options.osdManager !== undefined ? createOsdInterceptorAdapter(options.osdManager) : null;
  let resolvingRuntimeOsd = false;

  const buildSnapshot = (): HudControllerSnapshot => ({
    ready,
    visible: activeHud !== null,
    style: bus.getSnapshot().settings.hudStyle,
    active: activeHud,
    osdIntercepted: osdAdapter?.isInstalled() ?? false,
  });

  const emitSnapshot = (): void => {
    const snapshot = buildSnapshot();
    for (const listener of [...listeners]) {
      listener(snapshot);
    }
  };

  const cancelHideTimer = (): void => {
    if (hideTimerHandle !== null && ownScope && !ownScope.isDisposed) {
      ownScope.removeTimeout(hideTimerHandle);
    }
    hideTimerHandle = null;
  };

  const scheduleAutoHide = (): void => {
    cancelHideTimer();
    if (disposed || !ownScope || ownScope.isDisposed || hideDelayMs <= 0) {
      return;
    }
    try {
      hideTimerHandle = ownScope.addTimeout(hideDelayMs, () => {
        hideTimerHandle = null;
        if (!disposed && activeHud !== null) {
          activeHud = null;
          emitSnapshot();
        }
      });
    } catch {
      hideTimerHandle = null;
    }
  };

  const handleInterceptedOsd = (event: InterceptedOsdEvent): boolean => {
    if (disposed) {
      return false;
    }
    if (event.kind === 'volume') {
      controller.showVolume(event.level, event.muted, event.label);
      return true;
    }
    controller.showBrightness(event.level, 'coarse', event.label);
    return true;
  };

  const installOsdInterceptor = (): void => {
    if (disposed) {
      return;
    }
    if (osdAdapter) {
      osdAdapter.install(handleInterceptedOsd);
      return;
    }
    if (options.osdManager === null || resolvingRuntimeOsd) {
      return;
    }
    resolvingRuntimeOsd = true;
    const resolver = options.resolveRuntimeOsdManager ?? resolveGjsOsdWindowManager;
    void resolver()
      .then((runtimeManager) => {
        resolvingRuntimeOsd = false;
        if (disposed || !runtimeManager) {
          return;
        }
        osdAdapter = createOsdInterceptorAdapter(runtimeManager);
        osdAdapter.install(handleInterceptedOsd);
        emitSnapshot();
      })
      .catch(() => {
        resolvingRuntimeOsd = false;
      });
  };

  const controller: HudController = {
    sync(): void {
      if (disposed) {
        return;
      }
      ready = bus.getSnapshot().settings.topBarMode.length > 0;
      if (ready) {
        installOsdInterceptor();
      }
      emitSnapshot();
    },

    attachOsdManager(manager: OsdWindowManagerLike | null): void {
      if (disposed) {
        return;
      }
      if (osdAdapter) {
        osdAdapter.restore();
        osdAdapter = null;
      }
      if (manager) {
        osdAdapter = createOsdInterceptorAdapter(manager);
        if (ready) {
          osdAdapter.install(handleInterceptedOsd);
        }
      }
      emitSnapshot();
    },

    showVolume(level: number, muted: boolean = false, outputLabel?: string): VolumeHudState {
      const state = computeVolumeHudState(level, muted, outputLabel);
      if (disposed) {
        return state;
      }
      activeHud = state;
      scheduleAutoHide();
      emitSnapshot();
      return state;
    },

    showBrightness(
      level: number,
      precision: BrightnessPrecision = 'coarse',
      monitorConnector?: string,
    ): BrightnessHudState {
      const state = computeBrightnessHudState(level, precision, monitorConnector);
      currentBrightness = state.level;
      if (disposed) {
        return state;
      }
      activeHud = state;
      scheduleAutoHide();
      emitSnapshot();
      return state;
    },

    adjustBrightness(
      direction: 1 | -1,
      precision: BrightnessPrecision = 'coarse',
      monitorConnector?: string,
    ): BrightnessHudState {
      const nextLevel = stepBrightness(currentBrightness, direction, precision);
      return controller.showBrightness(nextLevel, precision, monitorConnector);
    },

    hide(): void {
      if (disposed) {
        return;
      }
      cancelHideTimer();
      if (activeHud !== null) {
        activeHud = null;
        emitSnapshot();
      }
    },

    getActiveHud(): SystemHudState | null {
      return activeHud;
    },

    getSnapshot(): HudControllerSnapshot {
      return buildSnapshot();
    },

    isOsdIntercepted(): boolean {
      return osdAdapter?.isInstalled() ?? false;
    },

    onChange(listener: (snapshot: HudControllerSnapshot) => void): Disposable {
      if (disposed) {
        return { dispose: () => undefined };
      }
      listeners.add(listener);
      let active = true;
      return {
        dispose: () => {
          if (!active) {
            return;
          }
          active = false;
          listeners.delete(listener);
        },
      };
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      ready = false;
      cancelHideTimer();
      activeHud = null;
      osdAdapter?.restore();
      osdAdapter = null;
      listeners.clear();
      if (ownScope && !ownScope.isDisposed) {
        ownScope.dispose();
      }
    },
  };

  if (ownScope) {
    ownScope.onDispose(() => {
      controller.dispose();
    });
  }

  return controller;
}
