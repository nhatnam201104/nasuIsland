import type {
  IpcEvent,
  IpcEventName,
  IpcEventPayloadMap,
  IpcMethodName,
  IpcMethodParamsMap,
  IpcMethodResultMap,
  StreamChannel,
} from '../../protocol/ts/index.js';
import type { Disposable, LifecycleScope } from './core/lifecycle.js';

export type IslandMode = 'idle' | 'peek' | 'nook' | 'activity';
export type SurfaceMaterial = 'liquid-glass' | 'classic';
export type TopBarMode = 'seamless-full-width' | 'slide-below' | 'auto-hide';
export type UiLanguage = 'vi' | 'en';
export type PulseViewMode = 'cards' | 'rings' | 'list';
export type HudStyle = 'classic' | 'inline';

export interface ExtensionSettingsSnapshot {
  readonly material: SurfaceMaterial;
  readonly topBarMode: TopBarMode;
  readonly enabledMonitors: readonly string[];
  readonly language: UiLanguage;
  readonly hoverCenterHalfWidthPx: number;
  readonly hoverDelayMs: number;
  readonly nookWidgets: readonly string[];
  readonly liveActivitiesEnabled: boolean;
  readonly pulseViewMode: PulseViewMode;
  readonly hudStyle: HudStyle;
  readonly toggleNookShortcut: readonly string[];
}

export interface IslandStateSnapshot {
  readonly mode: IslandMode;
  readonly activeMonitor: string | null;
  readonly settings: ExtensionSettingsSnapshot;
}

export interface IslandBusEventMap {
  'mode.changed': { readonly previous: IslandMode; readonly current: IslandMode };
  'settings.changed': ExtensionSettingsSnapshot;
  'ipc.event': IpcEvent;
  'ipc.connection': { readonly connected: boolean };
}

export type IslandBusEventName = keyof IslandBusEventMap;

export interface IslandStateBus {
  getSnapshot(): IslandStateSnapshot;
  setMode(mode: IslandMode): void;
  updateSettings(settings: ExtensionSettingsSnapshot): void;
  emit<K extends IslandBusEventName>(event: K, payload: IslandBusEventMap[K]): void;
  subscribe<K extends IslandBusEventName>(
    event: K,
    listener: (payload: IslandBusEventMap[K]) => void,
  ): Disposable;
}

export interface IpcClientHandle extends Disposable {
  call<M extends IpcMethodName>(
    method: M,
    params: IpcMethodParamsMap[M],
  ): Promise<IpcMethodResultMap[M]>;
  subscribeChannel(channel: StreamChannel): Disposable;
  onEvent<E extends IpcEventName>(
    event: E,
    listener: (payload: IpcEventPayloadMap[E]) => void,
  ): Disposable;
}

export type TranslatorFn = (msgid: string) => string;

export interface WidgetMountContext {
  readonly scope: LifecycleScope;
  readonly bus: IslandStateBus;
  readonly ipc: IpcClientHandle;
  readonly translate: TranslatorFn;
}

export interface WidgetHandle extends Disposable {
  readonly widgetId: string;
}

export interface WidgetPlugin {
  readonly id: string;
  readonly titleKey: string;
  readonly requiredChannels: readonly StreamChannel[];
  mount(context: WidgetMountContext): WidgetHandle;
}

export interface WidgetRegistryContract extends Disposable {
  register(plugin: WidgetPlugin): void;
  unregister(widgetId: string): boolean;
  get(widgetId: string): WidgetPlugin | undefined;
  list(): readonly WidgetPlugin[];
  mountEnabled(widgetIds: readonly string[], context: WidgetMountContext): readonly WidgetHandle[];
  getMountedIds(): readonly string[];
}

export const DEFAULT_SETTINGS_SNAPSHOT: ExtensionSettingsSnapshot = {
  material: 'liquid-glass',
  topBarMode: 'seamless-full-width',
  enabledMonitors: [],
  language: 'vi',
  hoverCenterHalfWidthPx: 130,
  hoverDelayMs: 120,
  nookWidgets: ['media', 'volume-mixer', 'lyrics', 'pulse', 'downloads', 'bluetooth'],
  liveActivitiesEnabled: true,
  pulseViewMode: 'cards',
  hudStyle: 'classic',
  toggleNookShortcut: ['<Super>i'],
};

export class SimpleIslandStateBus implements IslandStateBus {
  private snapshot: IslandStateSnapshot;
  private readonly listeners = new Map<IslandBusEventName, Set<(payload: unknown) => void>>();

  public constructor(initialSettings: ExtensionSettingsSnapshot = DEFAULT_SETTINGS_SNAPSHOT) {
    this.snapshot = {
      mode: 'idle',
      activeMonitor: null,
      settings: initialSettings,
    };
  }

  public getSnapshot(): IslandStateSnapshot {
    return this.snapshot;
  }

  public setMode(mode: IslandMode): void {
    const previous = this.snapshot.mode;
    if (previous === mode) {
      return;
    }
    this.snapshot = { ...this.snapshot, mode };
    this.emit('mode.changed', { previous, current: mode });
  }

  public updateSettings(settings: ExtensionSettingsSnapshot): void {
    this.snapshot = { ...this.snapshot, settings };
    this.emit('settings.changed', settings);
  }

  public emit<K extends IslandBusEventName>(event: K, payload: IslandBusEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) {
      return;
    }
    for (const listener of [...set]) {
      listener(payload);
    }
  }

  public subscribe<K extends IslandBusEventName>(
    event: K,
    listener: (payload: IslandBusEventMap[K]) => void,
  ): Disposable {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    const wrapped = listener as (payload: unknown) => void;
    set.add(wrapped);
    return {
      dispose: () => {
        set?.delete(wrapped);
      },
    };
  }
}

export class WidgetRegistry implements WidgetRegistryContract {
  private readonly plugins = new Map<string, WidgetPlugin>();
  private readonly mounted = new Map<string, { readonly handle: WidgetHandle; readonly childScope: LifecycleScope }>();

  public register(plugin: WidgetPlugin): void {
    if (plugin.id.trim().length === 0) {
      throw new Error('WidgetPlugin.id must not be empty');
    }
    if (this.plugins.has(plugin.id)) {
      throw new Error(`WidgetPlugin "${plugin.id}" is already registered`);
    }
    this.plugins.set(plugin.id, plugin);
  }

  public unregister(widgetId: string): boolean {
    const active = this.mounted.get(widgetId);
    if (active) {
      this.mounted.delete(widgetId);
      active.handle.dispose();
      active.childScope.dispose();
    }
    return this.plugins.delete(widgetId);
  }

  public get(widgetId: string): WidgetPlugin | undefined {
    return this.plugins.get(widgetId);
  }

  public list(): readonly WidgetPlugin[] {
    return [...this.plugins.values()];
  }

  public mountEnabled(
    widgetIds: readonly string[],
    context: WidgetMountContext,
  ): readonly WidgetHandle[] {
    this.disposeMounted();
    const handles: WidgetHandle[] = [];
    for (const id of widgetIds) {
      const plugin = this.plugins.get(id);
      if (!plugin) {
        continue;
      }
      const childScope = context.scope.createChild();
      for (const channel of plugin.requiredChannels) {
        childScope.track(context.ipc.subscribeChannel(channel));
      }
      const handle = plugin.mount({
        ...context,
        scope: childScope,
      });
      this.mounted.set(id, { handle, childScope });
      handles.push(handle);
    }
    return handles;
  }

  public getMountedIds(): readonly string[] {
    return [...this.mounted.keys()];
  }

  public disposeMounted(): void {
    for (const [id, entry] of [...this.mounted.entries()]) {
      this.mounted.delete(id);
      entry.handle.dispose();
      entry.childScope.dispose();
    }
  }

  public dispose(): void {
    this.disposeMounted();
    this.plugins.clear();
  }
}
