import {
  AUDIO_VOLUME_MAX,
  AUDIO_VOLUME_MIN,
  clampAudioVolume,
} from '../../../protocol/ts/index.js';

export const VOLUME_PILL_COUNT = 16 as const;
export const VOLUME_NORMAL_MAX = 1.0 as const;
export const BRIGHTNESS_COARSE_STEP = 1 / 16;
export const BRIGHTNESS_FINE_STEP = 1 / 64;
export const HUD_DEFAULT_HIDE_DELAY_MS = 1_800;

export type BrightnessPrecision = 'coarse' | 'fine';
export type VolumeWarningLevel = 'none' | 'boost-overflow';

export interface VolumePillState {
  readonly index: number;
  readonly active: boolean;
  readonly overflow: boolean;
}

export interface VolumeHudState {
  readonly kind: 'volume';
  readonly level: number;
  readonly muted: boolean;
  readonly displayPercent: number;
  readonly isBoosted: boolean;
  readonly overflowPercent: number;
  readonly warning: VolumeWarningLevel;
  readonly pills: readonly VolumePillState[];
  readonly activePillCount: number;
  readonly outputLabel?: string;
}

export interface BrightnessHudState {
  readonly kind: 'brightness';
  readonly level: number;
  readonly displayPercent: number;
  readonly precision: BrightnessPrecision;
  readonly stepSize: number;
  readonly coarseUnits16: number;
  readonly fineUnits64: number;
  readonly monitorConnector?: string;
}

export type SystemHudState = VolumeHudState | BrightnessHudState;

export function clampBrightness(level: number): number {
  if (!Number.isFinite(level)) {
    return 0;
  }
  return Math.max(0, Math.min(1, level));
}

export function snapBrightnessToFineGrid(level: number): number {
  const clamped = clampBrightness(level);
  return Math.round(clamped * 64) / 64;
}

export function stepBrightness(
  current: number,
  direction: 1 | -1,
  precision: BrightnessPrecision = 'coarse',
): number {
  const step = precision === 'fine' ? BRIGHTNESS_FINE_STEP : BRIGHTNESS_COARSE_STEP;
  const base = clampBrightness(current);
  return snapBrightnessToFineGrid(base + direction * step);
}

export function computeVolumeHudState(
  rawLevel: number,
  muted: boolean = false,
  outputLabel?: string,
): VolumeHudState {
  const level = clampAudioVolume(rawLevel);
  const effectiveLevel = muted ? AUDIO_VOLUME_MIN : level;
  const isBoosted = !muted && level > VOLUME_NORMAL_MAX;
  const overflowRatio = isBoosted
    ? Math.min(1, (level - VOLUME_NORMAL_MAX) / Math.max(0.01, AUDIO_VOLUME_MAX - VOLUME_NORMAL_MAX))
    : 0;
  const overflowPillCount = isBoosted
    ? Math.max(1, Math.min(VOLUME_PILL_COUNT, Math.ceil(overflowRatio * VOLUME_PILL_COUNT)))
    : 0;

  const activePillCount = muted
    ? 0
    : isBoosted
      ? VOLUME_PILL_COUNT
      : Math.min(VOLUME_PILL_COUNT, Math.round((effectiveLevel / VOLUME_NORMAL_MAX) * VOLUME_PILL_COUNT));

  const pills: VolumePillState[] = [];
  for (let index = 0; index < VOLUME_PILL_COUNT; index += 1) {
    const active = index < activePillCount;
    const overflow = isBoosted && index >= VOLUME_PILL_COUNT - overflowPillCount;
    pills.push({ index, active, overflow });
  }

  return {
    kind: 'volume',
    level,
    muted,
    displayPercent: muted ? 0 : Math.round(level * 100),
    isBoosted,
    overflowPercent: isBoosted ? Math.round((level - VOLUME_NORMAL_MAX) * 100) : 0,
    warning: isBoosted ? 'boost-overflow' : 'none',
    pills,
    activePillCount,
    ...(outputLabel !== undefined ? { outputLabel } : {}),
  };
}

export function computeBrightnessHudState(
  rawLevel: number,
  precision: BrightnessPrecision = 'coarse',
  monitorConnector?: string,
): BrightnessHudState {
  const level = snapBrightnessToFineGrid(rawLevel);
  return {
    kind: 'brightness',
    level,
    displayPercent: Math.round(level * 100),
    precision,
    stepSize: precision === 'fine' ? BRIGHTNESS_FINE_STEP : BRIGHTNESS_COARSE_STEP,
    coarseUnits16: Math.round(level * 16),
    fineUnits64: Math.round(level * 64),
    ...(monitorConnector !== undefined ? { monitorConnector } : {}),
  };
}
