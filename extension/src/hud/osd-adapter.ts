import type { Disposable } from '../core/lifecycle.js';

export type OsdKind = 'volume' | 'brightness' | 'other';

export interface GIconLike {
  to_string?(): string | null;
  get_names?(): readonly string[];
}

export interface OsdWindowManagerLike {
  show?(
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

interface SavedMethodState<K extends 'show' | 'showAll'> {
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

function saveMethod<K extends 'show' | 'showAll'>(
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

function restoreMethod<K extends 'show' | 'showAll'>(
  target: OsdWindowManagerLike,
  saved: SavedMethodState<K>,
): void {
  if (saved.hadOwnProperty && saved.descriptor) {
    Object.defineProperty(target, saved.key, saved.descriptor);
    return;
  }
  delete target[saved.key];
}

export function createOsdInterceptorAdapter(
  manager: OsdWindowManagerLike | null,
): OsdInterceptorAdapter {
  let installed = false;
  let savedShow: SavedMethodState<'show'> | null = null;
  let savedShowAll: SavedMethodState<'showAll'> | null = null;

  const restore = (): void => {
    if (!installed || !manager) {
      installed = false;
      savedShow = null;
      savedShowAll = null;
      return;
    }
    if (savedShow) {
      restoreMethod(manager, savedShow);
      savedShow = null;
    }
    if (savedShowAll) {
      restoreMethod(manager, savedShowAll);
      savedShowAll = null;
    }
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
      savedShowAll = saveMethod(manager, 'showAll');

      if (!savedShow && !savedShowAll) {
        return false;
      }

      if (savedShow) {
        const originalShow = savedShow.originalFn;
        manager.show = function patchedShow(
          monitorIndex: number,
          icon: GIconLike | string | null,
          label?: string | null,
          level?: number | null,
          maxLevel?: number | null,
        ): void {
          if (handleCall(monitorIndex, icon, label, level, maxLevel)) {
            return;
          }
          originalShow?.call(this, monitorIndex, icon, label, level, maxLevel);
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
          originalShowAll?.call(this, icon, label, level, maxLevel);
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
