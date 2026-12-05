import Adw, { type ActionRow, type PreferencesWindow } from 'gi://Adw';
import Gtk, {
  type Button,
  type CairoContextLike,
  type DrawingArea,
  type Label,
  type ListBoxRow,
  type Switch,
} from 'gi://Gtk';
import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {
  AVAILABLE_NOOK_WIDGETS,
  HOVER_CENTER_HALF_WIDTH_MAX,
  HOVER_CENTER_HALF_WIDTH_MIN,
  HOVER_DELAY_MS_MAX,
  HOVER_DELAY_MS_MIN,
  HUD_STYLES,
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
  type PrefsSurfaceMaterial,
} from './model.js';

function drawRoundedRect(
  cr: CairoContextLike,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  cr.moveTo(x + r, y);
  cr.lineTo(x + width - r, y);
  cr.arc(x + width - r, y + r, r, -Math.PI / 2, 0);
  cr.lineTo(x + width, y + height - r);
  cr.arc(x + width - r, y + height - r, r, 0, Math.PI / 2);
  cr.lineTo(x + r, y + height);
  cr.arc(x + r, y + height - r, r, Math.PI / 2, Math.PI);
  cr.lineTo(x, y + r);
  cr.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  cr.closePath();
}

function drawMaterialPreviewCanvas(
  cr: CairoContextLike,
  width: number,
  height: number,
  material: PrefsSurfaceMaterial,
  selected: boolean,
): void {
  if (width < 4 || height < 4) {
    return;
  }

  // Neutral dark desktop backdrop (Aesthetic v3 — zero AI neon gradients)
  drawRoundedRect(cr, 1, 1, width - 2, height - 2, 12);
  if (material === 'liquid-glass') {
    cr.setSourceRGBA(0.14, 0.16, 0.20, 0.92);
  } else {
    cr.setSourceRGBA(0.08, 0.09, 0.11, 0.98);
  }
  cr.fill();

  // Subtle neutral desktop light patch behind frosted glass so translucency is clear
  if (material === 'liquid-glass') {
    cr.setSourceRGBA(0.86, 0.88, 0.92, 0.14);
    cr.arc(width * 0.28, height * 0.62, Math.min(width, height) * 0.36, 0, Math.PI * 2);
    cr.fill();
    cr.setSourceRGBA(0.75, 0.78, 0.84, 0.10);
    cr.arc(width * 0.76, height * 0.45, Math.min(width, height) * 0.32, 0, Math.PI * 2);
    cr.fill();
  }

  // Simulated 32px top bar strip
  drawRoundedRect(cr, 8, 8, width - 16, 14, 7);
  if (material === 'liquid-glass') {
    cr.setSourceRGBA(0.07, 0.08, 0.11, 0.72);
  } else {
    cr.setSourceRGBA(0.05, 0.06, 0.08, 0.96);
  }
  cr.fill();

  // Active workspace pill dot + center island pill on top bar
  drawRoundedRect(cr, 14, 13, 12, 4, 2);
  cr.setSourceRGBA(0.96, 0.96, 0.97, 0.92);
  cr.fill();
  drawRoundedRect(cr, width / 2 - 22, 11, 44, 8, 4);
  cr.setSourceRGBA(0.04, 0.05, 0.07, 0.94);
  cr.fill();

  // Compact 3-column Nook Island tray flush under the top bar
  const trayW = Math.min(width - 28, 176);
  const trayX = (width - trayW) / 2;
  const trayY = 22;
  const trayH = Math.max(36, height - 34);
  drawRoundedRect(cr, trayX, trayY, trayW, trayH, 11);
  if (material === 'liquid-glass') {
    cr.setSourceRGBA(0.09, 0.10, 0.14, 0.78);
  } else {
    cr.setSourceRGBA(0.06, 0.06, 0.08, 0.97);
  }
  cr.fill();

  // Top-rim specular edge highlight
  cr.setSourceRGBA(1, 1, 1, material === 'liquid-glass' ? 0.34 : 0.18);
  cr.setLineWidth(1);
  cr.moveTo(trayX + 12, trayY + 1);
  cr.lineTo(trayX + trayW - 12, trayY + 1);
  cr.stroke();

  // Tray outline
  drawRoundedRect(cr, trayX + 0.5, trayY + 0.5, trayW - 1, trayH - 1, 11);
  cr.setSourceRGBA(1, 1, 1, material === 'liquid-glass' ? 0.22 : 0.12);
  cr.setLineWidth(1);
  cr.stroke();

  // 3 mini weighted column hints + VDividers
  const col1X = trayX + Math.round(trayW * 0.42);
  const col2X = trayX + Math.round(trayW * 0.72);
  cr.setSourceRGBA(1, 1, 1, 0.12);
  cr.moveTo(col1X, trayY + 10);
  cr.lineTo(col1X, trayY + trayH - 8);
  cr.moveTo(col2X, trayY + 10);
  cr.lineTo(col2X, trayY + trayH - 8);
  cr.stroke();

  // Mini monochrome FFT bars inside column 1
  const barHeights = [8, 14, 11, 16, 9];
  for (let i = 0; i < barHeights.length; i += 1) {
    const bh = barHeights[i] ?? 10;
    cr.setSourceRGBA(0.89, 0.89, 0.91, 0.86);
    cr.rectangle(trayX + 12 + i * 6, trayY + trayH - 10 - bh, 3, bh);
    cr.fill();
  }

  // Mini sparkline inside column 2
  cr.setSourceRGBA(0.96, 0.96, 0.97, 0.88);
  cr.setLineWidth(1.4);
  cr.moveTo(col1X + 6, trayY + trayH - 14);
  cr.lineTo(col1X + 16, trayY + trayH - 22);
  cr.lineTo(col1X + 26, trayY + trayH - 17);
  cr.lineTo(col1X + 38, trayY + trayH - 26);
  cr.stroke();

  // Mini amber timer indicator inside column 3
  cr.setSourceRGBA(0.96, 0.62, 0.04, 0.95);
  drawRoundedRect(cr, col2X + 10, trayY + trayH - 22, 18, 5, 2.5);
  cr.fill();

  // Outer selection border
  drawRoundedRect(cr, 1.5, 1.5, width - 3, height - 3, 12);
  cr.setSourceRGBA(1, 1, 1, selected ? 0.88 : 0.16);
  cr.setLineWidth(selected ? 2 : 1);
  cr.stroke();
}

export default class NasuIslandPreferences extends ExtensionPreferences {
  public override fillPreferencesWindow(window: PreferencesWindow): void {
    const settings = this.getSettings(PREFS_SCHEMA_ID);
    const controller = new SettingsHubController(settings);
    let snapshot: PrefsDefaults = controller.readSnapshot();
    let syncingFromStore = false;

    const t = (msgid: string): string =>
      translatePrefsLabel(snapshot.language, msgid, (key) => this.gettext(key));
    const tm = (msgid: string): string => escapePangoMarkup(t(msgid));

    window.set_default_size?.(940, 640);
    window.set_search_enabled?.(true);

    const toastOverlay = new Adw.ToastOverlay();
    const showToast = (titleKey: string): void => {
      const toast = new Adw.Toast({ title: tm(titleKey), timeout: 3 });
      toastOverlay.add_toast(toast);
    };

    // 1. Appearance (Giao diện): Visual Preview (Liquid Glass vs Classic), Surface & Top Bar, Monitors
    const appearanceSpec = SETTINGS_HUB_PAGES[0];
    const appearancePage = new Adw.PreferencesPage({
      name: appearanceSpec?.id ?? 'appearance',
      title: t('Appearance'),
      icon_name: appearanceSpec?.iconName ?? 'preferences-desktop-appearance-symbolic',
    });

    const previewGroup = new Adw.PreferencesGroup({
      title: tm('Visual Preview'),
      description: tm('Click a card to switch surface material immediately'),
    });

    const previewRowBox = new Gtk.Box({
      orientation: Gtk.Orientation.HORIZONTAL,
      spacing: 12,
      homogeneous: true,
      hexpand: true,
    });

    const previewCards = new Map<
      PrefsSurfaceMaterial,
      {
        readonly button: Button;
        readonly canvas: DrawingArea;
        readonly caption: Label;
        readonly labelKey: string;
      }
    >();

    const buildPreviewCard = (material: PrefsSurfaceMaterial, labelKey: string): Button => {
      const cardInner = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 8,
        margin_top: 8,
        margin_bottom: 8,
        margin_start: 8,
        margin_end: 8,
      });

      const canvas = new Gtk.DrawingArea({
        content_width: 230,
        content_height: 98,
        hexpand: true,
      });
      canvas.set_draw_func((_area, cr, w, h) => {
        drawMaterialPreviewCanvas(cr, w, h, material, snapshot.material === material);
      });

      const caption = new Gtk.Label({
        label: t(labelKey),
        halign: Gtk.Align.CENTER,
        css_classes: ['heading'],
      });

      cardInner.append(canvas);
      cardInner.append(caption);

      const cardButton = new Gtk.Button({
        hexpand: true,
        css_classes: ['card'],
      });
      cardButton.set_child(cardInner);
      cardButton.connect('clicked', () => {
        if (!syncingFromStore) {
          controller.setMaterial(material);
        }
      });

      previewCards.set(material, { button: cardButton, canvas, caption, labelKey });
      return cardButton;
    };

    previewRowBox.append(buildPreviewCard('liquid-glass', 'Liquid Glass'));
    previewRowBox.append(buildPreviewCard('classic', 'Classic'));
    previewGroup.add(previewRowBox);

    const surfaceGroup = new Adw.PreferencesGroup({
      title: tm('Surface & Top Bar'),
      description: tm('Neutral frosted glass styling and top bar integration'),
    });

    const materialRow = new Adw.ComboRow({
      title: tm('Surface material'),
      subtitle: tm('Choose between translucent Liquid Glass and solid Classic surface styling'),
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

    appearancePage.add(previewGroup);
    appearancePage.add(surfaceGroup);
    appearancePage.add(monitorsGroup);

    // 2. Behavior (Hành vi): Hover Trigger (delay, center width) & Fullscreen / Gestures info
    const behaviorSpec = SETTINGS_HUB_PAGES[1];
    const behaviorPage = new Adw.PreferencesPage({
      name: behaviorSpec?.id ?? 'behavior',
      title: t('Behavior'),
      icon_name: behaviorSpec?.iconName ?? 'input-mouse-symbolic',
    });

    const hoverGroup = new Adw.PreferencesGroup({
      title: tm('Hover Trigger'),
      description: tm('Configure center hover sensitivity on the top bar'),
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

    hoverGroup.add(hoverDelayRow);
    hoverGroup.add(hoverWidthRow);

    const interactionGroup = new Adw.PreferencesGroup({
      title: tm('Window & Interaction Behavior'),
      description: tm('Automatic fullscreen protection and responsive Nook gestures'),
    });

    const fullscreenAutoHideRow = new Adw.ActionRow({
      title: tm('Fullscreen auto-hide'),
      subtitle: tm('Automatically hides the top bar and Island when a fullscreen window is focused'),
    });
    const fullscreenBadge = new Gtk.Label({
      label: t('Enabled'),
      valign: Gtk.Align.CENTER,
      css_classes: ['dim-label'],
    });
    fullscreenAutoHideRow.add_suffix(fullscreenBadge);

    const gesturesRow = new Adw.ActionRow({
      title: tm('Open & dismiss gestures'),
      subtitle: tm('Hover peek, center pill scroll, outside click, and Escape key dismissal'),
    });
    const gesturesBadge = new Gtk.Label({
      label: t('Enabled'),
      valign: Gtk.Align.CENTER,
      css_classes: ['dim-label'],
    });
    gesturesRow.add_suffix(gesturesBadge);

    interactionGroup.add(fullscreenAutoHideRow);
    interactionGroup.add(gesturesRow);

    behaviorPage.add(hoverGroup);
    behaviorPage.add(interactionGroup);

    // 3. Nook Grid (Lưới Nook): Enable/disable & reorder widgets synced with nook-widgets
    const nookGridSpec = SETTINGS_HUB_PAGES[2];
    const nookGridPage = new Adw.PreferencesPage({
      name: nookGridSpec?.id ?? 'nook-grid',
      title: t('Nook Grid'),
      icon_name: nookGridSpec?.iconName ?? 'view-grid-symbolic',
    });

    const widgetsGroup = new Adw.PreferencesGroup({
      title: tm('Nook Widgets'),
      description: tm(
        'Reorder widgets directly via drag-and-drop Edit Mode on Nook or adjust the list below',
      ),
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
      row.set_activatable_widget(toggle);

      widgetsGroup.add(row);
      widgetRowMap.set(descriptor.id, { row, toggle, upBtn, downBtn });
    }

    nookGridPage.add(widgetsGroup);

    // 4. Live Activities (Hoạt động trực tiếp): master toggle + channel overview
    const liveActivitiesSpec = SETTINGS_HUB_PAGES[3];
    const liveActivitiesPage = new Adw.PreferencesPage({
      name: liveActivitiesSpec?.id ?? 'live-activities',
      title: t('Live Activities'),
      icon_name: liveActivitiesSpec?.iconName ?? 'preferences-system-notifications-symbolic',
    });

    const liveActivitiesMasterGroup = new Adw.PreferencesGroup({
      title: tm('Live Activities'),
      description: tm('Show live pills for media, battery, Bluetooth, timer, and downloads'),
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
    liveActivitiesMasterGroup.add(liveActivitiesRow);

    const activityChannelsGroup = new Adw.PreferencesGroup({
      title: tm('Activity Channels'),
      description: tm('Live indicators automatically displayed on the notch wings and compact bubble'),
    });

    const channelSpecs: readonly {
      readonly titleKey: string;
      readonly subtitleKey: string;
      readonly iconName: string;
    }[] = [
      {
        titleKey: 'Quick Peek (Media)',
        subtitleKey: 'Album cover art and monochrome equalizer on track change',
        iconName: 'audio-x-generic-symbolic',
      },
      {
        titleKey: 'Bluetooth & Battery',
        subtitleKey: 'Headset battery rings (L/R/Case) and sticky low-battery alert',
        iconName: 'bluetooth-active-symbolic',
      },
      {
        titleKey: 'Downloads',
        subtitleKey: 'Live progress ring synced from File Tray and ~/Downloads',
        iconName: 'folder-download-symbolic',
      },
      {
        titleKey: 'Timer & Pomodoro',
        subtitleKey: 'Amber countdown pill and Timer Done alert',
        iconName: 'alarm-symbolic',
      },
    ];

    const activityChannelRows: {
      readonly row: ActionRow;
      readonly titleKey: string;
      readonly subtitleKey: string;
    }[] = [];

    for (const ch of channelSpecs) {
      const chRow = new Adw.ActionRow({
        title: tm(ch.titleKey),
        subtitle: tm(ch.subtitleKey),
      });
      chRow.add_prefix(
        new Gtk.Image({
          icon_name: ch.iconName,
          pixel_size: 16,
          valign: Gtk.Align.CENTER,
        }),
      );
      chRow.sensitive = snapshot.liveActivitiesEnabled;
      activityChannelsGroup.add(chRow);
      activityChannelRows.push({ row: chRow, titleKey: ch.titleKey, subtitleKey: ch.subtitleKey });
    }

    liveActivitiesPage.add(liveActivitiesMasterGroup);
    liveActivitiesPage.add(activityChannelsGroup);

    // 5. Mixer & HUD (Bộ trộn & HUD): HUD style & System Pulse view mode
    const mixerHudSpec = SETTINGS_HUB_PAGES[4];
    const mixerHudPage = new Adw.PreferencesPage({
      name: mixerHudSpec?.id ?? 'mixer-hud',
      title: t('Mixer & HUD'),
      icon_name: mixerHudSpec?.iconName ?? 'audio-speakers-symbolic',
    });

    const hudGroup = new Adw.PreferencesGroup({
      title: tm('System HUD'),
      description: tm('16-capsule volume meter (0–200% amber boost) and brightness comet bar'),
    });

    const hudStyleRow = new Adw.ComboRow({
      title: tm('HUD style'),
      model: Gtk.StringList.new([t('Classic (Floating)'), t('Inline (Top Bar)')]),
      selected: Math.max(0, HUD_STYLES.indexOf(snapshot.hudStyle)),
    });
    hudStyleRow.connect('notify::selected', () => {
      if (syncingFromStore) {
        return;
      }
      const next = HUD_STYLES[hudStyleRow.selected] ?? HUD_STYLES[0];
      controller.setHudStyle(next);
    });
    hudGroup.add(hudStyleRow);

    const pulseGroup = new Adw.PreferencesGroup({
      title: tm('System Pulse Telemetry'),
      description: tm('Choose how CPU, RAM, GPU, disk, battery, and network metrics are displayed'),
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
    pulseGroup.add(pulseViewRow);

    mixerHudPage.add(hudGroup);
    mixerHudPage.add(pulseGroup);

    // 6. System & Language (Hệ thống & Ngôn ngữ): Live vi/en, Shortcuts, nasu-daemon info & Reset
    const systemLangSpec = SETTINGS_HUB_PAGES[5];
    const systemLangPage = new Adw.PreferencesPage({
      name: systemLangSpec?.id ?? 'system-language',
      title: t('System & Language'),
      icon_name: systemLangSpec?.iconName ?? 'preferences-system-symbolic',
    });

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
        showToast('Invalid shortcut format');
      }
    });
    shortcutsGroup.add(shortcutRow);

    const daemonGroup = new Adw.PreferencesGroup({
      title: tm('Background Daemon'),
      description: tm('IPC socket and native Linux providers (MPRIS, PipeWire, BlueZ, inotify)'),
    });

    const daemonRow = new Adw.ActionRow({
      title: tm('nasu-daemon IPC'),
      subtitle: tm('Unix domain socket at $XDG_RUNTIME_DIR/nasu-island.sock'),
    });
    daemonRow.add_prefix(
      new Gtk.Image({
        icon_name: 'network-server-symbolic',
        pixel_size: 16,
        valign: Gtk.Align.CENTER,
      }),
    );
    daemonGroup.add(daemonRow);

    const resetGroup = new Adw.PreferencesGroup({
      title: tm('Reset'),
    });

    const resetRow = new Adw.ActionRow({
      title: tm('Reset to Defaults'),
      subtitle: tm('Restore all 11 nasuIsland settings to their default values'),
    });
    const resetButton = new Gtk.Button({
      label: t('Reset to Defaults'),
      valign: Gtk.Align.CENTER,
      css_classes: ['destructive-action'],
    });
    resetButton.connect('clicked', () => {
      controller.resetAllToDefaults();
      showToast('Settings restored to defaults');
    });
    resetRow.add_suffix(resetButton);
    resetGroup.add(resetRow);

    systemLangPage.add(languageGroup);
    systemLangPage.add(shortcutsGroup);
    systemLangPage.add(daemonGroup);
    systemLangPage.add(resetGroup);

    // Hardware-style 6-Section Left Navigation Sidebar (Adw.NavigationSplitView on Adw 1.9.1)
    const contentTitleLabel = new Gtk.Label({
      label: t('Appearance'),
      css_classes: ['title-4'],
    });
    const sidebarEntries: {
      readonly id: string;
      readonly titleKey: string;
      readonly label: Label;
      readonly row: ListBoxRow;
    }[] = [];
    let activePageId = 'appearance';

    if (typeof window.set_content === 'function') {
      const contentStack = new Gtk.Stack({
        transition_type: Gtk.StackTransitionType.CROSSFADE,
        hexpand: true,
        vexpand: true,
      });
      contentStack.add_named(appearancePage, 'appearance');
      contentStack.add_named(behaviorPage, 'behavior');
      contentStack.add_named(nookGridPage, 'nook-grid');
      contentStack.add_named(liveActivitiesPage, 'live-activities');
      contentStack.add_named(mixerHudPage, 'mixer-hud');
      contentStack.add_named(systemLangPage, 'system-language');
      contentStack.set_visible_child_name('appearance');

      const contentHeader = new Adw.HeaderBar({
        title_widget: contentTitleLabel,
        show_end_title_buttons: true,
      });
      const contentToolbar = new Adw.ToolbarView();
      contentToolbar.add_top_bar(contentHeader);
      contentToolbar.set_content(contentStack);

      const sidebarList = new Gtk.ListBox({
        selection_mode: Gtk.SelectionMode.SINGLE,
        css_classes: ['navigation-sidebar'],
      });

      for (const spec of SETTINGS_HUB_PAGES) {
        const rowBox = new Gtk.Box({
          orientation: Gtk.Orientation.HORIZONTAL,
          spacing: 10,
          margin_top: 8,
          margin_bottom: 8,
          margin_start: 10,
          margin_end: 10,
        });
        rowBox.append(
          new Gtk.Image({
            icon_name: spec.iconName,
            pixel_size: 16,
            valign: Gtk.Align.CENTER,
          }),
        );
        const label = new Gtk.Label({
          label: t(spec.titleKey),
          halign: Gtk.Align.START,
          hexpand: true,
        });
        rowBox.append(label);
        const listRow = new Gtk.ListBoxRow({
          name: spec.id,
          child: rowBox,
        });
        sidebarList.append(listRow);
        sidebarEntries.push({ id: spec.id, titleKey: spec.titleKey, label, row: listRow });
      }

      sidebarList.connect('row-selected', (_box, row) => {
        if (!row) {
          return;
        }
        const matched = sidebarEntries.find((entry) => entry.row === row);
        if (matched) {
          activePageId = matched.id;
          contentStack.set_visible_child_name(matched.id);
          contentTitleLabel.label = t(matched.titleKey);
        }
      });
      if (sidebarEntries[0]) {
        sidebarList.select_row(sidebarEntries[0].row);
      }

      const sidebarHeader = new Adw.HeaderBar({
        title_widget: new Gtk.Label({
          label: 'nasuIsland',
          css_classes: ['title-4'],
        }),
        show_end_title_buttons: false,
      });
      const sidebarToolbar = new Adw.ToolbarView();
      sidebarToolbar.add_top_bar(sidebarHeader);
      sidebarToolbar.set_content(sidebarList);

      const splitView = new Adw.NavigationSplitView({
        min_sidebar_width: 224,
        max_sidebar_width: 268,
        sidebar: new Adw.NavigationPage({
          title: 'nasuIsland',
          tag: 'sidebar',
          child: sidebarToolbar,
        }),
        content: new Adw.NavigationPage({
          title: t('Appearance'),
          tag: 'content',
          child: contentToolbar,
        }),
      });

      toastOverlay.set_child(splitView);
      window.set_content(toastOverlay);
    } else {
      window.add(appearancePage);
      window.add(behaviorPage);
      window.add(nookGridPage);
      window.add(liveActivitiesPage);
      window.add(mixerHudPage);
      window.add(systemLangPage);
    }

    const applySnapshotToUi = (next: PrefsDefaults): void => {
      syncingFromStore = true;
      try {
        const languageChanged = next.language !== snapshot.language;
        snapshot = next;

        materialRow.selected = Math.max(0, SURFACE_MATERIALS.indexOf(next.material));
        topBarModeRow.selected = Math.max(0, TOP_BAR_MODES.indexOf(next.topBarMode));
        hudStyleRow.selected = Math.max(0, HUD_STYLES.indexOf(next.hudStyle));
        hoverWidthRow.value = next.hoverCenterHalfWidthPx;
        hoverDelayRow.value = next.hoverDelayMs;
        edpRow.active = next.enabledMonitors.includes('eDP-1');
        dp2Row.active = next.enabledMonitors.includes('DP-2');
        customMonitorsRow.text = formatMonitorConnectorsCsv(next.enabledMonitors);
        liveActivitiesRow.active = next.liveActivitiesEnabled;
        for (const ch of activityChannelRows) {
          ch.row.sensitive = next.liveActivitiesEnabled;
        }
        pulseViewRow.selected = Math.max(0, PULSE_VIEW_MODES.indexOf(next.pulseViewMode));
        shortcutRow.text = next.toggleNookShortcut[0] ?? '';
        languageRow.selected = Math.max(0, UI_LANGUAGES.indexOf(next.language));

        for (const [mat, card] of previewCards.entries()) {
          const isSelected = next.material === mat;
          card.caption.label = isSelected ? `✓ ${t(card.labelKey)}` : t(card.labelKey);
          card.canvas.queue_draw();
        }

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
          // 1. Appearance
          appearancePage.title = t('Appearance');
          previewGroup.title = tm('Visual Preview');
          previewGroup.description = tm('Click a card to switch surface material immediately');
          surfaceGroup.title = tm('Surface & Top Bar');
          surfaceGroup.description = tm('Neutral frosted glass styling and top bar integration');
          materialRow.title = tm('Surface material');
          materialRow.subtitle = tm(
            'Choose between translucent Liquid Glass and solid Classic surface styling',
          );
          materialRow.model = Gtk.StringList.new([t('Liquid Glass'), t('Classic')]);
          materialRow.selected = Math.max(0, SURFACE_MATERIALS.indexOf(next.material));
          topBarModeRow.title = tm('Top bar mode');
          topBarModeRow.model = Gtk.StringList.new([
            t('Seamless Full-Width'),
            t('Slide Below'),
            t('Auto-Hide'),
          ]);
          topBarModeRow.selected = Math.max(0, TOP_BAR_MODES.indexOf(next.topBarMode));
          monitorsGroup.title = tm('Monitors');
          monitorsGroup.description = tm(
            'Choose which monitor connectors display nasuIsland. Leave all off to enable on every monitor.',
          );
          edpRow.title = tm('Built-in display (eDP-1)');
          dp2Row.title = tm('External display (DP-2)');
          customMonitorsRow.title = tm('Custom monitor connectors');

          // 2. Behavior
          behaviorPage.title = t('Behavior');
          hoverGroup.title = tm('Hover Trigger');
          hoverGroup.description = tm('Configure center hover sensitivity on the top bar');
          hoverDelayRow.title = tm('Hover dwell delay (ms)');
          hoverDelayRow.subtitle = tm('Delay before expanding the Island peek state (0–1000 ms)');
          hoverWidthRow.title = tm('Hover center half-width (px)');
          hoverWidthRow.subtitle = tm('Logical pixels around the horizontal center (60–320 px)');
          interactionGroup.title = tm('Window & Interaction Behavior');
          interactionGroup.description = tm(
            'Automatic fullscreen protection and responsive Nook gestures',
          );
          fullscreenAutoHideRow.title = tm('Fullscreen auto-hide');
          fullscreenAutoHideRow.subtitle = tm(
            'Automatically hides the top bar and Island when a fullscreen window is focused',
          );
          fullscreenBadge.label = t('Enabled');
          gesturesRow.title = tm('Open & dismiss gestures');
          gesturesRow.subtitle = tm(
            'Hover peek, center pill scroll, outside click, and Escape key dismissal',
          );
          gesturesBadge.label = t('Enabled');

          // 3. Nook Grid
          nookGridPage.title = t('Nook Grid');
          widgetsGroup.title = tm('Nook Widgets');
          widgetsGroup.description = tm(
            'Reorder widgets directly via drag-and-drop Edit Mode on Nook or adjust the list below',
          );
          for (const descriptor of AVAILABLE_NOOK_WIDGETS) {
            const entry = widgetRowMap.get(descriptor.id);
            if (entry) {
              entry.row.title = tm(descriptor.titleKey);
              entry.upBtn.tooltip_text = t('Move up');
              entry.downBtn.tooltip_text = t('Move down');
            }
          }

          // 4. Live Activities
          liveActivitiesPage.title = t('Live Activities');
          liveActivitiesMasterGroup.title = tm('Live Activities');
          liveActivitiesMasterGroup.description = tm(
            'Show live pills for media, battery, Bluetooth, timer, and downloads',
          );
          liveActivitiesRow.title = tm('Live Activities');
          liveActivitiesRow.subtitle = tm(
            'Show live pills for media, battery, Bluetooth, timer, and downloads',
          );
          activityChannelsGroup.title = tm('Activity Channels');
          activityChannelsGroup.description = tm(
            'Live indicators automatically displayed on the notch wings and compact bubble',
          );
          for (const ch of activityChannelRows) {
            ch.row.title = tm(ch.titleKey);
            ch.row.subtitle = tm(ch.subtitleKey);
          }

          // 5. Mixer & HUD
          mixerHudPage.title = t('Mixer & HUD');
          hudGroup.title = tm('System HUD');
          hudGroup.description = tm(
            '16-capsule volume meter (0–200% amber boost) and brightness comet bar',
          );
          hudStyleRow.title = tm('HUD style');
          hudStyleRow.model = Gtk.StringList.new([t('Classic (Floating)'), t('Inline (Top Bar)')]);
          hudStyleRow.selected = Math.max(0, HUD_STYLES.indexOf(next.hudStyle));
          pulseGroup.title = tm('System Pulse Telemetry');
          pulseGroup.description = tm(
            'Choose how CPU, RAM, GPU, disk, battery, and network metrics are displayed',
          );
          pulseViewRow.title = tm('System Pulse view mode');
          pulseViewRow.model = Gtk.StringList.new([
            t('Cards (40-sample chart)'),
            t('Rings'),
            t('List'),
          ]);
          pulseViewRow.selected = Math.max(0, PULSE_VIEW_MODES.indexOf(next.pulseViewMode));

          // 6. System & Language
          systemLangPage.title = t('System & Language');
          languageGroup.title = tm('Interface Language');
          languageRow.title = tm('Language');
          languageRow.model = Gtk.StringList.new([t('Vietnamese'), t('English')]);
          languageRow.selected = Math.max(0, UI_LANGUAGES.indexOf(next.language));
          shortcutsGroup.title = tm('Keyboard Shortcuts');
          shortcutRow.title = tm('Toggle Nook shortcut');
          daemonGroup.title = tm('Background Daemon');
          daemonGroup.description = tm(
            'IPC socket and native Linux providers (MPRIS, PipeWire, BlueZ, inotify)',
          );
          daemonRow.title = tm('nasu-daemon IPC');
          daemonRow.subtitle = tm('Unix domain socket at $XDG_RUNTIME_DIR/nasu-island.sock');
          resetGroup.title = tm('Reset');
          resetRow.title = tm('Reset to Defaults');
          resetRow.subtitle = tm('Restore all 11 nasuIsland settings to their default values');
          resetButton.label = t('Reset to Defaults');

          for (const entry of sidebarEntries) {
            entry.label.label = t(entry.titleKey);
            if (entry.id === activePageId) {
              contentTitleLabel.label = t(entry.titleKey);
            }
          }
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
