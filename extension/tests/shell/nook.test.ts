import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_SETTINGS_SNAPSHOT,
  SimpleIslandStateBus,
  WidgetRegistry,
} from '../../src/contracts.js';
import { LifecycleScope } from '../../src/core/lifecycle.js';
import { createIpcClientHandle } from '../../src/ipc/index.js';
import { createNookController, NOOK_MODES } from '../../src/nook/index.js';
import { createShellCoordinator } from '../../src/shell/index.js';
import { registerDefaultWidgets } from '../../src/widgets/index.js';

test('ModeRouter: switches across closed/nook/music/tray/mixer and closes on Escape, outside-click, or shortcut', () => {
  const bus = new SimpleIslandStateBus(DEFAULT_SETTINGS_SNAPSHOT);
  const registry = new WidgetRegistry();
  registerDefaultWidgets(registry);
  const nook = createNookController(bus, registry);
  nook.sync();

  const transitions: string[] = [];
  nook.onModeChange((ev) => {
    transitions.push(`${ev.previous}->${ev.current}:${ev.reason}`);
  });

  assert.deepEqual(NOOK_MODES, ['closed', 'nook', 'music', 'mixer', 'tray', 'timer', 'bluetooth']);
  assert.equal(nook.getMode(), 'closed');

  // Shortcut opens nook.
  assert.equal(nook.handleShortcut(), 'nook');
  assert.equal(bus.getSnapshot().mode, 'nook');

  // Switch between music, tray, timer, mixer.
  assert.equal(nook.setMode('music', 'tab-click'), 'music');
  assert.equal(nook.setMode('tray', 'tab-click'), 'tray');
  assert.equal(nook.setMode('timer', 'tab-click'), 'timer');
  assert.equal(nook.setMode('mixer', 'tab-click'), 'mixer');
  assert.equal(bus.getSnapshot().mode, 'nook');

  // Outside click closes cleanly.
  assert.equal(nook.handleOutsideClick(), true);
  assert.equal(nook.getMode(), 'closed');
  assert.equal(bus.getSnapshot().mode, 'idle');
  assert.equal(nook.handleOutsideClick(), false);

  // Toggle restores last open mode ('mixer'), then Escape exits Edit Mode first, then closes Nook.
  nook.toggle();
  assert.equal(nook.getMode(), 'mixer');
  nook.setEditMode(true);
  assert.equal(nook.isEditMode(), true);
  assert.equal(nook.handleKeyPress('Escape'), true);
  assert.equal(nook.isEditMode(), false);
  assert.equal(nook.getMode(), 'mixer');

  assert.equal(nook.handleKeyPress('Escape'), true);
  assert.equal(nook.getMode(), 'closed');
  assert.equal(bus.getSnapshot().mode, 'idle');
  assert.equal(nook.handleKeyPress('Return'), false);

  assert.ok(transitions.includes('closed->nook:shortcut'));
  assert.ok(transitions.includes('mixer->closed:outside-click'));
  assert.ok(transitions.includes('mixer->closed:escape'));

  nook.dispose();
  nook.dispose();
});

test('NookGrid Edit Mode: drag-reorder and show/hide widgets update settings and remount WidgetRegistry', () => {
  const scope = new LifecycleScope();
  const bus = new SimpleIslandStateBus(DEFAULT_SETTINGS_SNAPSHOT);
  const ipc = scope.track(createIpcClientHandle());
  const registry = scope.track(new WidgetRegistry());
  registerDefaultWidgets(registry);

  const coordinator = scope.track(
    createShellCoordinator({
      scope,
      bus,
      ipc,
      registry,
      translate: (k) => k,
      osdManager: null,
      autoConnectIpc: false,
    }),
  );
  coordinator.start();

  assert.deepEqual(registry.getMountedIds(), [
    'media',
    'volume-mixer',
    'lyrics',
    'pulse',
    'downloads',
    'bluetooth',
  ]);

  // Dragging outside Edit Mode is rejected.
  assert.equal(coordinator.nook.beginDrag('pulse'), false);

  // Enter Edit Mode, drag 'pulse' from index 3 to index 0, and end drag.
  assert.equal(coordinator.nook.setEditMode(true), true);
  assert.equal(coordinator.nook.beginDrag('pulse'), true);
  assert.equal(coordinator.nook.getSnapshot().grid.draggingId, 'pulse');
  assert.equal(coordinator.nook.moveDragTo(0), true);
  const reordered = coordinator.nook.endDrag();

  assert.deepEqual(reordered, [
    'pulse',
    'media',
    'volume-mixer',
    'lyrics',
    'downloads',
    'bluetooth',
  ]);
  assert.deepEqual(bus.getSnapshot().settings.nookWidgets, reordered);
  assert.deepEqual(registry.getMountedIds(), reordered);

  // Hide 'lyrics' and 'downloads' -> unmounts them & updates grid coordinates.
  coordinator.nook.setWidgetVisible('lyrics', false);
  const afterHide = coordinator.nook.toggleWidgetVisible('downloads');
  assert.deepEqual(afterHide, ['pulse', 'media', 'volume-mixer', 'bluetooth']);
  assert.deepEqual(registry.getMountedIds(), afterHide);

  // Exit edit mode -> hidden items get row/col -1, visible items fill 2-column grid cleanly.
  coordinator.nook.setEditMode(false);
  const snap = coordinator.nook.getSnapshot().grid;
  const visibleCoords = snap.items
    .filter((item) => item.visible)
    .map((item) => ({ id: item.id, row: item.row, col: item.col, mounted: item.mounted }));
  assert.deepEqual(visibleCoords, [
    { id: 'pulse', row: 0, col: 0, mounted: true },
    { id: 'media', row: 0, col: 1, mounted: true },
    { id: 'volume-mixer', row: 1, col: 0, mounted: true },
    { id: 'bluetooth', row: 1, col: 1, mounted: true },
  ]);

  scope.dispose();
  assert.equal(scope.activeCount, 0);
});

test('NookGrid Edit Mode (#3): drag placeholder preview, catalog drag-to-grid insertion at index, and cancelDrag', () => {
  const scope = new LifecycleScope();
  const bus = new SimpleIslandStateBus(DEFAULT_SETTINGS_SNAPSHOT);
  const ipc = scope.track(createIpcClientHandle());
  const registry = scope.track(new WidgetRegistry());
  registerDefaultWidgets(registry);

  const coordinator = scope.track(
    createShellCoordinator({
      scope,
      bus,
      ipc,
      registry,
      translate: (k) => k,
      osdManager: null,
      autoConnectIpc: false,
    }),
  );
  coordinator.start();

  assert.equal(coordinator.nook.setEditMode(true), true);

  // 1. Pick up 'pulse' (index 3) and hover target slot 0 -> placeholder previews without mutating order yet
  assert.equal(coordinator.nook.beginDrag('pulse'), true);
  assert.equal(coordinator.nook.getSnapshot().grid.dragSource, 'nook');
  assert.equal(coordinator.nook.setProposedDragIndex(0), true);
  assert.equal(coordinator.nook.getSnapshot().grid.proposedIndex, 0);
  assert.equal(coordinator.nook.getSnapshot().grid.enabledIds[0], 'media');

  // Commit drop at 0 -> moves 'pulse' to slot 0 and syncs settings/registry
  const afterReorder = coordinator.nook.commitDropAt(0);
  assert.equal(afterReorder[0], 'pulse');
  assert.equal(coordinator.nook.getSnapshot().grid.draggingId, null);
  assert.equal(coordinator.nook.getSnapshot().grid.proposedIndex, null);
  assert.deepEqual(bus.getSnapshot().settings.nookWidgets, afterReorder);

  // 2. Drag hidden 'timer' from Catalog and drop at slot 1 -> enables and inserts at index 1
  assert.equal(coordinator.nook.beginDrag('timer'), true);
  assert.equal(coordinator.nook.getSnapshot().grid.dragSource, 'catalog');
  assert.equal(coordinator.nook.setProposedDragIndex(1), true);
  const afterCatalogDrop = coordinator.nook.commitDropAt(1);
  assert.equal(afterCatalogDrop[1], 'timer');
  assert.equal(afterCatalogDrop.length, 7);
  assert.deepEqual(registry.getMountedIds(), afterCatalogDrop);

  // 3. Cancel drag clears state without altering order
  assert.equal(coordinator.nook.beginDrag('media'), true);
  assert.equal(coordinator.nook.setProposedDragIndex(4), true);
  coordinator.nook.cancelDrag();
  assert.equal(coordinator.nook.getSnapshot().grid.draggingId, null);
  assert.equal(coordinator.nook.getSnapshot().grid.dragSource, null);
  assert.equal(coordinator.nook.getSnapshot().grid.proposedIndex, null);
  assert.deepEqual(coordinator.nook.getSnapshot().grid.enabledIds, afterCatalogDrop);

  scope.dispose();
  assert.equal(scope.activeCount, 0);
});
