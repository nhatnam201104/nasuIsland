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

export type NookDragSource = 'nook' | 'catalog';

export interface NookGridSnapshot {
  readonly editMode: boolean;
  readonly columns: number;
  readonly items: readonly NookGridItem[];
  readonly enabledIds: readonly string[];
  readonly draggingId: string | null;
  readonly dragSource?: NookDragSource | null;
  readonly proposedIndex?: number | null;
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
  setProposedDragIndex(targetIndex: number | null): boolean;
  moveDragTo(targetIndex: number): boolean;
  commitDropAt(targetIndex: number): readonly string[];
  cancelDrag(): void;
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
  let dragSource: NookDragSource | null = null;
  let proposedIndex: number | null = null;
  let disposed = false;

  const clearDragState = (): void => {
    draggingId = null;
    dragSource = null;
    proposedIndex = null;
  };

  const resolveRawIndexForVisibleSlot = (visibleTargetIndex: number): number => {
    const visibleIndices: number[] = [];
    for (let i = 0; i < entries.length; i += 1) {
      if (entries[i]?.visible) {
        visibleIndices.push(i);
      }
    }
    if (visibleIndices.length === 0) {
      return 0;
    }
    const clampedSlot = Math.max(0, Math.min(visibleIndices.length, Math.trunc(visibleTargetIndex)));
    if (clampedSlot >= visibleIndices.length) {
      const lastVisibleIdx = visibleIndices[visibleIndices.length - 1] ?? 0;
      return lastVisibleIdx + 1;
    }
    return visibleIndices[clampedSlot] ?? 0;
  };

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
      dragSource,
      proposedIndex,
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
        clearDragState();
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
        clearDragState();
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
      const targetEntry = entries.find((entry) => entry.id === widgetId);
      if (!targetEntry) {
        return false;
      }
      const visibleIds = entries.filter((entry) => entry.visible).map((entry) => entry.id);
      draggingId = widgetId;
      dragSource = targetEntry.visible ? 'nook' : 'catalog';
      proposedIndex = targetEntry.visible
        ? Math.max(0, visibleIds.indexOf(widgetId))
        : visibleIds.length;
      emitSnapshot();
      return true;
    },

    setProposedDragIndex(targetIndex: number | null): boolean {
      if (disposed || !editMode || draggingId === null) {
        return false;
      }
      const visibleCount = entries.filter((entry) => entry.visible).length;
      const maxSlot = dragSource === 'catalog' ? visibleCount : Math.max(0, visibleCount - 1);
      const nextProposed =
        targetIndex === null ? null : Math.max(0, Math.min(maxSlot, Math.trunc(targetIndex)));
      if (proposedIndex === nextProposed) {
        return false;
      }
      proposedIndex = nextProposed;
      emitSnapshot();
      return true;
    },

    moveDragTo(targetIndex: number): boolean {
      if (disposed || !editMode || draggingId === null) {
        return false;
      }
      const currentIndex = entries.findIndex((entry) => entry.id === draggingId);
      if (currentIndex === -1) {
        clearDragState();
        return false;
      }
      const clampedTarget = clampIndex(targetIndex, entries.length);
      proposedIndex = clampedTarget;
      if (currentIndex === clampedTarget) {
        emitSnapshot();
        return false;
      }
      reorderInternal(currentIndex, clampedTarget);
      return true;
    },

    commitDropAt(targetIndex: number): readonly string[] {
      if (disposed || !editMode || draggingId === null) {
        return buildSnapshot().enabledIds;
      }
      const activeId = draggingId;
      const activeSource = dragSource;
      const fromIndex = entries.findIndex((entry) => entry.id === activeId);
      clearDragState();
      if (fromIndex === -1) {
        return emitSnapshot().enabledIds;
      }
      const [moved] = entries.splice(fromIndex, 1);
      if (!moved) {
        return emitSnapshot().enabledIds;
      }
      if (activeSource === 'catalog') {
        moved.visible = true;
      }
      const rawInsertIdx = resolveRawIndexForVisibleSlot(targetIndex);
      entries.splice(Math.max(0, Math.min(entries.length, rawInsertIdx)), 0, moved);
      return emitSnapshot().enabledIds;
    },

    cancelDrag(): void {
      if (draggingId !== null || proposedIndex !== null) {
        clearDragState();
        emitSnapshot();
      }
    },

    endDrag(): readonly string[] {
      if (draggingId !== null) {
        clearDragState();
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
      clearDragState();
      entries = [];
      listeners.clear();
    },
  };
}
