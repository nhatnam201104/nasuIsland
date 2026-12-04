import { resolveDefaultSocketPath } from '../../../protocol/ts/index.js';
import type { Disposable } from '../core/lifecycle.js';

export interface IpcTransportCallbacks {
  readonly onData: (chunk: string) => void;
  readonly onClose: (reason?: string) => void;
  readonly onError: (error: Error) => void;
}

export interface IpcTransportConnection extends Disposable {
  write(data: string): void;
  readonly isOpen: boolean;
}

export interface IpcTransport {
  connect(socketPath: string, callbacks: IpcTransportCallbacks): Promise<IpcTransportConnection>;
}

export interface GjsByteArrayLike {
  toArray(): Uint8Array;
}

export interface GjsCancellableLike {
  cancel(): void;
  is_cancelled(): boolean;
}

export interface GjsInputStreamLike {
  read_bytes_async(
    count: number,
    ioPriority: number,
    cancellable: GjsCancellableLike | null,
    callback: (source: GjsInputStreamLike, result: unknown) => void,
  ): void;
  read_bytes_finish(result: unknown): GjsByteArrayLike;
}

export interface GjsOutputStreamLike {
  write_all(bytes: Uint8Array, cancellable: GjsCancellableLike | null): [boolean, number];
  flush?(cancellable: GjsCancellableLike | null): boolean;
}

export interface GjsSocketConnectionLike {
  get_input_stream(): GjsInputStreamLike;
  get_output_stream(): GjsOutputStreamLike;
  close(cancellable: GjsCancellableLike | null): boolean;
}

export interface GjsSocketClientLike {
  connect_async(
    address: unknown,
    cancellable: GjsCancellableLike | null,
    callback: (source: GjsSocketClientLike, result: unknown) => void,
  ): void;
  connect_finish(result: unknown): GjsSocketConnectionLike;
}

export interface GjsGioFacade {
  readonly SocketClient: new () => GjsSocketClientLike;
  readonly UnixSocketAddress: {
    new (path: string): unknown;
  };
  readonly Cancellable: new () => GjsCancellableLike;
}

export interface GjsGLibFacade {
  readonly PRIORITY_DEFAULT: number;
  getenv?(name: string): string | null;
}

export interface GjsTransportModules {
  readonly Gio: GjsGioFacade;
  readonly GLib: GjsGLibFacade;
}

const READ_CHUNK_BYTES = 8192;

function encodeUtf8(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    let codePoint = text.charCodeAt(i);
    if (codePoint >= 0xd800 && codePoint <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        codePoint = ((codePoint - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (codePoint < 0x80) {
      bytes.push(codePoint);
    } else if (codePoint < 0x800) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint < 0x10000) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  return Uint8Array.from(bytes);
}

function decodeUtf8(bytes: Uint8Array): string {
  let result = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i] ?? 0;
    if (b0 < 0x80) {
      result += String.fromCharCode(b0);
      i += 1;
    } else if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length) {
      const b1 = bytes[i + 1] ?? 0;
      const cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
      result += String.fromCharCode(cp);
      i += 2;
    } else if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length) {
      const b1 = bytes[i + 1] ?? 0;
      const b2 = bytes[i + 2] ?? 0;
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      result += String.fromCharCode(cp);
      i += 3;
    } else if ((b0 & 0xf8) === 0xf0 && i + 3 < bytes.length) {
      const b1 = bytes[i + 1] ?? 0;
      const b2 = bytes[i + 2] ?? 0;
      const b3 = bytes[i + 3] ?? 0;
      const cp =
        (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)) -
        0x10000;
      result += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      i += 4;
    } else {
      result += '\ufffd';
      i += 1;
    }
  }
  return result;
}

async function loadGjsTransportModules(): Promise<GjsTransportModules | null> {
  const gioSpecifier = ['gi:', '//Gio'].join('');
  const glibSpecifier = ['gi:', '//GLib'].join('');
  try {
    const gioMod = (await import(gioSpecifier)) as { default?: GjsGioFacade };
    const glibMod = (await import(glibSpecifier)) as { default?: GjsGLibFacade };
    if (!gioMod.default || !glibMod.default) {
      return null;
    }
    return { Gio: gioMod.default, GLib: glibMod.default };
  } catch {
    return null;
  }
}

export function resolveRuntimeSocketPath(explicitPath?: string, glib?: GjsGLibFacade): string {
  if (explicitPath && explicitPath.trim().length > 0) {
    return explicitPath;
  }
  const glibRuntimeDir = glib?.getenv?.('XDG_RUNTIME_DIR') ?? undefined;
  if (glibRuntimeDir) {
    return resolveDefaultSocketPath(glibRuntimeDir);
  }
  const maybeProcess = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process;
  return resolveDefaultSocketPath(maybeProcess?.env?.['XDG_RUNTIME_DIR']);
}

export function createGjsUnixSocketTransport(injectedModules?: GjsTransportModules): IpcTransport {
  let cachedModules: GjsTransportModules | null = injectedModules ?? null;

  return {
    async connect(
      socketPath: string,
      callbacks: IpcTransportCallbacks,
    ): Promise<IpcTransportConnection> {
      const modules = cachedModules ?? (await loadGjsTransportModules());
      if (!modules) {
        throw new Error(
          `Unix Domain Socket transport unavailable outside GJS runtime for "${socketPath}"`,
        );
      }
      cachedModules = modules;

      const { Gio, GLib } = modules;
      const client = new Gio.SocketClient();
      const address = new Gio.UnixSocketAddress(socketPath);
      const cancellable = new Gio.Cancellable();

      const connection = await new Promise<GjsSocketConnectionLike>((resolve, reject) => {
        try {
          client.connect_async(address, cancellable, (source, res) => {
            try {
              resolve(source.connect_finish(res));
            } catch (err) {
              reject(err instanceof Error ? err : new Error(String(err)));
            }
          });
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });

      const input = connection.get_input_stream();
      const output = connection.get_output_stream();
      let open = true;
      let closedNotified = false;

      const closeInternal = (reason?: string): void => {
        if (!open) {
          return;
        }
        open = false;
        if (!cancellable.is_cancelled()) {
          cancellable.cancel();
        }
        try {
          connection.close(null);
        } catch {
          // Ignore already-closed stream errors during teardown.
        }
        if (!closedNotified) {
          closedNotified = true;
          callbacks.onClose(reason);
        }
      };

      const scheduleRead = (): void => {
        if (!open || cancellable.is_cancelled()) {
          return;
        }
        input.read_bytes_async(
          READ_CHUNK_BYTES,
          GLib.PRIORITY_DEFAULT,
          cancellable,
          (source, res) => {
            if (!open) {
              return;
            }
            try {
              const gbytes = source.read_bytes_finish(res);
              const data = gbytes.toArray();
              if (data.length === 0) {
                closeInternal('eof');
                return;
              }
              callbacks.onData(decodeUtf8(data));
              scheduleRead();
            } catch (err) {
              if (!open || cancellable.is_cancelled()) {
                return;
              }
              const error = err instanceof Error ? err : new Error(String(err));
              callbacks.onError(error);
              closeInternal(error.message);
            }
          },
        );
      };

      scheduleRead();

      return {
        get isOpen(): boolean {
          return open;
        },
        write(data: string): void {
          if (!open) {
            throw new Error('Cannot write to a closed Unix Domain Socket connection');
          }
          const bytes = encodeUtf8(data);
          output.write_all(bytes, cancellable);
          output.flush?.(cancellable);
        },
        dispose(): void {
          closeInternal('disposed');
        },
      };
    },
  };
}
