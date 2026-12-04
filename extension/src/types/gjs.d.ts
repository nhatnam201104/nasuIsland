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

  export class Extension {
    public readonly metadata: ExtensionMetadata;
    public constructor(metadata: ExtensionMetadata);
    public gettext(msgid: string): string;
    public enable(): void;
    public disable(): void;
  }
}
