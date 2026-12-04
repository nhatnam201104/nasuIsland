import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  AUDIO_VOLUME_MAX,
  AUDIO_VOLUME_MIN,
  IPC_PROTOCOL_VERSION,
  IpcValidationError,
  clampAudioVolume,
  decodeNdjsonLine,
  encodeNdjsonLine,
  resolveDefaultSocketPath,
  validateIpcMessage,
} from '../../../protocol/ts/index.js';

const FIXTURES_DIR = path.resolve(process.cwd(), 'protocol', 'fixtures');

test('protocol fixtures: all JSON fixtures decode, validate, and round-trip via NDJSON', () => {
  const files = fs
    .readdirSync(FIXTURES_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort();

  assert.ok(files.length >= 7, `Expected at least 7 fixture files, found ${files.length}`);

  let totalMessages = 0;
  for (const file of files) {
    const raw = fs.readFileSync(path.join(FIXTURES_DIR, file), 'utf8');
    const entries: unknown = JSON.parse(raw);
    assert.ok(Array.isArray(entries), `${file} must contain a JSON array`);
    assert.ok(entries.length > 0, `${file} must not be empty`);

    for (const entry of entries) {
      const validated = validateIpcMessage(entry);
      const line = encodeNdjsonLine(validated);
      assert.ok(line.endsWith('\n'), 'NDJSON line must end with newline');
      const roundTripped = decodeNdjsonLine(line);
      assert.deepEqual(roundTripped, validated, `Round-trip mismatch in ${file}`);
      totalMessages += 1;
    }
  }

  assert.ok(totalMessages >= 20, `Expected at least 20 validated fixture messages, got ${totalMessages}`);
});

test('protocol invariants: rejects bad version, out-of-range volume, wrong FFT band count, and malformed JSON', () => {
  assert.throws(
    () =>
      validateIpcMessage({
        protocolVersion: '2.0',
        kind: 'request',
        id: 'req-1',
        method: 'daemon.ping',
        params: {},
      }),
    (err: unknown) => err instanceof IpcValidationError && err.code === 'UNSUPPORTED_VERSION',
  );

  assert.throws(
    () =>
      validateIpcMessage({
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'request',
        id: 'req-2',
        method: 'audio.setStreamVolume',
        params: { streamId: 1, volume: 2.5 },
      }),
    (err: unknown) => err instanceof IpcValidationError && err.code === 'INVALID_PARAMS',
  );

  assert.throws(
    () =>
      validateIpcMessage({
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'event',
        event: 'fft.frame',
        payload: { timestampMs: 100, bands: [0.1, 0.2, 0.3] },
      }),
    (err: unknown) => err instanceof IpcValidationError && err.code === 'INVALID_PARAMS',
  );

  assert.throws(
    () =>
      validateIpcMessage({
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'request',
        id: 'req-3',
        method: 'unknown.command',
        params: {},
      }),
    (err: unknown) => err instanceof IpcValidationError && err.code === 'UNKNOWN_METHOD',
  );

  assert.throws(
    () => decodeNdjsonLine('{not-valid-json'),
    (err: unknown) => err instanceof IpcValidationError && err.code === 'INVALID_FRAME',
  );
});

test('protocol helpers: clamps volume to [0.0, 2.0] and resolves default socket path', () => {
  assert.equal(clampAudioVolume(-0.5), AUDIO_VOLUME_MIN);
  assert.equal(clampAudioVolume(1.35), 1.35);
  assert.equal(clampAudioVolume(5.0), AUDIO_VOLUME_MAX);
  assert.equal(clampAudioVolume(Number.NaN), AUDIO_VOLUME_MIN);

  assert.equal(resolveDefaultSocketPath('/run/user/1000/'), '/run/user/1000/nasu-island.sock');
  assert.equal(resolveDefaultSocketPath(undefined), '/tmp/nasu-island.sock');
});
