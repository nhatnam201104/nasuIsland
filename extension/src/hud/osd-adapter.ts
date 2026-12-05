import type { Disposable } from '../core/lifecycle.js';

export type OsdKind = 'volume' | 'brightness' | 'other';

export interface GIconLike {
  to_string?(): string | null;
  get_names?(): readonly string[];
}

export interface OsdMonitorLevelEntry {
  readonly level?: number | null;
  readonly maxLevel?: number | null;
}

export type OsdMonitorLevelsMap = Readonly<
  Record<string, OsdMonitorLevelEntry | null | undefined>
>;

export interface OsdWindowManagerLike {
  show?(
    monitorIndexOrIcon: number | GIconLike | string | null,
    iconOrLabel?: GIconLike | string | null,
    labelOrLevels?: string | OsdMonitorLevelsMap | null,
    level?: number | null,
    maxLevel?: number | null,
  ): void;
  showOne?(
    monitorIndex: number,
    icon: GIconLike | string | null,
    label?: string | null,
    level?: number | null,
    maxLevel?: number | null,
  ): void;
  showAll?(
    icon: GIconLike | string | null,
    label?: string | null,
    level?: number | null,
    maxLevel?: number | null,
  ): void;
  hideAll?(): void;
}

export interface InterceptedOsdEvent {
  readonly kind: Exclude<OsdKind, 'other'>;
  readonly monitorIndex: number | null;
  readonly iconName: string;
  readonly label?: string;
  readonly level: number;
  readonly maxLevel: number;
  readonly muted: boolean;
}

type SavedMethodKey = 'show' | 'showOne' | 'showAll';

interface SavedMethodState<K extends SavedMethodKey> {
  readonly key: K;
  readonly hadOwnProperty: boolean;
  readonly descriptor: PropertyDescriptor | undefined;
  readonly originalFn: OsdWindowManagerLike[K];
}

export interface OsdInterceptorAdapter extends Disposable {
  install(onIntercept: (event: InterceptedOsdEvent) => boolean): boolean;
  restore(): void;
  isInstalled(): boolean;
}

export function extractOsdIconName(icon: GIconLike | string | null | undefined): string {
  if (!icon) {
    return '';
  }
  if (typeof icon === 'string') {
    return icon;
  }
  const names = icon.get_names?.();
  if (names && names.length > 0 && names[0]) {
    return names[0];
  }
  return icon.to_string?.() ?? '';
}

export function detectOsdKind(iconName: string): OsdKind {
  const normalized = iconName.toLowerCase();
  if (
    normalized.includes('audio-volume') ||
    normalized.includes('audio-speakers') ||
    normalized.includes('microphone-sensitivity')
  ) {
    return 'volume';
  }
  if (
    normalized.includes('display-brightness') ||
    normalized.includes('brightness-high') ||
    normalized.includes('brightness-low') ||
    normalized.includes('keyboard-brightness')
  ) {
    return 'brightness';
  }
  return 'other';
}

function saveMethod<K extends SavedMethodKey>(
  target: OsdWindowManagerLike,
  key: K,
): SavedMethodState<K> | null {
  const originalFn = target[key];
  if (typeof originalFn !== 'function') {
    return null;
  }
  const hadOwnProperty = Object.prototype.hasOwnProperty.call(target, key);
  const descriptor = hadOwnProperty ? Object.getOwnPropertyDescriptor(target, key) : undefined;
  return { key, hadOwnProperty, descriptor, originalFn };
}

function restoreMethod<K extends SavedMethodKey>(
  target: OsdWindowManagerLike,
  saved: SavedMethodState<K>,
): void {
  if (saved.hadOwnProperty && saved.descriptor) {
    Object.defineProperty(target, saved.key, saved.descriptor);
    return;
  }
  delete target[saved.key];
}

interface ParsedMonitorLevelEntry {
  readonly monitorIndex: number;
  readonly level: number | null;
  readonly maxLevel: number | null;
}

function extractGnome50MonitorLevels(levels: unknown): readonly ParsedMonitorLevelEntry[] {
  if (typeof levels !== 'object' || levels === null || Array.isArray(levels)) {
    return [];
  }
  const entries: ParsedMonitorLevelEntry[] = [];
  for (const [key, rawEntry] of Object.entries(levels as Record<string, unknown>)) {
    if (!/^\d+$/.test(key)) {
      continue;
    }
    if (typeof rawEntry !== 'object' || rawEntry === null || Array.isArray(rawEntry)) {
      continue;
    }
    const monitorIndex = Number.parseInt(key, 10);
    if (!Number.isSafeInteger(monitorIndex) || monitorIndex < 0) {
      continue;
    }
    const entry = rawEntry as OsdMonitorLevelEntry;
    const level =
      typeof entry.level === 'number' && Number.isFinite(entry.level) ? entry.level : null;
    const maxLevel =
      typeof entry.maxLevel === 'number' && Number.isFinite(entry.maxLevel)
        ? entry.maxLevel
        : null;
    entries.push({ monitorIndex, level, maxLevel });
  }
  return entries;
}

export function createOsdInterceptorAdapter(
  manager: OsdWindowManagerLike | null,
): OsdInterceptorAdapter {
  let installed = false;
  let savedShow: SavedMethodState<'show'> | null = null;
  let savedShowOne: SavedMethodState<'showOne'> | null = null;
  let savedShowAll: SavedMethodState<'showAll'> | null = null;
  let forwardingDelegatedCall = false;

  const restore = (): void => {
    if (!installed || !manager) {
      installed = false;
      savedShow = null;
      savedShowOne = null;
      savedShowAll = null;
      forwardingDelegatedCall = false;
      return;
    }
    if (savedShow) {
      restoreMethod(manager, savedShow);
      savedShow = null;
    }
    if (savedShowOne) {
      restoreMethod(manager, savedShowOne);
      savedShowOne = null;
    }
    if (savedShowAll) {
      restoreMethod(manager, savedShowAll);
      savedShowAll = null;
    }
    forwardingDelegatedCall = false;
    installed = false;
  };

  return {
    install(onIntercept: (event: InterceptedOsdEvent) => boolean): boolean {
      if (!manager) {
        return false;
      }
      if (installed) {
        return true;
      }

      const handleCall = (
        monitorIndex: number | null,
        icon: GIconLike | string | null,
        label?: string | null,
        level?: number | null,
        maxLevel?: number | null,
      ): boolean => {
        const iconName = extractOsdIconName(icon);
        const kind = detectOsdKind(iconName);
        if (kind === 'other') {
          return false;
        }
        const numericLevel = typeof level === 'number' && Number.isFinite(level) ? level : 0;
        const numericMax =
          typeof maxLevel === 'number' && Number.isFinite(maxLevel) && maxLevel > 0 ? maxLevel : 1;
        const muted = iconName.toLowerCase().includes('muted');
        const intercepted = onIntercept({
          kind,
          monitorIndex,
          iconName,
          ...(label ? { label } : {}),
          level: numericLevel,
          maxLevel: numericMax,
          muted,
        });
        if (intercepted) {
          manager.hideAll?.();
        }
        return intercepted;
      };

      savedShow = saveMethod(manager, 'show');
      savedShowOne = saveMethod(manager, 'showOne');
      savedShowAll = saveMethod(manager, 'showAll');

      if (!savedShow && !savedShowOne && !savedShowAll) {
        return false;
      }

      if (savedShow) {
        const originalShow = savedShow.originalFn;
        manager.show = function patchedShow(...args: unknown[]): void {
          if (forwardingDelegatedCall) {
            if (originalShow) {
              Reflect.apply(originalShow, this, args);
            }
            return;
          }

          const [arg0, arg1, arg2, arg3, arg4] = args;
          if (typeof arg0 === 'number') {
            if (
              handleCall(
                arg0,
                (arg1 ?? null) as GIconLike | string | null,
                typeof arg2 === 'string' ? arg2 : null,
                typeof arg3 === 'number' ? arg3 : null,
                typeof arg4 === 'number' ? arg4 : null,
              )
            ) {
              return;
            }
            if (originalShow) {
              Reflect.apply(originalShow, this, args);
            }
            return;
          }

          const icon = (arg0 ?? null) as GIconLike | string | null;
          const label = typeof arg1 === 'string' ? arg1 : null;
          const monitorEntries = extractGnome50MonitorLevels(arg2);
          for (const entry of monitorEntries) {
            if (handleCall(entry.monitorIndex, icon, label, entry.level, entry.maxLevel)) {
              return;
            }
          }
          if (originalShow) {
            Reflect.apply(originalShow, this, args);
          }
        };
      }

      if (savedShowOne) {
        const originalShowOne = savedShowOne.originalFn;
        manager.showOne = function patchedShowOne(
          monitorIndex: number,
          icon: GIconLike | string | null,
          label?: string | null,
          level?: number | null,
          maxLevel?: number | null,
        ): void {
          if (handleCall(monitorIndex, icon, label, level, maxLevel)) {
            return;
          }
          forwardingDelegatedCall = true;
          try {
            originalShowOne?.call(this, monitorIndex, icon, label, level, maxLevel);
          } finally {
            forwardingDelegatedCall = false;
          }
        };
      }

      if (savedShowAll) {
        const originalShowAll = savedShowAll.originalFn;
        manager.showAll = function patchedShowAll(
          icon: GIconLike | string | null,
          label?: string | null,
          level?: number | null,
          maxLevel?: number | null,
        ): void {
          if (handleCall(null, icon, label, level, maxLevel)) {
            return;
          }
          forwardingDelegatedCall = true;
          try {
            originalShowAll?.call(this, icon, label, level, maxLevel);
          } finally {
            forwardingDelegatedCall = false;
          }
        };
      }

      installed = true;
      return true;
    },

    restore,

    isInstalled(): boolean {
      return installed;
    },

    dispose(): void {
      restore();
    },
  };
}

export async function resolveGjsOsdWindowManager(): Promise<OsdWindowManagerLike | null> {
  const mainSpecifier = ['resource:', '///org/gnome/shell/ui/main.js'].join('');
  try {
    const mainMod = (await import(mainSpecifier)) as { osdWindowManager?: OsdWindowManagerLike };
    return mainMod.osdWindowManager ?? null;
  } catch {
    return null;
  }
}
