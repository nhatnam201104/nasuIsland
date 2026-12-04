import type { DownloadItem, DownloadStatus } from '../../../protocol/ts/index.js';
import type {
  WidgetHandle,
  WidgetMountContext,
} from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';
import {
  AESTHETIC_V3_TOKENS,
  StateEmitter,
  WIDGET_STYLE_CLASSES,
  clampUnit,
  resolveWidgetSurfaceStyle,
  type TypedWidgetPlugin,
  type WidgetSurfaceStyle,
} from './theme.js';

export const FILE_TRAY_WIDGET_ID = 'downloads' as const;

export interface TrayFileItem {
  readonly id: string;
  readonly path: string;
  readonly name: string;
  readonly directoryPath: string;
  readonly addedAtMs: number;
  readonly selected: boolean;
}

export interface FileTrayState {
  readonly trayItems: readonly TrayFileItem[];
  readonly downloads: readonly DownloadItem[];
  readonly isDragOver: boolean;
  readonly busyAction: 'compress' | 'open' | null;
  readonly lastArchivePath: string | null;
  readonly lastError: string | null;
}

export interface TrayFileRowViewModel {
  readonly id: string;
  readonly path: string;
  readonly name: string;
  readonly directoryPath: string;
  readonly selected: boolean;
  readonly actions: {
    readonly canDragOut: boolean;
    readonly canCompress: boolean;
    readonly canOpenFolder: boolean;
    readonly canRemove: boolean;
  };
}

export interface DownloadCardViewModel {
  readonly id: string;
  readonly fileName: string;
  readonly path: string;
  readonly status: DownloadStatus;
  readonly statusLabel: string;
  readonly progressRatio: number | null;
  readonly progressLabel: string;
  readonly canOpen: boolean;
  readonly trackColor: string;
  readonly fillColor: string;
}

export interface FileTrayViewModel {
  readonly widgetId: string;
  readonly title: string;
  readonly surface: WidgetSurfaceStyle;
  readonly dropZone: {
    readonly isDragOver: boolean;
    readonly styleClass: string;
    readonly hintLabel: string;
    readonly itemCount: number;
    readonly canCompressAll: boolean;
    readonly canDragOut: boolean;
  };
  readonly trayItems: readonly TrayFileRowViewModel[];
  readonly downloads: readonly DownloadCardViewModel[];
  readonly emptyDownloadsLabel: string;
  readonly lastArchivePath: string | null;
  readonly lastError: string | null;
}

export interface FileTrayWidgetHandle extends WidgetHandle {
  getState(): FileTrayState;
  getViewModel(): FileTrayViewModel;
  subscribe(listener: (state: FileTrayState) => void): Disposable;
  setDragOver(active: boolean): void;
  dropFiles(paths: readonly string[]): readonly TrayFileItem[];
  removeFile(filePath: string): boolean;
  clearTray(): void;
  toggleSelect(filePath: string): void;
  getDragOutPaths(): readonly string[];
  compressZip(outputPath?: string): Promise<{ readonly archivePath: string; readonly itemCount: number }>;
  openPath(targetPath: string): Promise<boolean>;
  openContainingFolder(filePath: string): Promise<boolean>;
  refreshDownloads(): Promise<readonly DownloadItem[]>;
}

export function extractFileName(filePath: string): string {
  const trimmed = filePath.replace(/\/+$/, '');
  const idx = trimmed.lastIndexOf('/');
  if (idx < 0) {
    return trimmed;
  }
  return trimmed.slice(idx + 1) || trimmed;
}

export function extractParentDirectory(filePath: string): string {
  const trimmed = filePath.replace(/\/+$/, '');
  const idx = trimmed.lastIndexOf('/');
  if (idx <= 0) {
    return '/';
  }
  return trimmed.slice(0, idx);
}

export function buildDefaultArchivePath(
  paths: readonly string[],
  nowMs: number = Date.now(),
): string {
  const first = paths[0];
  const baseDir = first ? extractParentDirectory(first) : '/tmp';
  const safeTimestamp = Math.max(0, Math.floor(nowMs));
  return `${baseDir === '/' ? '' : baseDir}/nasu-tray-${safeTimestamp}.zip`;
}

export function formatByteCount(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function computeDownloadProgressRatio(item: DownloadItem): number | null {
  if (item.status === 'completed') {
    return 1;
  }
  if (item.bytesTotal === undefined || item.bytesTotal <= 0) {
    return null;
  }
  return clampUnit(item.bytesReceived / item.bytesTotal);
}

function normalizePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed.length <= 1) {
    return trimmed;
  }
  return trimmed.replace(/\/+$/, '');
}

export interface FileTrayWidgetOptions {
  readonly now?: () => number;
}

class FileTrayController {
  private readonly context: WidgetMountContext;
  private readonly now: () => number;
  private readonly emitter = new StateEmitter<FileTrayState>();

  private state: FileTrayState = {
    trayItems: [],
    downloads: [],
    isDragOver: false,
    busyAction: null,
    lastArchivePath: null,
    lastError: null,
  };
  private downloadsSub: Disposable | null = null;
  private settingsSub: Disposable | null = null;
  private disposed = false;

  public constructor(context: WidgetMountContext, options?: FileTrayWidgetOptions) {
    this.context = context;
    this.now = options?.now ?? (() => Date.now());

    this.downloadsSub = context.ipc.onEvent('downloads.update', (payload) => {
      if (this.disposed) {
        return;
      }
      this.setState({
        ...this.state,
        downloads: [...payload.items],
      });
    });

    this.settingsSub = context.bus.subscribe('settings.changed', () => {
      if (!this.disposed) {
        this.emitter.emit(this.state);
      }
    });

    context.scope.onDispose(() => {
      this.dispose();
    });
  }

  public getState(): FileTrayState {
    return this.state;
  }

  public subscribe(listener: (state: FileTrayState) => void): Disposable {
    return this.emitter.subscribe(listener);
  }

  public setDragOver(active: boolean): void {
    if (this.disposed || this.state.isDragOver === active) {
      return;
    }
    this.setState({
      ...this.state,
      isDragOver: active,
    });
  }

  public dropFiles(paths: readonly string[]): readonly TrayFileItem[] {
    if (this.disposed) {
      return this.state.trayItems;
    }
    const existingByPath = new Set(this.state.trayItems.map((item) => item.path));
    const added: TrayFileItem[] = [];
    const timestamp = this.now();

    for (const raw of paths) {
      const normalized = normalizePath(raw);
      if (normalized.length === 0 || existingByPath.has(normalized)) {
        continue;
      }
      existingByPath.add(normalized);
      added.push({
        id: normalized,
        path: normalized,
        name: extractFileName(normalized),
        directoryPath: extractParentDirectory(normalized),
        addedAtMs: timestamp,
        selected: false,
      });
    }

    const nextItems = [...this.state.trayItems, ...added];
    this.setState({
      ...this.state,
      trayItems: nextItems,
      isDragOver: false,
      lastError: null,
    });
    return nextItems;
  }

  public removeFile(filePath: string): boolean {
    if (this.disposed) {
      return false;
    }
    const normalized = normalizePath(filePath);
    const nextItems = this.state.trayItems.filter((item) => item.path !== normalized);
    if (nextItems.length === this.state.trayItems.length) {
      return false;
    }
    this.setState({
      ...this.state,
      trayItems: nextItems,
    });
    return true;
  }

  public clearTray(): void {
    if (this.disposed || this.state.trayItems.length === 0) {
      return;
    }
    this.setState({
      ...this.state,
      trayItems: [],
      lastError: null,
    });
  }

  public toggleSelect(filePath: string): void {
    if (this.disposed) {
      return;
    }
    const normalized = normalizePath(filePath);
    const nextItems = this.state.trayItems.map((item) =>
      item.path === normalized ? { ...item, selected: !item.selected } : item,
    );
    this.setState({
      ...this.state,
      trayItems: nextItems,
    });
  }

  public getDragOutPaths(): readonly string[] {
    const selected = this.state.trayItems.filter((item) => item.selected).map((item) => item.path);
    if (selected.length > 0) {
      return selected;
    }
    return this.state.trayItems.map((item) => item.path);
  }

  public async compressZip(
    outputPath?: string,
  ): Promise<{ readonly archivePath: string; readonly itemCount: number }> {
    if (this.disposed) {
      throw new Error('File tray widget has been disposed');
    }
    const paths = this.getDragOutPaths();
    if (paths.length === 0) {
      const message = this.context.translate('File tray is empty');
      this.setState({ ...this.state, lastError: message });
      throw new Error(message);
    }
    const targetArchive =
      outputPath && outputPath.trim().length > 0
        ? outputPath.trim()
        : buildDefaultArchivePath(paths, this.now());

    this.setState({
      ...this.state,
      busyAction: 'compress',
      lastError: null,
    });

    try {
      const result = await this.context.ipc.call('tray.compressZip', {
        paths,
        outputPath: targetArchive,
      });
      if (!this.disposed) {
        this.setState({
          ...this.state,
          busyAction: null,
          lastArchivePath: result.archivePath,
          lastError: null,
        });
      }
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!this.disposed) {
        this.setState({
          ...this.state,
          busyAction: null,
          lastError: message,
        });
      }
      throw err;
    }
  }

  public async openPath(targetPath: string): Promise<boolean> {
    if (this.disposed) {
      return false;
    }
    const normalized = normalizePath(targetPath);
    if (normalized.length === 0) {
      return false;
    }
    this.setState({
      ...this.state,
      busyAction: 'open',
      lastError: null,
    });
    try {
      const res = await this.context.ipc.call('tray.openPath', { path: normalized });
      if (!this.disposed) {
        this.setState({
          ...this.state,
          busyAction: null,
        });
      }
      return res.opened;
    } catch (err) {
      if (!this.disposed) {
        this.setState({
          ...this.state,
          busyAction: null,
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
      return false;
    }
  }

  public async openContainingFolder(filePath: string): Promise<boolean> {
    const normalized = normalizePath(filePath);
    if (normalized.length === 0) {
      return false;
    }
    return this.openPath(extractParentDirectory(normalized));
  }

  public async refreshDownloads(): Promise<readonly DownloadItem[]> {
    if (this.disposed) {
      return this.state.downloads;
    }
    try {
      const res = await this.context.ipc.call('downloads.list', {});
      if (!this.disposed) {
        this.setState({
          ...this.state,
          downloads: [...res.items],
          lastError: null,
        });
      }
      return this.state.downloads;
    } catch (err) {
      if (!this.disposed) {
        this.setState({
          ...this.state,
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
      return this.state.downloads;
    }
  }

  public getViewModel(): FileTrayViewModel {
    const t = this.context.translate;
    const material = this.context.bus.getSnapshot().settings.material;
    const trayItems: TrayFileRowViewModel[] = this.state.trayItems.map((item) => ({
      id: item.id,
      path: item.path,
      name: item.name,
      directoryPath: item.directoryPath,
      selected: item.selected,
      actions: {
        canDragOut: true,
        canCompress: this.state.busyAction === null,
        canOpenFolder: this.state.busyAction === null,
        canRemove: true,
      },
    }));

    const statusLabels: Record<DownloadStatus, string> = {
      active: t('Downloading'),
      completed: t('Completed'),
      failed: t('Failed'),
      paused: t('Paused'),
    };

    const downloads: DownloadCardViewModel[] = this.state.downloads.map((item) => {
      const progressRatio = computeDownloadProgressRatio(item);
      const progressLabel =
        item.bytesTotal !== undefined && item.bytesTotal > 0
          ? `${formatByteCount(item.bytesReceived)} / ${formatByteCount(item.bytesTotal)}`
          : formatByteCount(item.bytesReceived);

      return {
        id: item.id,
        fileName: item.fileName,
        path: item.path,
        status: item.status,
        statusLabel: statusLabels[item.status],
        progressRatio,
        progressLabel,
        canOpen: item.status === 'completed' || item.path.trim().length > 0,
        trackColor: AESTHETIC_V3_TOKENS.trackBackground,
        fillColor:
          item.status === 'paused' || item.status === 'failed'
            ? AESTHETIC_V3_TOKENS.mutedFill
            : AESTHETIC_V3_TOKENS.monochromePrimary,
      };
    });

    return {
      widgetId: FILE_TRAY_WIDGET_ID,
      title: t('File Tray'),
      surface: resolveWidgetSurfaceStyle(material),
      dropZone: {
        isDragOver: this.state.isDragOver,
        styleClass: this.state.isDragOver
          ? `${WIDGET_STYLE_CLASSES.trayDropZone} ${WIDGET_STYLE_CLASSES.trayDropZoneActive}`
          : WIDGET_STYLE_CLASSES.trayDropZone,
        hintLabel: this.state.isDragOver
          ? t('Release to hold files in tray')
          : t('Drop files here to hold, drag out, or zip'),
        itemCount: this.state.trayItems.length,
        canCompressAll: this.state.trayItems.length > 0 && this.state.busyAction === null,
        canDragOut: this.state.trayItems.length > 0,
      },
      trayItems,
      downloads,
      emptyDownloadsLabel: t('No active downloads'),
      lastArchivePath: this.state.lastArchivePath,
      lastError: this.state.lastError,
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.downloadsSub?.dispose();
    this.downloadsSub = null;
    this.settingsSub?.dispose();
    this.settingsSub = null;
    this.emitter.clear();
  }

  private setState(next: FileTrayState): void {
    this.state = next;
    this.emitter.emit(this.state);
  }
}

export function createFileTrayWidgetPlugin(
  options?: FileTrayWidgetOptions,
): TypedWidgetPlugin<FileTrayWidgetHandle> {
  return {
    id: FILE_TRAY_WIDGET_ID,
    titleKey: 'File Tray',
    requiredChannels: ['downloads'],
    mount(context: WidgetMountContext): FileTrayWidgetHandle {
      const controller = new FileTrayController(context, options);
      return {
        widgetId: FILE_TRAY_WIDGET_ID,
        getState: () => controller.getState(),
        getViewModel: () => controller.getViewModel(),
        subscribe: (listener) => controller.subscribe(listener),
        setDragOver: (active) => controller.setDragOver(active),
        dropFiles: (paths) => controller.dropFiles(paths),
        removeFile: (filePath) => controller.removeFile(filePath),
        clearTray: () => controller.clearTray(),
        toggleSelect: (filePath) => controller.toggleSelect(filePath),
        getDragOutPaths: () => controller.getDragOutPaths(),
        compressZip: (outputPath) => controller.compressZip(outputPath),
        openPath: (targetPath) => controller.openPath(targetPath),
        openContainingFolder: (filePath) => controller.openContainingFolder(filePath),
        refreshDownloads: () => controller.refreshDownloads(),
        dispose: () => controller.dispose(),
      };
    },
  };
}
