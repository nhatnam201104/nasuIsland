import assert from 'node:assert/strict';
import test from 'node:test';

import {
  decodeNdjsonLine,
  encodeNdjsonLine,
  IPC_PROTOCOL_VERSION,
  type IpcMessage,
  type IpcRequest,
} from '../../../protocol/ts/index.js';
import {
  DEFAULT_SETTINGS_SNAPSHOT,
  SimpleIslandStateBus,
  WidgetRegistry,
} from '../../src/contracts.js';
import { LifecycleScope, type TimerDriver } from '../../src/core/lifecycle.js';
import type { OsdWindowManagerLike } from '../../src/hud/index.js';
import {
  createGjsUnixSocketTransport,
  createIpcClientHandle,
  IpcRemoteError,
  NdjsonLineFramer,
  resolveRuntimeSocketPath,
  type GjsByteArrayLike,
  type GjsInputStreamLike,
  type GjsSocketClientLike,
  type GjsTransportModules,
  type IpcTransport,
  type IpcTransportCallbacks,
  type IpcTransportConnection,
} from '../../src/ipc/index.js';
import {
  createHeadlessShellSurfaceAdapter,
  createShellCoordinator,
  DEFAULT_DUAL_MONITORS,
} from '../../src/shell/index.js';
import { registerDefaultWidgets } from '../../src/widgets/index.js';

class TestTimerDriver implements TimerDriver {
  private nextId = 1;
  public readonly timeouts = new Map<number, { readonly delayMs: number; readonly cb: () => void }>();
  public readonly intervals = new Map<number, { readonly intervalMs: number; readonly cb: () => void }>();

  public scheduleTimeout(delayMs: number, callback: () => void): number {
    const id = this.nextId++;
    this.timeouts.set(id, { delayMs, cb: callback });
    return id;
  }

  public cancelTimeout(handleId: number): void {
    this.timeouts.delete(handleId);
  }

  public scheduleInterval(intervalMs: number, callback: () => void): number {
    const id = this.nextId++;
    this.intervals.set(id, { intervalMs, cb: callback });
    return id;
  }

  public cancelInterval(handleId: number): void {
    this.intervals.delete(handleId);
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

class FakeIpcTransport implements IpcTransport {
  public connectAttempts = 0;
  public shouldFailConnect = false;
  public readonly writtenLines: string[] = [];
  public currentCallbacks: IpcTransportCallbacks | null = null;
  public currentOpen = false;

  public async connect(
    _socketPath: string,
    callbacks: IpcTransportCallbacks,
  ): Promise<IpcTransportConnection> {
    this.connectAttempts += 1;
    if (this.shouldFailConnect) {
      throw new Error('ENOENT: daemon socket not listening');
    }
    this.currentCallbacks = callbacks;
    this.currentOpen = true;
    const isOpenRef = (): boolean => this.currentOpen;
    const writeLine = (data: string): void => {
      if (!this.currentOpen) {
        throw new Error('closed');
      }
      this.writtenLines.push(data);
    };
    const closeRef = (): void => {
      if (!this.currentOpen) {
        return;
      }
      this.currentOpen = false;
      callbacks.onClose('disposed');
    };
    return {
      get isOpen(): boolean {
        return isOpenRef();
      },
      write: writeLine,
      dispose: closeRef,
    };
  }

  public pushIncoming(chunk: string): void {
    this.currentCallbacks?.onData(chunk);
  }

  public dropConnection(reason: string = 'eof'): void {
    this.currentOpen = false;
    this.currentCallbacks?.onClose(reason);
  }
}

test('NdjsonLineFramer: decodes split chunks, multiple frames, and surfaces malformed lines safely', () => {
  const framer = new NdjsonLineFramer();
  const decoded: IpcMessage[] = [];
  const errors: string[] = [];

  const frame1 = encodeNdjsonLine({
    protocolVersion: IPC_PROTOCOL_VERSION,
    kind: 'event',
    event: 'battery.state',
    payload: { percentage: 42, state: 'discharging', lowSticky: false },
  });
  const frame2 = encodeNdjsonLine({
    protocolVersion: IPC_PROTOCOL_VERSION,
    kind: 'response',
    id: 'req-1',
    ok: true,
    result: { status: 'ok' },
  });

  const half = Math.floor(frame1.length / 2);
  framer.push(frame1.slice(0, half), {
    onMessage: (m) => decoded.push(m),
    onFrameError: (e) => errors.push(e.code),
  });
  assert.equal(decoded.length, 0);

  framer.push(`${frame1.slice(half)}not-json\n${frame2}`, {
    onMessage: (m) => decoded.push(m),
    onFrameError: (e) => errors.push(e.code),
  });

  assert.equal(decoded.length, 2);
  assert.deepEqual(errors, ['INVALID_FRAME']);
  assert.equal(framer.bufferedLength, 0);
});

test('IpcClient: handles RPC calls, error responses, ref-counted subscriptions, and backoff reconnect via LifecycleScope', async () => {
  const timerDriver = new TestTimerDriver();
  const scope = new LifecycleScope(timerDriver);
  const transport = new FakeIpcTransport();
  transport.shouldFailConnect = true;

  const client = scope.track(
    createIpcClientHandle({
      scope,
      transport,
      socketPath: '/tmp/test-nasu-island.sock',
      reconnectInitialMs: 500,
      reconnectMaxMs: 4_000,
      reconnectMultiplier: 2,
    }),
  );

  // Ref-counted subscriptions registered before daemon starts.
  const subA = client.subscribeChannel('media');
  const subB = client.subscribeChannel('media');
  assert.equal(client.getChannelRefCount('media'), 2);

  // Initial connect fails gracefully (no crash) and schedules 500ms backoff via LifecycleScope.
  assert.equal(await client.connect(), false);
  assert.equal(client.isConnected(), false);
  assert.equal(timerDriver.timeouts.size, 1);
  assert.equal([...timerDriver.timeouts.values()][0]?.delayMs, 500);

  // Second attempt also fails -> 1000ms backoff.
  timerDriver.fireNextTimeout();
  await Promise.resolve();
  assert.equal([...timerDriver.timeouts.values()][0]?.delayMs, 1000);

  // Third attempt succeeds -> replays stream.subscribe once for 'media'.
  transport.shouldFailConnect = false;
  timerDriver.fireNextTimeout();
  await Promise.resolve();
  assert.equal(client.isConnected(), true);
  assert.equal(client.getReconnectAttempt(), 0);
  const sentSubscribe = transport.writtenLines.map((line) => decodeNdjsonLine(line) as IpcRequest);
  assert.equal(
    sentSubscribe.filter((req) => req.method === 'stream.subscribe' && req.params.channel === 'media')
      .length,
    1,
  );

  // Releasing 1 of 2 refs does NOT unsubscribe; releasing 2nd sends stream.unsubscribe once.
  subA.dispose();
  subA.dispose();
  assert.equal(client.getChannelRefCount('media'), 1);
  assert.equal(
    transport.writtenLines.filter((l) => l.includes('stream.unsubscribe')).length,
    0,
  );
  subB.dispose();
  assert.equal(client.getChannelRefCount('media'), 0);
  assert.equal(
    transport.writtenLines.filter((l) => l.includes('stream.unsubscribe')).length,
    1,
  );

  // RPC success & error responses.
  const pingPromise = client.call('daemon.ping', {});
  const pingReq = decodeNdjsonLine(transport.writtenLines.at(-1)!) as IpcRequest;
  transport.pushIncoming(
    encodeNdjsonLine({
      protocolVersion: IPC_PROTOCOL_VERSION,
      kind: 'response',
      id: pingReq.id,
      ok: true,
      result: {
        status: 'ok',
        daemonVersion: '0.1.0',
        protocolVersion: IPC_PROTOCOL_VERSION,
        uptimeMs: 1234,
      },
    }),
  );
  const pingResult = await pingPromise;
  assert.equal(pingResult.status, 'ok');

  const failPromise = client.call('audio.setDefaultOutput', { outputId: 999 });
  const failReq = decodeNdjsonLine(transport.writtenLines.at(-1)!) as IpcRequest;
  transport.pushIncoming(
    encodeNdjsonLine({
      protocolVersion: IPC_PROTOCOL_VERSION,
      kind: 'response',
      id: failReq.id,
      ok: false,
      error: { code: 'NOT_FOUND', message: 'Output 999 not found' },
    }),
  );
  await assert.rejects(failPromise, (err) => err instanceof IpcRemoteError && err.ipcError.code === 'NOT_FOUND');

  // Event dispatch.
  const receivedBattery: number[] = [];
  client.onEvent('battery.state', (payload) => receivedBattery.push(payload.percentage));
  transport.pushIncoming(
    encodeNdjsonLine({
      protocolVersion: IPC_PROTOCOL_VERSION,
      kind: 'event',
      event: 'battery.state',
      payload: { percentage: 15, state: 'discharging', lowSticky: true },
    }),
  );
  assert.deepEqual(receivedBattery, [15]);

  // Connection drop schedules reconnect cleanly.
  transport.dropConnection('daemon-restart');
  assert.equal(client.isConnected(), false);
  assert.equal(timerDriver.timeouts.size, 1);

  // Idempotent dispose clears timers & connections.
  client.dispose();
  client.dispose();
  scope.dispose();
  assert.equal(scope.activeCount, 0);
  assert.equal(timerDriver.timeouts.size, 0);
});

test('GjsUnixSocketTransport: uses Gio.UnixSocketAddress.new, streams split multi-byte UTF-8 chunks without corruption, and cancels cleanly', async () => {
  const written: Uint8Array[] = [];
  const createdAddressPaths: string[] = [];
  let cancelled = false;
  let closed = false;
  let pendingReadCallback: ((source: GjsInputStreamLike, result: unknown) => void) | null = null;

  const fakeInput: GjsInputStreamLike = {
    read_bytes_async(_count, _prio, _cancellable, callback): void {
      pendingReadCallback = callback;
    },
    read_bytes_finish(result: unknown): GjsByteArrayLike {
      return { toArray: () => result as Uint8Array };
    },
  };

  class GObjectUnixSocketAddressMock {
    public readonly path: string;

    public constructor(props?: { readonly path?: string }) {
      if (typeof props !== 'object' || props === null || typeof props.path !== 'string') {
        throw new TypeError(
          'Argument to the constructor of UnixSocketAddress should be a plain JS object with properties to set',
        );
      }
      this.path = props.path;
    }

    public static new(path: string): GObjectUnixSocketAddressMock {
      createdAddressPaths.push(path);
      return new GObjectUnixSocketAddressMock({ path });
    }
  }

  // Ratchet lock: direct string constructor must throw like gjs 1.88.0 GObject.
  assert.throws(
    () =>
      new (GObjectUnixSocketAddressMock as unknown as new (path: string) => unknown)(
        '/run/user/1000/invalid.sock',
      ),
    TypeError,
  );

  const modules: GjsTransportModules = {
    GLib: {
      PRIORITY_DEFAULT: 0,
      getenv: () => '/run/user/1000',
    },
    Gio: {
      Cancellable: class {
        public cancel(): void {
          cancelled = true;
        }
        public is_cancelled(): boolean {
          return cancelled;
        }
      },
      UnixSocketAddress: GObjectUnixSocketAddressMock,
      SocketClient: class implements GjsSocketClientLike {
        public connect_async(addr: unknown, _cancellable: unknown, callback: (src: GjsSocketClientLike, res: unknown) => void): void {
          assert.ok(addr instanceof GObjectUnixSocketAddressMock);
          callback(this, 'ok');
        }
        public connect_finish(): ReturnType<GjsSocketClientLike['connect_finish']> {
          return {
            get_input_stream: () => fakeInput,
            get_output_stream: () => ({
              write_all(bytes: Uint8Array): [boolean, number] {
                written.push(bytes);
                return [true, bytes.length];
              },
              flush: () => true,
            }),
            close(): boolean {
              closed = true;
              return true;
            },
          };
        }
      },
    },
  };

  const transport = createGjsUnixSocketTransport(modules);
  const chunks: string[] = [];
  let closeReason: string | undefined;

  const conn = await transport.connect('/run/user/1000/nasu-island.sock', {
    onData: (chunk) => chunks.push(chunk),
    onClose: (reason) => {
      closeReason = reason;
    },
    onError: () => undefined,
  });

  assert.deepEqual(createdAddressPaths, ['/run/user/1000/nasu-island.sock']);

  conn.write('{"hello":"xin chào"}\n');
  assert.equal(written.length, 1);

  // Split a multi-byte Vietnamese + 4-byte emoji payload across chunk boundaries mid-codepoint.
  const vietnamesePayload =
    '{"ok":true,"lyrics":"Đêm nay trời đổ cơn mưa — Tiếng Việt nguyên vẹn 🎵"}\n';
  const encodedBytes = new TextEncoder().encode(vietnamesePayload);
  const vietWordOffset = new TextEncoder().encode(
    '{"ok":true,"lyrics":"Đêm nay trời đổ cơn mưa — Tiếng Vi',
  ).length;
  // Cut 1 byte into the 3-byte UTF-8 character 'ệ' (0xe1 0xbb 0x87), and also mid-emoji '🎵' (4-byte).
  const splitInsideVietnamese = vietWordOffset + 1;
  const emojiOffset = encodedBytes.length - 6; // inside 4-byte 🎵 before '"}\n'

  const feedChunk = (slice: Uint8Array): void => {
    const cb = pendingReadCallback;
    assert.notEqual(cb, null);
    pendingReadCallback = null;
    cb?.(fakeInput, slice);
  };

  feedChunk(encodedBytes.subarray(0, splitInsideVietnamese));
  feedChunk(encodedBytes.subarray(splitInsideVietnamese, emojiOffset));
  feedChunk(encodedBytes.subarray(emojiOffset));

  const reassembled = chunks.join('');
  assert.equal(reassembled, vietnamesePayload);
  assert.equal(reassembled.includes('\ufffd'), false);

  conn.dispose();
  conn.dispose();
  assert.equal(cancelled, true);
  assert.equal(closed, true);
  assert.equal(closeReason, 'disposed');
});

test('IpcClient: guards against connection closing immediately during connect without emitting connected=true', async () => {
  const timerDriver = new TestTimerDriver();
  const scope = new LifecycleScope(timerDriver);
  let mode: 'sync-close' | 'already-closed' = 'sync-close';
  let disposeCount = 0;
  const written: string[] = [];

  const racyTransport: IpcTransport = {
    async connect(_socketPath, callbacks): Promise<IpcTransportConnection> {
      let open = true;
      if (mode === 'sync-close') {
        open = false;
        callbacks.onClose('eof-during-connect');
      } else {
        open = false;
      }
      return {
        get isOpen(): boolean {
          return open;
        },
        write(data: string): void {
          written.push(data);
        },
        dispose(): void {
          disposeCount += 1;
          open = false;
        },
      };
    },
  };

  const client = scope.track(
    createIpcClientHandle({
      scope,
      transport: racyTransport,
      socketPath: '/tmp/test-nasu-race.sock',
      reconnectInitialMs: 500,
    }),
  );

  const connectionStates: boolean[] = [];
  client.onConnectionChange((connected) => connectionStates.push(connected));
  client.subscribeChannel('media');

  // Case 1: onClose fires synchronously before connect() resolves.
  const firstResult = await client.connect();
  assert.equal(firstResult, false);
  assert.equal(client.isConnected(), false);
  assert.equal(connectionStates.includes(true), false);
  assert.equal(written.length, 0);
  assert.equal(timerDriver.timeouts.size, 1);

  // Case 2: reconnect resolves a connection whose isOpen is already false.
  mode = 'already-closed';
  timerDriver.fireNextTimeout();
  await Promise.resolve();
  assert.equal(client.isConnected(), false);
  assert.equal(connectionStates.includes(true), false);
  assert.equal(written.length, 0);
  assert.equal(timerDriver.timeouts.size, 1);
  assert.ok(disposeCount >= 2);

  scope.dispose();
  assert.equal(scope.activeCount, 0);
  assert.equal(timerDriver.timeouts.size, 0);
});

test('Lifecycle resilience: 3 consecutive enable/disable cycles with idempotent 3x dispose leave zero leaks', async () => {
  const timerDriver = new TestTimerDriver();
  const osdManager: OsdWindowManagerLike = {
    show: () => undefined,
    showAll: () => undefined,
    hideAll: () => undefined,
  };
  const originalShow = osdManager.show;
  const originalShowAll = osdManager.showAll;

  for (let cycle = 1; cycle <= 3; cycle += 1) {
    const scope = new LifecycleScope(timerDriver);
    const bus = new SimpleIslandStateBus(DEFAULT_SETTINGS_SNAPSHOT);
    const transport = new FakeIpcTransport();
    const ipc = scope.track(
      createIpcClientHandle({
        transport,
        socketPath: `/tmp/nasu-cycle-${cycle}.sock`,
      }),
    );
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
        osdManager,
      }),
    );
    coordinator.start();
    await Promise.resolve();

    // Exercise every subsystem during this cycle.
    coordinator.handlePointerMove(960, 10);
    coordinator.setNookMode('music');
    coordinator.nook.setEditMode(true);
    coordinator.activities.handleBatteryState({
      percentage: 15,
      state: 'discharging',
      lowSticky: true,
    });
    coordinator.activities.handleBluetoothEvent({
      address: '11:22:33:44:55:66',
      name: 'WH-1000XM5',
      connected: true,
      batteryPercent: 90,
      icon: 'audio-headphones-symbolic',
    });
    coordinator.hud.showVolume(1.2, false);
    coordinator.hud.adjustBrightness(1, 'fine', 'eDP-1');
    assert.equal(coordinator.hud.isOsdIntercepted(), true);
    assert.ok(timerDriver.timeouts.size > 0);

    // Call dispose() 3 times consecutively on every controller and scope -> strictly idempotent.
    coordinator.nook.dispose();
    coordinator.nook.dispose();
    coordinator.activities.dispose();
    coordinator.activities.dispose();
    coordinator.hud.dispose();
    coordinator.hud.dispose();
    coordinator.hover.dispose();
    coordinator.hover.dispose();
    coordinator.dispose();
    coordinator.dispose();
    coordinator.dispose();
    ipc.dispose();
    ipc.dispose();
    scope.dispose();
    scope.dispose();
    scope.dispose();

    assert.equal(scope.isDisposed, true);
    assert.equal(scope.activeCount, 0);
    assert.equal(timerDriver.timeouts.size, 0);
    assert.equal(timerDriver.intervals.size, 0);
    assert.equal(registry.getMountedIds().length, 0);
    assert.equal(surfaceAdapter.isDisposed(), true);
    assert.equal(surfaceAdapter.getMountedConnectors().length, 0);
    assert.equal(osdManager.show, originalShow);
    assert.equal(osdManager.showAll, originalShowAll);
  }
});

test('IPC socket path & throttled diagnostics: prefers GLib.get_user_runtime_dir(), overrides /tmp fallback, and logs failures without swallowing', async () => {
  assert.equal(
    resolveRuntimeSocketPath(undefined, {
      PRIORITY_DEFAULT: 0,
      get_user_runtime_dir: () => '/run/user/1000',
      getenv: () => '/run/user/9999',
    }),
    '/run/user/1000/nasu-island.sock',
  );

  const createdPaths: string[] = [];
  let closed = false;
  const fakeModules: GjsTransportModules = {
    GLib: {
      PRIORITY_DEFAULT: 0,
      get_user_runtime_dir: () => '/run/user/1000',
    },
    Gio: {
      Cancellable: class {
        private cancelled = false;
        public cancel(): void {
          this.cancelled = true;
        }
        public is_cancelled(): boolean {
          return this.cancelled;
        }
      },
      UnixSocketAddress: {
        new(path: string): unknown {
          createdPaths.push(path);
          return { path };
        },
      },
      SocketClient: class implements GjsSocketClientLike {
        public connect_async(_addr: unknown, _c: unknown, cb: (src: GjsSocketClientLike, r: unknown) => void): void {
          cb(this, 'ok');
        }
        public connect_finish(): ReturnType<GjsSocketClientLike['connect_finish']> {
          return {
            get_input_stream: () => ({
              read_bytes_async: () => undefined,
              read_bytes_finish: (): GjsByteArrayLike => ({ toArray: () => new Uint8Array(0) }),
            }),
            get_output_stream: () => ({
              write_all: (bytes: Uint8Array) => [true, bytes.length] as [boolean, number],
              flush: () => true,
            }),
            close: () => {
              closed = true;
              return true;
            },
          };
        }
      },
    },
  };

  // Even if caller passed the pre-GLib /tmp fallback path, GJS transport resolves /run/user/1000/nasu-island.sock.
  const transport = createGjsUnixSocketTransport(fakeModules);
  const client = createIpcClientHandle({
    transport,
    socketPath: '/tmp/nasu-island.sock',
  });
  assert.equal(await client.connect(), true);
  assert.deepEqual(createdPaths, ['/run/user/1000/nasu-island.sock']);
  assert.equal(client.getSocketPath(), '/run/user/1000/nasu-island.sock');
  client.dispose();
  assert.equal(closed, true);

  // Throttled diagnostic logging: logs first error immediately, throttles identical repeat within 30s, logs again after 30s.
  let nowMs = 1_000;
  const logs: string[] = [];
  const failingTransport = new FakeIpcTransport();
  failingTransport.shouldFailConnect = true;
  const timerDriver = new TestTimerDriver();
  const scope = new LifecycleScope(timerDriver);
  const failingClient = scope.track(
    createIpcClientHandle({
      scope,
      transport: failingTransport,
      socketPath: '/run/user/1000/nasu-island.sock',
      logger: (msg) => logs.push(msg),
      now: () => nowMs,
    }),
  );
  assert.equal(await failingClient.connect(), false);
  assert.equal(logs.length, 1);
  assert.match(logs[0] ?? '', /connect-failed/);
  nowMs += 5_000;
  timerDriver.fireNextTimeout();
  await Promise.resolve();
  assert.equal(logs.length, 1);
  nowMs += 31_000;
  timerDriver.fireNextTimeout();
  await Promise.resolve();
  assert.equal(logs.length, 2);
  scope.dispose();
});
