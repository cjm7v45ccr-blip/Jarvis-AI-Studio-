export type PluginCategory = 'smarthome' | 'hardware' | 'iot' | 'robotics' | 'protocols';

export type PluginStatus = 'connected' | 'disconnected' | 'configuring' | 'error';

export type DeviceType = 'light' | 'switch' | 'climate' | 'lock' | 'sensor' | 'relay';

export type ProtocolType =
  | 'homeassistant'
  | 'mqtt'
  | 'rest_webhook'
  | 'lifx_cloud'
  | 'matter'
  | 'philipshue'
  | 'shelly'
  | 'custom';

export interface UserProfile {
  id: string;
  name: string;
  createdAt: string;
}

export interface DeviceState {
  on?: boolean;
  brightness?: number; // 0 - 100
  color?: string; // hex color e.g. #38d4e0
  colorTemp?: number; // 2700 - 6500 K
  temperature?: number; // current temp e.g. 71 °F
  targetTemperature?: number; // target temp
  mode?: 'heat' | 'cool' | 'auto' | 'off';
  locked?: boolean;
  powerW?: number; // active wattage e.g. 142.5 W
  voltage?: number;
  battery?: number; // 0 - 100 %
  sensorValue?: string | number;
  unit?: string;
  [key: string]: unknown;
}

export interface SmartDevice {
  id: string;
  name: string;
  room: string;
  type: DeviceType;
  pluginId: string;
  state: DeviceState;
  online: boolean;
  lastUpdated: string;
  webhookUrl?: string;
}

export interface PluginConfigField {
  key: string;
  label: string;
  type: 'text' | 'password' | 'number' | 'select';
  placeholder?: string;
  defaultValue?: string | number | boolean;
  required?: boolean;
  options?: Array<{ label: string; value: string }>;
}

export interface HardwarePlugin {
  id: string;
  name: string;
  description: string;
  category: PluginCategory;
  protocol?: ProtocolType;
  icon: string;
  version: string;
  author: string;
  status: PluginStatus;
  statusMessage?: string;
  configFields: PluginConfigField[];
  configValues: Record<string, string | number | boolean>;
  devices: SmartDevice[];
  isCustom?: boolean;
  enabled: boolean;
  createdAt?: string;
}

export interface SmartHomeActionPayload {
  deviceId: string;
  action: 'turn_on' | 'turn_off' | 'toggle' | 'set_brightness' | 'set_color' | 'set_temperature' | 'lock' | 'unlock';
  params?: Record<string, unknown>;
}

