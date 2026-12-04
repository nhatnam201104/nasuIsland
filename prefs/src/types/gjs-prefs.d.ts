declare module 'gi://Adw' {
  export class PreferencesPage {
    public constructor(params?: { title?: string; icon_name?: string });
    public add(group: PreferencesGroup): void;
  }

  export class PreferencesGroup {
    public constructor(params?: { title?: string; description?: string });
    public add(widget: unknown): void;
  }

  export class ActionRow {
    public constructor(params?: { title?: string; subtitle?: string });
  }

  export interface PreferencesWindow {
    add(page: PreferencesPage): void;
  }

  const Adw: {
    PreferencesPage: typeof PreferencesPage;
    PreferencesGroup: typeof PreferencesGroup;
    ActionRow: typeof ActionRow;
  };
  export default Adw;
}

declare module 'gi://Gtk' {
  export class Label {
    public constructor(params?: { label?: string });
  }

  const Gtk: {
    Label: typeof Label;
  };
  export default Gtk;
}

declare module 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js' {
  import type { PreferencesWindow } from 'gi://Adw';

  export class ExtensionPreferences {
    public gettext(msgid: string): string;
    public fillPreferencesWindow(window: PreferencesWindow): Promise<void> | void;
  }
}
