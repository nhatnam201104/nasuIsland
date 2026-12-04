import type {
  IpcEventName,
  IpcEventPayloadMap,
  IpcMethodName,
  IpcMethodParamsMap,
  IpcMethodResultMap,
  StreamChannel,
} from '../../../protocol/ts/index.js';
import type { IpcClientHandle } from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';

export function createIpcClientHandle(): IpcClientHandle {
  const channelRefCounts = new Map<StreamChannel, number>();
  const eventListeners = new Map<IpcEventName, Set<(payload: unknown) => void>>();

  return {
    async call<M extends IpcMethodName>(
      method: M,
      _params: IpcMethodParamsMap[M],
    ): Promise<IpcMethodResultMap[M]> {
      throw new Error(`IPC transport not connected yet for method "${method}"`);
    },

    subscribeChannel(channel: StreamChannel): Disposable {
      const nextCount = (channelRefCounts.get(channel) ?? 0) + 1;
      channelRefCounts.set(channel, nextCount);
      let active = true;
      return {
        dispose: () => {
          if (!active) {
            return;
          }
          active = false;
          const remaining = (channelRefCounts.get(channel) ?? 1) - 1;
          if (remaining <= 0) {
            channelRefCounts.delete(channel);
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
      let listeners = eventListeners.get(event);
      if (!listeners) {
        listeners = new Set();
        eventListeners.set(event, listeners);
      }
      const wrapped = listener as (payload: unknown) => void;
      listeners.add(wrapped);
      return {
        dispose: () => {
          listeners?.delete(wrapped);
        },
      };
    },

    dispose(): void {
      channelRefCounts.clear();
      eventListeners.clear();
    },
  };
}
