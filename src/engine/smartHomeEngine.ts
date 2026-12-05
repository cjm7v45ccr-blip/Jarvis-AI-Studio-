import type {
  HardwarePlugin,
  SmartDevice,
  DeviceState,
  SmartHomeActionPayload,
  UserProfile,
  ProtocolType,
} from '../types/plugins';

const PROFILES_STORAGE_KEY = 'jarvis_user_profiles_v2';
const ACTIVE_PROFILE_KEY = 'jarvis_active_profile_v2';

// Clean out legacy presets from localStorage on initial load
try {
  localStorage.removeItem('jarvis_smart_plugins_v1');
  localStorage.removeItem('jarvis_smart_devices_v1');
} catch {}

function getProfilesKey(): string {
  return PROFILES_STORAGE_KEY;
}

function getActiveProfileKey(): string {
  return ACTIVE_PROFILE_KEY;
}

function getPluginsKey(profileId: string): string {
  return `jarvis_plugins_${profileId}_v2`;
}

function getDevicesKey(profileId: string): string {
  return `jarvis_devices_${profileId}_v2`;
}

// Global change notification subscribers
type Listener = () => void;
const listeners = new Set<Listener>();

function notifyListeners() {
  listeners.forEach((l) => {
    try {
      l();
    } catch (e) {
      console.error('Smart home listener error:', e);
    }
  });
}

export function subscribeSmartHome(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// ============================================================================
// USER PROFILES (Completely independent plugins and devices per user profile)
// ============================================================================

export function getProfiles(): UserProfile[] {
  try {
    const raw = localStorage.getItem(getProfilesKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.error('Failed to load profiles:', e);
  }

  const defaultProfile: UserProfile = {
    id: 'user_personal',
    name: 'Personal Profile',
    createdAt: new Date().toISOString(),
  };
  saveProfiles([defaultProfile]);
  return [defaultProfile];
}

export function saveProfiles(profiles: UserProfile[]): void {
  try {
    localStorage.setItem(getProfilesKey(), JSON.stringify(profiles));
    notifyListeners();
  } catch (e) {
    console.error('Failed to save profiles:', e);
  }
}

export function getActiveProfile(): UserProfile {
  const profiles = getProfiles();
  try {
    const activeId = localStorage.getItem(getActiveProfileKey());
    if (activeId) {
      const found = profiles.find((p) => p.id === activeId);
      if (found) return found;
    }
  } catch {}

  const primary = profiles[0];
  if (primary) {
    try {
      localStorage.setItem(getActiveProfileKey(), primary.id);
    } catch {}
    return primary;
  }

  const fallback: UserProfile = {
    id: 'user_personal',
    name: 'Personal Profile',
    createdAt: new Date().toISOString(),
  };
  return fallback;
}

export function setActiveProfile(profileId: string): void {
  try {
    localStorage.setItem(getActiveProfileKey(), profileId);
    notifyListeners();
  } catch (e) {
    console.error('Failed to set active profile:', e);
  }
}

export function createProfile(name: string): UserProfile {
  const cleanName = name.trim() || 'New User Profile';
  const id = `user_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const newProfile: UserProfile = {
    id,
    name: cleanName,
    createdAt: new Date().toISOString(),
  };

  const profiles = getProfiles();
  profiles.push(newProfile);
  saveProfiles(profiles);
  setActiveProfile(id);
  return newProfile;
}

export function deleteProfile(profileId: string): void {
  const profiles = getProfiles();
  if (profiles.length <= 1) return; // Cannot delete last profile

  const filtered = profiles.filter((p) => p.id !== profileId);
  try {
    localStorage.removeItem(getPluginsKey(profileId));
    localStorage.removeItem(getDevicesKey(profileId));
  } catch {}

  saveProfiles(filtered);
  const active = getActiveProfile();
  if (active.id === profileId) {
    setActiveProfile(filtered[0].id);
  }
}

// ============================================================================
// PERSONAL PLUGINS (Zero presets: strictly user-configured and personal)
// ============================================================================

export function getPlugins(): HardwarePlugin[] {
  const activeUser = getActiveProfile();
  try {
    const raw = localStorage.getItem(getPluginsKey(activeUser.id));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.error('Failed to read plugins:', e);
  }
  return []; // ZERO PRESETS
}

export function savePlugins(plugins: HardwarePlugin[]): void {
  const activeUser = getActiveProfile();
  try {
    localStorage.setItem(getPluginsKey(activeUser.id), JSON.stringify(plugins));
    notifyListeners();
  } catch (e) {
    console.error('Failed to save plugins:', e);
  }
}

export function addPersonalPlugin(data: {
  name: string;
  description: string;
  category?: HardwarePlugin['category'];
  protocol?: ProtocolType;
  icon?: string;
  author?: string;
  configValues?: Record<string, string | number | boolean>;
  configFields?: HardwarePlugin['configFields'];
}): HardwarePlugin {
  const activeUser = getActiveProfile();
  const id = `plugin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const newPlugin: HardwarePlugin = {
    id,
    name: data.name.trim(),
    description: data.description.trim() || 'Personal hardware integration for J.A.R.V.I.S.',
    category: data.category || 'smarthome',
    protocol: data.protocol || 'rest_webhook',
    icon: data.icon || 'Cpu',
    version: '1.0.0',
    author: data.author || activeUser.name,
    status: 'connected',
    statusMessage: 'Connected & active for this user',
    configFields: data.configFields || [
      { key: 'endpoint', label: 'Bridge / Broker Endpoint URL', type: 'text', placeholder: 'http://192.168.1.100:8123', required: false },
      { key: 'token', label: 'Auth Token / API Key', type: 'password', placeholder: 'Secret access token' },
    ],
    configValues: data.configValues || {},
    devices: [],
    isCustom: true,
    enabled: true,
    createdAt: new Date().toISOString(),
  };

  const plugins = getPlugins();
  plugins.push(newPlugin);
  savePlugins(plugins);
  return newPlugin;
}

export function deletePersonalPlugin(pluginId: string): void {
  const plugins = getPlugins().filter((p) => p.id !== pluginId);
  savePlugins(plugins);

  // Also remove devices associated with this plugin
  const devices = getDevices().filter((d) => d.pluginId !== pluginId);
  saveDevices(devices);
}

export function updatePersonalPlugin(
  pluginId: string,
  partial: Partial<Omit<HardwarePlugin, 'id' | 'devices'>>
): HardwarePlugin | null {
  const plugins = getPlugins();
  const idx = plugins.findIndex((p) => p.id === pluginId);
  if (idx === -1) return null;

  const current = plugins[idx];
  const updated: HardwarePlugin = {
    ...current,
    ...partial,
    configValues: {
      ...current.configValues,
      ...(partial.configValues || {}),
    },
  };

  plugins[idx] = updated;
  savePlugins(plugins);
  return updated;
}

export function updatePluginConfig(
  pluginId: string,
  configValues: Record<string, string | number | boolean>,
  status: 'connected' | 'disconnected' = 'connected'
): HardwarePlugin | null {
  const plugins = getPlugins();
  const idx = plugins.findIndex((p) => p.id === pluginId);
  if (idx === -1) return null;

  const current = plugins[idx];
  const updated: HardwarePlugin = {
    ...current,
    configValues: {
      ...current.configValues,
      ...configValues,
    },
    status,
    statusMessage: status === 'connected' ? 'Connected & synchronized' : 'Disconnected',
  };

  plugins[idx] = updated;
  savePlugins(plugins);
  return updated;
}

export function togglePluginEnabled(pluginId: string, enabled: boolean): HardwarePlugin | null {
  const plugins = getPlugins();
  const idx = plugins.findIndex((p) => p.id === pluginId);
  if (idx === -1) return null;

  plugins[idx] = {
    ...plugins[idx],
    enabled,
    status: enabled ? 'connected' : 'disconnected',
    statusMessage: enabled ? 'Active' : 'Disabled',
  };
  savePlugins(plugins);
  return plugins[idx];
}

// ============================================================================
// PERSONAL DEVICES (Zero presets: strictly user-configured and personal)
// ============================================================================

export function getDevices(): SmartDevice[] {
  const activeUser = getActiveProfile();
  try {
    const raw = localStorage.getItem(getDevicesKey(activeUser.id));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.error('Failed to read devices:', e);
  }
  return []; // ZERO PRESETS
}

export function saveDevices(devices: SmartDevice[]): void {
  const activeUser = getActiveProfile();
  try {
    localStorage.setItem(getDevicesKey(activeUser.id), JSON.stringify(devices));
    notifyListeners();
  } catch (e) {
    console.error('Failed to save devices:', e);
  }
}

export function addPersonalDevice(data: {
  name: string;
  room: string;
  type: SmartDevice['type'];
  pluginId: string;
  state?: DeviceState;
  webhookUrl?: string;
}): SmartDevice {
  const id = `dev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const defaultState: DeviceState = {
    on: false,
    brightness: data.type === 'light' ? 80 : undefined,
    color: data.type === 'light' ? '#38d4e0' : undefined,
    temperature: data.type === 'climate' ? 71 : undefined,
    targetTemperature: data.type === 'climate' ? 72 : undefined,
    locked: data.type === 'lock' ? true : undefined,
    powerW: data.type === 'switch' || data.type === 'relay' ? 0 : undefined,
    sensorValue: data.type === 'sensor' ? 0 : undefined,
    unit: data.type === 'sensor' ? 'units' : undefined,
    ...data.state,
  };

  const newDevice: SmartDevice = {
    id,
    name: data.name.trim(),
    room: data.room.trim() || 'General',
    type: data.type,
    pluginId: data.pluginId,
    state: defaultState,
    online: true,
    lastUpdated: new Date().toISOString(),
    webhookUrl: data.webhookUrl?.trim(),
  };

  const devices = getDevices();
  devices.push(newDevice);
  saveDevices(devices);
  return newDevice;
}

export function updatePersonalDevice(
  deviceId: string,
  partial: Partial<Omit<SmartDevice, 'id'>>
): SmartDevice | null {
  const devices = getDevices();
  const idx = devices.findIndex((d) => d.id === deviceId);
  if (idx === -1) return null;

  const current = devices[idx];
  const updated: SmartDevice = {
    ...current,
    ...partial,
    state: {
      ...current.state,
      ...(partial.state || {}),
    },
    lastUpdated: new Date().toISOString(),
  };

  devices[idx] = updated;
  saveDevices(devices);
  return updated;
}

export function deletePersonalDevice(deviceId: string): void {
  const devices = getDevices().filter((d) => d.id !== deviceId);
  saveDevices(devices);
}

export function findDevice(idOrName: string): SmartDevice | undefined {
  const devices = getDevices();
  const q = idOrName.toLowerCase().trim();
  return devices.find(
    (d) => d.id.toLowerCase() === q || d.name.toLowerCase().includes(q) || d.room.toLowerCase().includes(q)
  );
}

export function updateDeviceState(deviceId: string, partial: Partial<DeviceState>): SmartDevice | null {
  const devices = getDevices();
  const idx = devices.findIndex((d) => d.id === deviceId);
  if (idx === -1) return null;

  const current = devices[idx];
  const updated: SmartDevice = {
    ...current,
    state: {
      ...current.state,
      ...partial,
    },
    lastUpdated: new Date().toISOString(),
  };

  devices[idx] = updated;
  saveDevices(devices);

  // If connected to a LIFX Cloud plugin, call cloud API with token
  const plugins = getPlugins();
  const parentPlugin = plugins.find((p) => p.id === updated.pluginId);
  const isLifx = parentPlugin?.protocol === 'lifx_cloud' || parentPlugin?.name.toLowerCase().includes('lifx');
  if (isLifx && typeof window !== 'undefined') {
    const token = String(parentPlugin?.configValues?.token || '').trim();
    if (token) {
      const payload: Record<string, any> = { token, selector: 'all' };
      if (partial.on !== undefined) payload.power = partial.on;
      if (partial.brightness !== undefined) payload.brightness = partial.brightness;
      if (partial.color !== undefined) payload.color = partial.color;

      fetch('/api/lifx/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch((e) => console.warn('LIFX Cloud State error:', e));
    }
  }

  // If a personal webhook is configured on this device, trigger background action
  if (updated.webhookUrl && typeof window !== 'undefined') {
    try {
      fetch(updated.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId, state: updated.state }),
      }).catch(() => {});
    } catch {}
  }

  return updated;
}

export function executeSmartHomeAction(payload: SmartHomeActionPayload): {
  ok: boolean;
  summary: string;
  device?: SmartDevice;
} {
  const device = findDevice(payload.deviceId);
  if (!device) {
    return {
      ok: false,
      summary: `Device "${payload.deviceId}" not found in your registered hardware.`,
    };
  }

  const p = payload.params || {};

  switch (payload.action) {
    case 'turn_on': {
      const updated = updateDeviceState(device.id, { on: true });
      return {
        ok: true,
        summary: `${device.name} in ${device.room} turned ON.`,
        device: updated ?? undefined,
      };
    }

    case 'turn_off': {
      const updated = updateDeviceState(device.id, { on: false });
      return {
        ok: true,
        summary: `${device.name} in ${device.room} turned OFF.`,
        device: updated ?? undefined,
      };
    }

    case 'toggle': {
      const nextOn = !device.state.on;
      const updated = updateDeviceState(device.id, { on: nextOn });
      return {
        ok: true,
        summary: `${device.name} toggled ${nextOn ? 'ON' : 'OFF'}.`,
        device: updated ?? undefined,
      };
    }

    case 'set_brightness': {
      const level = Math.max(0, Math.min(100, Number(p.brightness ?? p.level ?? 100)));
      const updated = updateDeviceState(device.id, { on: level > 0, brightness: level });
      return {
        ok: true,
        summary: `${device.name} brightness set to ${level}%.`,
        device: updated ?? undefined,
      };
    }

    case 'set_color': {
      const color = String(p.color ?? '#38d4e0');
      const updated = updateDeviceState(device.id, { on: true, color });

      // Check if user requested a dynamic effect on a LIFX light via Cloud API
      const plugins = getPlugins();
      const parentPlugin = plugins.find((pl) => pl.id === device.pluginId);
      const isLifx = parentPlugin?.protocol === 'lifx_cloud' || parentPlugin?.name.toLowerCase().includes('lifx');
      if (isLifx && typeof window !== 'undefined') {
        const token = String(parentPlugin?.configValues?.token || '').trim();
        if (token) {
          if (color.toLowerCase().includes('rainbow') || color.toLowerCase().includes('pulse')) {
            fetch('/api/lifx/effects', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token, effect: 'pulse', color: 'purple', cycles: 5 }),
            }).catch(() => {});
            return {
              ok: true,
              summary: `Triggered LIFX Pulse effect across ${device.name}.`,
              device: updated ?? undefined,
            };
          } else if (color.toLowerCase().includes('cyan') || color.toLowerCase().includes('arc') || color.toLowerCase().includes('jarvis')) {
            fetch('/api/lifx/effects', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token, effect: 'breathe', color: 'cyan', cycles: 4 }),
            }).catch(() => {});
            return {
              ok: true,
              summary: `Triggered J.A.R.V.I.S. Arc Reactor Cyan pulse on ${device.name}.`,
              device: updated ?? undefined,
            };
          }
        }
      }

      return {
        ok: true,
        summary: `${device.name} color set to ${color}.`,
        device: updated ?? undefined,
      };
    }

    case 'set_temperature': {
      const temp = Number(p.temperature ?? p.targetTemperature ?? 72);
      const updated = updateDeviceState(device.id, { targetTemperature: temp });
      return {
        ok: true,
        summary: `${device.name} thermostat target set to ${temp}°F.`,
        device: updated ?? undefined,
      };
    }

    case 'lock': {
      const updated = updateDeviceState(device.id, { locked: true });
      return {
        ok: true,
        summary: `${device.name} locked securely.`,
        device: updated ?? undefined,
      };
    }

    case 'unlock': {
      const updated = updateDeviceState(device.id, { locked: false });
      return {
        ok: true,
        summary: `${device.name} unlocked.`,
        device: updated ?? undefined,
      };
    }

    default:
      return {
        ok: false,
        summary: `Unsupported action: "${payload.action}".`,
      };
  }
}

// ============================================================================
// IMPORT / EXPORT PERSONAL CONFIGURATION
// ============================================================================

export function exportUserData(): string {
  const activeUser = getActiveProfile();
  const plugins = getPlugins();
  const devices = getDevices();
  return JSON.stringify(
    {
      version: '2.0.0',
      exportedAt: new Date().toISOString(),
      profile: activeUser,
      plugins,
      devices,
    },
    null,
    2
  );
}

export function importUserData(jsonString: string): boolean {
  try {
    const parsed = JSON.parse(jsonString);
    if (!parsed || typeof parsed !== 'object') return false;

    if (Array.isArray(parsed.plugins)) {
      savePlugins(parsed.plugins);
    }
    if (Array.isArray(parsed.devices)) {
      saveDevices(parsed.devices);
    }
    notifyListeners();
    return true;
  } catch (e) {
    console.error('Failed to import user configuration:', e);
    return false;
  }
}

export function clearUserData(): void {
  savePlugins([]);
  saveDevices([]);
}

function hsbToHex(h: number, s: number, b = 1): string {
  const k = (n: number) => (n + h / 60) % 6;
  const f = (n: number) => b * (1 - s * Math.max(0, Math.min(k(n), 4 - k(n), 1)));
  const toHex = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${toHex(f(5))}${toHex(f(3))}${toHex(f(1))}`;
}

export async function syncLifxTelemetry(): Promise<{ ok: boolean; updated: number; error?: string }> {
  const plugins = getPlugins();
  const lifxPlugin = plugins.find(
    (p) => (p.protocol === 'lifx_cloud' || p.name.toLowerCase().includes('lifx')) && Boolean(p.configValues?.token)
  );
  const lifxToken = String(lifxPlugin?.configValues?.token || '').trim();
  if (!lifxPlugin || !lifxToken) {
    return { ok: false, updated: 0, error: 'No LIFX Cloud token configured.' };
  }

  try {
    const resp = await fetch(`/api/lifx/lights?token=${encodeURIComponent(lifxToken)}`);
    const data = (await resp.json()) as {
      ok?: boolean;
      error?: string;
      lights?: Array<{
        id?: string;
        label?: string;
        connected?: boolean;
        power?: 'on' | 'off';
        brightness?: number;
        color?: { hue?: number; saturation?: number; kelvin?: number };
      }>;
    };
    if (!resp.ok || !data.ok || !Array.isArray(data.lights)) {
      return { ok: false, updated: 0, error: data.error || `HTTP ${resp.status}` };
    }

    const devices = getDevices();
    const lifxDevices = devices.filter((d) => d.pluginId === lifxPlugin.id);
    let updated = 0;

    const nextDevices = devices.map((dev) => {
      if (dev.pluginId !== lifxPlugin.id) return dev;
      const match =
        data.lights!.find((l) => l.id && l.id === dev.id) ||
        data.lights!.find((l) => l.label && l.label.toLowerCase() === dev.name.toLowerCase()) ||
        (lifxDevices.length === 1 && data.lights!.length === 1 ? data.lights![0] : undefined);
      if (!match) return dev;

      updated++;
      const sat = match.color?.saturation ?? 0;
      const hue = match.color?.hue ?? 0;
      const hexColor = sat > 0.05 ? hsbToHex(hue, sat, 1) : '#ffffff';

      return {
        ...dev,
        online: Boolean(match.connected),
        state: {
          ...dev.state,
          on: match.power === 'on',
          brightness: Math.round((match.brightness ?? 1) * 100),
          color: hexColor,
          temperature: match.color?.kelvin ?? dev.state.temperature,
        },
        lastSeen: Date.now(),
      };
    });

    if (updated > 0) {
      saveDevices(nextDevices);
      notifyListeners();
    }
    return { ok: true, updated };
  } catch (err) {
    return { ok: false, updated: 0, error: err instanceof Error ? err.message : String(err) };
  }
}
