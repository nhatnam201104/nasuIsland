import type { IslandStateBus, WidgetRegistry } from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';
import {
  createNookGrid,
  DEFAULT_NOOK_GRID_COLUMNS,
  type NookGrid,
  type NookGridSnapshot,
} from './grid.js';
import {
  createModeRouter,
  type ModeRouter,
  type ModeRouterSnapshot,
  type ModeTransitionEvent,
  type ModeTransitionReason,
  type NookMode,
  type OpenNookMode,
} from './mode-router.js';

export {
  createNookGrid,
  DEFAULT_NOOK_GRID_COLUMNS,
  type NookDragSource,
  type NookGrid,
  type NookGridItem,
  type NookGridSnapshot,
} from './grid.js';
export {
  createModeRouter,
  NOOK_MODES,
  type ModeRouter,
  type ModeRouterSnapshot,
  type ModeTransitionEvent,
  type ModeTransitionReason,
  type NookMode,
  type OpenNookMode,
} from './mode-router.js';

export interface NookControllerOptions {
  readonly columns?: number;
  readonly onWidgetsChanged?: (enabledWidgetIds: readonly string[]) => void;
}

export interface NookControllerSnapshot {
  readonly router: ModeRouterSnapshot;
  readonly grid: NookGridSnapshot;
}

export interface NookController extends Disposable {
  sync(): void;
  toggle(target?: OpenNookMode): void;
  getMode(): NookMode;
  isOpen(): boolean;
  setMode(mode: NookMode, reason?: ModeTransitionReason): NookMode;
  close(reason?: ModeTransitionReason): boolean;
  handleKeyPress(keyName: string): boolean;
  handleOutsideClick(): boolean;
  handleShortcut(): NookMode;
  isEditMode(): boolean;
  setEditMode(enabled: boolean): boolean;
  toggleEditMode(): boolean;
  beginDrag(widgetId: string): boolean;
  setProposedDragIndex(targetIndex: number | null): boolean;
  moveDragTo(targetIndex: number): boolean;
  commitDropAt(targetIndex: number): readonly string[];
  cancelDrag(): void;
  endDrag(): readonly string[];
  reorderWidget(widgetId: string, toIndex: number): readonly string[];
  setWidgetVisible(widgetId: string, visible: boolean): readonly string[];
  toggleWidgetVisible(widgetId: string): readonly string[];
  getSnapshot(): NookControllerSnapshot;
  onModeChange(listener: (event: ModeTransitionEvent) => void): Disposable;
  onGridChange(listener: (snapshot: NookGridSnapshot) => void): Disposable;
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

export function createNookController(
  bus: IslandStateBus,
  registry: WidgetRegistry,
  options: NookControllerOptions = {},
): NookController {
  const router: ModeRouter = createModeRouter(bus);
  const grid: NookGrid = createNookGrid(registry, options.columns ?? DEFAULT_NOOK_GRID_COLUMNS);
  let disposed = false;
  let updatingSettings = false;

  const commitWidgetOrder = (enabledIds: readonly string[]): readonly string[] => {
    if (disposed) {
      return enabledIds;
    }
    const currentSettings = bus.getSnapshot().settings;
    if (!sameStringArray(currentSettings.nookWidgets, enabledIds)) {
      updatingSettings = true;
      try {
        bus.updateSettings({
          ...currentSettings,
          nookWidgets: [...enabledIds],
        });
      } finally {
        updatingSettings = false;
      }
      options.onWidgetsChanged?.(enabledIds);
    }
    return enabledIds;
  };

  const settingsSub = bus.subscribe('settings.changed', (settings) => {
    if (disposed || updatingSettings) {
      return;
    }
    grid.sync(settings.nookWidgets);
  });

  return {
    sync(): void {
      if (disposed) {
        return;
      }
      grid.sync(bus.getSnapshot().settings.nookWidgets);
    },

    toggle(target?: OpenNookMode): void {
      if (disposed) {
        return;
      }
      router.toggle(target, 'programmatic');
    },

    getMode(): NookMode {
      return router.getMode();
    },

    isOpen(): boolean {
      return router.isOpen();
    },

    setMode(mode: NookMode, reason: ModeTransitionReason = 'programmatic'): NookMode {
      if (disposed) {
        return router.getMode();
      }
      if (mode === 'closed' && grid.isEditMode()) {
        grid.setEditMode(false);
      }
      return router.setMode(mode, reason);
    },

    close(reason: ModeTransitionReason = 'programmatic'): boolean {
      if (disposed) {
        return false;
      }
      if (grid.isEditMode()) {
        grid.setEditMode(false);
      }
      return router.close(reason);
    },

    handleKeyPress(keyName: string): boolean {
      if (disposed) {
        return false;
      }
      if (keyName === 'Escape' && grid.isEditMode()) {
        grid.setEditMode(false);
        return true;
      }
      return router.handleKeyPress(keyName);
    },

    handleOutsideClick(): boolean {
      if (disposed) {
        return false;
      }
      if (grid.isEditMode()) {
        grid.setEditMode(false);
      }
      return router.handleOutsideClick();
    },

    handleShortcut(): NookMode {
      if (disposed) {
        return router.getMode();
      }
      if (router.isOpen() && grid.isEditMode()) {
        grid.setEditMode(false);
      }
      return router.handleShortcut();
    },

    isEditMode(): boolean {
      return grid.isEditMode();
    },

    setEditMode(enabled: boolean): boolean {
      if (disposed) {
        return false;
      }
      return grid.setEditMode(enabled);
    },

    toggleEditMode(): boolean {
      if (disposed) {
        return false;
      }
      return grid.toggleEditMode();
    },

    beginDrag(widgetId: string): boolean {
      return grid.beginDrag(widgetId);
    },

    setProposedDragIndex(targetIndex: number | null): boolean {
      return grid.setProposedDragIndex(targetIndex);
    },

    moveDragTo(targetIndex: number): boolean {
      return grid.moveDragTo(targetIndex);
    },

    commitDropAt(targetIndex: number): readonly string[] {
      const enabledIds = grid.commitDropAt(targetIndex);
      return commitWidgetOrder(enabledIds);
    },

    cancelDrag(): void {
      grid.cancelDrag();
    },

    endDrag(): readonly string[] {
      const enabledIds = grid.endDrag();
      return commitWidgetOrder(enabledIds);
    },

    reorderWidget(widgetId: string, toIndex: number): readonly string[] {
      const enabledIds = grid.moveWidget(widgetId, toIndex);
      return commitWidgetOrder(enabledIds);
    },

    setWidgetVisible(widgetId: string, visible: boolean): readonly string[] {
      const enabledIds = grid.setWidgetVisible(widgetId, visible);
      return commitWidgetOrder(enabledIds);
    },

    toggleWidgetVisible(widgetId: string): readonly string[] {
      const enabledIds = grid.toggleWidgetVisible(widgetId);
      return commitWidgetOrder(enabledIds);
    },

    getSnapshot(): NookControllerSnapshot {
      return {
        router: router.getSnapshot(),
        grid: grid.getSnapshot(),
      };
    },

    onModeChange(listener: (event: ModeTransitionEvent) => void): Disposable {
      return router.onChange(listener);
    },

    onGridChange(listener: (snapshot: NookGridSnapshot) => void): Disposable {
      return grid.onChange(listener);
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      settingsSub.dispose();
      grid.dispose();
      router.dispose();
    },
  };
}
