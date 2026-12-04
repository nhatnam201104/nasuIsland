import type { WidgetRegistry } from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';

export const DEFAULT_NOOK_GRID_COLUMNS = 2;

export interface NookGridItem {
  readonly id: string;
  readonly titleKey: string;
  readonly visible: boolean;
  readonly order: number;
  readonly row: number;
  readonly col: number;
  readonly registered: boolean;
  readonly mounted: boolean;
}

export interface NookGridSnapshot {
  readonly editMode: boolean;
  readonly columns: number;
  readonly items: readonly NookGridItem[];
  readonly enabledIds: readonly string[];
  readonly draggingId: string | null;
}

interface InternalGridEntry {
  readonly id: string;
  visible: boolean;
}

export interface NookGrid extends Disposable {
  sync(enabledWidgetIds: readonly string[]): NookGridSnapshot;
  getSnapshot(): NookGridSnapshot;
  getEnabledWidgetIds(): readonly string[];
  isEditMode(): boolean;
  setEditMode(enabled: boolean): boolean;
  toggleEditMode(): boolean;
  beginDrag(widgetId: string): boolean;
  moveDragTo(targetIndex: number): boolean;
  endDrag(): readonly string[];
  reorder(fromIndex: number, toIndex: number): readonly string[];
  moveWidget(widgetId: string, toIndex: number): readonly string[];
  setWidgetVisible(widgetId: string, visible: boolean): readonly string[];
  toggleWidgetVisible(widgetId: string): readonly string[];
  onChange(listener: (snapshot: NookGridSnapshot) => void): Disposable;
}

function clampIndex(index: number, length: number): number {
  if (length <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(length - 1, Math.trunc(index)));
}

export function createNookGrid(
  registry: WidgetRegistry,
  columns: number = DEFAULT_NOOK_GRID_COLUMNS,
): NookGrid {
  const safeColumns = Math.max(1, Math.trunc(columns));
  const listeners = new Set<(snapshot: NookGridSnapshot) => void>();
  let entries: InternalGridEntry[] = [];
  let editMode = false;
  let draggingId: string | null = null;
  let disposed = false;

  const buildSnapshot = (): NookGridSnapshot => {
    const mountedSet = new Set(registry.getMountedIds());
    const items: NookGridItem[] = [];
    const enabledIds: string[] = [];

    let visibleSlot = 0;
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      if (!entry) {
        continue;
      }
      const plugin = registry.get(entry.id);
      const registered = plugin !== undefined;
      const mounted = mountedSet.has(entry.id);
      const slotIndex = editMode ? index : entry.visible ? visibleSlot : -1;
      if (entry.visible) {
        visibleSlot += 1;
        enabledIds.push(entry.id);
      }
      items.push({
        id: entry.id,
        titleKey: plugin?.titleKey ?? entry.id,
        visible: entry.visible,
        order: index,
        row: slotIndex >= 0 ? Math.floor(slotIndex / safeColumns) : -1,
        col: slotIndex >= 0 ? slotIndex % safeColumns : -1,
        registered,
        mounted,
      });
    }

    return {
      editMode,
      columns: safeColumns,
      items,
      enabledIds,
      draggingId,
    };
  };

  const emitSnapshot = (): NookGridSnapshot => {
    const snapshot = buildSnapshot();
    for (const listener of [...listeners]) {
      listener(snapshot);
    }
    return snapshot;
  };

  const reorderInternal = (fromIndex: number, toIndex: number): readonly string[] => {
    if (disposed || entries.length <= 1) {
      return buildSnapshot().enabledIds;
    }
    const clampedFrom = clampIndex(fromIndex, entries.length);
    const clampedTo = clampIndex(toIndex, entries.length);
    if (clampedFrom === clampedTo) {
      return buildSnapshot().enabledIds;
    }
    const [moved] = entries.splice(clampedFrom, 1);
    if (!moved) {
      return buildSnapshot().enabledIds;
    }
    entries.splice(clampedTo, 0, moved);
    return emitSnapshot().enabledIds;
  };

  return {
    sync(enabledWidgetIds: readonly string[]): NookGridSnapshot {
      if (disposed) {
        return buildSnapshot();
      }
      const seen = new Set<string>();
      const nextEntries: InternalGridEntry[] = [];

      for (const id of enabledWidgetIds) {
        if (id.trim().length === 0 || seen.has(id)) {
          continue;
        }
        seen.add(id);
        nextEntries.push({ id, visible: true });
      }

      // Preserve any previously known hidden entries still registered in WidgetRegistry.
      for (const prev of entries) {
        if (!seen.has(prev.id) && registry.get(prev.id)) {
          seen.add(prev.id);
          nextEntries.push({ id: prev.id, visible: false });
        }
      }

      // Append newly registered plugins that are not yet listed in enabledWidgetIds as hidden.
      for (const plugin of registry.list()) {
        if (!seen.has(plugin.id)) {
          seen.add(plugin.id);
          nextEntries.push({ id: plugin.id, visible: false });
        }
      }

      entries = nextEntries;
      if (draggingId && !seen.has(draggingId)) {
        draggingId = null;
      }
      return emitSnapshot();
    },

    getSnapshot(): NookGridSnapshot {
      return buildSnapshot();
    },

    getEnabledWidgetIds(): readonly string[] {
      return entries.filter((entry) => entry.visible).map((entry) => entry.id);
    },

    isEditMode(): boolean {
      return editMode;
    },

    setEditMode(enabled: boolean): boolean {
      if (disposed) {
        return false;
      }
      if (editMode === enabled) {
        return editMode;
      }
      editMode = enabled;
      if (!editMode) {
        draggingId = null;
      }
      emitSnapshot();
      return editMode;
    },

    toggleEditMode(): boolean {
      return this.setEditMode(!editMode);
    },

    beginDrag(widgetId: string): boolean {
      if (disposed || !editMode) {
        return false;
      }
      const exists = entries.some((entry) => entry.id === widgetId);
      if (!exists) {
        return false;
      }
      draggingId = widgetId;
      emitSnapshot();
      return true;
    },

    moveDragTo(targetIndex: number): boolean {
      if (disposed || !editMode || draggingId === null) {
        return false;
      }
      const currentIndex = entries.findIndex((entry) => entry.id === draggingId);
      if (currentIndex === -1) {
        draggingId = null;
        return false;
      }
      const clampedTarget = clampIndex(targetIndex, entries.length);
      if (currentIndex === clampedTarget) {
        return false;
      }
      reorderInternal(currentIndex, clampedTarget);
      return true;
    },

    endDrag(): readonly string[] {
      if (draggingId !== null) {
        draggingId = null;
        return emitSnapshot().enabledIds;
      }
      return buildSnapshot().enabledIds;
    },

    reorder(fromIndex: number, toIndex: number): readonly string[] {
      return reorderInternal(fromIndex, toIndex);
    },

    moveWidget(widgetId: string, toIndex: number): readonly string[] {
      const fromIndex = entries.findIndex((entry) => entry.id === widgetId);
      if (fromIndex === -1) {
        return buildSnapshot().enabledIds;
      }
      return reorderInternal(fromIndex, toIndex);
    },

    setWidgetVisible(widgetId: string, visible: boolean): readonly string[] {
      if (disposed) {
        return buildSnapshot().enabledIds;
      }
      const target = entries.find((entry) => entry.id === widgetId);
      if (!target) {
        return buildSnapshot().enabledIds;
      }
      if (target.visible === visible) {
        return buildSnapshot().enabledIds;
      }
      target.visible = visible;
      return emitSnapshot().enabledIds;
    },

    toggleWidgetVisible(widgetId: string): readonly string[] {
      const target = entries.find((entry) => entry.id === widgetId);
      if (!target) {
        return buildSnapshot().enabledIds;
      }
      return this.setWidgetVisible(widgetId, !target.visible);
    },

    onChange(listener: (snapshot: NookGridSnapshot) => void): Disposable {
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
      editMode = false;
      draggingId = null;
      entries = [];
      listeners.clear();
    },
  };
}
