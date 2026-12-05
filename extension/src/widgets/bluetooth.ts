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
  readonly busyAddress: string | null;
  readonly lastError: string | null;
}

export interface BluetoothBatteryViewModel {
  readonly widgetId: string;
  readonly title: string;
  readonly surface: WidgetSurfaceStyle;
  readonly devices: readonly BluetoothDevice[];
  readonly connectedDevices: readonly BluetoothDevice[];
  readonly busyAddress: string | null;
  readonly battery: BatteryState | null;
  readonly emptyLabel: string;
}

export interface BluetoothControlDriver {
  connect(address: string): Promise<boolean>;
  disconnect(address: string): Promise<boolean>;
}

export interface BluetoothWidgetOptions {
  readonly controlDriver?: BluetoothControlDriver;
}

export interface BluetoothWidgetHandle extends WidgetHandle {
  getState(): BluetoothBatteryState;
  getViewModel(): BluetoothBatteryViewModel;
  subscribe(listener: (state: BluetoothBatteryState) => void): Disposable;
  refresh(): Promise<BluetoothBatteryState>;
  connectDevice(address: string): Promise<boolean>;
  disconnectDevice(address: string): Promise<boolean>;
}

const BLUETOOTH_MAC_RE = /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/;

export function formatBluezDeviceObjectPath(address: string): string | null {
  const trimmed = address.trim();
  if (!BLUETOOTH_MAC_RE.test(trimmed)) {
    return null;
  }
  return `/org/bluez/hci0/dev_${trimmed.toUpperCase().replaceAll(':', '_')}`;
}

async function invokeBluezDeviceMethod(
  address: string,
  methodName: 'Connect' | 'Disconnect',
): Promise<boolean> {
  const objectPath = formatBluezDeviceObjectPath(address);
  if (!objectPath) {
    throw new Error(`Invalid Bluetooth MAC address: ${address}`);
  }
  const gioSpecifier = ['gi:', '//Gio'].join('');
  const gioMod = (await import(gioSpecifier)) as {
    default?: {
      DBus?: {
        system?: {
          call?(
            busName: string,
            objPath: string,
            ifaceName: string,
            method: string,
            params: unknown,
            replyType: unknown,
            flags: number,
            timeoutMsec: number,
            cancellable: unknown,
            callback: (source: unknown, res: unknown) => void,
          ): void;
          call_finish?(res: unknown): unknown;
        };
      };
      DBusCallFlags?: { readonly NONE?: number };
    };
  };
  const systemBus = gioMod.default?.DBus?.system;
  if (!systemBus?.call || !systemBus?.call_finish) {
    return false;
  }
  const flags = gioMod.default?.DBusCallFlags?.NONE ?? 0;
  return new Promise<boolean>((resolve, reject) => {
    try {
      systemBus.call?.(
        'org.bluez',
        objectPath,
        'org.bluez.Device1',
        methodName,
        null,
        null,
        flags,
        10_000,
        null,
        (source, res) => {
          try {
            (source as { call_finish(r: unknown): unknown }).call_finish(res);
            resolve(true);
          } catch (err) {
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        },
      );
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

function createDefaultBluetoothControlDriver(): BluetoothControlDriver {
  return {
    connect: (address) => invokeBluezDeviceMethod(address, 'Connect'),
    disconnect: (address) => invokeBluezDeviceMethod(address, 'Disconnect'),
  };
}

function sortBluetoothDevices(devices: readonly BluetoothDevice[]): readonly BluetoothDevice[] {
  return [...devices].sort((a, b) => {
    if (a.connected !== b.connected) {
      return a.connected ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

class BluetoothBatteryController {
  private readonly context: WidgetMountContext;
  private readonly controlDriver: BluetoothControlDriver;
  private readonly emitter = new StateEmitter<BluetoothBatteryState>();
  private state: BluetoothBatteryState = {
    devices: [],
    battery: null,
    busyAddress: null,
    lastError: null,
  };
  private btSub: Disposable | null = null;
  private batterySub: Disposable | null = null;
  private settingsSub: Disposable | null = null;
  private refreshEpoch = 0;
  private disposed = false;

  public constructor(context: WidgetMountContext, options?: BluetoothWidgetOptions) {
    this.context = context;
    this.controlDriver = options?.controlDriver ?? createDefaultBluetoothControlDriver();
    this.btSub = context.ipc.onEvent('bluetooth.event', (device) => {
      if (this.disposed) {
        return;
      }
      const exists = this.state.devices.some((d) => d.address === device.address);
      const devices = exists
        ? this.state.devices.map((d) => (d.address === device.address ? device : d))
        : [...this.state.devices, device];
      this.setState({ ...this.state, devices: sortBluetoothDevices(devices), lastError: null });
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
    const epoch = ++this.refreshEpoch;
    try {
      const [btRes, battery] = await Promise.all([
        this.context.ipc.call('bluetooth.listDevices', {}),
        this.context.ipc.call('battery.getState', {}),
      ]);
      if (!this.disposed && epoch === this.refreshEpoch) {
        this.setState({
          ...this.state,
          devices: sortBluetoothDevices(btRes.devices),
          battery,
          lastError: null,
        });
      }
      return this.state;
    } catch (err) {
      if (!this.disposed && epoch === this.refreshEpoch) {
        this.setState({
          ...this.state,
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
      return this.state;
    }
  }

  public async connectDevice(address: string): Promise<boolean> {
    return this.toggleDeviceConnection(address, true);
  }

  public async disconnectDevice(address: string): Promise<boolean> {
    return this.toggleDeviceConnection(address, false);
  }

  private async toggleDeviceConnection(address: string, shouldConnect: boolean): Promise<boolean> {
    if (this.disposed) {
      return false;
    }
    const normalized = address.trim().toUpperCase();
    if (!formatBluezDeviceObjectPath(normalized)) {
      return false;
    }
    this.refreshEpoch += 1;
    this.setState({ ...this.state, busyAddress: normalized, lastError: null });
    try {
      const ok = shouldConnect
        ? await this.controlDriver.connect(normalized)
        : await this.controlDriver.disconnect(normalized);
      if (!this.disposed) {
        if (ok) {
          this.setState({
            ...this.state,
            busyAddress: null,
            devices: sortBluetoothDevices(
              this.state.devices.map((d) =>
                d.address.toUpperCase() === normalized ? { ...d, connected: shouldConnect } : d,
              ),
            ),
            lastError: null,
          });
          await this.refresh();
        } else {
          this.setState({ ...this.state, busyAddress: null });
        }
      }
      return ok;
    } catch (err) {
      if (!this.disposed) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn('[nasuIsland]', `Bluetooth ${shouldConnect ? 'connect' : 'disconnect'} failed:`, message);
        this.setState({
          ...this.state,
          busyAddress: null,
          lastError: message,
        });
      }
      return false;
    }
  }

  public getViewModel(): BluetoothBatteryViewModel {
    const t = this.context.translate;
    const material = this.context.bus.getSnapshot().settings.material;
    const sorted = sortBluetoothDevices(this.state.devices);
    return {
      widgetId: BLUETOOTH_WIDGET_ID,
      title: t('Bluetooth'),
      surface: resolveWidgetSurfaceStyle(material),
      devices: sorted,
      connectedDevices: sorted.filter((d) => d.connected),
      busyAddress: this.state.busyAddress,
      battery: this.state.battery,
      emptyLabel: sorted.length === 0 ? t('No Bluetooth devices') : t('No connected Bluetooth devices'),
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

export function createBluetoothWidgetPlugin(
  options?: BluetoothWidgetOptions,
): TypedWidgetPlugin<BluetoothWidgetHandle> {
  return {
    id: BLUETOOTH_WIDGET_ID,
    titleKey: 'Bluetooth',
    requiredChannels: ['bluetooth', 'battery'],
    mount(context: WidgetMountContext): BluetoothWidgetHandle {
      const controller = new BluetoothBatteryController(context, options);
      return {
        widgetId: BLUETOOTH_WIDGET_ID,
        getState: () => controller.getState(),
        getViewModel: () => controller.getViewModel(),
        subscribe: (listener) => controller.subscribe(listener),
        refresh: () => controller.refresh(),
        connectDevice: (address) => controller.connectDevice(address),
        disconnectDevice: (address) => controller.disconnectDevice(address),
        dispose: () => controller.dispose(),
      };
    },
  };
}
