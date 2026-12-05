import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  ALL_GSETTINGS_KEYS,
  DEFAULT_PREFS,
  GSETTINGS_KEYS,
  I18N_CATALOG_EN,
  I18N_CATALOG_VI,
  PREFS_SCHEMA_ID,
  SETTINGS_HUB_PAGES,
  SettingsHubController,
  clampHoverCenterHalfWidth,
  clampHoverDelayMs,
  escapePangoMarkup,
  formatMonitorConnectorsCsv,
  isValidShortcutAccelerator,
  moveNookWidget,
  normalizeEnabledMonitors,
  normalizeHudStyle,
  normalizeLanguage,
  normalizeNookWidgets,
  normalizePulseViewMode,
  normalizeSurfaceMaterial,
  normalizeTopBarMode,
  parseMonitorConnectorsCsv,
  toggleNookWidget,
  translatePrefsLabel,
  type PrefsDefaults,
  type SettingsStoreAdapter,
} from '../src/model.js';

class InMemorySettingsStore implements SettingsStoreAdapter {
  private readonly values = new Map<string, unknown>();
  private readonly listeners = new Map<number, (...args: unknown[]) => void>();
  private nextSignalId = 1;

  public constructor() {
    this.seedDefaults();
  }

  public get_string(key: string): string {
    return String(this.values.get(key) ?? '');
  }

  public set_string(key: string, value: string): boolean {
    this.values.set(key, value);
    this.emitChanged(key);
    return true;
  }

  public get_int(key: string): number {
    return Number(this.values.get(key) ?? 0);
  }

  public set_int(key: string, value: number): boolean {
    this.values.set(key, value);
    this.emitChanged(key);
    return true;
  }

  public get_boolean(key: string): boolean {
    return Boolean(this.values.get(key));
  }

  public set_boolean(key: string, value: boolean): boolean {
    this.values.set(key, value);
    this.emitChanged(key);
    return true;
  }

  public get_strv(key: string): string[] {
    const val = this.values.get(key);
    return Array.isArray(val) ? [...(val as string[])] : [];
  }

  public set_strv(key: string, value: readonly string[]): boolean {
    this.values.set(key, [...value]);
    this.emitChanged(key);
    return true;
  }

  public reset(key: string): void {
    const defaults: Record<string, unknown> = {
      [GSETTINGS_KEYS.material]: DEFAULT_PREFS.material,
      [GSETTINGS_KEYS.topBarMode]: DEFAULT_PREFS.topBarMode,
      [GSETTINGS_KEYS.enabledMonitors]: [...DEFAULT_PREFS.enabledMonitors],
      [GSETTINGS_KEYS.language]: DEFAULT_PREFS.language,
      [GSETTINGS_KEYS.hoverCenterHalfWidthPx]: DEFAULT_PREFS.hoverCenterHalfWidthPx,
      [GSETTINGS_KEYS.hoverDelayMs]: DEFAULT_PREFS.hoverDelayMs,
      [GSETTINGS_KEYS.nookWidgets]: [...DEFAULT_PREFS.nookWidgets],
      [GSETTINGS_KEYS.liveActivitiesEnabled]: DEFAULT_PREFS.liveActivitiesEnabled,
      [GSETTINGS_KEYS.pulseViewMode]: DEFAULT_PREFS.pulseViewMode,
      [GSETTINGS_KEYS.hudStyle]: DEFAULT_PREFS.hudStyle,
      [GSETTINGS_KEYS.toggleNookShortcut]: [...DEFAULT_PREFS.toggleNookShortcut],
    };
    this.values.set(key, defaults[key]);
    this.emitChanged(key);
  }

  public connect(_signalName: string, callback: (...args: unknown[]) => void): number {
    const id = this.nextSignalId++;
    this.listeners.set(id, callback);
    return id;
  }

  public disconnect(handlerId: number): void {
    this.listeners.delete(handlerId);
  }

  public get listenerCount(): number {
    return this.listeners.size;
  }

  private seedDefaults(): void {
    for (const key of ALL_GSETTINGS_KEYS) {
      this.reset(key);
    }
  }

  private emitChanged(key: string): void {
    for (const cb of [...this.listeners.values()]) {
      cb(this, key);
    }
  }
}

function parsePoCatalog(poPath: string): Map<string, string> {
  const lines = fs.readFileSync(poPath, 'utf8').split(/\r?\n/);
  const map = new Map<string, string>();
  let currentId: string | null = null;
  let currentStr: string | null = null;
  let mode: 'idle' | 'id' | 'str' = 'idle';

  const flush = (): void => {
    if (currentId !== null && currentStr !== null) {
      map.set(currentId, currentStr);
    }
    currentId = null;
    currentStr = null;
    mode = 'idle';
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length === 0) {
      flush();
      continue;
    }
    if (line.startsWith('#')) {
      continue;
    }
    if (line.startsWith('msgid ')) {
      flush();
      currentId = JSON.parse(line.slice(6)) as string;
      mode = 'id';
      continue;
    }
    if (line.startsWith('msgstr ')) {
      currentStr = JSON.parse(line.slice(7)) as string;
      mode = 'str';
      continue;
    }
    if (line.startsWith('"')) {
      const part = JSON.parse(line) as string;
      if (mode === 'id' && currentId !== null) {
        currentId += part;
      } else if (mode === 'str' && currentStr !== null) {
        currentStr += part;
      }
    }
  }
  flush();
  return map;
}

test('prefs model: covers all 11 GSettings schema keys with matching defaults and bounds', () => {
  const schemaPath = path.resolve(
    process.cwd(),
    'schemas',
    'org.gnome.shell.extensions.nasu-island.gschema.xml',
  );
  const schemaXml = fs.readFileSync(schemaPath, 'utf8');
  const schemaKeys = [...schemaXml.matchAll(/<key\s+name="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((k): k is string => k !== undefined);

  assert.equal(PREFS_SCHEMA_ID, 'org.gnome.shell.extensions.nasu-island');
  assert.equal(schemaKeys.length, 11);
  assert.deepEqual([...ALL_GSETTINGS_KEYS].sort(), [...schemaKeys].sort());

  const pageKeys = SETTINGS_HUB_PAGES.flatMap((page) => page.keys);
  assert.deepEqual([...pageKeys].sort(), [...ALL_GSETTINGS_KEYS].sort());

  assert.equal(DEFAULT_PREFS.material, 'liquid-glass');
  assert.equal(DEFAULT_PREFS.topBarMode, 'seamless-full-width');
  assert.equal(DEFAULT_PREFS.language, 'vi');
  assert.equal(DEFAULT_PREFS.hoverCenterHalfWidthPx, 130);
  assert.equal(DEFAULT_PREFS.hoverDelayMs, 120);
  assert.equal(DEFAULT_PREFS.liveActivitiesEnabled, true);
  assert.equal(DEFAULT_PREFS.pulseViewMode, 'cards');
  assert.equal(DEFAULT_PREFS.hudStyle, 'classic');
  assert.deepEqual(DEFAULT_PREFS.toggleNookShortcut, ['<Super>i']);

  assert.equal(clampHoverCenterHalfWidth(20), 60);
  assert.equal(clampHoverCenterHalfWidth(145.6), 146);
  assert.equal(clampHoverCenterHalfWidth(999), 320);
  assert.equal(clampHoverCenterHalfWidth(Number.NaN), 130);

  assert.equal(clampHoverDelayMs(-10), 0);
  assert.equal(clampHoverDelayMs(250), 250);
  assert.equal(clampHoverDelayMs(5000), 1000);

  assert.equal(normalizeSurfaceMaterial('invalid'), 'liquid-glass');
  assert.equal(normalizeTopBarMode('invalid'), 'seamless-full-width');
  assert.equal(normalizeLanguage('fr'), 'vi');
  assert.equal(normalizePulseViewMode('grid'), 'cards');
  assert.equal(normalizeHudStyle('inline'), 'inline');
  assert.equal(normalizeHudStyle('invalid'), 'classic');
});

test('prefs model: monitor list, widget toggle/reorder, and shortcut validation helpers', () => {
  assert.deepEqual(normalizeEnabledMonitors([' eDP-1 ', 'DP-2', 'eDP-1', '']), ['eDP-1', 'DP-2']);
  assert.deepEqual(parseMonitorConnectorsCsv('eDP-1, DP-2, eDP-1'), ['eDP-1', 'DP-2']);
  assert.equal(formatMonitorConnectorsCsv(['eDP-1', 'DP-2']), 'eDP-1, DP-2');

  const normalizedWidgets = normalizeNookWidgets(['media', 'unknown', 'pulse', 'media']);
  assert.deepEqual(normalizedWidgets, ['media', 'pulse']);

  const withTimer = toggleNookWidget(normalizedWidgets, 'timer', true);
  assert.deepEqual(withTimer, ['media', 'pulse', 'timer']);

  const movedUp = moveNookWidget(withTimer, 'timer', 'up');
  assert.deepEqual(movedUp, ['media', 'timer', 'pulse']);

  const movedDown = moveNookWidget(movedUp, 'media', 'down');
  assert.deepEqual(movedDown, ['timer', 'media', 'pulse']);

  const removed = toggleNookWidget(movedDown, 'media', false);
  assert.deepEqual(removed, ['timer', 'pulse']);

  assert.equal(isValidShortcutAccelerator('<Super>i'), true);
  assert.equal(isValidShortcutAccelerator('<Ctrl><Alt>n'), true);
  assert.equal(isValidShortcutAccelerator('<InvalidMod>i'), false);
  assert.equal(isValidShortcutAccelerator('not a shortcut!'), false);
});

test('SettingsHubController: hot-reload updates, shortcut guard, resetAllToDefaults, and clean dispose', () => {
  const store = new InMemorySettingsStore();
  const controller = new SettingsHubController(store);
  const snapshots: PrefsDefaults[] = [];
  const unsubscribe = controller.subscribe((snap) => snapshots.push(snap));

  controller.setMaterial('classic');
  controller.setTopBarMode('auto-hide');
  controller.setHoverCenterHalfWidthPx(500);
  controller.setHoverDelayMs(-5);
  controller.toggleMonitor('eDP-1', true);
  controller.toggleMonitor('DP-2', true);
  controller.toggleWidget('timer', true);
  controller.reorderWidget('timer', 'up');
  controller.setLiveActivitiesEnabled(false);
  controller.setPulseViewMode('rings');
  controller.setHudStyle('inline');
  controller.setLanguage('en');

  assert.equal(controller.setToggleNookShortcut('bad shortcut!').ok, false);
  assert.equal(controller.setToggleNookShortcut('<Super><Shift>n').ok, true);

  const modified = controller.readSnapshot();
  assert.equal(modified.material, 'classic');
  assert.equal(modified.topBarMode, 'auto-hide');
  assert.equal(modified.hoverCenterHalfWidthPx, 320);
  assert.equal(modified.hoverDelayMs, 0);
  assert.deepEqual(modified.enabledMonitors, ['eDP-1', 'DP-2']);
  assert.equal(modified.nookWidgets.includes('timer'), true);
  assert.equal(modified.liveActivitiesEnabled, false);
  assert.equal(modified.pulseViewMode, 'rings');
  assert.equal(modified.hudStyle, 'inline');
  assert.equal(modified.language, 'en');
  assert.deepEqual(modified.toggleNookShortcut, ['<Super><Shift>n']);
  assert.ok(snapshots.length > 0);

  const restored = controller.resetAllToDefaults();
  assert.deepEqual(restored, DEFAULT_PREFS);
  assert.deepEqual(controller.readSnapshot(), DEFAULT_PREFS);

  unsubscribe();
  controller.dispose();
  controller.dispose();
  assert.equal(store.listenerCount, 0);
});

test('i18n parity: po/vi.po, po/en.po, and prefs fallback catalogs stay 100% synchronized', () => {
  const viPo = parsePoCatalog(path.resolve(process.cwd(), 'po', 'vi.po'));
  const enPo = parsePoCatalog(path.resolve(process.cwd(), 'po', 'en.po'));

  const viKeys = [...viPo.keys()].filter((k) => k.length > 0).sort();
  const enKeys = [...enPo.keys()].filter((k) => k.length > 0).sort();
  const modelKeys = Object.keys(I18N_CATALOG_VI).sort();

  assert.deepEqual(viKeys, enKeys);
  assert.deepEqual(viKeys, modelKeys);
  assert.deepEqual(Object.keys(I18N_CATALOG_EN).sort(), modelKeys);

  for (const key of viKeys) {
    assert.ok((viPo.get(key) ?? '').trim().length > 0, `po/vi.po missing msgstr for "${key}"`);
    assert.ok((enPo.get(key) ?? '').trim().length > 0, `po/en.po missing msgstr for "${key}"`);
    assert.equal(viPo.get(key), I18N_CATALOG_VI[key], `I18N_CATALOG_VI mismatch for "${key}"`);
    assert.equal(enPo.get(key), I18N_CATALOG_EN[key], `I18N_CATALOG_EN mismatch for "${key}"`);
  }

  // Required Vietnamese label for seamless-full-width
  assert.equal(viPo.get('Seamless Full-Width'), 'Thanh dài liền mạch');
  assert.equal(translatePrefsLabel('vi', 'Seamless Full-Width'), 'Thanh dài liền mạch');
  assert.equal(translatePrefsLabel('en', 'Seamless Full-Width'), 'Seamless Full-Width');
});

test('escapePangoMarkup: escapes &, <, > safely for GTK4/Adwaita markup labels in vi and en', () => {
  assert.equal(escapePangoMarkup(''), '');
  assert.equal(escapePangoMarkup('Plain label 123'), 'Plain label 123');
  assert.equal(escapePangoMarkup('A & B <C> "D"'), 'A &amp; B &lt;C&gt; "D"');

  // Vietnamese group & row titles containing raw ampersands
  assert.equal(
    escapePangoMarkup(translatePrefsLabel('vi', 'Surface & Top Bar')),
    'Bề mặt &amp; Thanh trên cùng',
  );
  assert.equal(
    escapePangoMarkup(translatePrefsLabel('vi', 'Nook & Live Activities')),
    'Nook &amp; Hoạt động trực tiếp',
  );
  assert.equal(
    escapePangoMarkup(translatePrefsLabel('vi', 'Timer & Pomodoro')),
    'Hẹn giờ &amp; Pomodoro',
  );

  // English counterparts and angle-bracket accelerator strings
  assert.equal(
    escapePangoMarkup(translatePrefsLabel('en', 'Surface & Top Bar')),
    'Surface &amp; Top Bar',
  );
  assert.equal(
    escapePangoMarkup(translatePrefsLabel('en', 'Nook & Live Activities')),
    'Nook &amp; Live Activities',
  );
  assert.equal(
    escapePangoMarkup(translatePrefsLabel('en', 'Timer & Pomodoro')),
    'Timer &amp; Pomodoro',
  );
  assert.equal(
    escapePangoMarkup(translatePrefsLabel('vi', 'GTK accelerator format such as <Super>i')),
    'Định dạng phím tắt GTK như &lt;Super&gt;i',
  );
  assert.equal(
    escapePangoMarkup(translatePrefsLabel('en', 'GTK accelerator format such as <Super>i')),
    'GTK accelerator format such as &lt;Super&gt;i',
  );
});

test('Settings Hub v3 (#12): defines exactly 6 sidebar sections covering all 11 GSettings keys with vi/en translations', () => {
  assert.equal(SETTINGS_HUB_PAGES.length, 6);
  assert.deepEqual(
    SETTINGS_HUB_PAGES.map((page) => page.id),
    ['appearance', 'behavior', 'nook-grid', 'live-activities', 'mixer-hud', 'system-language'],
  );

  // Verify Vietnamese and English titles for all 6 sections and safe Pango escaping
  assert.deepEqual(
    SETTINGS_HUB_PAGES.map((page) => translatePrefsLabel('vi', page.titleKey)),
    [
      'Giao diện',
      'Hành vi',
      'Lưới Nook',
      'Hoạt động trực tiếp',
      'Bộ trộn & HUD',
      'Hệ thống & Ngôn ngữ',
    ],
  );
  assert.deepEqual(
    SETTINGS_HUB_PAGES.map((page) => translatePrefsLabel('en', page.titleKey)),
    [
      'Appearance',
      'Behavior',
      'Nook Grid',
      'Live Activities',
      'Mixer & HUD',
      'System & Language',
    ],
  );
  assert.equal(escapePangoMarkup(translatePrefsLabel('vi', 'Mixer & HUD')), 'Bộ trộn &amp; HUD');
  assert.equal(
    escapePangoMarkup(translatePrefsLabel('vi', 'System & Language')),
    'Hệ thống &amp; Ngôn ngữ',
  );
  assert.equal(
    escapePangoMarkup(translatePrefsLabel('vi', 'Bluetooth & Battery')),
    'Bluetooth &amp; Pin',
  );

  // Ensure every GSettings key belongs to exactly one of the 6 sections (zero duplicates, zero missing)
  const flatKeys = SETTINGS_HUB_PAGES.flatMap((page) => page.keys);
  assert.equal(flatKeys.length, ALL_GSETTINGS_KEYS.length);
  assert.equal(new Set(flatKeys).size, ALL_GSETTINGS_KEYS.length);
  assert.deepEqual([...flatKeys].sort(), [...ALL_GSETTINGS_KEYS].sort());
});
