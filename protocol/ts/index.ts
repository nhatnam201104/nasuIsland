export const IPC_PROTOCOL_VERSION = '1.0' as const;
export const IPC_SOCKET_FILENAME = 'nasu-island.sock' as const;
export const FFT_BAND_COUNT = 16 as const;
export const AUDIO_VOLUME_MIN = 0.0 as const;
export const AUDIO_VOLUME_MAX = 2.0 as const;

export const STREAM_CHANNELS = [
  'fft',
  'pulse',
  'media',
  'audio',
  'battery',
  'bluetooth',
  'downloads',
] as const;

export type StreamChannel = (typeof STREAM_CHANNELS)[number];

export const IPC_ERROR_CODES = [
  'INVALID_FRAME',
  'UNSUPPORTED_VERSION',
  'UNKNOWN_METHOD',
  'INVALID_PARAMS',
  'NOT_FOUND',
  'UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;

export type IpcErrorCode = (typeof IPC_ERROR_CODES)[number];

export interface IpcError {
  readonly code: IpcErrorCode;
  readonly message: string;
}

export interface AudioStream {
  readonly id: number;
  readonly appName: string;
  readonly mediaName: string;
  readonly volume: number;
  readonly muted: boolean;
  readonly icon?: string;
}

export interface AudioOutput {
  readonly id: number;
  readonly name: string;
  readonly description: string;
  readonly isDefault: boolean;
  readonly volume: number;
  readonly muted: boolean;
}

export const MEDIA_ACTIONS = ['play', 'pause', 'playPause', 'next', 'previous'] as const;
export type MediaAction = (typeof MEDIA_ACTIONS)[number];

export const PLAYBACK_STATUSES = ['playing', 'paused', 'stopped'] as const;
export type PlaybackStatus = (typeof PLAYBACK_STATUSES)[number];

export interface MediaPlayerState {
  readonly playerId: string;
  readonly identity: string;
  readonly playbackStatus: PlaybackStatus;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly artUrl?: string;
  readonly positionMs: number;
  readonly durationMs: number;
  readonly canControl: boolean;
}

export interface FftFrame {
  readonly timestampMs: number;
  readonly bands: readonly number[];
}

export interface LyricsLine {
  readonly timeMs: number;
  readonly text: string;
}

export const LYRICS_SOURCES = ['lrclib', 'cache', 'none'] as const;
export type LyricsSource = (typeof LYRICS_SOURCES)[number];

export interface LyricsResponse {
  readonly kind: 'lyrics.response';
  readonly syncedLines: readonly LyricsLine[];
  readonly plainLyrics?: string;
  readonly source: LyricsSource;
}

export const BATTERY_STATES = [
  'charging',
  'discharging',
  'full',
  'pending-charge',
  'pending-discharge',
  'unknown',
] as const;
export type BatteryChargeState = (typeof BATTERY_STATES)[number];

export interface BatteryState {
  readonly percentage: number;
  readonly state: BatteryChargeState;
  readonly lowSticky: boolean;
  readonly timeToEmptySec?: number;
  readonly timeToFullSec?: number;
}

export interface BluetoothDevice {
  readonly address: string;
  readonly name: string;
  readonly connected: boolean;
  readonly batteryPercent?: number;
  readonly icon: string;
}

export interface PulseSample {
  readonly timestampMs: number;
  readonly cpuPercent: number;
  readonly ramUsedMb: number;
  readonly ramTotalMb: number;
  readonly gpuPercent?: number;
  readonly netRxBps: number;
  readonly netTxBps: number;
  readonly powerWatts?: number;
}

export const DOWNLOAD_STATUSES = ['active', 'completed', 'failed', 'paused'] as const;
export type DownloadStatus = (typeof DOWNLOAD_STATUSES)[number];

export interface DownloadItem {
  readonly id: string;
  readonly fileName: string;
  readonly path: string;
  readonly bytesReceived: number;
  readonly bytesTotal?: number;
  readonly status: DownloadStatus;
  readonly updatedAtMs: number;
}

export interface IpcMethodParamsMap {
  'daemon.ping': Record<string, never>;
  'stream.subscribe': { readonly channel: StreamChannel };
  'stream.unsubscribe': { readonly channel: StreamChannel };
  'audio.listStreams': Record<string, never>;
  'audio.setStreamVolume': { readonly streamId: number; readonly volume: number };
  'audio.setStreamMuted': { readonly streamId: number; readonly muted: boolean };
  'audio.listOutputs': Record<string, never>;
  'audio.setDefaultOutput': { readonly outputId: number };
  'media.listPlayers': Record<string, never>;
  'media.control': { readonly playerId: string; readonly action: MediaAction };
  'media.seek': { readonly playerId: string; readonly positionMs: number };
  'lyrics.get': {
    readonly artist: string;
    readonly title: string;
    readonly album?: string;
    readonly durationSec?: number;
  };
  'battery.getState': Record<string, never>;
  'bluetooth.listDevices': Record<string, never>;
  'pulse.getSnapshot': Record<string, never>;
  'downloads.list': Record<string, never>;
  'tray.compressZip': { readonly paths: readonly string[]; readonly outputPath: string };
  'tray.openPath': { readonly path: string };
}

export type IpcMethodName = keyof IpcMethodParamsMap;

export const IPC_METHOD_NAMES: readonly IpcMethodName[] = [
  'daemon.ping',
  'stream.subscribe',
  'stream.unsubscribe',
  'audio.listStreams',
  'audio.setStreamVolume',
  'audio.setStreamMuted',
  'audio.listOutputs',
  'audio.setDefaultOutput',
  'media.listPlayers',
  'media.control',
  'media.seek',
  'lyrics.get',
  'battery.getState',
  'bluetooth.listDevices',
  'pulse.getSnapshot',
  'downloads.list',
  'tray.compressZip',
  'tray.openPath',
] as const;

export interface IpcMethodResultMap {
  'daemon.ping': {
    readonly status: 'ok';
    readonly daemonVersion: string;
    readonly protocolVersion: typeof IPC_PROTOCOL_VERSION;
    readonly uptimeMs: number;
  };
  'stream.subscribe': { readonly channel: StreamChannel; readonly activeCount: number };
  'stream.unsubscribe': { readonly channel: StreamChannel; readonly activeCount: number };
  'audio.listStreams': { readonly streams: readonly AudioStream[] };
  'audio.setStreamVolume': { readonly streamId: number; readonly volume: number };
  'audio.setStreamMuted': { readonly streamId: number; readonly muted: boolean };
  'audio.listOutputs': { readonly outputs: readonly AudioOutput[] };
  'audio.setDefaultOutput': { readonly outputId: number };
  'media.listPlayers': { readonly players: readonly MediaPlayerState[] };
  'media.control': { readonly playerId: string; readonly accepted: boolean };
  'media.seek': { readonly playerId: string; readonly positionMs: number };
  'lyrics.get': LyricsResponse;
  'battery.getState': BatteryState;
  'bluetooth.listDevices': { readonly devices: readonly BluetoothDevice[] };
  'pulse.getSnapshot': PulseSample;
  'downloads.list': { readonly items: readonly DownloadItem[] };
  'tray.compressZip': { readonly archivePath: string; readonly itemCount: number };
  'tray.openPath': { readonly opened: boolean };
}

export interface IpcEventPayloadMap {
  'audio.changed': {
    readonly streams: readonly AudioStream[];
    readonly outputs: readonly AudioOutput[];
  };
  'media.state': MediaPlayerState;
  'fft.frame': FftFrame;
  'battery.state': BatteryState;
  'bluetooth.event': BluetoothDevice;
  'pulse.sample': PulseSample;
  'downloads.update': { readonly items: readonly DownloadItem[] };
}

export type IpcEventName = keyof IpcEventPayloadMap;

export const IPC_EVENT_NAMES: readonly IpcEventName[] = [
  'audio.changed',
  'media.state',
  'fft.frame',
  'battery.state',
  'bluetooth.event',
  'pulse.sample',
  'downloads.update',
] as const;

export type IpcRequest<M extends IpcMethodName = IpcMethodName> = {
  [K in M]: {
    readonly protocolVersion: typeof IPC_PROTOCOL_VERSION;
    readonly kind: 'request';
    readonly id: string;
    readonly method: K;
    readonly params: IpcMethodParamsMap[K];
  };
}[M];

export type IpcSuccessResponse<T extends Record<string, unknown> = Record<string, unknown>> = {
  readonly protocolVersion: typeof IPC_PROTOCOL_VERSION;
  readonly kind: 'response';
  readonly id: string;
  readonly ok: true;
  readonly result: T;
};

export type IpcErrorResponse = {
  readonly protocolVersion: typeof IPC_PROTOCOL_VERSION;
  readonly kind: 'response';
  readonly id: string;
  readonly ok: false;
  readonly error: IpcError;
};

export type IpcResponse = IpcSuccessResponse | IpcErrorResponse;

export type IpcEvent<E extends IpcEventName = IpcEventName> = {
  [K in E]: {
    readonly protocolVersion: typeof IPC_PROTOCOL_VERSION;
    readonly kind: 'event';
    readonly event: K;
    readonly payload: IpcEventPayloadMap[K];
  };
}[E];

export type IpcMessage = IpcRequest | IpcResponse | IpcEvent;

export class IpcValidationError extends Error {
  public readonly code: IpcErrorCode;

  public constructor(code: IpcErrorCode, message: string) {
    super(message);
    this.name = 'IpcValidationError';
    this.code = code;
  }
}

export function clampAudioVolume(volume: number): number {
  if (!Number.isFinite(volume)) {
    return AUDIO_VOLUME_MIN;
  }
  return Math.min(AUDIO_VOLUME_MAX, Math.max(AUDIO_VOLUME_MIN, volume));
}

export function resolveDefaultSocketPath(xdgRuntimeDir: string | undefined): string {
  const baseDir = xdgRuntimeDir && xdgRuntimeDir.trim().length > 0 ? xdgRuntimeDir : '/tmp';
  return `${baseDir.replace(/\/+$/, '')}/${IPC_SOCKET_FILENAME}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new IpcValidationError('INVALID_PARAMS', `${field} must be a non-empty string`);
  }
  return value;
}

function assertString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new IpcValidationError('INVALID_PARAMS', `${field} must be a string`);
  }
  return value;
}

function assertBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new IpcValidationError('INVALID_PARAMS', `${field} must be a boolean`);
  }
  return value;
}

function assertNumberInRange(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new IpcValidationError('INVALID_PARAMS', `${field} must be a finite number in [${min}, ${max}]`);
  }
  return value;
}

function assertNonNegativeInt(value: unknown, field: string, min = 0): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new IpcValidationError('INVALID_PARAMS', `${field} must be an integer >= ${min}`);
  }
  return value;
}

function assertEnum<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new IpcValidationError('INVALID_PARAMS', `${field} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

function assertNoExtraKeys(obj: Record<string, unknown>, allowed: readonly string[], context: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      throw new IpcValidationError('INVALID_PARAMS', `Unexpected field "${key}" in ${context}`);
    }
  }
}

export function validateAudioStream(raw: unknown): AudioStream {
  if (!isRecord(raw)) {
    throw new IpcValidationError('INVALID_PARAMS', 'AudioStream must be an object');
  }
  assertNoExtraKeys(raw, ['id', 'appName', 'mediaName', 'volume', 'muted', 'icon'], 'AudioStream');
  const stream: AudioStream = {
    id: assertNonNegativeInt(raw['id'], 'AudioStream.id'),
    appName: assertNonEmptyString(raw['appName'], 'AudioStream.appName'),
    mediaName: assertString(raw['mediaName'], 'AudioStream.mediaName'),
    volume: assertNumberInRange(raw['volume'], 'AudioStream.volume', AUDIO_VOLUME_MIN, AUDIO_VOLUME_MAX),
    muted: assertBoolean(raw['muted'], 'AudioStream.muted'),
    ...(raw['icon'] !== undefined ? { icon: assertString(raw['icon'], 'AudioStream.icon') } : {}),
  };
  return stream;
}

export function validateAudioOutput(raw: unknown): AudioOutput {
  if (!isRecord(raw)) {
    throw new IpcValidationError('INVALID_PARAMS', 'AudioOutput must be an object');
  }
  assertNoExtraKeys(
    raw,
    ['id', 'name', 'description', 'isDefault', 'volume', 'muted'],
    'AudioOutput',
  );
  return {
    id: assertNonNegativeInt(raw['id'], 'AudioOutput.id'),
    name: assertNonEmptyString(raw['name'], 'AudioOutput.name'),
    description: assertString(raw['description'], 'AudioOutput.description'),
    isDefault: assertBoolean(raw['isDefault'], 'AudioOutput.isDefault'),
    volume: assertNumberInRange(raw['volume'], 'AudioOutput.volume', AUDIO_VOLUME_MIN, AUDIO_VOLUME_MAX),
    muted: assertBoolean(raw['muted'], 'AudioOutput.muted'),
  };
}

export function validateMediaPlayerState(raw: unknown): MediaPlayerState {
  if (!isRecord(raw)) {
    throw new IpcValidationError('INVALID_PARAMS', 'MediaPlayerState must be an object');
  }
  assertNoExtraKeys(
    raw,
    [
      'playerId',
      'identity',
      'playbackStatus',
      'title',
      'artist',
      'album',
      'artUrl',
      'positionMs',
      'durationMs',
      'canControl',
    ],
    'MediaPlayerState',
  );
  return {
    playerId: assertNonEmptyString(raw['playerId'], 'MediaPlayerState.playerId'),
    identity: assertNonEmptyString(raw['identity'], 'MediaPlayerState.identity'),
    playbackStatus: assertEnum(raw['playbackStatus'], PLAYBACK_STATUSES, 'MediaPlayerState.playbackStatus'),
    title: assertString(raw['title'], 'MediaPlayerState.title'),
    artist: assertString(raw['artist'], 'MediaPlayerState.artist'),
    album: assertString(raw['album'], 'MediaPlayerState.album'),
    ...(raw['artUrl'] !== undefined ? { artUrl: assertString(raw['artUrl'], 'MediaPlayerState.artUrl') } : {}),
    positionMs: assertNonNegativeInt(raw['positionMs'], 'MediaPlayerState.positionMs'),
    durationMs: assertNonNegativeInt(raw['durationMs'], 'MediaPlayerState.durationMs'),
    canControl: assertBoolean(raw['canControl'], 'MediaPlayerState.canControl'),
  };
}

export function validateFftFrame(raw: unknown): FftFrame {
  if (!isRecord(raw)) {
    throw new IpcValidationError('INVALID_PARAMS', 'FftFrame must be an object');
  }
  assertNoExtraKeys(raw, ['timestampMs', 'bands'], 'FftFrame');
  const rawBands = raw['bands'];
  if (!Array.isArray(rawBands) || rawBands.length !== FFT_BAND_COUNT) {
    throw new IpcValidationError('INVALID_PARAMS', `FftFrame.bands must contain exactly ${FFT_BAND_COUNT} numbers`);
  }
  const bands = rawBands.map((value, idx) => assertNumberInRange(value, `FftFrame.bands[${idx}]`, 0.0, 1.0));
  return {
    timestampMs: assertNonNegativeInt(raw['timestampMs'], 'FftFrame.timestampMs'),
    bands,
  };
}

export function validateLyricsResponse(raw: unknown): LyricsResponse {
  if (!isRecord(raw)) {
    throw new IpcValidationError('INVALID_PARAMS', 'LyricsResponse must be an object');
  }
  assertNoExtraKeys(raw, ['kind', 'syncedLines', 'plainLyrics', 'source'], 'LyricsResponse');
  if (raw['kind'] !== 'lyrics.response') {
    throw new IpcValidationError('INVALID_PARAMS', 'LyricsResponse.kind must equal "lyrics.response"');
  }
  const rawLines = raw['syncedLines'];
  if (!Array.isArray(rawLines)) {
    throw new IpcValidationError('INVALID_PARAMS', 'LyricsResponse.syncedLines must be an array');
  }
  const syncedLines: LyricsLine[] = rawLines.map((entry, idx) => {
    if (!isRecord(entry)) {
      throw new IpcValidationError('INVALID_PARAMS', `syncedLines[${idx}] must be an object`);
    }
    assertNoExtraKeys(entry, ['timeMs', 'text'], `syncedLines[${idx}]`);
    return {
      timeMs: assertNonNegativeInt(entry['timeMs'], `syncedLines[${idx}].timeMs`),
      text: assertString(entry['text'], `syncedLines[${idx}].text`),
    };
  });
  return {
    kind: 'lyrics.response',
    syncedLines,
    ...(raw['plainLyrics'] !== undefined
      ? { plainLyrics: assertString(raw['plainLyrics'], 'LyricsResponse.plainLyrics') }
      : {}),
    source: assertEnum(raw['source'], LYRICS_SOURCES, 'LyricsResponse.source'),
  };
}

export function validateBatteryState(raw: unknown): BatteryState {
  if (!isRecord(raw)) {
    throw new IpcValidationError('INVALID_PARAMS', 'BatteryState must be an object');
  }
  assertNoExtraKeys(
    raw,
    ['percentage', 'state', 'lowSticky', 'timeToEmptySec', 'timeToFullSec'],
    'BatteryState',
  );
  return {
    percentage: assertNumberInRange(raw['percentage'], 'BatteryState.percentage', 0, 100),
    state: assertEnum(raw['state'], BATTERY_STATES, 'BatteryState.state'),
    lowSticky: assertBoolean(raw['lowSticky'], 'BatteryState.lowSticky'),
    ...(raw['timeToEmptySec'] !== undefined
      ? { timeToEmptySec: assertNonNegativeInt(raw['timeToEmptySec'], 'BatteryState.timeToEmptySec') }
      : {}),
    ...(raw['timeToFullSec'] !== undefined
      ? { timeToFullSec: assertNonNegativeInt(raw['timeToFullSec'], 'BatteryState.timeToFullSec') }
      : {}),
  };
}

export function validateBluetoothDevice(raw: unknown): BluetoothDevice {
  if (!isRecord(raw)) {
    throw new IpcValidationError('INVALID_PARAMS', 'BluetoothDevice must be an object');
  }
  assertNoExtraKeys(raw, ['address', 'name', 'connected', 'batteryPercent', 'icon'], 'BluetoothDevice');
  let batteryPercent: number | undefined;
  if (raw['batteryPercent'] !== undefined) {
    const val = assertNonNegativeInt(raw['batteryPercent'], 'BluetoothDevice.batteryPercent');
    if (val > 100) {
      throw new IpcValidationError('INVALID_PARAMS', 'BluetoothDevice.batteryPercent must be <= 100');
    }
    batteryPercent = val;
  }
  return {
    address: assertNonEmptyString(raw['address'], 'BluetoothDevice.address'),
    name: assertNonEmptyString(raw['name'], 'BluetoothDevice.name'),
    connected: assertBoolean(raw['connected'], 'BluetoothDevice.connected'),
    ...(batteryPercent !== undefined ? { batteryPercent } : {}),
    icon: assertNonEmptyString(raw['icon'], 'BluetoothDevice.icon'),
  };
}

export function validatePulseSample(raw: unknown): PulseSample {
  if (!isRecord(raw)) {
    throw new IpcValidationError('INVALID_PARAMS', 'PulseSample must be an object');
  }
  assertNoExtraKeys(
    raw,
    [
      'timestampMs',
      'cpuPercent',
      'ramUsedMb',
      'ramTotalMb',
      'gpuPercent',
      'netRxBps',
      'netTxBps',
      'powerWatts',
    ],
    'PulseSample',
  );
  return {
    timestampMs: assertNonNegativeInt(raw['timestampMs'], 'PulseSample.timestampMs'),
    cpuPercent: assertNumberInRange(raw['cpuPercent'], 'PulseSample.cpuPercent', 0, 100),
    ramUsedMb: assertNonNegativeInt(raw['ramUsedMb'], 'PulseSample.ramUsedMb'),
    ramTotalMb: assertNonNegativeInt(raw['ramTotalMb'], 'PulseSample.ramTotalMb', 1),
    ...(raw['gpuPercent'] !== undefined
      ? { gpuPercent: assertNumberInRange(raw['gpuPercent'], 'PulseSample.gpuPercent', 0, 100) }
      : {}),
    netRxBps: assertNonNegativeInt(raw['netRxBps'], 'PulseSample.netRxBps'),
    netTxBps: assertNonNegativeInt(raw['netTxBps'], 'PulseSample.netTxBps'),
    ...(raw['powerWatts'] !== undefined
      ? { powerWatts: assertNumberInRange(raw['powerWatts'], 'PulseSample.powerWatts', 0, 10000) }
      : {}),
  };
}

export function validateDownloadItem(raw: unknown): DownloadItem {
  if (!isRecord(raw)) {
    throw new IpcValidationError('INVALID_PARAMS', 'DownloadItem must be an object');
  }
  assertNoExtraKeys(
    raw,
    ['id', 'fileName', 'path', 'bytesReceived', 'bytesTotal', 'status', 'updatedAtMs'],
    'DownloadItem',
  );
  return {
    id: assertNonEmptyString(raw['id'], 'DownloadItem.id'),
    fileName: assertNonEmptyString(raw['fileName'], 'DownloadItem.fileName'),
    path: assertNonEmptyString(raw['path'], 'DownloadItem.path'),
    bytesReceived: assertNonNegativeInt(raw['bytesReceived'], 'DownloadItem.bytesReceived'),
    ...(raw['bytesTotal'] !== undefined
      ? { bytesTotal: assertNonNegativeInt(raw['bytesTotal'], 'DownloadItem.bytesTotal') }
      : {}),
    status: assertEnum(raw['status'], DOWNLOAD_STATUSES, 'DownloadItem.status'),
    updatedAtMs: assertNonNegativeInt(raw['updatedAtMs'], 'DownloadItem.updatedAtMs'),
  };
}

function validateRequest(raw: Record<string, unknown>): IpcRequest {
  assertNoExtraKeys(raw, ['protocolVersion', 'kind', 'id', 'method', 'params'], 'RequestEnvelope');
  const id = assertNonEmptyString(raw['id'], 'request.id');
  const methodRaw = raw['method'];
  if (typeof methodRaw !== 'string' || !IPC_METHOD_NAMES.includes(methodRaw as IpcMethodName)) {
    throw new IpcValidationError('UNKNOWN_METHOD', `Unknown IPC method: ${String(methodRaw)}`);
  }
  const method = methodRaw as IpcMethodName;
  const params = raw['params'];
  if (!isRecord(params)) {
    throw new IpcValidationError('INVALID_PARAMS', 'request.params must be an object');
  }

  switch (method) {
    case 'daemon.ping':
    case 'audio.listStreams':
    case 'audio.listOutputs':
    case 'media.listPlayers':
    case 'battery.getState':
    case 'bluetooth.listDevices':
    case 'pulse.getSnapshot':
    case 'downloads.list':
      assertNoExtraKeys(params, [], `${method}.params`);
      return { protocolVersion: IPC_PROTOCOL_VERSION, kind: 'request', id, method, params: {} };
    case 'stream.subscribe':
    case 'stream.unsubscribe':
      assertNoExtraKeys(params, ['channel'], `${method}.params`);
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'request',
        id,
        method,
        params: { channel: assertEnum(params['channel'], STREAM_CHANNELS, `${method}.channel`) },
      };
    case 'audio.setStreamVolume':
      assertNoExtraKeys(params, ['streamId', 'volume'], `${method}.params`);
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'request',
        id,
        method,
        params: {
          streamId: assertNonNegativeInt(params['streamId'], 'audio.setStreamVolume.streamId'),
          volume: assertNumberInRange(
            params['volume'],
            'audio.setStreamVolume.volume',
            AUDIO_VOLUME_MIN,
            AUDIO_VOLUME_MAX,
          ),
        },
      };
    case 'audio.setStreamMuted':
      assertNoExtraKeys(params, ['streamId', 'muted'], `${method}.params`);
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'request',
        id,
        method,
        params: {
          streamId: assertNonNegativeInt(params['streamId'], 'audio.setStreamMuted.streamId'),
          muted: assertBoolean(params['muted'], 'audio.setStreamMuted.muted'),
        },
      };
    case 'audio.setDefaultOutput':
      assertNoExtraKeys(params, ['outputId'], `${method}.params`);
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'request',
        id,
        method,
        params: {
          outputId: assertNonNegativeInt(params['outputId'], 'audio.setDefaultOutput.outputId'),
        },
      };
    case 'media.control':
      assertNoExtraKeys(params, ['playerId', 'action'], `${method}.params`);
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'request',
        id,
        method,
        params: {
          playerId: assertNonEmptyString(params['playerId'], 'media.control.playerId'),
          action: assertEnum(params['action'], MEDIA_ACTIONS, 'media.control.action'),
        },
      };
    case 'media.seek':
      assertNoExtraKeys(params, ['playerId', 'positionMs'], `${method}.params`);
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'request',
        id,
        method,
        params: {
          playerId: assertNonEmptyString(params['playerId'], 'media.seek.playerId'),
          positionMs: assertNonNegativeInt(params['positionMs'], 'media.seek.positionMs'),
        },
      };
    case 'lyrics.get':
      assertNoExtraKeys(params, ['artist', 'title', 'album', 'durationSec'], `${method}.params`);
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'request',
        id,
        method,
        params: {
          artist: assertNonEmptyString(params['artist'], 'lyrics.get.artist'),
          title: assertNonEmptyString(params['title'], 'lyrics.get.title'),
          ...(params['album'] !== undefined ? { album: assertString(params['album'], 'lyrics.get.album') } : {}),
          ...(params['durationSec'] !== undefined
            ? { durationSec: assertNonNegativeInt(params['durationSec'], 'lyrics.get.durationSec') }
            : {}),
        },
      };
    case 'tray.compressZip': {
      assertNoExtraKeys(params, ['paths', 'outputPath'], `${method}.params`);
      const rawPaths = params['paths'];
      if (!Array.isArray(rawPaths) || rawPaths.length === 0) {
        throw new IpcValidationError('INVALID_PARAMS', 'tray.compressZip.paths must be a non-empty string array');
      }
      const paths = rawPaths.map((entry, idx) =>
        assertNonEmptyString(entry, `tray.compressZip.paths[${idx}]`),
      );
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'request',
        id,
        method,
        params: {
          paths,
          outputPath: assertNonEmptyString(params['outputPath'], 'tray.compressZip.outputPath'),
        },
      };
    }
    case 'tray.openPath':
      assertNoExtraKeys(params, ['path'], `${method}.params`);
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'request',
        id,
        method,
        params: {
          path: assertNonEmptyString(params['path'], 'tray.openPath.path'),
        },
      };
  }
}

function validateResponse(raw: Record<string, unknown>): IpcResponse {
  const id = assertNonEmptyString(raw['id'], 'response.id');
  const ok = assertBoolean(raw['ok'], 'response.ok');
  if (ok) {
    assertNoExtraKeys(raw, ['protocolVersion', 'kind', 'id', 'ok', 'result'], 'SuccessResponseEnvelope');
    const result = raw['result'];
    if (!isRecord(result)) {
      throw new IpcValidationError('INVALID_PARAMS', 'response.result must be an object');
    }
    if (result['kind'] === 'lyrics.response') {
      validateLyricsResponse(result);
    }
    return {
      protocolVersion: IPC_PROTOCOL_VERSION,
      kind: 'response',
      id,
      ok: true,
      result,
    };
  }

  assertNoExtraKeys(raw, ['protocolVersion', 'kind', 'id', 'ok', 'error'], 'ErrorResponseEnvelope');
  const errorObj = raw['error'];
  if (!isRecord(errorObj)) {
    throw new IpcValidationError('INVALID_PARAMS', 'response.error must be an object');
  }
  assertNoExtraKeys(errorObj, ['code', 'message'], 'IpcError');
  return {
    protocolVersion: IPC_PROTOCOL_VERSION,
    kind: 'response',
    id,
    ok: false,
    error: {
      code: assertEnum(errorObj['code'], IPC_ERROR_CODES, 'response.error.code'),
      message: assertNonEmptyString(errorObj['message'], 'response.error.message'),
    },
  };
}

function validateEvent(raw: Record<string, unknown>): IpcEvent {
  assertNoExtraKeys(raw, ['protocolVersion', 'kind', 'event', 'payload'], 'EventEnvelope');
  const event = assertEnum(raw['event'], IPC_EVENT_NAMES, 'event.event');
  const payload = raw['payload'];
  if (!isRecord(payload)) {
    throw new IpcValidationError('INVALID_PARAMS', 'event.payload must be an object');
  }

  switch (event) {
    case 'audio.changed': {
      assertNoExtraKeys(payload, ['streams', 'outputs'], 'audio.changed.payload');
      if (!Array.isArray(payload['streams']) || !Array.isArray(payload['outputs'])) {
        throw new IpcValidationError('INVALID_PARAMS', 'audio.changed requires streams and outputs arrays');
      }
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'event',
        event,
        payload: {
          streams: payload['streams'].map(validateAudioStream),
          outputs: payload['outputs'].map(validateAudioOutput),
        },
      };
    }
    case 'media.state':
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'event',
        event,
        payload: validateMediaPlayerState(payload),
      };
    case 'fft.frame':
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'event',
        event,
        payload: validateFftFrame(payload),
      };
    case 'battery.state':
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'event',
        event,
        payload: validateBatteryState(payload),
      };
    case 'bluetooth.event':
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'event',
        event,
        payload: validateBluetoothDevice(payload),
      };
    case 'pulse.sample':
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'event',
        event,
        payload: validatePulseSample(payload),
      };
    case 'downloads.update': {
      assertNoExtraKeys(payload, ['items'], 'downloads.update.payload');
      if (!Array.isArray(payload['items'])) {
        throw new IpcValidationError('INVALID_PARAMS', 'downloads.update.items must be an array');
      }
      return {
        protocolVersion: IPC_PROTOCOL_VERSION,
        kind: 'event',
        event,
        payload: {
          items: payload['items'].map(validateDownloadItem),
        },
      };
    }
  }
}

export function validateIpcMessage(raw: unknown): IpcMessage {
  if (!isRecord(raw)) {
    throw new IpcValidationError('INVALID_FRAME', 'IPC message must be a JSON object');
  }
  if (raw['protocolVersion'] !== IPC_PROTOCOL_VERSION) {
    throw new IpcValidationError(
      'UNSUPPORTED_VERSION',
      `Unsupported protocolVersion: ${String(raw['protocolVersion'])}`,
    );
  }
  const kind = raw['kind'];
  if (kind === 'request') {
    return validateRequest(raw);
  }
  if (kind === 'response') {
    return validateResponse(raw);
  }
  if (kind === 'event') {
    return validateEvent(raw);
  }
  throw new IpcValidationError('INVALID_FRAME', `Unknown IPC envelope kind: ${String(kind)}`);
}

export function encodeNdjsonLine(message: IpcMessage): string {
  const validated = validateIpcMessage(message);
  return `${JSON.stringify(validated)}\n`;
}

export function decodeNdjsonLine(line: string): IpcMessage {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    throw new IpcValidationError('INVALID_FRAME', 'NDJSON frame must not be empty');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new IpcValidationError('INVALID_FRAME', `Malformed JSON frame: ${detail}`);
  }
  return validateIpcMessage(parsed);
}
