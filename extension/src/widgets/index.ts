import type { StreamChannel } from '../../../protocol/ts/index.js';
import type { WidgetHandle, WidgetMountContext, WidgetPlugin, WidgetRegistry } from '../contracts.js';

interface WidgetStubSpec {
  readonly id: string;
  readonly titleKey: string;
  readonly requiredChannels: readonly StreamChannel[];
}

const DEFAULT_WIDGET_SPECS: readonly WidgetStubSpec[] = [
  { id: 'media', titleKey: 'Media', requiredChannels: ['media', 'fft'] },
  { id: 'volume-mixer', titleKey: 'Volume Mixer', requiredChannels: ['audio'] },
  { id: 'lyrics', titleKey: 'Lyrics', requiredChannels: ['media'] },
  { id: 'pulse', titleKey: 'System Pulse', requiredChannels: ['pulse'] },
  { id: 'downloads', titleKey: 'Downloads', requiredChannels: ['downloads'] },
  { id: 'bluetooth', titleKey: 'Bluetooth', requiredChannels: ['bluetooth', 'battery'] },
];

function createStubWidgetPlugin(spec: WidgetStubSpec): WidgetPlugin {
  return {
    id: spec.id,
    titleKey: spec.titleKey,
    requiredChannels: spec.requiredChannels,
    mount(context: WidgetMountContext): WidgetHandle {
      let mounted = true;
      context.scope.onDispose(() => {
        mounted = false;
      });
      return {
        widgetId: spec.id,
        dispose(): void {
          mounted = false;
          void mounted;
        },
      };
    },
  };
}

export function registerDefaultWidgets(registry: WidgetRegistry): void {
  for (const spec of DEFAULT_WIDGET_SPECS) {
    registry.register(createStubWidgetPlugin(spec));
  }
}
