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

  export const SelectionMode: {
    readonly NONE: number;
    readonly SINGLE: number;
    readonly BROWSE: number;
  };

  export const StackTransitionType: {
    readonly NONE: number;
    readonly CROSSFADE: number;
  };

  export interface CairoContextLike {
    setSourceRGBA(r: number, g: number, b: number, a: number): void;
    setLineWidth(width: number): void;
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    arc(xc: number, yc: number, radius: number, angle1: number, angle2: number): void;
    rectangle(x: number, y: number, width: number, height: number): void;
    closePath(): void;
    stroke(): void;
    fill(): void;
  }

  export class Widget {
    public sensitive: boolean;
    public visible: boolean;
    public tooltip_text: string;
    public hexpand: boolean;
    public vexpand: boolean;
    public add_css_class(cssClass: string): void;
    public remove_css_class(cssClass: string): void;
  }

  export class Label extends Widget {
    public label: string;
    public constructor(params?: {
      label?: string;
      halign?: number;
      valign?: number;
      hexpand?: boolean;
      css_classes?: readonly string[];
    });
  }

  export class Image extends Widget {
    public icon_name: string;
    public constructor(params?: {
      icon_name?: string;
      pixel_size?: number;
      valign?: number;
    });
  }

  export class DrawingArea extends Widget {
    public content_width: number;
    public content_height: number;
    public constructor(params?: {
      content_width?: number;
      content_height?: number;
      hexpand?: boolean;
      vexpand?: boolean;
    });
    public set_draw_func(
      fn: (area: DrawingArea, cr: CairoContextLike, width: number, height: number) => void,
    ): void;
    public queue_draw(): void;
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
      homogeneous?: boolean;
      valign?: number;
      halign?: number;
      hexpand?: boolean;
      vexpand?: boolean;
      margin_top?: number;
      margin_bottom?: number;
      margin_start?: number;
      margin_end?: number;
      css_classes?: readonly string[];
    });
    public append(child: Widget): void;
  }

  export class Button extends Widget {
    public label: string;
    public child: Widget | null;
    public constructor(params?: {
      label?: string;
      icon_name?: string;
      tooltip_text?: string;
      valign?: number;
      halign?: number;
      hexpand?: boolean;
      css_classes?: readonly string[];
    });
    public set_child(child: Widget | null): void;
    public connect(signalName: 'clicked', callback: () => void): number;
    public disconnect(handlerId: number): void;
  }

  export class Switch extends Widget {
    public active: boolean;
    public constructor(params?: { active?: boolean; valign?: number });
    public connect(signalName: 'notify::active', callback: () => void): number;
    public disconnect(handlerId: number): void;
  }

  export class ListBoxRow extends Widget {
    public name: string;
    public child: Widget | null;
    public constructor(params?: { child?: Widget; name?: string });
    public set_child(child: Widget | null): void;
  }

  export class ListBox extends Widget {
    public selection_mode: number;
    public constructor(params?: {
      selection_mode?: number;
      css_classes?: readonly string[];
    });
    public append(child: Widget): void;
    public select_row(row: ListBoxRow | null): void;
    public connect(
      signalName: 'row-selected',
      callback: (box: ListBox, row: ListBoxRow | null) => void,
    ): number;
    public disconnect(handlerId: number): void;
  }

  export class Stack extends Widget {
    public visible_child_name: string | null;
    public transition_type: number;
    public constructor(params?: {
      transition_type?: number;
      hexpand?: boolean;
      vexpand?: boolean;
    });
    public add_named(child: Widget, name: string): void;
    public set_visible_child_name(name: string): void;
  }

  const Gtk: {
    Orientation: typeof Orientation;
    Align: typeof Align;
    SelectionMode: typeof SelectionMode;
    StackTransitionType: typeof StackTransitionType;
    Widget: typeof Widget;
    Label: typeof Label;
    Image: typeof Image;
    DrawingArea: typeof DrawingArea;
    Adjustment: typeof Adjustment;
    StringList: {
      readonly new: (strings: readonly string[]) => StringList;
    };
    Box: typeof Box;
    Button: typeof Button;
    Switch: typeof Switch;
    ListBoxRow: typeof ListBoxRow;
    ListBox: typeof ListBox;
    Stack: typeof Stack;
  };
  export default Gtk;
}

declare module 'gi://Adw' {
  import type { Adjustment, StringList, Widget } from 'gi://Gtk';

  export class PreferencesPage extends Widget {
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

  export class ToastOverlay extends Widget {
    public constructor(params?: { child?: Widget });
    public set_child(child: Widget | null): void;
    public add_toast(toast: Toast): void;
  }

  export class HeaderBar extends Widget {
    public constructor(params?: { title_widget?: Widget; show_end_title_buttons?: boolean });
    public set_title_widget(widget: Widget | null): void;
  }

  export class ToolbarView extends Widget {
    public constructor(params?: { content?: Widget });
    public add_top_bar(widget: Widget): void;
    public set_content(widget: Widget | null): void;
  }

  export class NavigationPage extends Widget {
    public title: string;
    public constructor(params?: { title?: string; tag?: string; child?: Widget });
    public set_child(child: Widget | null): void;
  }

  export class NavigationSplitView extends Widget {
    public min_sidebar_width: number;
    public max_sidebar_width: number;
    public constructor(params?: {
      min_sidebar_width?: number;
      max_sidebar_width?: number;
      sidebar?: NavigationPage;
      content?: NavigationPage;
    });
    public set_sidebar(page: NavigationPage | null): void;
    public set_content(page: NavigationPage | null): void;
  }

  export interface PreferencesWindow {
    add(page: PreferencesPage): void;
    set_content?(widget: Widget | null): void;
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
    ToastOverlay: typeof ToastOverlay;
    HeaderBar: typeof HeaderBar;
    ToolbarView: typeof ToolbarView;
    NavigationPage: typeof NavigationPage;
    NavigationSplitView: typeof NavigationSplitView;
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
