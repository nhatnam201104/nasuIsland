import Adw, { type ActionRow, type PreferencesWindow } from 'gi://Adw';
import Gtk, { type Button, type Switch } from 'gi://Gtk';
import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {
  AVAILABLE_NOOK_WIDGETS,
  HOVER_CENTER_HALF_WIDTH_MAX,
  HOVER_CENTER_HALF_WIDTH_MIN,
  HOVER_DELAY_MS_MAX,
  HOVER_DELAY_MS_MIN,
  PREFS_SCHEMA_ID,
  PULSE_VIEW_MODES,
  SETTINGS_HUB_PAGES,
  SURFACE_MATERIALS,
  SettingsHubController,
  TOP_BAR_MODES,
  UI_LANGUAGES,
  escapePangoMarkup,
  formatMonitorConnectorsCsv,
  parseMonitorConnectorsCsv,
  translatePrefsLabel,
  type PrefsDefaults,
  type PrefsLanguage,
} from './model.js';

export default class NasuIslandPreferences extends ExtensionPreferences {
  public override fillPreferencesWindow(window: PreferencesWindow): void {
    const settings = this.getSettings(PREFS_SCHEMA_ID);
    const controller = new SettingsHubController(settings);
    let snapshot: PrefsDefaults = controller.readSnapshot();
    let syncingFromStore = false;

    const t = (msgid: string): string =>
      translatePrefsLabel(snapshot.language, msgid, (key) => this.gettext(key));
    const tm = (msgid: string): string => escapePangoMarkup(t(msgid));

    window.set_default_size?.(760, 620);
    window.set_search_enabled?.(true);

    // Page 1: Appearance & Top Bar
    const appearanceSpec = SETTINGS_HUB_PAGES[0];
    const appearancePage = new Adw.PreferencesPage({
      name: appearanceSpec?.id ?? 'appearance',
      title: t('Appearance & Top Bar'),
      icon_name: appearanceSpec?.iconName ?? 'preferences-desktop-appearance-symbolic',
    });

    const surfaceGroup = new Adw.PreferencesGroup({
      title: tm('Surface & Top Bar'),
      description: tm('Neutral frosted glass styling and top bar integration'),
    });

    const materialRow = new Adw.ComboRow({
      title: tm('Surface material'),
      model: Gtk.StringList.new([t('Liquid Glass'), t('Classic')]),
      selected: Math.max(0, SURFACE_MATERIALS.indexOf(snapshot.material)),
    });
    materialRow.connect('notify::selected', () => {
      if (syncingFromStore) {
        return;
      }
      const next = SURFACE_MATERIALS[materialRow.selected] ?? SURFACE_MATERIALS[0];
      controller.setMaterial(next);
    });

    const topBarModeRow = new Adw.ComboRow({
      title: tm('Top bar mode'),
      model: Gtk.StringList.new([
        t('Seamless Full-Width'),
        t('Slide Below'),
        t('Auto-Hide'),
      ]),
      selected: Math.max(0, TOP_BAR_MODES.indexOf(snapshot.topBarMode)),
    });
    topBarModeRow.connect('notify::selected', () => {
      if (syncingFromStore) {
        return;
      }
      const next = TOP_BAR_MODES[topBarModeRow.selected] ?? TOP_BAR_MODES[0];
      controller.setTopBarMode(next);
    });

    surfaceGroup.add(materialRow);
    surfaceGroup.add(topBarModeRow);

    const hoverGroup = new Adw.PreferencesGroup({
      title: tm('Hover Trigger'),
      description: tm('Configure center hover sensitivity on the top bar'),
    });

    const hoverWidthRow = new Adw.SpinRow({
      title: tm('Hover center half-width (px)'),
      subtitle: tm('Logical pixels around the horizontal center (60–320 px)'),
      adjustment: new Gtk.Adjustment({
        lower: HOVER_CENTER_HALF_WIDTH_MIN,
        upper: HOVER_CENTER_HALF_WIDTH_MAX,
        step_increment: 5,
        page_increment: 20,
        value: snapshot.hoverCenterHalfWidthPx,
      }),
      numeric: true,
      digits: 0,
    });
    hoverWidthRow.connect('notify::value', () => {
      if (syncingFromStore) {
        return;
      }
      controller.setHoverCenterHalfWidthPx(hoverWidthRow.value);
    });

    const hoverDelayRow = new Adw.SpinRow({
      title: tm('Hover dwell delay (ms)'),
      subtitle: tm('Delay before expanding the Island peek state (0–1000 ms)'),
      adjustment: new Gtk.Adjustment({
        lower: HOVER_DELAY_MS_MIN,
        upper: HOVER_DELAY_MS_MAX,
        step_increment: 10,
        page_increment: 50,
        value: snapshot.hoverDelayMs,
      }),
      numeric: true,
      digits: 0,
    });
    hoverDelayRow.connect('notify::value', () => {
      if (syncingFromStore) {
        return;
      }
      controller.setHoverDelayMs(hoverDelayRow.value);
    });

    hoverGroup.add(hoverWidthRow);
    hoverGroup.add(hoverDelayRow);

    appearancePage.add(surfaceGroup);
    appearancePage.add(hoverGroup);

    // Page 2: Monitors & Nook
    const monitorsSpec = SETTINGS_HUB_PAGES[1];
    const monitorsPage = new Adw.PreferencesPage({
      name: monitorsSpec?.id ?? 'monitors-nook',
      title: t('Monitors & Nook'),
      icon_name: monitorsSpec?.iconName ?? 'video-display-symbolic',
    });

    const monitorsGroup = new Adw.PreferencesGroup({
      title: tm('Monitors'),
      description: tm(
        'Choose which monitor connectors display nasuIsland. Leave all off to enable on every monitor.',
      ),
    });

    const edpRow = new Adw.SwitchRow({
      title: tm('Built-in display (eDP-1)'),
      active: snapshot.enabledMonitors.includes('eDP-1'),
    });
    edpRow.connect('notify::active', () => {
      if (syncingFromStore) {
        return;
      }
      controller.toggleMonitor('eDP-1', edpRow.active);
    });

    const dp2Row = new Adw.SwitchRow({
      title: tm('External display (DP-2)'),
      active: snapshot.enabledMonitors.includes('DP-2'),
    });
    dp2Row.connect('notify::active', () => {
      if (syncingFromStore) {
        return;
      }
      controller.toggleMonitor('DP-2', dp2Row.active);
    });

    const customMonitorsRow = new Adw.EntryRow({
      title: tm('Custom monitor connectors'),
      text: formatMonitorConnectorsCsv(snapshot.enabledMonitors),
      show_apply_button: true,
    });
    customMonitorsRow.connect('apply', () => {
      if (syncingFromStore) {
        return;
      }
      controller.setEnabledMonitors(parseMonitorConnectorsCsv(customMonitorsRow.text));
    });

    monitorsGroup.add(edpRow);
    monitorsGroup.add(dp2Row);
    monitorsGroup.add(customMonitorsRow);

    const nookGroup = new Adw.PreferencesGroup({
      title: tm('Nook & Live Activities'),
      description: tm('Enable, disable, and reorder widgets shown in the expanded Nook'),
    });

    const liveActivitiesRow = new Adw.SwitchRow({
      title: tm('Live Activities'),
      subtitle: tm('Show live pills for media, battery, Bluetooth, timer, and downloads'),
      active: snapshot.liveActivitiesEnabled,
    });
    liveActivitiesRow.connect('notify::active', () => {
      if (syncingFromStore) {
        return;
      }
      controller.setLiveActivitiesEnabled(liveActivitiesRow.active);
    });

    const pulseViewRow = new Adw.ComboRow({
      title: tm('System Pulse view mode'),
      model: Gtk.StringList.new([
        t('Cards (40-sample chart)'),
        t('Rings'),
        t('List'),
      ]),
      selected: Math.max(0, PULSE_VIEW_MODES.indexOf(snapshot.pulseViewMode)),
    });
    pulseViewRow.connect('notify::selected', () => {
      if (syncingFromStore) {
        return;
      }
      const next = PULSE_VIEW_MODES[pulseViewRow.selected] ?? PULSE_VIEW_MODES[0];
      controller.setPulseViewMode(next);
    });

    nookGroup.add(liveActivitiesRow);
    nookGroup.add(pulseViewRow);

    const widgetsGroup = new Adw.PreferencesGroup({
      title: tm('Nook Widgets'),
    });

    const widgetRowMap = new Map<
      string,
      {
        readonly row: ActionRow;
        readonly toggle: Switch;
        readonly upBtn: Button;
        readonly downBtn: Button;
      }
    >();

    for (const descriptor of AVAILABLE_NOOK_WIDGETS) {
      const row = new Adw.ActionRow({
        title: tm(descriptor.titleKey),
        subtitle: escapePangoMarkup(descriptor.id),
      });

      const controlsBox = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 6,
        valign: Gtk.Align.CENTER,
      });

      const upBtn = new Gtk.Button({
        icon_name: 'go-up-symbolic',
        tooltip_text: t('Move up'),
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
      });
      upBtn.connect('clicked', () => {
        if (!syncingFromStore) {
          controller.reorderWidget(descriptor.id, 'up');
        }
      });

      const downBtn = new Gtk.Button({
        icon_name: 'go-down-symbolic',
        tooltip_text: t('Move down'),
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
      });
      downBtn.connect('clicked', () => {
        if (!syncingFromStore) {
          controller.reorderWidget(descriptor.id, 'down');
        }
      });

      const toggle = new Gtk.Switch({
        active: snapshot.nookWidgets.includes(descriptor.id),
        valign: Gtk.Align.CENTER,
      });
      toggle.connect('notify::active', () => {
        if (!syncingFromStore) {
          controller.toggleWidget(descriptor.id, toggle.active);
        }
      });

      controlsBox.append(upBtn);
      controlsBox.append(downBtn);
      controlsBox.append(toggle);
      row.add_suffix(controlsBox);
      widgetsGroup.add(row);
      widgetRowMap.set(descriptor.id, { row, toggle, upBtn, downBtn });
    }

    monitorsPage.add(monitorsGroup);
    monitorsPage.add(nookGroup);
    monitorsPage.add(widgetsGroup);

    // Page 3: Shortcuts & Language
    const shortcutsSpec = SETTINGS_HUB_PAGES[2];
    const shortcutsPage = new Adw.PreferencesPage({
      name: shortcutsSpec?.id ?? 'shortcuts-language',
      title: t('Shortcuts & Language'),
      icon_name: shortcutsSpec?.iconName ?? 'preferences-desktop-keyboard-shortcuts-symbolic',
    });

    const shortcutsGroup = new Adw.PreferencesGroup({
      title: tm('Keyboard Shortcuts'),
    });

    const shortcutRow = new Adw.EntryRow({
      title: tm('Toggle Nook shortcut'),
      text: snapshot.toggleNookShortcut[0] ?? '',
      show_apply_button: true,
    });
    shortcutRow.connect('apply', () => {
      if (syncingFromStore) {
        return;
      }
      const res = controller.setToggleNookShortcut(shortcutRow.text);
      if (!res.ok) {
        window.add_toast?.(new Adw.Toast({ title: tm('Invalid shortcut format'), timeout: 3 }));
      }
    });
    shortcutsGroup.add(shortcutRow);

    const languageGroup = new Adw.PreferencesGroup({
      title: tm('Interface Language'),
    });

    const languageRow = new Adw.ComboRow({
      title: tm('Language'),
      model: Gtk.StringList.new([t('Vietnamese'), t('English')]),
      selected: Math.max(0, UI_LANGUAGES.indexOf(snapshot.language)),
    });
    languageRow.connect('notify::selected', () => {
      if (syncingFromStore) {
        return;
      }
      const next: PrefsLanguage = UI_LANGUAGES[languageRow.selected] ?? 'vi';
      controller.setLanguage(next);
    });
    languageGroup.add(languageRow);

    const resetGroup = new Adw.PreferencesGroup({
      title: tm('Reset'),
    });

    const resetRow = new Adw.ActionRow({
      title: tm('Reset to Defaults'),
      subtitle: tm('Restore all 10 nasuIsland settings to their default values'),
    });
    const resetButton = new Gtk.Button({
      label: t('Reset to Defaults'),
      valign: Gtk.Align.CENTER,
      css_classes: ['destructive-action'],
    });
    resetButton.connect('clicked', () => {
      controller.resetAllToDefaults();
      window.add_toast?.(new Adw.Toast({ title: tm('Settings restored to defaults'), timeout: 3 }));
    });
    resetRow.add_suffix(resetButton);
    resetGroup.add(resetRow);

    shortcutsPage.add(shortcutsGroup);
    shortcutsPage.add(languageGroup);
    shortcutsPage.add(resetGroup);

    window.add(appearancePage);
    window.add(monitorsPage);
    window.add(shortcutsPage);

    const applySnapshotToUi = (next: PrefsDefaults): void => {
      syncingFromStore = true;
      try {
        const languageChanged = next.language !== snapshot.language;
        snapshot = next;

        materialRow.selected = Math.max(0, SURFACE_MATERIALS.indexOf(next.material));
        topBarModeRow.selected = Math.max(0, TOP_BAR_MODES.indexOf(next.topBarMode));
        hoverWidthRow.value = next.hoverCenterHalfWidthPx;
        hoverDelayRow.value = next.hoverDelayMs;
        edpRow.active = next.enabledMonitors.includes('eDP-1');
        dp2Row.active = next.enabledMonitors.includes('DP-2');
        customMonitorsRow.text = formatMonitorConnectorsCsv(next.enabledMonitors);
        liveActivitiesRow.active = next.liveActivitiesEnabled;
        pulseViewRow.selected = Math.max(0, PULSE_VIEW_MODES.indexOf(next.pulseViewMode));
        shortcutRow.text = next.toggleNookShortcut[0] ?? '';
        languageRow.selected = Math.max(0, UI_LANGUAGES.indexOf(next.language));

        for (const descriptor of AVAILABLE_NOOK_WIDGETS) {
          const entry = widgetRowMap.get(descriptor.id);
          if (!entry) {
            continue;
          }
          const idx = next.nookWidgets.indexOf(descriptor.id);
          const enabled = idx >= 0;
          entry.toggle.active = enabled;
          entry.upBtn.sensitive = enabled && idx > 0;
          entry.downBtn.sensitive = enabled && idx < next.nookWidgets.length - 1;
          entry.row.subtitle = escapePangoMarkup(
            enabled ? `#${idx + 1} · ${descriptor.id}` : descriptor.id,
          );
        }

        if (languageChanged) {
          appearancePage.title = t('Appearance & Top Bar');
          surfaceGroup.title = tm('Surface & Top Bar');
          surfaceGroup.description = tm('Neutral frosted glass styling and top bar integration');
          materialRow.title = tm('Surface material');
          materialRow.model = Gtk.StringList.new([t('Liquid Glass'), t('Classic')]);
          materialRow.selected = Math.max(0, SURFACE_MATERIALS.indexOf(next.material));
          topBarModeRow.title = tm('Top bar mode');
          topBarModeRow.model = Gtk.StringList.new([
            t('Seamless Full-Width'),
            t('Slide Below'),
            t('Auto-Hide'),
          ]);
          topBarModeRow.selected = Math.max(0, TOP_BAR_MODES.indexOf(next.topBarMode));
          hoverGroup.title = tm('Hover Trigger');
          hoverGroup.description = tm('Configure center hover sensitivity on the top bar');
          hoverWidthRow.title = tm('Hover center half-width (px)');
          hoverWidthRow.subtitle = tm('Logical pixels around the horizontal center (60–320 px)');
          hoverDelayRow.title = tm('Hover dwell delay (ms)');
          hoverDelayRow.subtitle = tm('Delay before expanding the Island peek state (0–1000 ms)');

          monitorsPage.title = t('Monitors & Nook');
          monitorsGroup.title = tm('Monitors');
          monitorsGroup.description = tm(
            'Choose which monitor connectors display nasuIsland. Leave all off to enable on every monitor.',
          );
          edpRow.title = tm('Built-in display (eDP-1)');
          dp2Row.title = tm('External display (DP-2)');
          customMonitorsRow.title = tm('Custom monitor connectors');
          nookGroup.title = tm('Nook & Live Activities');
          nookGroup.description = tm('Enable, disable, and reorder widgets shown in the expanded Nook');
          liveActivitiesRow.title = tm('Live Activities');
          liveActivitiesRow.subtitle = tm(
            'Show live pills for media, battery, Bluetooth, timer, and downloads',
          );
          pulseViewRow.title = tm('System Pulse view mode');
          pulseViewRow.model = Gtk.StringList.new([
            t('Cards (40-sample chart)'),
            t('Rings'),
            t('List'),
          ]);
          pulseViewRow.selected = Math.max(0, PULSE_VIEW_MODES.indexOf(next.pulseViewMode));
          widgetsGroup.title = tm('Nook Widgets');
          for (const descriptor of AVAILABLE_NOOK_WIDGETS) {
            const entry = widgetRowMap.get(descriptor.id);
            if (entry) {
              entry.row.title = tm(descriptor.titleKey);
              entry.upBtn.tooltip_text = t('Move up');
              entry.downBtn.tooltip_text = t('Move down');
            }
          }

          shortcutsPage.title = t('Shortcuts & Language');
          shortcutsGroup.title = tm('Keyboard Shortcuts');
          shortcutRow.title = tm('Toggle Nook shortcut');
          languageGroup.title = tm('Interface Language');
          languageRow.title = tm('Language');
          languageRow.model = Gtk.StringList.new([t('Vietnamese'), t('English')]);
          languageRow.selected = Math.max(0, UI_LANGUAGES.indexOf(next.language));
          resetGroup.title = tm('Reset');
          resetRow.title = tm('Reset to Defaults');
          resetRow.subtitle = tm('Restore all 10 nasuIsland settings to their default values');
          resetButton.label = t('Reset to Defaults');
        }
      } finally {
        syncingFromStore = false;
      }
    };

    applySnapshotToUi(snapshot);
    const unsubscribe = controller.subscribe((next) => {
      applySnapshotToUi(next);
    });

    window.connect?.('close-request', () => {
      unsubscribe();
      controller.dispose();
      return false;
    });
  }
}
