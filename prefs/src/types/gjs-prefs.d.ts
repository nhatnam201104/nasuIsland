declare module 'gi://Gio' {
  export interface Settings {
    get_string(key: string): string;
    set_string(key: string, value: string): boolean;
    get_int(key: string): number;
    set_int(key: string, value: number): boolean;
    get_boolean(key: string): boolean;
    set_boolean(key: string, value: boolean): boolean;
    get_strv(key: string): string[];
    set_strv(key: string, value: readonly string[]): boolean;
    reset(key: string): void;
    connect(signalName: string, callback: (...args: unknown[]) => void): number;
    disconnect(handlerId: number): void;
  }

  const Gio: {
    Settings: new (params: { schema_id: string }) => Settings;
  };
  export default Gio;
}

declare module 'gi://Gtk' {
  export const Orientation: {
    readonly HORIZONTAL: number;
    readonly VERTICAL: number;
  };

  export const Align: {
    readonly FILL: number;
    readonly START: number;
    readonly END: number;
    readonly CENTER: number;
  };

  export class Widget {
    public sensitive: boolean;
    public visible: boolean;
    public tooltip_text: string;
    public add_css_class(cssClass: string): void;
    public remove_css_class(cssClass: string): void;
  }

  export class Label extends Widget {
    public label: string;
    public constructor(params?: { label?: string });
  }

  export class Adjustment {
    public value: number;
    public constructor(params?: {
      lower?: number;
      upper?: number;
      step_increment?: number;
      page_increment?: number;
      value?: number;
    });
  }

  export interface StringList {
    readonly get_n_items?: () => number;
  }

  export class Box extends Widget {
    public constructor(params?: {
      orientation?: number;
      spacing?: number;
      valign?: number;
      halign?: number;
    });
    public append(child: Widget): void;
  }

  export class Button extends Widget {
    public label: string;
    public constructor(params?: {
      label?: string;
      icon_name?: string;
      tooltip_text?: string;
      valign?: number;
      css_classes?: readonly string[];
    });
    public connect(signalName: 'clicked', callback: () => void): number;
    public disconnect(handlerId: number): void;
  }

  export class Switch extends Widget {
    public active: boolean;
    public constructor(params?: { active?: boolean; valign?: number });
    public connect(signalName: 'notify::active', callback: () => void): number;
    public disconnect(handlerId: number): void;
  }

  const Gtk: {
    Orientation: typeof Orientation;
    Align: typeof Align;
    Widget: typeof Widget;
    Label: typeof Label;
    Adjustment: typeof Adjustment;
    StringList: {
      readonly new: (strings: readonly string[]) => StringList;
    };
    Box: typeof Box;
    Button: typeof Button;
    Switch: typeof Switch;
  };
  export default Gtk;
}

declare module 'gi://Adw' {
  import type { Adjustment, StringList, Widget } from 'gi://Gtk';

  export class PreferencesPage {
    public title: string;
    public icon_name: string;
    public constructor(params?: { title?: string; icon_name?: string; name?: string });
    public add(group: PreferencesGroup): void;
  }

  export class PreferencesGroup {
    public title: string;
    public description: string;
    public constructor(params?: { title?: string; description?: string });
    public add(widget: unknown): void;
    public remove(widget: unknown): void;
  }

  export class ActionRow extends Widget {
    public title: string;
    public subtitle: string;
    public constructor(params?: { title?: string; subtitle?: string });
    public add_suffix(widget: Widget): void;
    public add_prefix(widget: Widget): void;
    public set_activatable_widget(widget: Widget | null): void;
  }

  export class ComboRow extends ActionRow {
    public selected: number;
    public model: StringList;
    public constructor(params?: {
      title?: string;
      subtitle?: string;
      model?: StringList;
      selected?: number;
    });
    public connect(signalName: 'notify::selected', callback: () => void): number;
    public disconnect(handlerId: number): void;
  }

  export class SpinRow extends ActionRow {
    public value: number;
    public constructor(params?: {
      title?: string;
      subtitle?: string;
      adjustment?: Adjustment;
      numeric?: boolean;
      digits?: number;
    });
    public connect(signalName: 'notify::value', callback: () => void): number;
    public disconnect(handlerId: number): void;
  }

  export class SwitchRow extends ActionRow {
    public active: boolean;
    public constructor(params?: {
      title?: string;
      subtitle?: string;
      active?: boolean;
    });
    public connect(signalName: 'notify::active', callback: () => void): number;
    public disconnect(handlerId: number): void;
  }

  export class EntryRow extends ActionRow {
    public text: string;
    public show_apply_button: boolean;
    public constructor(params?: {
      title?: string;
      text?: string;
      show_apply_button?: boolean;
    });
    public connect(signalName: 'apply' | 'changed', callback: () => void): number;
    public disconnect(handlerId: number): void;
  }

  export class Toast {
    public constructor(params?: { title?: string; timeout?: number });
  }

  export interface PreferencesWindow {
    add(page: PreferencesPage): void;
    add_toast?(toast: Toast): void;
    set_default_size?(width: number, height: number): void;
    set_search_enabled?(enabled: boolean): void;
    connect?(signalName: string, callback: () => boolean | void): number;
    disconnect?(handlerId: number): void;
  }

  const Adw: {
    PreferencesPage: typeof PreferencesPage;
    PreferencesGroup: typeof PreferencesGroup;
    ActionRow: typeof ActionRow;
    ComboRow: typeof ComboRow;
    SpinRow: typeof SpinRow;
    SwitchRow: typeof SwitchRow;
    EntryRow: typeof EntryRow;
    Toast: typeof Toast;
  };
  export default Adw;
}

declare module 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js' {
  import type { PreferencesWindow } from 'gi://Adw';
  import type { Settings } from 'gi://Gio';

  export class ExtensionPreferences {
    public gettext(msgid: string): string;
    public getSettings(schemaId?: string): Settings;
    public fillPreferencesWindow(window: PreferencesWindow): Promise<void> | void;
  }
}
