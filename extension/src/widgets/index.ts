import type { WidgetPlugin, WidgetRegistryContract } from '../contracts.js';
import {
  BLUETOOTH_WIDGET_ID,
  createBluetoothWidgetPlugin,
  type BluetoothWidgetOptions,
} from './bluetooth.js';
import {
  FILE_TRAY_WIDGET_ID,
  createFileTrayWidgetPlugin,
  type FileTrayWidgetOptions,
} from './file-tray.js';
import {
  LYRICS_WIDGET_ID,
  MEDIA_WIDGET_ID,
  createLyricsWidgetPlugin,
  createMediaWidgetPlugin,
} from './media-lyrics.js';
import {
  SYSTEM_PULSE_WIDGET_ID,
  createSystemPulseWidgetPlugin,
} from './system-pulse.js';
import {
  TIMER_WIDGET_ID,
  createTimerPomodoroWidgetPlugin,
  type TimerWidgetPluginOptions,
} from './timer-pomodoro.js';
import {
  VOLUME_MIXER_WIDGET_ID,
  createVolumeMixerWidgetPlugin,
} from './volume-mixer.js';

export * from './theme.js';
export * from './media-lyrics.js';
export * from './volume-mixer.js';
export * from './system-pulse.js';
export * from './file-tray.js';
export * from './timer-pomodoro.js';
export * from './bluetooth.js';

export const CORE_WIDGET_IDS = [
  MEDIA_WIDGET_ID,
  VOLUME_MIXER_WIDGET_ID,
  LYRICS_WIDGET_ID,
  SYSTEM_PULSE_WIDGET_ID,
  FILE_TRAY_WIDGET_ID,
  TIMER_WIDGET_ID,
  BLUETOOTH_WIDGET_ID,
] as const;

export type CoreWidgetId = (typeof CORE_WIDGET_IDS)[number];

export interface CoreWidgetsOptions {
  readonly fileTray?: FileTrayWidgetOptions;
  readonly timer?: TimerWidgetPluginOptions;
  readonly bluetooth?: BluetoothWidgetOptions;
}

export function createCoreWidgets(options?: CoreWidgetsOptions): readonly WidgetPlugin[] {
  return [
    createMediaWidgetPlugin(),
    createVolumeMixerWidgetPlugin(),
    createLyricsWidgetPlugin(),
    createSystemPulseWidgetPlugin(),
    createFileTrayWidgetPlugin(options?.fileTray),
    createTimerPomodoroWidgetPlugin(options?.timer),
    createBluetoothWidgetPlugin(options?.bluetooth),
  ];
}

export function registerCoreWidgets(
  registry: WidgetRegistryContract,
  options?: CoreWidgetsOptions,
): readonly WidgetPlugin[] {
  const plugins = createCoreWidgets(options);
  for (const plugin of plugins) {
    registry.register(plugin);
  }
  return plugins;
}

export function registerDefaultWidgets(
  registry: WidgetRegistryContract,
  options?: CoreWidgetsOptions,
): void {
  registerCoreWidgets(registry, options);
}
