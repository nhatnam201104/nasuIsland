import Adw, { type PreferencesWindow } from 'gi://Adw';
import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import { DEFAULT_PREFS } from './model.js';

export default class NasuIslandPreferences extends ExtensionPreferences {
  public override fillPreferencesWindow(window: PreferencesWindow): void {
    const generalPage = new Adw.PreferencesPage({
      title: this.gettext('General'),
      icon_name: 'preferences-system-symbolic',
    });

    const surfaceGroup = new Adw.PreferencesGroup({
      title: this.gettext('nasuIsland'),
      description: `${this.gettext('Top bar mode')}: ${DEFAULT_PREFS.topBarMode}`,
    });

    surfaceGroup.add(
      new Adw.ActionRow({
        title: this.gettext('Surface material'),
        subtitle: DEFAULT_PREFS.material,
      }),
    );

    generalPage.add(surfaceGroup);
    window.add(generalPage);
  }
}
