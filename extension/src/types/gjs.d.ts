declare module 'gi://GLib' {
  const GLib: {
    readonly PRIORITY_DEFAULT: number;
    readonly SOURCE_CONTINUE: boolean;
    readonly SOURCE_REMOVE: boolean;
    timeout_add(priority: number, intervalMs: number, callback: () => boolean): number;
    Source: {
      remove(sourceId: number): boolean;
    };
  };
  export default GLib;
}

declare module 'resource:///org/gnome/shell/extensions/extension.js' {
  export interface ExtensionMetadata {
    readonly uuid: string;
    readonly name: string;
    readonly description: string;
    readonly 'settings-schema'?: string;
  }

  export interface ExtensionGSettings {
    get_string(key: string): string;
    get_int(key: string): number;
    get_boolean(key: string): boolean;
    get_strv(key: string): string[];
    set_strv(key: string, value: readonly string[]): boolean;
    connect(signalName: string, handler: (...args: unknown[]) => unknown): number;
    disconnect(connectionId: number): void;
  }

  export class Extension {
    public readonly metadata: ExtensionMetadata;
    public constructor(metadata: ExtensionMetadata);
    public getSettings(schema?: string): ExtensionGSettings;
    public gettext(msgid: string): string;
    public enable(): void;
    public disable(): void;
  }
}
