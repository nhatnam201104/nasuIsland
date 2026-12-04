import {
  decodeNdjsonLine,
  IpcValidationError,
  type IpcMessage,
} from '../../../protocol/ts/index.js';

export const DEFAULT_MAX_LINE_BYTES = 1024 * 1024;

export interface NdjsonFramerHandlers {
  readonly onMessage: (message: IpcMessage) => void;
  readonly onFrameError?: (error: IpcValidationError, rawLine: string) => void;
}

export class NdjsonLineFramer {
  private buffer = '';
  private readonly maxLineBytes: number;

  public constructor(maxLineBytes: number = DEFAULT_MAX_LINE_BYTES) {
    if (!Number.isInteger(maxLineBytes) || maxLineBytes <= 0) {
      throw new RangeError(`maxLineBytes must be a positive integer, received ${maxLineBytes}`);
    }
    this.maxLineBytes = maxLineBytes;
  }

  public get bufferedLength(): number {
    return this.buffer.length;
  }

  public push(chunk: string, handlers: NdjsonFramerHandlers): number {
    if (chunk.length === 0) {
      return 0;
    }

    this.buffer += chunk;
    let decodedCount = 0;

    while (true) {
      const newlineIndex = this.buffer.indexOf('\n');
      if (newlineIndex === -1) {
        if (this.buffer.length > this.maxLineBytes) {
          const overflowed = this.buffer;
          this.buffer = '';
          handlers.onFrameError?.(
            new IpcValidationError(
              'INVALID_FRAME',
              `NDJSON frame exceeded maximum length of ${this.maxLineBytes} bytes`,
            ),
            overflowed,
          );
        }
        break;
      }

      const rawLine = this.buffer.slice(0, newlineIndex).replace(/\r$/, '');
      this.buffer = this.buffer.slice(newlineIndex + 1);

      if (rawLine.trim().length === 0) {
        continue;
      }

      if (rawLine.length > this.maxLineBytes) {
        handlers.onFrameError?.(
          new IpcValidationError(
            'INVALID_FRAME',
            `NDJSON frame exceeded maximum length of ${this.maxLineBytes} bytes`,
          ),
          rawLine,
        );
        continue;
      }

      try {
        const message = decodeNdjsonLine(rawLine);
        decodedCount += 1;
        handlers.onMessage(message);
      } catch (err) {
        const validationError =
          err instanceof IpcValidationError
            ? err
            : new IpcValidationError(
                'INVALID_FRAME',
                err instanceof Error ? err.message : String(err),
              );
        handlers.onFrameError?.(validationError, rawLine);
      }
    }

    return decodedCount;
  }

  public flush(handlers: NdjsonFramerHandlers): number {
    if (this.buffer.trim().length === 0) {
      this.buffer = '';
      return 0;
    }
    const trailing = this.buffer;
    this.buffer = '';
    return this.push(`${trailing}\n`, handlers);
  }

  public reset(): void {
    this.buffer = '';
  }
}
