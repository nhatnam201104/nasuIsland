import {
  encodeNdjsonLine,
  IPC_PROTOCOL_VERSION,
  validateIpcMessage,
  type IpcError,
  type IpcEvent,
  type IpcEventName,
  type IpcEventPayloadMap,
  type IpcMessage,
  type IpcMethodName,
  type IpcMethodParamsMap,
  type IpcMethodResultMap,
  type IpcValidationError,
  type StreamChannel,
} from '../../../protocol/ts/index.js';
import type { IpcClientHandle } from '../contracts.js';
import type { Disposable, LifecycleScope } from '../core/lifecycle.js';
import { NdjsonLineFramer } from './framing.js';
import {
  createGjsUnixSocketTransport,
  resolveRuntimeSocketPath,
  type IpcTransport,
  type IpcTransportConnection,
} from './transport.js';

export {
  DEFAULT_MAX_LINE_BYTES,
  NdjsonLineFramer,
  type NdjsonFramerHandlers,
} from './framing.js';
export {
  createGjsUnixSocketTransport,
  createUtf8StreamDecoder,
  resolveRuntimeSocketPath,
  type GjsByteArrayLike,
  type GjsCancellableLike,
  type GjsGioFacade,
  type GjsGLibFacade,
  type GjsInputStreamLike,
  type GjsOutputStreamLike,
  type GjsSocketClientLike,
  type GjsSocketConnectionLike,
  type GjsTransportModules,
  type IpcTransport,
  type IpcTransportCallbacks,
  type IpcTransportConnection,
  type Utf8StreamDecoder,
} from './transport.js';

export const DEFAULT_RECONNECT_INITIAL_MS = 500;
export const DEFAULT_RECONNECT_MAX_MS = 15_000;
export const DEFAULT_RECONNECT_MULTIPLIER = 2;
export const DEFAULT_REQUEST_TIMEOUT_MS = 5_000;

export class IpcRemoteError extends Error {
  public readonly ipcError: IpcError;

  public constructor(ipcError: IpcError) {
    super(`IPC ${ipcError.code}: ${ipcError.message}`);
    this.name = 'IpcRemoteError';
    this.ipcError = ipcError;
  }
}

export interface IpcClientOptions {
  readonly scope?: LifecycleScope;
  readonly transport?: IpcTransport;
  readonly socketPath?: string;
  readonly reconnectInitialMs?: number;
  readonly reconnectMaxMs?: number;
  readonly reconnectMultiplier?: number;
  readonly requestTimeoutMs?: number;
  readonly onFrameError?: (error: IpcValidationError, rawLine: string) => void;
  readonly logger?: (message: string) => void;
  readonly now?: () => number;
}

export interface NasuIpcClient extends IpcClientHandle {
  attachLifecycle(scope: LifecycleScope): void;
  connect(): Promise<boolean>;
  disconnect(): void;
  isConnected(): boolean;
  getSocketPath(): string;
  getChannelRefCount(channel: StreamChannel): number;
  getActiveChannels(): readonly StreamChannel[];
  getReconnectAttempt(): number;
  onConnectionChange(listener: (connected: boolean) => void): Disposable;
  onAnyEvent(listener: (event: IpcEvent) => void): Disposable;
}

interface PendingRequest {
  readonly method: IpcMethodName;
  readonly resolve: (result: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly timeoutHandle: number | null;
}

export function isNasuIpcClient(handle: IpcClientHandle): handle is NasuIpcClient {
  return (
    typeof (handle as Partial<NasuIpcClient>).attachLifecycle === 'function' &&
    typeof (handle as Partial<NasuIpcClient>).connect === 'function'
  );
}

const IPC_LOG_THROTTLE_MS = 30_000;

export function createIpcClientHandle(options: IpcClientOptions = {}): NasuIpcClient {
  const transport = options.transport ?? createGjsUnixSocketTransport();
  let socketPath = resolveRuntimeSocketPath(options.socketPath);
  const reconnectInitialMs = options.reconnectInitialMs ?? DEFAULT_RECONNECT_INITIAL_MS;
  const reconnectMaxMs = options.reconnectMaxMs ?? DEFAULT_RECONNECT_MAX_MS;
  const reconnectMultiplier = options.reconnectMultiplier ?? DEFAULT_RECONNECT_MULTIPLIER;
  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const now = options.now ?? (() => Date.now());
  const emitWarning =
    options.logger ??
    ((message: string) => {
      console.warn('[nasuIsland]', message);
    });

  let lastLoggedKey = '';
  let lastLoggedAtMs = -Infinity;

  const logThrottledWarn = (category: string, detail: string): void => {
    const key = `${category}:${detail}`;
    const currentMs = now();
    if (key === lastLoggedKey && currentMs - lastLoggedAtMs < IPC_LOG_THROTTLE_MS) {
      return;
    }
    lastLoggedKey = key;
    lastLoggedAtMs = currentMs;
    emitWarning(`IPC ${category} (${socketPath}): ${detail}`);
  };

  const framer = new NdjsonLineFramer();
  const channelRefCounts = new Map<StreamChannel, number>();
  const eventListeners = new Map<IpcEventName, Set<(payload: unknown) => void>>();
  const anyEventListeners = new Set<(event: IpcEvent) => void>();
  const connectionListeners = new Set<(connected: boolean) => void>();
  const pendingRequests = new Map<string, PendingRequest>();

  let ownScope: LifecycleScope | null = options.scope ? options.scope.createChild() : null;
  let activeConnection: IpcTransportConnection | null = null;
  let connectingPromise: Promise<boolean> | null = null;
  let reconnectTimerHandle: number | null = null;
  let reconnectAttempt = 0;
  let nextRequestSeq = 1;
  let connected = false;
  let disposed = false;
  let shouldMaintainConnection = false;

  const cancelReconnectTimer = (): void => {
    if (reconnectTimerHandle !== null && ownScope && !ownScope.isDisposed) {
      ownScope.removeTimeout(reconnectTimerHandle);
    }
    reconnectTimerHandle = null;
  };

  const notifyConnection = (nextConnected: boolean): void => {
    if (connected === nextConnected) {
      return;
    }
    connected = nextConnected;
    for (const listener of [...connectionListeners]) {
      listener(nextConnected);
    }
  };

  const rejectAllPending = (reason: Error): void => {
    for (const [id, entry] of [...pendingRequests.entries()]) {
      pendingRequests.delete(id);
      if (entry.timeoutHandle !== null && ownScope && !ownScope.isDisposed) {
        ownScope.removeTimeout(entry.timeoutHandle);
      }
      entry.reject(reason);
    }
  };

  const sendFireAndForget = <M extends IpcMethodName>(
    method: M,
    params: IpcMethodParamsMap[M],
  ): void => {
    if (disposed || !activeConnection || !activeConnection.isOpen) {
      return;
    }
    const id = `req-${nextRequestSeq++}`;
    const request = validateIpcMessage({
      protocolVersion: IPC_PROTOCOL_VERSION,
      kind: 'request',
      id,
      method,
      params,
    });
    try {
      activeConnection.write(encodeNdjsonLine(request));
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      logThrottledWarn('write-error', detail);
      // Transport errors are handled by connection close & reconnect loop.
    }
  };

  const handleDecodedMessage = (message: IpcMessage): void => {
    if (disposed) {
      return;
    }
    if (message.kind === 'response') {
      const pending = pendingRequests.get(message.id);
      if (!pending) {
        return;
      }
      pendingRequests.delete(message.id);
      if (pending.timeoutHandle !== null && ownScope && !ownScope.isDisposed) {
        ownScope.removeTimeout(pending.timeoutHandle);
      }
      if (message.ok) {
        pending.resolve(message.result);
      } else {
        pending.reject(new IpcRemoteError(message.error));
      }
      return;
    }

    if (message.kind === 'event') {
      for (const anyListener of [...anyEventListeners]) {
        anyListener(message);
      }
      const listeners = eventListeners.get(message.event);
      if (!listeners) {
        return;
      }
      for (const listener of [...listeners]) {
        listener(message.payload);
      }
    }
  };

  const scheduleReconnect = (): void => {
    if (disposed || !shouldMaintainConnection || reconnectTimerHandle !== null) {
      return;
    }
    if (!ownScope || ownScope.isDisposed) {
      return;
    }
    const exponent = Math.max(0, reconnectAttempt);
    const delayMs = Math.min(
      reconnectMaxMs,
      Math.round(reconnectInitialMs * Math.pow(reconnectMultiplier, exponent)),
    );
    reconnectAttempt += 1;

    try {
      reconnectTimerHandle = ownScope.addTimeout(delayMs, () => {
        reconnectTimerHandle = null;
        if (!disposed && shouldMaintainConnection) {
          void connect();
        }
      });
    } catch {
      // Scope has no timer driver or was disposed; stay gracefully disconnected.
      reconnectTimerHandle = null;
    }
  };

  const replayChannelSubscriptions = (): void => {
    for (const [channel, count] of channelRefCounts.entries()) {
      if (count > 0) {
        sendFireAndForget('stream.subscribe', { channel });
      }
    }
  };

  const handleConnectionDrop = (reason?: string): void => {
    activeConnection = null;
    framer.reset();
    notifyConnection(false);
    rejectAllPending(new Error(`IPC connection closed${reason ? `: ${reason}` : ''}`));
    if (!disposed && shouldMaintainConnection) {
      scheduleReconnect();
    }
  };

  const connect = async (): Promise<boolean> => {
    if (disposed) {
      return false;
    }
    shouldMaintainConnection = true;
    if (activeConnection && activeConnection.isOpen) {
      return true;
    }
    if (connectingPromise) {
      return connectingPromise;
    }

    cancelReconnectTimer();
    const attempt = (async (): Promise<boolean> => {
      try {
        let establishedConnection: IpcTransportConnection | null = null;
        let closedBeforeAttach = false;
        let earlyCloseReason: string | undefined;

        const connection = await transport.connect(socketPath, {
          onData(chunk: string): void {
            if (disposed) {
              return;
            }
            framer.push(chunk, {
              onMessage: handleDecodedMessage,
              onFrameError(error, rawLine): void {
                logThrottledWarn('frame-error', `${error.code}: ${error.message}`);
                options.onFrameError?.(error, rawLine);
              },
            });
          },
          onClose(reason?: string): void {
            if (!establishedConnection || activeConnection !== establishedConnection) {
              closedBeforeAttach = true;
              earlyCloseReason = reason;
              return;
            }
            handleConnectionDrop(reason);
          },
          onError(error: Error): void {
            logThrottledWarn('stream-error', error.message);
            if (!establishedConnection || activeConnection !== establishedConnection) {
              return;
            }
            establishedConnection.dispose();
          },
        });

        if (connection.resolvedSocketPath && connection.resolvedSocketPath.trim().length > 0) {
          socketPath = connection.resolvedSocketPath.trim();
        }

        if (disposed) {
          connection.dispose();
          return false;
        }

        if (!connection.isOpen || closedBeforeAttach) {
          connection.dispose();
          handleConnectionDrop(earlyCloseReason ?? 'closed during connect');
          return false;
        }

        establishedConnection = connection;
        activeConnection = connection;
        reconnectAttempt = 0;
        lastLoggedKey = '';
        notifyConnection(true);
        replayChannelSubscriptions();
        return true;
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        logThrottledWarn('connect-failed', detail);
        notifyConnection(false);
        scheduleReconnect();
        return false;
      } finally {
        connectingPromise = null;
      }
    })();

    connectingPromise = attempt;
    return attempt;
  };

  const disconnect = (): void => {
    shouldMaintainConnection = false;
    cancelReconnectTimer();
    const conn = activeConnection;
    activeConnection = null;
    if (conn) {
      conn.dispose();
    }
    framer.reset();
    notifyConnection(false);
    rejectAllPending(new Error('IPC client disconnected'));
  };

  const attachLifecycle = (scope: LifecycleScope): void => {
    if (disposed || scope.isDisposed) {
      return;
    }
    if (ownScope && !ownScope.isDisposed) {
      return;
    }
    ownScope = scope.createChild();
    ownScope.onDispose(() => {
      client.dispose();
    });
  };

  if (ownScope) {
    ownScope.onDispose(() => {
      client.dispose();
    });
  }

  const client: NasuIpcClient = {
    attachLifecycle,
    connect,
    disconnect,

    isConnected(): boolean {
      return connected && activeConnection !== null && activeConnection.isOpen;
    },

    getSocketPath(): string {
      return socketPath;
    },

    getChannelRefCount(channel: StreamChannel): number {
      return channelRefCounts.get(channel) ?? 0;
    },

    getActiveChannels(): readonly StreamChannel[] {
      return [...channelRefCounts.keys()];
    },

    getReconnectAttempt(): number {
      return reconnectAttempt;
    },

    onConnectionChange(listener: (isConn: boolean) => void): Disposable {
      if (disposed) {
        return { dispose: () => undefined };
      }
      connectionListeners.add(listener);
      let active = true;
      return {
        dispose: () => {
          if (!active) {
            return;
          }
          active = false;
          connectionListeners.delete(listener);
        },
      };
    },

    onAnyEvent(listener: (event: IpcEvent) => void): Disposable {
      if (disposed) {
        return { dispose: () => undefined };
      }
      anyEventListeners.add(listener);
      let active = true;
      return {
        dispose: () => {
          if (!active) {
            return;
          }
          active = false;
          anyEventListeners.delete(listener);
        },
      };
    },

    async call<M extends IpcMethodName>(
      method: M,
      params: IpcMethodParamsMap[M],
    ): Promise<IpcMethodResultMap[M]> {
      if (disposed) {
        throw new Error(`IPC client is disposed; cannot call "${method}"`);
      }
      if (!activeConnection || !activeConnection.isOpen) {
        throw new Error(`IPC transport is not connected for method "${method}"`);
      }

      const id = `req-${nextRequestSeq++}`;
      const request = validateIpcMessage({
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'request',
        id,
        method,
        params,
      });
      const encoded = encodeNdjsonLine(request);

      return new Promise<IpcMethodResultMap[M]>((resolve, reject) => {
        let timeoutHandle: number | null = null;
        if (ownScope && !ownScope.isDisposed && requestTimeoutMs > 0) {
          try {
            timeoutHandle = ownScope.addTimeout(requestTimeoutMs, () => {
              const entry = pendingRequests.get(id);
              if (!entry) {
                return;
              }
              pendingRequests.delete(id);
              entry.reject(new Error(`IPC request "${method}" (${id}) timed out after ${requestTimeoutMs}ms`));
            });
          } catch {
            // TimerDriver may be omitted in unit tests without timeouts.
            timeoutHandle = null;
          }
        }

        pendingRequests.set(id, {
          method,
          resolve: resolve as (result: unknown) => void,
          reject,
          timeoutHandle,
        });

        try {
          activeConnection?.write(encoded);
        } catch (err) {
          pendingRequests.delete(id);
          if (timeoutHandle !== null && ownScope && !ownScope.isDisposed) {
            ownScope.removeTimeout(timeoutHandle);
          }
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    },

    subscribeChannel(channel: StreamChannel): Disposable {
      if (disposed) {
        return { dispose: () => undefined };
      }
      const previous = channelRefCounts.get(channel) ?? 0;
      const nextCount = previous + 1;
      channelRefCounts.set(channel, nextCount);
      if (previous === 0) {
        sendFireAndForget('stream.subscribe', { channel });
      }

      let active = true;
      return {
        dispose: () => {
          if (!active) {
            return;
          }
          active = false;
          if (disposed) {
            return;
          }
          const remaining = (channelRefCounts.get(channel) ?? 1) - 1;
          if (remaining <= 0) {
            channelRefCounts.delete(channel);
            sendFireAndForget('stream.unsubscribe', { channel });
          } else {
            channelRefCounts.set(channel, remaining);
          }
        },
      };
    },

    onEvent<E extends IpcEventName>(
      event: E,
      listener: (payload: IpcEventPayloadMap[E]) => void,
    ): Disposable {
      if (disposed) {
        return { dispose: () => undefined };
      }
      let listeners = eventListeners.get(event);
      if (!listeners) {
        listeners = new Set();
        eventListeners.set(event, listeners);
      }
      const wrapped = listener as (payload: unknown) => void;
      listeners.add(wrapped);
      let active = true;
      return {
        dispose: () => {
          if (!active) {
            return;
          }
          active = false;
          listeners?.delete(wrapped);
        },
      };
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      if (activeConnection && activeConnection.isOpen) {
        for (const channel of [...channelRefCounts.keys()]) {
          sendFireAndForget('stream.unsubscribe', { channel });
        }
      }
      disposed = true;
      shouldMaintainConnection = false;
      cancelReconnectTimer();

      const conn = activeConnection;
      activeConnection = null;
      if (conn) {
        conn.dispose();
      }

      framer.reset();
      rejectAllPending(new Error('IPC client disposed'));
      channelRefCounts.clear();
      eventListeners.clear();
      anyEventListeners.clear();
      notifyConnection(false);
      connectionListeners.clear();

      const scopeToDispose = ownScope;
      ownScope = null;
      if (scopeToDispose && !scopeToDispose.isDisposed) {
        scopeToDispose.dispose();
      }
    },
  };

  return client;
}
