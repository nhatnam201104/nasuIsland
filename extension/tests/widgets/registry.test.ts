import assert from 'node:assert/strict';
import test from 'node:test';

import type { StreamChannel } from '../../../protocol/ts/index.js';
import {
  SimpleIslandStateBus,
  WidgetRegistry,
  type IpcClientHandle,
  type WidgetPlugin,
} from '../../src/contracts.js';
import { LifecycleScope } from '../../src/core/lifecycle.js';
import {
  CORE_WIDGET_IDS,
  createCoreWidgets,
  registerCoreWidgets,
  registerDefaultWidgets,
} from '../../src/widgets/index.js';

function createStubIpc(): {
  readonly handle: IpcClientHandle;
  readonly activeChannels: Map<StreamChannel, number>;
} {
  const activeChannels = new Map<StreamChannel, number>();
  const handle: IpcClientHandle = {
    async call(method) {
      throw new Error(`Unexpected call: ${method}`);
    },
    subscribeChannel(channel: StreamChannel) {
      activeChannels.set(channel, (activeChannels.get(channel) ?? 0) + 1);
      let active = true;
      return {
        dispose: () => {
          if (!active) {
            return;
          }
          active = false;
          const next = (activeChannels.get(channel) ?? 1) - 1;
          if (next <= 0) {
            activeChannels.delete(channel);
          } else {
            activeChannels.set(channel, next);
          }
        },
      };
    },
    onEvent() {
      return { dispose: () => undefined };
    },
    dispose() {
      activeChannels.clear();
    },
  };
  return { handle, activeChannels };
}

test('WidgetRegistry: registers core widgets, mounts enabled widgets with channel ref-counts, and disposes cleanly', () => {
  const scope = new LifecycleScope();
  const bus = new SimpleIslandStateBus();
  const { handle: ipc, activeChannels } = createStubIpc();
  const registry = new WidgetRegistry();

  const registered = registerCoreWidgets(registry);
  assert.equal(registered.length, CORE_WIDGET_IDS.length);
  assert.equal(registry.list().length, 7);
  assert.deepEqual(
    registry.list().map((plugin) => plugin.id),
    [...CORE_WIDGET_IDS],
  );

  const mounted = registry.mountEnabled(['media', 'pulse', 'timer', 'unknown-widget'], {
    scope,
    bus,
    ipc,
    translate: (key) => key,
  });

  assert.equal(mounted.length, 3);
  assert.deepEqual(registry.getMountedIds(), ['media', 'pulse', 'timer']);
  assert.equal(activeChannels.get('media'), 1);
  assert.equal(activeChannels.get('fft'), 1);
  assert.equal(activeChannels.get('pulse'), 1);
  assert.equal(activeChannels.has('audio'), false);

  assert.equal(registry.unregister('pulse'), true);
  assert.equal(activeChannels.has('pulse'), false);
  assert.deepEqual(registry.getMountedIds(), ['media', 'timer']);

  registry.dispose();
  assert.equal(registry.list().length, 0);
  assert.equal(registry.getMountedIds().length, 0);
  assert.equal(activeChannels.size, 0);

  scope.dispose();
  assert.equal(scope.activeCount, 0);
});

test('WidgetRegistry: registerDefaultWidgets delegates cleanly to createCoreWidgets', () => {
  const registry = new WidgetRegistry();
  registerDefaultWidgets(registry);
  assert.deepEqual(
    registry.list().map((plugin) => plugin.id),
    createCoreWidgets().map((plugin) => plugin.id),
  );
});

test('WidgetRegistry: rejects duplicate or empty widget IDs', () => {
  const registry = new WidgetRegistry();
  const plugin: WidgetPlugin = {
    id: 'custom-widget',
    titleKey: 'Custom',
    requiredChannels: [],
    mount: () => ({ widgetId: 'custom-widget', dispose: () => undefined }),
  };

  registry.register(plugin);
  assert.throws(() => registry.register(plugin));
  assert.throws(() =>
    registry.register({
      ...plugin,
      id: '   ',
    }),
  );
});
