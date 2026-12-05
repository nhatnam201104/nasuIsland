import type { OpenNookMode } from '../nook/index.js';
import type {
  GjsActorLike,
  GjsShellRuntimeModules,
} from './surface-adapter.js';

export interface TrackedActorSignal {
  readonly actor: GjsActorLike;
  readonly id: number;
}

export interface MediaSurfaceSnapshot {
  readonly title: string;
  readonly artist: string;
  readonly playbackStatus: 'playing' | 'paused' | 'stopped';
  readonly canControl: boolean;
  readonly hasTrack: boolean;
  readonly progressRatio: number;
  readonly elapsedLabel: string;
  readonly durationLabel: string;
  readonly fftBands: readonly number[];
  readonly lyricsActiveLine: string | null;
  readonly lyricsNextLine: string | null;
  readonly lyricsEmptyLabel: string;
  readonly onControl: (action: 'previous' | 'playPause' | 'next') => void;
  readonly onSeekRatio: (ratio: number) => void;
}

export interface VolumeMixerStreamSnapshot {
  readonly id: number;
  readonly appName: string;
  readonly mediaName: string;
  readonly percent: number;
  readonly muted: boolean;
  readonly isBoosted: boolean;
}

export interface VolumeMixerOutputSnapshot {
  readonly id: number;
  readonly description: string;
  readonly isDefault: boolean;
  readonly volumePercent: number;
  readonly muted: boolean;
}

export interface VolumeMixerSurfaceSnapshot {
  readonly streams: readonly VolumeMixerStreamSnapshot[];
  readonly outputs: readonly VolumeMixerOutputSnapshot[];
  readonly emptyStreamsLabel: string;
  readonly outputSectionLabel: string;
  readonly onToggleMute: (streamId: number) => void;
  readonly onStepVolume: (streamId: number, deltaPercent: number) => void;
  readonly onSelectOutput: (outputId: number) => void;
}

export interface PulseSurfaceSnapshot {
  readonly cpuPercent: number;
  readonly ramPercent: number;
  readonly ramLabel: string;
  readonly gpuPercent: number | null;
  readonly networkLabel: string;
  readonly powerWatts: number | null;
  readonly temperatureC: number | null;
  readonly sampleCount: number;
}

export interface TimerSurfaceSnapshot {
  readonly mode: 'quick-timer' | 'pomodoro';
  readonly phaseLabel: string;
  readonly status: 'idle' | 'running' | 'paused' | 'completed';
  readonly formattedTime: string;
  readonly progressRatio: number;
  readonly quickMinutes: number;
  readonly canStart: boolean;
  readonly canPause: boolean;
  readonly canResume: boolean;
  readonly canReset: boolean;
  readonly onSetMode: (mode: 'quick-timer' | 'pomodoro') => void;
  readonly onSetQuickMinutes: (minutes: number) => void;
  readonly onStart: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onReset: () => void;
}

export interface BluetoothDeviceSnapshot {
  readonly address: string;
  readonly name: string;
  readonly connected: boolean;
  readonly batteryPercent?: number;
  readonly icon: string;
  readonly busy: boolean;
}

export interface BluetoothSurfaceSnapshot {
  readonly devices: readonly BluetoothDeviceSnapshot[];
  readonly emptyLabel: string;
  readonly onConnect: (address: string) => void;
  readonly onDisconnect: (address: string) => void;
}

export interface FileTrayEntrySnapshot {
  readonly id: string;
  readonly name: string;
  readonly path: string;
}

export interface DownloadEntrySnapshot {
  readonly id: string;
  readonly fileName: string;
  readonly path: string;
  readonly statusLabel: string;
  readonly progressRatio: number | null;
  readonly progressLabel: string;
}

export interface FileTraySurfaceSnapshot {
  readonly trayItems: readonly FileTrayEntrySnapshot[];
  readonly downloads: readonly DownloadEntrySnapshot[];
  readonly emptyDownloadsLabel: string;
  readonly downloadsDirPath: string | null;
  readonly onOpenPath: (path: string) => void;
  readonly onOpenFolder: (path: string) => void;
  readonly onRemoveTrayFile: (path: string) => void;
  readonly onClearTray: () => void;
  readonly onOpenDownloadsDir: () => void;
}

export interface NookWidgetSurfaceProvider {
  getMediaView(): MediaSurfaceSnapshot | null;
  getVolumeMixerView(): VolumeMixerSurfaceSnapshot | null;
  getPulseView(): PulseSurfaceSnapshot | null;
  getTimerView(): TimerSurfaceSnapshot | null;
  getBluetoothView(): BluetoothSurfaceSnapshot | null;
  getFileTrayView(): FileTraySurfaceSnapshot | null;
}

export interface NookWidgetRenderEnv {
  readonly modules: GjsShellRuntimeModules;
  readonly translate: (msgid: string) => string;
  readonly signals: TrackedActorSignal[];
  readonly expanded: boolean;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

function clampText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

function setButtonChild(button: GjsActorLike, child: GjsActorLike): void {
  if (typeof button.set_child === 'function') {
    button.set_child(child);
  } else {
    button.add_child?.(child);
  }
}

function connectClick(
  actor: GjsActorLike,
  signals: TrackedActorSignal[],
  handler: () => void,
): void {
  if (typeof actor.connect !== 'function') {
    return;
  }
  const id = actor.connect('clicked', () => {
    handler();
  });
  signals.push({ actor, id });
}

function createActionButton(
  env: NookWidgetRenderEnv,
  options: {
    readonly styleClass: string;
    readonly iconName?: string;
    readonly label?: string;
    readonly accessibleName?: string;
    readonly onClick: () => void;
  },
): GjsActorLike {
  const { modules, signals } = env;
  const ButtonCtor = modules.St.Button;
  const IconCtor = modules.St.Icon;
  const LabelCtor = modules.St.Label;

  if (!ButtonCtor) {
    const fallback = LabelCtor
      ? new LabelCtor({ style_class: options.styleClass, text: options.label ?? '' })
      : new modules.St.BoxLayout({ style_class: options.styleClass, can_focus: false });
    return fallback;
  }

  const button = new ButtonCtor({
    style_class: options.styleClass,
    reactive: true,
    track_hover: true,
    can_focus: false,
    ...(options.accessibleName ? { accessible_name: options.accessibleName } : {}),
    ...(!options.iconName && options.label ? { label: options.label } : {}),
  });

  if (options.iconName && IconCtor) {
    if (options.label && LabelCtor) {
      const inner = new modules.St.BoxLayout({
        style_class: 'nasu-btn-content',
        orientation: modules.Clutter?.Orientation?.HORIZONTAL ?? 0,
        can_focus: false,
      });
      inner.add_child?.(
        new IconCtor({
          icon_name: options.iconName,
          style_class: 'nasu-btn-icon',
          icon_size: 14,
        }),
      );
      inner.add_child?.(
        new LabelCtor({
          style_class: 'nasu-btn-label',
          text: options.label,
        }),
      );
      setButtonChild(button, inner);
    } else {
      setButtonChild(
        button,
        new IconCtor({
          icon_name: options.iconName,
          style_class: 'nasu-btn-icon',
          icon_size: 15,
        }),
      );
    }
  } else if (options.label && !options.iconName && typeof button.label !== 'string') {
    button.text = options.label;
  }

  connectClick(button, signals, options.onClick);
  return button;
}

function createProgressBar(
  env: NookWidgetRenderEnv,
  ratio: number,
  options?: {
    readonly widthPx?: number;
    readonly heightPx?: number;
    readonly warning?: boolean;
  },
): GjsActorLike {
  const { modules } = env;
  const trackWidth = Math.max(40, Math.round(options?.widthPx ?? 180));
  const trackHeight = Math.max(4, Math.round(options?.heightPx ?? 5));
  const clampedRatio = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;

  const track = new modules.St.BoxLayout({
    style_class: 'nasu-meter-track',
    x_expand: true,
    can_focus: false,
  });
  track.set_size(trackWidth, trackHeight);

  const fillWidth = Math.round(trackWidth * clampedRatio);
  if (fillWidth >= 1) {
    const fill = new modules.St.BoxLayout({
      style_class: options?.warning
        ? 'nasu-meter-fill nasu-meter-fill--warning'
        : 'nasu-meter-fill',
      can_focus: false,
    });
    fill.set_size(Math.max(2, fillWidth), trackHeight);
    track.add_child?.(fill);
  }
  return track;
}

function appendCardHeader(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  iconName: string,
  titleText: string,
  badgeText?: string,
): void {
  const { modules } = env;
  const LabelCtor = modules.St.Label;
  const IconCtor = modules.St.Icon;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;

  const header = new modules.St.BoxLayout({
    style_class: 'nasu-card-header',
    orientation: horizontal,
    x_expand: true,
    can_focus: false,
  });

  if (IconCtor) {
    header.add_child?.(
      new IconCtor({
        icon_name: iconName,
        style_class: 'nasu-card-icon',
        icon_size: 15,
      }),
    );
  }

  if (LabelCtor) {
    const title = new LabelCtor({
      style_class: 'nasu-nook-widget-title',
      text: titleText,
      x_expand: true,
    });
    header.add_child?.(title);

    if (badgeText && badgeText.length > 0) {
      header.add_child?.(
        new LabelCtor({
          style_class: 'nasu-card-badge',
          text: badgeText,
        }),
      );
    }
  }

  card.add_child?.(header);
}

function resolveBluetoothIconName(icon: string): string {
  const normalized = icon.trim().toLowerCase();
  if (normalized.includes('headphone') || normalized.includes('headset')) {
    return 'audio-headphones-symbolic';
  }
  if (normalized.includes('mouse')) {
    return 'input-mouse-symbolic';
  }
  if (normalized.includes('keyboard')) {
    return 'input-keyboard-symbolic';
  }
  if (normalized.includes('speaker') || normalized.includes('audio')) {
    return 'audio-speakers-symbolic';
  }
  return 'bluetooth-active-symbolic';
}

function populateMediaCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: MediaSurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;

  const statusBadge =
    view.playbackStatus === 'playing'
      ? translate('Play')
      : view.playbackStatus === 'paused'
        ? translate('Paused')
        : '';

  appendCardHeader(env, card, 'audio-x-generic-symbolic', translate('Media'), statusBadge);

  if (LabelCtor) {
    card.add_child?.(
      new LabelCtor({
        style_class: view.hasTrack ? 'nasu-media-title' : 'nasu-nook-widget-summary',
        text: clampText(view.title, expanded ? 56 : 30),
      }),
    );
    if (view.artist.trim().length > 0) {
      card.add_child?.(
        new LabelCtor({
          style_class: 'nasu-media-artist',
          text: clampText(view.artist, expanded ? 56 : 30),
        }),
      );
    }
  }

  if (view.hasTrack) {
    card.add_child?.(
      createProgressBar(env, view.progressRatio, {
        widthPx: expanded ? 480 : 230,
        heightPx: 5,
      }),
    );
    if (LabelCtor) {
      const timeRow = new modules.St.BoxLayout({
        style_class: 'nasu-meta-row',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
      });
      timeRow.add_child?.(
        new LabelCtor({
          style_class: 'nasu-meta-caption',
          text: view.elapsedLabel,
          x_expand: true,
        }),
      );
      timeRow.add_child?.(
        new LabelCtor({
          style_class: 'nasu-meta-caption',
          text: view.durationLabel,
        }),
      );
      card.add_child?.(timeRow);
    }
  }

  if (expanded && view.playbackStatus === 'playing' && view.fftBands.length > 0) {
    const fftRow = new modules.St.BoxLayout({
      style_class: 'nasu-fft-row',
      orientation: horizontal,
      can_focus: false,
    });
    for (const band of view.fftBands) {
      const heightPx = Math.max(4, Math.round(4 + Math.max(0, Math.min(1, band)) * 22));
      const bar = new modules.St.BoxLayout({
        style_class: 'nasu-fft-bar',
        can_focus: false,
      });
      bar.set_size(4, heightPx);
      fftRow.add_child?.(bar);
    }
    card.add_child?.(fftRow);
  }

  const controls = new modules.St.BoxLayout({
    style_class: 'nasu-media-controls',
    orientation: horizontal,
    can_focus: false,
  });
  controls.add_child?.(
    createActionButton(env, {
      styleClass: 'nasu-icon-pill-btn',
      iconName: 'media-skip-backward-symbolic',
      accessibleName: translate('Previous'),
      onClick: () => view.onControl('previous'),
    }),
  );
  controls.add_child?.(
    createActionButton(env, {
      styleClass: 'nasu-icon-pill-btn nasu-icon-pill-btn--primary',
      iconName:
        view.playbackStatus === 'playing'
          ? 'media-playback-pause-symbolic'
          : 'media-playback-start-symbolic',
      accessibleName:
        view.playbackStatus === 'playing' ? translate('Pause') : translate('Play'),
      onClick: () => view.onControl('playPause'),
    }),
  );
  controls.add_child?.(
    createActionButton(env, {
      styleClass: 'nasu-icon-pill-btn',
      iconName: 'media-skip-forward-symbolic',
      accessibleName: translate('Next'),
      onClick: () => view.onControl('next'),
    }),
  );
  card.add_child?.(controls);
}

function populateLyricsCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: MediaSurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;

  appendCardHeader(env, card, 'format-justify-left-symbolic', translate('Lyrics'));

  if (!LabelCtor) {
    return;
  }

  if (view.lyricsActiveLine) {
    card.add_child?.(
      new LabelCtor({
        style_class: 'nasu-lyrics-active',
        text: clampText(view.lyricsActiveLine, expanded ? 80 : 44),
      }),
    );
    if (view.lyricsNextLine) {
      card.add_child?.(
        new LabelCtor({
          style_class: 'nasu-lyrics-next',
          text: clampText(view.lyricsNextLine, expanded ? 80 : 44),
        }),
      );
    }
  } else {
    card.add_child?.(
      new LabelCtor({
        style_class: 'nasu-nook-widget-summary',
        text: view.lyricsEmptyLabel,
      }),
    );
  }
}

function populateVolumeMixerCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: VolumeMixerSurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;
  const vertical = modules.Clutter?.Orientation?.VERTICAL ?? 1;

  appendCardHeader(
    env,
    card,
    'audio-volume-high-symbolic',
    translate('Volume Mixer'),
    view.streams.length > 0 ? `${view.streams.length}` : undefined,
  );

  const maxStreams = expanded ? 6 : 2;
  if (view.streams.length === 0) {
    if (LabelCtor) {
      card.add_child?.(
        new LabelCtor({
          style_class: 'nasu-nook-widget-summary',
          text: view.emptyStreamsLabel,
        }),
      );
    }
  } else {
    for (const stream of view.streams.slice(0, maxStreams)) {
      const streamBox = new modules.St.BoxLayout({
        style_class: 'nasu-mixer-stream',
        orientation: vertical,
        x_expand: true,
        can_focus: false,
      });

      const topRow = new modules.St.BoxLayout({
        style_class: 'nasu-item-row',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
      });
      if (LabelCtor) {
        topRow.add_child?.(
          new LabelCtor({
            style_class: 'nasu-item-title',
            text: clampText(stream.appName, expanded ? 36 : 18),
            x_expand: true,
          }),
        );
        topRow.add_child?.(
          new LabelCtor({
            style_class: stream.isBoosted ? 'nasu-item-value nasu-item-value--warning' : 'nasu-item-value',
            text: stream.muted ? translate('Muted') : `${stream.percent}%`,
          }),
        );
      }
      streamBox.add_child?.(topRow);

      const ctrlRow = new modules.St.BoxLayout({
        style_class: 'nasu-mixer-controls',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
      });
      ctrlRow.add_child?.(
        createActionButton(env, {
          styleClass: stream.muted ? 'nasu-mini-btn nasu-mini-btn--active' : 'nasu-mini-btn',
          iconName: stream.muted ? 'audio-volume-muted-symbolic' : 'audio-volume-high-symbolic',
          accessibleName: stream.muted ? translate('Unmute') : translate('Mute'),
          onClick: () => view.onToggleMute(stream.id),
        }),
      );
      ctrlRow.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-mini-btn',
          label: '−',
          accessibleName: '-10%',
          onClick: () => view.onStepVolume(stream.id, -10),
        }),
      );
      ctrlRow.add_child?.(
        createProgressBar(env, Math.min(1, stream.percent / 100), {
          widthPx: expanded ? 280 : 100,
          heightPx: 5,
          warning: stream.isBoosted,
        }),
      );
      ctrlRow.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-mini-btn',
          label: '+',
          accessibleName: '+10%',
          onClick: () => view.onStepVolume(stream.id, 10),
        }),
      );
      streamBox.add_child?.(ctrlRow);
      card.add_child?.(streamBox);
    }
  }

  if (view.outputs.length > 0) {
    if (LabelCtor) {
      card.add_child?.(
        new LabelCtor({
          style_class: 'nasu-section-caption',
          text: view.outputSectionLabel,
        }),
      );
    }
    const maxOutputs = expanded ? 5 : 2;
    for (const output of view.outputs.slice(0, maxOutputs)) {
      card.add_child?.(
        createActionButton(env, {
          styleClass: output.isDefault
            ? 'nasu-choice-btn nasu-choice-btn--active'
            : 'nasu-choice-btn',
          iconName: output.isDefault ? 'object-select-symbolic' : 'audio-speakers-symbolic',
          label: clampText(output.description, expanded ? 46 : 24),
          onClick: () => view.onSelectOutput(output.id),
        }),
      );
    }
  }
}

function populatePulseCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: PulseSurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;

  const badge =
    view.temperatureC !== null
      ? `${Math.round(view.temperatureC)}°C`
      : view.powerWatts !== null && view.powerWatts > 0
        ? `${view.powerWatts.toFixed(1)} W`
        : undefined;

  appendCardHeader(env, card, 'utilities-system-monitor-symbolic', translate('System Pulse'), badge);

  const cpuPct = clampPercent(view.cpuPercent);
  const ramPct = clampPercent(view.ramPercent);
  const barWidth = expanded ? 480 : 230;

  const appendMetric = (label: string, valueText: string, ratio: number): void => {
    if (LabelCtor) {
      const row = new modules.St.BoxLayout({
        style_class: 'nasu-item-row',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
      });
      row.add_child?.(new LabelCtor({ style_class: 'nasu-item-title', text: label, x_expand: true }));
      row.add_child?.(new LabelCtor({ style_class: 'nasu-item-value', text: valueText }));
      card.add_child?.(row);
    }
    card.add_child?.(
      createProgressBar(env, ratio, {
        widthPx: barWidth,
        heightPx: 5,
        warning: ratio >= 0.88,
      }),
    );
  };

  appendMetric(translate('CPU'), `${cpuPct}%`, cpuPct / 100);
  appendMetric(translate('Memory'), view.ramLabel, ramPct / 100);

  if (LabelCtor) {
    const extraParts: string[] = [];
    if (view.temperatureC !== null) {
      extraParts.push(`${translate('Temperature')} ${Math.round(view.temperatureC)}°C`);
    }
    if (view.powerWatts !== null && view.powerWatts > 0) {
      extraParts.push(`${view.powerWatts.toFixed(1)} W`);
    }
    if (extraParts.length === 0) {
      extraParts.push(view.networkLabel);
    }
    card.add_child?.(
      new LabelCtor({
        style_class: 'nasu-meta-caption',
        text: extraParts.join(' · '),
      }),
    );
  }
}

function populateTimerCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: TimerSurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;

  appendCardHeader(env, card, 'alarm-symbolic', translate('Timer & Pomodoro'), view.phaseLabel);

  if (expanded) {
    const modeRow = new modules.St.BoxLayout({
      style_class: 'nasu-pill-group',
      orientation: horizontal,
      can_focus: false,
    });
    modeRow.add_child?.(
      createActionButton(env, {
        styleClass:
          view.mode === 'quick-timer' ? 'nasu-chip-btn nasu-chip-btn--active' : 'nasu-chip-btn',
        label: translate('Quick Timer'),
        onClick: () => view.onSetMode('quick-timer'),
      }),
    );
    modeRow.add_child?.(
      createActionButton(env, {
        styleClass:
          view.mode === 'pomodoro' ? 'nasu-chip-btn nasu-chip-btn--active' : 'nasu-chip-btn',
        label: translate('Pomodoro'),
        onClick: () => view.onSetMode('pomodoro'),
      }),
    );
    card.add_child?.(modeRow);
  }

  if (LabelCtor) {
    card.add_child?.(
      new LabelCtor({
        style_class: expanded ? 'nasu-timer-readout nasu-timer-readout--large' : 'nasu-timer-readout',
        text: view.formattedTime,
      }),
    );
  }

  card.add_child?.(
    createProgressBar(env, view.progressRatio, {
      widthPx: expanded ? 480 : 230,
      heightPx: 5,
    }),
  );

  const presetsRow = new modules.St.BoxLayout({
    style_class: 'nasu-pill-group',
    orientation: horizontal,
    can_focus: false,
  });
  const minUnit = translate('min');
  for (const minutes of [5, 15, 25]) {
    const selected = view.mode === 'quick-timer' && view.quickMinutes === minutes;
    presetsRow.add_child?.(
      createActionButton(env, {
        styleClass: selected ? 'nasu-chip-btn nasu-chip-btn--active' : 'nasu-chip-btn',
        label: `${minutes}${minUnit}`,
        onClick: () => {
          if (view.mode !== 'quick-timer') {
            view.onSetMode('quick-timer');
          }
          view.onSetQuickMinutes(minutes);
        },
      }),
    );
  }
  card.add_child?.(presetsRow);

  const actionsRow = new modules.St.BoxLayout({
    style_class: 'nasu-pill-group',
    orientation: horizontal,
    can_focus: false,
  });
  if (view.canPause) {
    actionsRow.add_child?.(
      createActionButton(env, {
        styleClass: 'nasu-chip-btn nasu-chip-btn--primary',
        iconName: 'media-playback-pause-symbolic',
        label: translate('Pause'),
        onClick: () => view.onPause(),
      }),
    );
  } else if (view.canResume) {
    actionsRow.add_child?.(
      createActionButton(env, {
        styleClass: 'nasu-chip-btn nasu-chip-btn--primary',
        iconName: 'media-playback-start-symbolic',
        label: translate('Resume'),
        onClick: () => view.onResume(),
      }),
    );
  } else {
    actionsRow.add_child?.(
      createActionButton(env, {
        styleClass: 'nasu-chip-btn nasu-chip-btn--primary',
        iconName: 'media-playback-start-symbolic',
        label: translate('Start'),
        onClick: () => view.onStart(),
      }),
    );
  }
  actionsRow.add_child?.(
    createActionButton(env, {
      styleClass: 'nasu-chip-btn',
      iconName: 'view-refresh-symbolic',
      label: translate('Reset'),
      onClick: () => view.onReset(),
    }),
  );
  card.add_child?.(actionsRow);
}

function populateBluetoothCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: BluetoothSurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const IconCtor = modules.St.Icon;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;

  const connectedCount = view.devices.filter((d) => d.connected).length;
  appendCardHeader(
    env,
    card,
    'bluetooth-active-symbolic',
    translate('Bluetooth'),
    connectedCount > 0 ? `${connectedCount}` : undefined,
  );

  if (view.devices.length === 0) {
    if (LabelCtor) {
      card.add_child?.(
        new LabelCtor({
          style_class: 'nasu-nook-widget-summary',
          text: view.emptyLabel,
        }),
      );
    }
    return;
  }

  const maxDevices = expanded ? 6 : 3;
  for (const device of view.devices.slice(0, maxDevices)) {
    const row = new modules.St.BoxLayout({
      style_class: 'nasu-device-row',
      orientation: horizontal,
      x_expand: true,
      can_focus: false,
    });
    if (IconCtor) {
      row.add_child?.(
        new IconCtor({
          icon_name: resolveBluetoothIconName(device.icon),
          style_class: device.connected ? 'nasu-row-icon nasu-row-icon--active' : 'nasu-row-icon',
          icon_size: 14,
        }),
      );
    }
    if (LabelCtor) {
      const suffix =
        device.batteryPercent !== undefined ? ` · ${device.batteryPercent}%` : '';
      row.add_child?.(
        new LabelCtor({
          style_class: 'nasu-item-title',
          text: `${clampText(device.name, expanded ? 32 : 16)}${suffix}`,
          x_expand: true,
        }),
      );
    }
    row.add_child?.(
      createActionButton(env, {
        styleClass: device.connected ? 'nasu-chip-btn nasu-chip-btn--active' : 'nasu-chip-btn',
        label: device.connected ? translate('Disconnect') : translate('Connect'),
        onClick: () => {
          if (device.busy) {
            return;
          }
          if (device.connected) {
            view.onDisconnect(device.address);
          } else {
            view.onConnect(device.address);
          }
        },
      }),
    );
    card.add_child?.(row);
  }
}

function populateFileTrayCard(
  env: NookWidgetRenderEnv,
  card: GjsActorLike,
  view: FileTraySurfaceSnapshot,
): void {
  const { modules, translate, expanded } = env;
  const LabelCtor = modules.St.Label;
  const horizontal = modules.Clutter?.Orientation?.HORIZONTAL ?? 0;

  appendCardHeader(
    env,
    card,
    'folder-download-symbolic',
    translate('File Tray'),
    view.downloads.length > 0 ? `${view.downloads.length}` : undefined,
  );

  const maxItems = expanded ? 6 : 2;
  if (view.trayItems.length > 0) {
    for (const item of view.trayItems.slice(0, maxItems)) {
      const row = new modules.St.BoxLayout({
        style_class: 'nasu-device-row',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
      });
      if (LabelCtor) {
        row.add_child?.(
          new LabelCtor({
            style_class: 'nasu-item-title',
            text: clampText(item.name, expanded ? 36 : 18),
            x_expand: true,
          }),
        );
      }
      row.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-mini-btn',
          iconName: 'document-open-symbolic',
          accessibleName: translate('Open'),
          onClick: () => view.onOpenPath(item.path),
        }),
      );
      row.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-mini-btn',
          iconName: 'edit-delete-symbolic',
          accessibleName: translate('Remove'),
          onClick: () => view.onRemoveTrayFile(item.path),
        }),
      );
      card.add_child?.(row);
    }
  }

  if (view.downloads.length === 0) {
    if (LabelCtor) {
      card.add_child?.(
        new LabelCtor({
          style_class: 'nasu-nook-widget-summary',
          text: view.emptyDownloadsLabel,
        }),
      );
    }
  } else {
    for (const dl of view.downloads.slice(0, maxItems)) {
      const row = new modules.St.BoxLayout({
        style_class: 'nasu-device-row',
        orientation: horizontal,
        x_expand: true,
        can_focus: false,
      });
      if (LabelCtor) {
        row.add_child?.(
          new LabelCtor({
            style_class: 'nasu-item-title',
            text: clampText(dl.fileName, expanded ? 34 : 17),
            x_expand: true,
          }),
        );
      }
      row.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-mini-btn',
          iconName: 'document-open-symbolic',
          accessibleName: translate('Open'),
          onClick: () => view.onOpenPath(dl.path),
        }),
      );
      row.add_child?.(
        createActionButton(env, {
          styleClass: 'nasu-mini-btn',
          iconName: 'folder-open-symbolic',
          accessibleName: translate('Open folder'),
          onClick: () => view.onOpenFolder(dl.path),
        }),
      );
      card.add_child?.(row);
    }
  }

  const footerRow = new modules.St.BoxLayout({
    style_class: 'nasu-pill-group',
    orientation: horizontal,
    can_focus: false,
  });
  footerRow.add_child?.(
    createActionButton(env, {
      styleClass: 'nasu-chip-btn',
      iconName: 'folder-download-symbolic',
      label: translate('Open Downloads'),
      onClick: () => view.onOpenDownloadsDir(),
    }),
  );
  if (view.trayItems.length > 0) {
    footerRow.add_child?.(
      createActionButton(env, {
        styleClass: 'nasu-chip-btn',
        iconName: 'edit-clear-all-symbolic',
        label: translate('Clear tray'),
        onClick: () => view.onClearTray(),
      }),
    );
  }
  card.add_child?.(footerRow);
}

export function buildInteractiveWidgetCard(
  env: NookWidgetRenderEnv,
  provider: NookWidgetSurfaceProvider,
  widgetId: string,
  cardClasses: readonly string[],
): GjsActorLike | null {
  const vertical = env.modules.Clutter?.Orientation?.VERTICAL ?? 1;
  const card = new env.modules.St.BoxLayout({
    style_class: cardClasses.join(' '),
    orientation: vertical,
    x_expand: true,
    can_focus: false,
  });

  switch (widgetId) {
    case 'media': {
      const view = provider.getMediaView();
      if (!view) {
        return null;
      }
      populateMediaCard(env, card, view);
      return card;
    }
    case 'lyrics': {
      const view = provider.getMediaView();
      if (!view) {
        return null;
      }
      populateLyricsCard(env, card, view);
      return card;
    }
    case 'volume-mixer': {
      const view = provider.getVolumeMixerView();
      if (!view) {
        return null;
      }
      populateVolumeMixerCard(env, card, view);
      return card;
    }
    case 'pulse': {
      const view = provider.getPulseView();
      if (!view) {
        return null;
      }
      populatePulseCard(env, card, view);
      return card;
    }
    case 'timer': {
      const view = provider.getTimerView();
      if (!view) {
        return null;
      }
      populateTimerCard(env, card, view);
      return card;
    }
    case 'bluetooth': {
      const view = provider.getBluetoothView();
      if (!view) {
        return null;
      }
      populateBluetoothCard(env, card, view);
      return card;
    }
    case 'downloads': {
      const view = provider.getFileTrayView();
      if (!view) {
        return null;
      }
      populateFileTrayCard(env, card, view);
      return card;
    }
    default:
      return null;
  }
}

export function getDedicatedTabWidgetIds(mode: OpenNookMode): readonly string[] {
  switch (mode) {
    case 'music':
      return ['media', 'lyrics'];
    case 'tray':
      return ['downloads'];
    case 'mixer':
      return ['volume-mixer'];
    case 'timer':
      return ['timer'];
    case 'nook':
      return [];
  }
}
