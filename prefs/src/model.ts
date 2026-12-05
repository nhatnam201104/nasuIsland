export const PREFS_SCHEMA_ID = 'org.gnome.shell.extensions.nasu-island' as const;

export const SURFACE_MATERIALS = ['liquid-glass', 'classic'] as const;
export type PrefsSurfaceMaterial = (typeof SURFACE_MATERIALS)[number];

export const TOP_BAR_MODES = ['seamless-full-width', 'slide-below', 'auto-hide'] as const;
export type PrefsTopBarMode = (typeof TOP_BAR_MODES)[number];

export const UI_LANGUAGES = ['vi', 'en'] as const;
export type PrefsLanguage = (typeof UI_LANGUAGES)[number];

export const PULSE_VIEW_MODES = ['cards', 'rings', 'list'] as const;
export type PrefsPulseViewMode = (typeof PULSE_VIEW_MODES)[number];

export const HUD_STYLES = ['classic', 'inline'] as const;
export type PrefsHudStyle = (typeof HUD_STYLES)[number];

export const HOVER_CENTER_HALF_WIDTH_MIN = 60 as const;
export const HOVER_CENTER_HALF_WIDTH_MAX = 320 as const;
export const HOVER_DELAY_MS_MIN = 0 as const;
export const HOVER_DELAY_MS_MAX = 1000 as const;

export const GSETTINGS_KEYS = {
  material: 'material',
  topBarMode: 'top-bar-mode',
  enabledMonitors: 'enabled-monitors',
  language: 'language',
  hoverCenterHalfWidthPx: 'hover-center-half-width-px',
  hoverDelayMs: 'hover-delay-ms',
  nookWidgets: 'nook-widgets',
  liveActivitiesEnabled: 'live-activities-enabled',
  pulseViewMode: 'pulse-view-mode',
  hudStyle: 'hud-style',
  toggleNookShortcut: 'toggle-nook-shortcut',
} as const;

export type GSettingsKey = (typeof GSETTINGS_KEYS)[keyof typeof GSETTINGS_KEYS];

export const ALL_GSETTINGS_KEYS: readonly GSettingsKey[] = [
  GSETTINGS_KEYS.material,
  GSETTINGS_KEYS.topBarMode,
  GSETTINGS_KEYS.enabledMonitors,
  GSETTINGS_KEYS.language,
  GSETTINGS_KEYS.hoverCenterHalfWidthPx,
  GSETTINGS_KEYS.hoverDelayMs,
  GSETTINGS_KEYS.nookWidgets,
  GSETTINGS_KEYS.liveActivitiesEnabled,
  GSETTINGS_KEYS.pulseViewMode,
  GSETTINGS_KEYS.hudStyle,
  GSETTINGS_KEYS.toggleNookShortcut,
] as const;

export const COMMON_MONITOR_CONNECTORS = ['eDP-1', 'DP-2'] as const;

export interface NookWidgetDescriptor {
  readonly id: string;
  readonly titleKey: string;
}

export const AVAILABLE_NOOK_WIDGETS: readonly NookWidgetDescriptor[] = [
  { id: 'media', titleKey: 'Media' },
  { id: 'volume-mixer', titleKey: 'Volume Mixer' },
  { id: 'lyrics', titleKey: 'Lyrics' },
  { id: 'pulse', titleKey: 'System Pulse' },
  { id: 'downloads', titleKey: 'File Tray' },
  { id: 'timer', titleKey: 'Timer & Pomodoro' },
  { id: 'bluetooth', titleKey: 'Bluetooth' },
] as const;

const KNOWN_WIDGET_IDS = new Set<string>(AVAILABLE_NOOK_WIDGETS.map((item) => item.id));

export interface PrefsDefaults {
  readonly material: PrefsSurfaceMaterial;
  readonly topBarMode: PrefsTopBarMode;
  readonly enabledMonitors: readonly string[];
  readonly language: PrefsLanguage;
  readonly hoverCenterHalfWidthPx: number;
  readonly hoverDelayMs: number;
  readonly nookWidgets: readonly string[];
  readonly liveActivitiesEnabled: boolean;
  readonly pulseViewMode: PrefsPulseViewMode;
  readonly hudStyle: PrefsHudStyle;
  readonly toggleNookShortcut: readonly string[];
}

export const DEFAULT_PREFS: PrefsDefaults = {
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

export type SettingsHubPageId =
  | 'appearance'
  | 'behavior'
  | 'nook-grid'
  | 'live-activities'
  | 'mixer-hud'
  | 'system-language';

export interface SettingsHubPageSpec {
  readonly id: SettingsHubPageId;
  readonly titleKey: string;
  readonly iconName: string;
  readonly keys: readonly GSettingsKey[];
}

export const SETTINGS_HUB_PAGES: readonly SettingsHubPageSpec[] = [
  {
    id: 'appearance',
    titleKey: 'Appearance',
    iconName: 'preferences-desktop-appearance-symbolic',
    keys: [
      GSETTINGS_KEYS.material,
      GSETTINGS_KEYS.topBarMode,
      GSETTINGS_KEYS.enabledMonitors,
    ],
  },
  {
    id: 'behavior',
    titleKey: 'Behavior',
    iconName: 'input-mouse-symbolic',
    keys: [
      GSETTINGS_KEYS.hoverCenterHalfWidthPx,
      GSETTINGS_KEYS.hoverDelayMs,
    ],
  },
  {
    id: 'nook-grid',
    titleKey: 'Nook Grid',
    iconName: 'view-grid-symbolic',
    keys: [GSETTINGS_KEYS.nookWidgets],
  },
  {
    id: 'live-activities',
    titleKey: 'Live Activities',
    iconName: 'preferences-system-notifications-symbolic',
    keys: [GSETTINGS_KEYS.liveActivitiesEnabled],
  },
  {
    id: 'mixer-hud',
    titleKey: 'Mixer & HUD',
    iconName: 'audio-speakers-symbolic',
    keys: [GSETTINGS_KEYS.hudStyle, GSETTINGS_KEYS.pulseViewMode],
  },
  {
    id: 'system-language',
    titleKey: 'System & Language',
    iconName: 'preferences-system-symbolic',
    keys: [GSETTINGS_KEYS.toggleNookShortcut, GSETTINGS_KEYS.language],
  },
] as const;

export const I18N_CATALOG_VI: Readonly<Record<string, string>> = {
  nasuIsland: 'nasuIsland',
  General: 'Chung',
  'Surface material': 'Chất liệu bề mặt',
  'Liquid Glass': 'Kính lỏng',
  Classic: 'Cổ điển',
  'Top bar mode': 'Chế độ thanh trên cùng',
  'Seamless Full-Width': 'Thanh dài liền mạch',
  'Slide Below': 'Trượt phía dưới',
  'Auto-Hide': 'Tự động ẩn',
  Language: 'Ngôn ngữ',
  'Live Activities': 'Hoạt động trực tiếp',
  'System Pulse view mode': 'Chế độ hiển thị System Pulse',
  'Nook Widgets': 'Tiện ích Nook',
  'Appearance & Top Bar': 'Giao diện & Thanh trên cùng',
  'Monitors & Nook': 'Màn hình & Nook',
  'Shortcuts & Language': 'Phím tắt & Ngôn ngữ',
  'Surface & Top Bar': 'Bề mặt & Thanh trên cùng',
  'Neutral frosted glass styling and top bar integration':
    'Phong cách kính mờ trung tính và cách gắn thanh trên cùng',
  'Hover Trigger': 'Vùng rê chuột kích hoạt',
  'Configure center hover sensitivity on the top bar':
    'Tùy chỉnh độ nhạy vùng rê chuột giữa thanh trên cùng',
  'Hover center half-width (px)': 'Nửa chiều rộng vùng rê chuột (px)',
  'Logical pixels around the horizontal center (60–320 px)':
    'Số pixel logic tính từ tâm ngang (60–320 px)',
  'Hover dwell delay (ms)': 'Độ trễ giữ chuột (ms)',
  'Delay before expanding the Island peek state (0–1000 ms)':
    'Thời gian chờ trước khi mở trạng thái xem nhanh (0–1000 ms)',
  Monitors: 'Màn hình',
  'Choose which monitor connectors display nasuIsland. Leave all off to enable on every monitor.':
    'Chọn cổng màn hình hiển thị nasuIsland. Tắt tất cả để bật trên mọi màn hình.',
  'Built-in display (eDP-1)': 'Màn hình tích hợp (eDP-1)',
  'External display (DP-2)': 'Màn hình ngoài (DP-2)',
  'Custom monitor connectors': 'Cổng màn hình tùy chỉnh',
  'Comma-separated connector names (for example eDP-1, DP-2)':
    'Danh sách cổng phân tách bằng dấu phẩy (ví dụ eDP-1, DP-2)',
  'Nook & Live Activities': 'Nook & Hoạt động trực tiếp',
  'Enable, disable, and reorder widgets shown in the expanded Nook':
    'Bật, tắt và sắp xếp thứ tự tiện ích hiển thị trong Nook',
  'Show live pills for media, battery, Bluetooth, timer, and downloads':
    'Hiển thị thẻ trực tiếp cho nhạc, pin, Bluetooth, bộ đếm giờ và tải xuống',
  'Cards (40-sample chart)': 'Thẻ (biểu đồ 40 mẫu)',
  Rings: 'Vòng tròn',
  List: 'Danh sách',
  'Move up': 'Di chuyển lên',
  'Move down': 'Di chuyển xuống',
  'Keyboard Shortcuts': 'Phím tắt',
  'Toggle Nook shortcut': 'Phím tắt mở/đóng Nook',
  'GTK accelerator format such as <Super>i': 'Định dạng phím tắt GTK như <Super>i',
  'Invalid shortcut format': 'Định dạng phím tắt không hợp lệ',
  'Interface Language': 'Ngôn ngữ giao diện',
  Vietnamese: 'Tiếng Việt',
  English: 'English',
  Reset: 'Khôi phục',
  'Reset to Defaults': 'Khôi phục mặc định',
  'Restore all 10 nasuIsland settings to their default values':
    'Đặt lại toàn bộ 10 thiết lập nasuIsland về giá trị mặc định',
  'Settings restored to defaults': 'Đã khôi phục thiết lập về mặc định',
  Media: 'Phương tiện',
  Lyrics: 'Lời bài hát',
  'Volume Mixer': 'Bộ trộn âm lượng',
  'System Pulse': 'Nhịp hệ thống',
  'File Tray': 'Khay tệp',
  Downloads: 'Tải xuống',
  'Timer & Pomodoro': 'Hẹn giờ & Pomodoro',
  Bluetooth: 'Bluetooth',
  'Nothing playing': 'Chưa có nội dung phát',
  'No synced lyrics available': 'Chưa có lời bài hát đồng bộ',
  'No active audio streams': 'Không có luồng âm thanh đang phát',
  'Output device': 'Thiết bị đầu ra',
  CPU: 'CPU',
  Memory: 'Bộ nhớ',
  GPU: 'GPU',
  Network: 'Mạng',
  Power: 'Công suất',
  Download: 'Tải xuống',
  Upload: 'Tải lên',
  'File tray is empty': 'Khay tệp đang trống',
  Downloading: 'Đang tải',
  Completed: 'Hoàn tất',
  Failed: 'Thất bại',
  Paused: 'Tạm dừng',
  'Release to hold files in tray': 'Thả để giữ tệp trong khay',
  'Drop files here to hold, drag out, or zip': 'Thả tệp vào đây để giữ tạm, kéo ra hoặc nén ZIP',
  'No active downloads': 'Không có mục tải xuống nào',
  Timer: 'Hẹn giờ',
  'Quick Timer': 'Hẹn giờ nhanh',
  Focus: 'Tập trung',
  'Short Break': 'Nghỉ ngắn',
  'Long Break': 'Nghỉ dài',
  'No connected Bluetooth devices': 'Chưa có thiết bị Bluetooth kết nối',
  Nook: 'Nook',
  Online: 'Trực tuyến',
  Offline: 'Ngoại tuyến',
  Active: 'Đang hoạt động',
  Desktop: 'Màn hình nền',
  Settings: 'Cài đặt',
  Close: 'Đóng',
  'Quick Settings': 'Cài đặt nhanh',
  Volume: 'Âm lượng',
  Muted: 'Đã tắt tiếng',
  Brightness: 'Độ sáng',
  Mute: 'Tắt tiếng',
  Unmute: 'Bật tiếng',
  Play: 'Phát',
  Pause: 'Tạm dừng',
  Previous: 'Trước',
  Next: 'Sau',
  Start: 'Bắt đầu',
  Resume: 'Tiếp tục',
  Pomodoro: 'Pomodoro',
  Temperature: 'Nhiệt độ',
  Connect: 'Kết nối',
  Disconnect: 'Ngắt kết nối',
  Connected: 'Đã kết nối',
  Disconnected: 'Chưa kết nối',
  'No Bluetooth devices': 'Chưa có thiết bị Bluetooth',
  Open: 'Mở',
  'Open folder': 'Mở thư mục',
  'Open Downloads': 'Mở thư mục Tải xuống',
  Remove: 'Xóa',
  'Clear tray': 'Xóa khay',
  streams: 'luồng',
  files: 'tệp',
  min: 'p',
  'HUD style': 'Kiểu hiển thị HUD',
  'Classic (Floating)': 'Cổ điển (Nổi dưới thanh)',
  'Inline (Top Bar)': 'Nội tuyến (Trong thanh trên)',
  'Edit layout': 'Sửa lưới',
  'Done editing': 'Xong',
  '+ Add': '+ Thêm',
  'Move left': 'Sang trái',
  'Move right': 'Sang phải',
  'Visual Preview': 'Xem trước trực quan',
  'Click a card to switch surface material immediately':
    'Bấm vào thẻ để đổi ngay chất liệu bề mặt',
  'Restore all 11 nasuIsland settings to their default values':
    'Đặt lại toàn bộ 11 thiết lập nasuIsland về giá trị mặc định',
  Mixer: 'Bộ trộn',
  Appearance: 'Giao diện',
  Behavior: 'Hành vi',
  'Nook Grid': 'Lưới Nook',
  'Mixer & HUD': 'Bộ trộn & HUD',
  'System & Language': 'Hệ thống & Ngôn ngữ',
  'Choose between translucent Liquid Glass and solid Classic surface styling':
    'Chọn giữa chất liệu Kính lỏng xuyên thấu hoặc Cổ điển đặc',
  'Window & Interaction Behavior': 'Hành vi cửa sổ & Tương tác',
  'Automatic fullscreen protection and responsive Nook gestures':
    'Tự động bảo vệ chế độ toàn màn hình và cử chỉ mở/đóng Nook',
  'Fullscreen auto-hide': 'Tự ẩn khi toàn màn hình',
  'Automatically hides the top bar and Island when a fullscreen window is focused':
    'Tự động ẩn thanh trên cùng và Island khi cửa sổ toàn màn hình được chọn',
  'Open & dismiss gestures': 'Cử chỉ mở và đóng',
  'Hover peek, center pill scroll, outside click, and Escape key dismissal':
    'Rê chuột xem nhanh, cuộn trên lõi giữa, bấm ra ngoài và phím Escape',
  Enabled: 'Đang bật',
  'Reorder widgets directly via drag-and-drop Edit Mode on Nook or adjust the list below':
    'Kéo-thả sắp xếp trực tiếp trong Chế độ sửa trên Nook hoặc chỉnh danh sách bên dưới',
  'Activity Channels': 'Các kênh Hoạt động trực tiếp',
  'Live indicators automatically displayed on the notch wings and compact bubble':
    'Chỉ báo trực tiếp tự động hiện trên hai cánh tai thỏ và bong bóng gọn',
  'Quick Peek (Media)': 'Xem nhanh (Phương tiện)',
  'Album cover art and monochrome equalizer on track change':
    'Ảnh bìa album và phổ âm thanh đơn sắc khi đổi bài',
  'Bluetooth & Battery': 'Bluetooth & Pin',
  'Headset battery rings (L/R/Case) and sticky low-battery alert':
    'Vòng pin tai nghe (L/R/Case) và cảnh báo pin yếu bám cố định',
  'Live progress ring synced from File Tray and ~/Downloads':
    'Vòng tròn tiến độ trực tiếp đồng bộ từ Khay tệp và ~/Downloads',
  'Amber countdown pill and Timer Done alert':
    'Thẻ đếm ngược màu hổ phách và thông báo Hết giờ',
  'System HUD': 'HUD Hệ thống',
  '16-capsule volume meter (0–200% amber boost) and brightness comet bar':
    'Thanh âm lượng 16 nấc (tăng cường 0–200% màu hổ phách) và thanh độ sáng sao chổi',
  'System Pulse Telemetry': 'Thông số Nhịp hệ thống',
  'Choose how CPU, RAM, GPU, disk, battery, and network metrics are displayed':
    'Chọn cách hiển thị CPU, RAM, GPU, đĩa, pin và mạng',
  'Background Daemon': 'Dịch vụ nền',
  'IPC socket and native Linux providers (MPRIS, PipeWire, BlueZ, inotify)':
    'Socket IPC và các nguồn dữ liệu Linux gốc (MPRIS, PipeWire, BlueZ, inotify)',
  'nasu-daemon IPC': 'nasu-daemon IPC',
  'Unix domain socket at $XDG_RUNTIME_DIR/nasu-island.sock':
    'Unix domain socket tại $XDG_RUNTIME_DIR/nasu-island.sock',
};

export const I18N_CATALOG_EN: Readonly<Record<string, string>> = Object.fromEntries(
  Object.keys(I18N_CATALOG_VI).map((key) => [key, key]),
);

export function translatePrefsLabel(
  language: PrefsLanguage,
  msgid: string,
  gettextFallback?: (key: string) => string,
): string {
  const catalog = language === 'vi' ? I18N_CATALOG_VI : I18N_CATALOG_EN;
  const matched = catalog[msgid];
  if (matched !== undefined) {
    return matched;
  }
  return gettextFallback ? gettextFallback(msgid) : msgid;
}

export function escapePangoMarkup(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function normalizeSurfaceMaterial(value: string): PrefsSurfaceMaterial {
  return (SURFACE_MATERIALS as readonly string[]).includes(value)
    ? (value as PrefsSurfaceMaterial)
    : DEFAULT_PREFS.material;
}

export function normalizeTopBarMode(value: string): PrefsTopBarMode {
  return (TOP_BAR_MODES as readonly string[]).includes(value)
    ? (value as PrefsTopBarMode)
    : DEFAULT_PREFS.topBarMode;
}

export function normalizeLanguage(value: string): PrefsLanguage {
  return (UI_LANGUAGES as readonly string[]).includes(value)
    ? (value as PrefsLanguage)
    : DEFAULT_PREFS.language;
}

export function normalizePulseViewMode(value: string): PrefsPulseViewMode {
  return (PULSE_VIEW_MODES as readonly string[]).includes(value)
    ? (value as PrefsPulseViewMode)
    : DEFAULT_PREFS.pulseViewMode;
}

export function normalizeHudStyle(value: string): PrefsHudStyle {
  return (HUD_STYLES as readonly string[]).includes(value)
    ? (value as PrefsHudStyle)
    : DEFAULT_PREFS.hudStyle;
}

export function clampHoverCenterHalfWidth(px: number): number {
  if (!Number.isFinite(px)) {
    return DEFAULT_PREFS.hoverCenterHalfWidthPx;
  }
  return Math.min(HOVER_CENTER_HALF_WIDTH_MAX, Math.max(HOVER_CENTER_HALF_WIDTH_MIN, Math.round(px)));
}

export function clampHoverDelayMs(ms: number): number {
  if (!Number.isFinite(ms)) {
    return DEFAULT_PREFS.hoverDelayMs;
  }
  return Math.min(HOVER_DELAY_MS_MAX, Math.max(HOVER_DELAY_MS_MIN, Math.round(ms)));
}

export function normalizeEnabledMonitors(monitors: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of monitors) {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  return normalized;
}

export function parseMonitorConnectorsCsv(input: string): readonly string[] {
  return normalizeEnabledMonitors(input.split(','));
}

export function formatMonitorConnectorsCsv(monitors: readonly string[]): string {
  return normalizeEnabledMonitors(monitors).join(', ');
}

export function normalizeNookWidgets(widgets: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of widgets) {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || !KNOWN_WIDGET_IDS.has(trimmed) || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  return normalized;
}

export function toggleNookWidget(
  current: readonly string[],
  widgetId: string,
  enabled: boolean,
): readonly string[] {
  const normalized = normalizeNookWidgets(current);
  if (!KNOWN_WIDGET_IDS.has(widgetId)) {
    return normalized;
  }
  if (enabled) {
    return normalized.includes(widgetId) ? normalized : [...normalized, widgetId];
  }
  return normalized.filter((id) => id !== widgetId);
}

export function moveNookWidget(
  current: readonly string[],
  widgetId: string,
  direction: 'up' | 'down',
): readonly string[] {
  const list = [...normalizeNookWidgets(current)];
  const index = list.indexOf(widgetId);
  if (index < 0) {
    return list;
  }
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= list.length) {
    return list;
  }
  const currentItem = list[index];
  const swapItem = list[targetIndex];
  if (currentItem === undefined || swapItem === undefined) {
    return list;
  }
  list[index] = swapItem;
  list[targetIndex] = currentItem;
  return list;
}

const VALID_SHORTCUT_PATTERN =
  /^(?:<(?:Primary|Control|Ctrl|Shift|Alt|Super|Meta|Mod[1-5])>)*[A-Za-z0-9_]+$/;

export function isValidShortcutAccelerator(accelerator: string): boolean {
  const trimmed = accelerator.trim();
  return trimmed.length > 0 && VALID_SHORTCUT_PATTERN.test(trimmed);
}

export function normalizeShortcutList(shortcuts: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const raw of shortcuts) {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || seen.has(trimmed) || !isValidShortcutAccelerator(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    valid.push(trimmed);
  }
  return valid;
}

export interface SettingsStoreAdapter {
  get_string(key: string): string;
  set_string(key: string, value: string): boolean;
  get_int(key: string): number;
  set_int(key: string, value: number): boolean;
  get_boolean(key: string): boolean;
  set_boolean(key: string, value: boolean): boolean;
  get_strv(key: string): string[];
  set_strv(key: string, value: readonly string[]): boolean;
  reset?(key: string): void;
  connect?(signalName: string, callback: (...args: unknown[]) => void): number;
  disconnect?(handlerId: number): void;
}

export class SettingsHubController {
  private readonly store: SettingsStoreAdapter;
  private readonly listeners = new Set<(snapshot: PrefsDefaults) => void>();
  private storeSignalId: number | null = null;
  private disposed = false;

  public constructor(store: SettingsStoreAdapter) {
    this.store = store;
    if (typeof store.connect === 'function') {
      this.storeSignalId = store.connect('changed', () => {
        if (!this.disposed) {
          this.notifyListeners();
        }
      });
    }
  }

  public readSnapshot(): PrefsDefaults {
    return {
      material: normalizeSurfaceMaterial(this.store.get_string(GSETTINGS_KEYS.material)),
      topBarMode: normalizeTopBarMode(this.store.get_string(GSETTINGS_KEYS.topBarMode)),
      enabledMonitors: normalizeEnabledMonitors(this.store.get_strv(GSETTINGS_KEYS.enabledMonitors)),
      language: normalizeLanguage(this.store.get_string(GSETTINGS_KEYS.language)),
      hoverCenterHalfWidthPx: clampHoverCenterHalfWidth(
        this.store.get_int(GSETTINGS_KEYS.hoverCenterHalfWidthPx),
      ),
      hoverDelayMs: clampHoverDelayMs(this.store.get_int(GSETTINGS_KEYS.hoverDelayMs)),
      nookWidgets: normalizeNookWidgets(this.store.get_strv(GSETTINGS_KEYS.nookWidgets)),
      liveActivitiesEnabled: Boolean(this.store.get_boolean(GSETTINGS_KEYS.liveActivitiesEnabled)),
      pulseViewMode: normalizePulseViewMode(this.store.get_string(GSETTINGS_KEYS.pulseViewMode)),
      hudStyle: normalizeHudStyle(this.store.get_string(GSETTINGS_KEYS.hudStyle)),
      toggleNookShortcut: normalizeShortcutList(
        this.store.get_strv(GSETTINGS_KEYS.toggleNookShortcut),
      ),
    };
  }

  public setMaterial(material: PrefsSurfaceMaterial): PrefsSurfaceMaterial {
    const normalized = normalizeSurfaceMaterial(material);
    this.store.set_string(GSETTINGS_KEYS.material, normalized);
    return normalized;
  }

  public setTopBarMode(mode: PrefsTopBarMode): PrefsTopBarMode {
    const normalized = normalizeTopBarMode(mode);
    this.store.set_string(GSETTINGS_KEYS.topBarMode, normalized);
    return normalized;
  }

  public setHoverCenterHalfWidthPx(px: number): number {
    const clamped = clampHoverCenterHalfWidth(px);
    this.store.set_int(GSETTINGS_KEYS.hoverCenterHalfWidthPx, clamped);
    return clamped;
  }

  public setHoverDelayMs(ms: number): number {
    const clamped = clampHoverDelayMs(ms);
    this.store.set_int(GSETTINGS_KEYS.hoverDelayMs, clamped);
    return clamped;
  }

  public setEnabledMonitors(monitors: readonly string[]): readonly string[] {
    const normalized = normalizeEnabledMonitors(monitors);
    this.store.set_strv(GSETTINGS_KEYS.enabledMonitors, normalized);
    return normalized;
  }

  public toggleMonitor(connector: string, enabled: boolean): readonly string[] {
    const trimmed = connector.trim();
    const current = this.readSnapshot().enabledMonitors;
    if (trimmed.length === 0) {
      return current;
    }
    const next = enabled
      ? normalizeEnabledMonitors([...current, trimmed])
      : current.filter((item) => item !== trimmed);
    return this.setEnabledMonitors(next);
  }

  public setNookWidgets(widgets: readonly string[]): readonly string[] {
    const normalized = normalizeNookWidgets(widgets);
    this.store.set_strv(GSETTINGS_KEYS.nookWidgets, normalized);
    return normalized;
  }

  public toggleWidget(widgetId: string, enabled: boolean): readonly string[] {
    const current = this.readSnapshot().nookWidgets;
    return this.setNookWidgets(toggleNookWidget(current, widgetId, enabled));
  }

  public reorderWidget(widgetId: string, direction: 'up' | 'down'): readonly string[] {
    const current = this.readSnapshot().nookWidgets;
    return this.setNookWidgets(moveNookWidget(current, widgetId, direction));
  }

  public setLiveActivitiesEnabled(enabled: boolean): boolean {
    const normalized = Boolean(enabled);
    this.store.set_boolean(GSETTINGS_KEYS.liveActivitiesEnabled, normalized);
    return normalized;
  }

  public setPulseViewMode(mode: PrefsPulseViewMode): PrefsPulseViewMode {
    const normalized = normalizePulseViewMode(mode);
    this.store.set_string(GSETTINGS_KEYS.pulseViewMode, normalized);
    return normalized;
  }

  public setHudStyle(style: PrefsHudStyle): PrefsHudStyle {
    const normalized = normalizeHudStyle(style);
    this.store.set_string(GSETTINGS_KEYS.hudStyle, normalized);
    return normalized;
  }

  public setToggleNookShortcut(accelerator: string): {
    readonly ok: boolean;
    readonly shortcuts: readonly string[];
  } {
    const trimmed = accelerator.trim();
    if (trimmed.length === 0) {
      this.store.set_strv(GSETTINGS_KEYS.toggleNookShortcut, []);
      return { ok: true, shortcuts: [] };
    }
    if (!isValidShortcutAccelerator(trimmed)) {
      return { ok: false, shortcuts: this.readSnapshot().toggleNookShortcut };
    }
    const shortcuts = [trimmed];
    this.store.set_strv(GSETTINGS_KEYS.toggleNookShortcut, shortcuts);
    return { ok: true, shortcuts };
  }

  public setLanguage(language: PrefsLanguage): PrefsLanguage {
    const normalized = normalizeLanguage(language);
    this.store.set_string(GSETTINGS_KEYS.language, normalized);
    return normalized;
  }

  public resetAllToDefaults(): PrefsDefaults {
    if (typeof this.store.reset === 'function') {
      for (const key of ALL_GSETTINGS_KEYS) {
        this.store.reset(key);
      }
    } else {
      this.store.set_string(GSETTINGS_KEYS.material, DEFAULT_PREFS.material);
      this.store.set_string(GSETTINGS_KEYS.topBarMode, DEFAULT_PREFS.topBarMode);
      this.store.set_strv(GSETTINGS_KEYS.enabledMonitors, DEFAULT_PREFS.enabledMonitors);
      this.store.set_string(GSETTINGS_KEYS.language, DEFAULT_PREFS.language);
      this.store.set_int(
        GSETTINGS_KEYS.hoverCenterHalfWidthPx,
        DEFAULT_PREFS.hoverCenterHalfWidthPx,
      );
      this.store.set_int(GSETTINGS_KEYS.hoverDelayMs, DEFAULT_PREFS.hoverDelayMs);
      this.store.set_strv(GSETTINGS_KEYS.nookWidgets, DEFAULT_PREFS.nookWidgets);
      this.store.set_boolean(
        GSETTINGS_KEYS.liveActivitiesEnabled,
        DEFAULT_PREFS.liveActivitiesEnabled,
      );
      this.store.set_string(GSETTINGS_KEYS.pulseViewMode, DEFAULT_PREFS.pulseViewMode);
      this.store.set_string(GSETTINGS_KEYS.hudStyle, DEFAULT_PREFS.hudStyle);
      this.store.set_strv(GSETTINGS_KEYS.toggleNookShortcut, DEFAULT_PREFS.toggleNookShortcut);
    }
    const snapshot = this.readSnapshot();
    this.notifyListeners(snapshot);
    return snapshot;
  }

  public subscribe(listener: (snapshot: PrefsDefaults) => void): () => void {
    this.listeners.add(listener);
    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      this.listeners.delete(listener);
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.storeSignalId !== null && typeof this.store.disconnect === 'function') {
      this.store.disconnect(this.storeSignalId);
    }
    this.storeSignalId = null;
    this.listeners.clear();
  }

  private notifyListeners(snapshot: PrefsDefaults = this.readSnapshot()): void {
    for (const listener of [...this.listeners]) {
      listener(snapshot);
    }
  }
}
