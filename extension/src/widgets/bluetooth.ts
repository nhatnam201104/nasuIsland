import type { BatteryState, BluetoothDevice } from '../../../protocol/ts/index.js';
import type {
  WidgetHandle,
  WidgetMountContext,
} from '../contracts.js';
import type { Disposable } from '../core/lifecycle.js';
import {
  StateEmitter,
  resolveWidgetSurfaceStyle,
  type TypedWidgetPlugin,
  type WidgetSurfaceStyle,
} from './theme.js';

export const BLUETOOTH_WIDGET_ID = 'bluetooth' as const;

export interface BluetoothBatteryState {
  readonly devices: readonly BluetoothDevice[];
  readonly battery: BatteryState | null;
  readonly lastError: string | null;
}

export interface BluetoothBatteryViewModel {
  readonly widgetId: string;
  readonly title: string;
  readonly surface: WidgetSurfaceStyle;
  readonly connectedDevices: readonly BluetoothDevice[];
  readonly battery: BatteryState | null;
  readonly emptyLabel: string;
}

export interface BluetoothWidgetHandle extends WidgetHandle {
  getState(): BluetoothBatteryState;
  getViewModel(): BluetoothBatteryViewModel;
  subscribe(listener: (state: BluetoothBatteryState) => void): Disposable;
  refresh(): Promise<BluetoothBatteryState>;
}

class BluetoothBatteryController {
  private readonly context: WidgetMountContext;
  private readonly emitter = new StateEmitter<BluetoothBatteryState>();
  private state: BluetoothBatteryState = {
    devices: [],
    battery: null,
    lastError: null,
  };
  private btSub: Disposable | null = null;
  private batterySub: Disposable | null = null;
  private settingsSub: Disposable | null = null;
  private disposed = false;

  public constructor(context: WidgetMountContext) {
    this.context = context;
    this.btSub = context.ipc.onEvent('bluetooth.event', (device) => {
      if (this.disposed) {
        return;
      }
      const exists = this.state.devices.some((d) => d.address === device.address);
      const devices = exists
        ? this.state.devices.map((d) => (d.address === device.address ? device : d))
        : [...this.state.devices, device];
      this.setState({ ...this.state, devices, lastError: null });
    });

    this.batterySub = context.ipc.onEvent('battery.state', (battery) => {
      if (this.disposed) {
        return;
      }
      this.setState({ ...this.state, battery, lastError: null });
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

  public getState(): BluetoothBatteryState {
    return this.state;
  }

  public subscribe(listener: (state: BluetoothBatteryState) => void): Disposable {
    return this.emitter.subscribe(listener);
  }

  public async refresh(): Promise<BluetoothBatteryState> {
    if (this.disposed) {
      return this.state;
    }
    try {
      const [btRes, battery] = await Promise.all([
        this.context.ipc.call('bluetooth.listDevices', {}),
        this.context.ipc.call('battery.getState', {}),
      ]);
      if (!this.disposed) {
        this.setState({
          devices: [...btRes.devices],
          battery,
          lastError: null,
        });
      }
      return this.state;
    } catch (err) {
      if (!this.disposed) {
        this.setState({
          ...this.state,
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
      return this.state;
    }
  }

  public getViewModel(): BluetoothBatteryViewModel {
    const t = this.context.translate;
    const material = this.context.bus.getSnapshot().settings.material;
    return {
      widgetId: BLUETOOTH_WIDGET_ID,
      title: t('Bluetooth'),
      surface: resolveWidgetSurfaceStyle(material),
      connectedDevices: this.state.devices.filter((d) => d.connected),
      battery: this.state.battery,
      emptyLabel: t('No connected Bluetooth devices'),
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.btSub?.dispose();
    this.btSub = null;
    this.batterySub?.dispose();
    this.batterySub = null;
    this.settingsSub?.dispose();
    this.settingsSub = null;
    this.emitter.clear();
  }

  private setState(next: BluetoothBatteryState): void {
    this.state = next;
    this.emitter.emit(this.state);
  }
}

export function createBluetoothWidgetPlugin(): TypedWidgetPlugin<BluetoothWidgetHandle> {
  return {
    id: BLUETOOTH_WIDGET_ID,
    titleKey: 'Bluetooth',
    requiredChannels: ['bluetooth', 'battery'],
    mount(context: WidgetMountContext): BluetoothWidgetHandle {
      const controller = new BluetoothBatteryController(context);
      return {
        widgetId: BLUETOOTH_WIDGET_ID,
        getState: () => controller.getState(),
        getViewModel: () => controller.getViewModel(),
        subscribe: (listener) => controller.subscribe(listener),
        refresh: () => controller.refresh(),
        dispose: () => controller.dispose(),
      };
    },
  };
}
