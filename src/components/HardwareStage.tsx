import { useState, useEffect, useRef } from 'react';
import {
  Cpu,
  Home,
  Lightbulb,
  Zap,
  Lock,
  Unlock,
  Radio,
  Thermometer,
  Activity,
  Power,
  Settings2,
  Plus,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Sliders,
  Sun,
  ShieldCheck,
  Check,
  X,
  User,
  Users,
  Download,
  Upload,
  Trash2,
  Bot,
  Layers,
  Sparkles,
  Link,
  ChevronDown,
  Pencil,
} from 'lucide-react';
import type { HardwarePlugin, SmartDevice, UserProfile, ProtocolType, DeviceType } from '../types/plugins';
import {
  getPlugins,
  getDevices,
  getProfiles,
  getActiveProfile,
  setActiveProfile,
  createProfile,
  deleteProfile,
  addPersonalPlugin,
  deletePersonalPlugin,
  syncLifxTelemetry,
  updatePersonalPlugin,
  addPersonalDevice,
  deletePersonalDevice,
  updatePersonalDevice,
  subscribeSmartHome,
  executeSmartHomeAction,
  updateDeviceState,
  updatePluginConfig,
  togglePluginEnabled,
  exportUserData,
  importUserData,
} from '../engine/smartHomeEngine';

function getPluginIcon(iconName: string) {
  switch (iconName?.toLowerCase()) {
    case 'lightbulb':
      return Lightbulb;
    case 'zap':
      return Zap;
    case 'radio':
      return Radio;
    case 'thermometer':
      return Thermometer;
    case 'lock':
      return Lock;
    case 'bot':
      return Bot;
    case 'sliders':
      return Sliders;
    case 'shield':
      return ShieldCheck;
    case 'home':
      return Home;
    case 'cpu':
    default:
      return Cpu;
  }
}

export function HardwareStage() {
  const [profiles, setProfiles] = useState<UserProfile[]>(getProfiles);
  const [activeUser, setActiveUser] = useState<UserProfile>(getActiveProfile);
  const [plugins, setPlugins] = useState<HardwarePlugin[]>(getPlugins);
  const [devices, setDevices] = useState<SmartDevice[]>(getDevices);

  const [activeTab, setActiveTab] = useState<'devices' | 'plugins'>('devices');
  const [selectedRoom, setSelectedRoom] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<string>('all');

  // Modals
  const [isCreatePluginOpen, setIsCreatePluginOpen] = useState(false);
  const [isCreateDeviceOpen, setIsCreateDeviceOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [configuringPlugin, setConfiguringPlugin] = useState<HardwarePlugin | null>(null);

  // Edit Modals
  const [editingPlugin, setEditingPlugin] = useState<HardwarePlugin | null>(null);
  const [editingDevice, setEditingDevice] = useState<SmartDevice | null>(null);

  // Profile creation state
  const [newProfileName, setNewProfileName] = useState('');

  // Plugin creation state
  const [newPluginName, setNewPluginName] = useState('');
  const [newPluginDesc, setNewPluginDesc] = useState('');
  const [newPluginCategory, setNewPluginCategory] = useState<HardwarePlugin['category']>('smarthome');
  const [newPluginProtocol, setNewPluginProtocol] = useState<ProtocolType>('homeassistant');
  const [newPluginIcon, setNewPluginIcon] = useState('Home');
  const [newPluginEndpoint, setNewPluginEndpoint] = useState('');
  const [newPluginToken, setNewPluginToken] = useState('');

  // Plugin edit state
  const [editPluginName, setEditPluginName] = useState('');
  const [editPluginDesc, setEditPluginDesc] = useState('');
  const [editPluginCategory, setEditPluginCategory] = useState<HardwarePlugin['category']>('smarthome');
  const [editPluginProtocol, setEditPluginProtocol] = useState<ProtocolType>('homeassistant');
  const [editPluginEndpoint, setEditPluginEndpoint] = useState('');
  const [editPluginToken, setEditPluginToken] = useState('');

  // Device creation state
  const [newDeviceName, setNewDeviceName] = useState('');
  const [newDeviceRoom, setNewDeviceRoom] = useState('Living Room');
  const [newDeviceType, setNewDeviceType] = useState<DeviceType>('light');
  const [newDevicePluginId, setNewDevicePluginId] = useState('');
  const [newDeviceWebhook, setNewDeviceWebhook] = useState('');

  // Device edit state
  const [editDeviceName, setEditDeviceName] = useState('');
  const [editDeviceRoom, setEditDeviceRoom] = useState('Living Room');
  const [editDeviceType, setEditDeviceType] = useState<DeviceType>('light');
  const [editDevicePluginId, setEditDevicePluginId] = useState('');
  const [editDeviceWebhook, setEditDeviceWebhook] = useState('');

  // Feedback notifications
  const [notification, setNotification] = useState<string | null>(null);
  const [isScanningLifx, setIsScanningLifx] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleScanLifx = async (target: 'new' | 'edit') => {
    setIsScanningLifx(true);
    showNotification('Broadcasting UDP discovery packet to local network (port 56700)...');
    try {
      const res = await fetch('/api/lifx/discover');
      const data = await res.json();
      if (data?.ok && Array.isArray(data.devices) && data.devices.length > 0) {
        const found = data.devices[0];
        const label = found.label ? ` ("${found.label}")` : '';
        if (target === 'new') {
          setNewPluginEndpoint(found.ip);
        } else {
          setEditPluginEndpoint(found.ip);
        }
        showNotification(`Found LIFX device${label} at IP: ${found.ip}`);
      } else {
        showNotification('No reply yet. Tap again in 2 seconds or check your LIFX app.');
      }
    } catch {
      showNotification('LIFX local backend is offline. Run "npm run dev".');
    } finally {
      setIsScanningLifx(false);
    }
  };

  useEffect(() => {
    return subscribeSmartHome(() => {
      setProfiles(getProfiles());
      setActiveUser(getActiveProfile());
      setPlugins(getPlugins());
      setDevices(getDevices());
    });
  }, []);

  const showNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3000);
  };

  const handleSwitchProfile = (profileId: string) => {
    setActiveProfile(profileId);
    setActiveUser(getActiveProfile());
    setPlugins(getPlugins());
    setDevices(getDevices());
    showNotification(`Switched to profile: ${profiles.find((p) => p.id === profileId)?.name}`);
  };

  const handleCreateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;
    const created = createProfile(newProfileName.trim());
    setNewProfileName('');
    setIsProfileModalOpen(false);
    showNotification(`Created personal profile: "${created.name}"`);
  };

  const handleDeleteProfile = (profileId: string) => {
    if (profiles.length <= 1) {
      showNotification('Cannot delete your only user profile.');
      return;
    }
    deleteProfile(profileId);
    showNotification('Profile removed.');
  };

  const handleCreatePlugin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPluginName.trim()) return;

    const created = addPersonalPlugin({
      name: newPluginName,
      description: newPluginDesc || `Personal ${newPluginProtocol} integration for ${activeUser.name}`,
      category: newPluginCategory,
      protocol: newPluginProtocol,
      icon: newPluginIcon,
      author: activeUser.name,
      configValues: {
        endpoint: newPluginEndpoint,
        token: newPluginToken,
      },
      configFields: [
        { key: 'endpoint', label: 'Host Endpoint / Broker URL', type: 'text', defaultValue: newPluginEndpoint },
        { key: 'token', label: 'Access Token / API Key', type: 'password' },
      ],
    });

    setNewPluginName('');
    setNewPluginDesc('');
    setNewPluginEndpoint('');
    setNewPluginToken('');
    setIsCreatePluginOpen(false);
    showNotification(`Personal plugin "${created.name}" registered.`);
  };

  const handleCreateDevice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeviceName.trim()) return;

    let targetPluginId = newDevicePluginId;
    if (!targetPluginId) {
      // If no plugin exists, auto-create a personal smart home container plugin
      if (plugins.length === 0) {
        const autoPlugin = addPersonalPlugin({
          name: `${activeUser.name}'s Hardware Bridge`,
          description: 'Personal IoT and smart home devices',
          category: 'smarthome',
          icon: 'Home',
          author: activeUser.name,
        });
        targetPluginId = autoPlugin.id;
      } else {
        targetPluginId = plugins[0].id;
      }
    }

    const created = addPersonalDevice({
      name: newDeviceName,
      room: newDeviceRoom || 'General',
      type: newDeviceType,
      pluginId: targetPluginId,
      webhookUrl: newDeviceWebhook || undefined,
    });

    setNewDeviceName('');
    setNewDeviceWebhook('');
    setIsCreateDeviceOpen(false);
    showNotification(`Personal device "${created.name}" added to ${created.room}.`);
  };

  const handleOpenEditDevice = (device: SmartDevice) => {
    setEditingDevice(device);
    setEditDeviceName(device.name);
    setEditDeviceRoom(device.room);
    setEditDeviceType(device.type);
    setEditDevicePluginId(device.pluginId);
    setEditDeviceWebhook(device.webhookUrl || '');
  };

  const handleSaveEditDevice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDevice || !editDeviceName.trim()) return;

    const updated = updatePersonalDevice(editingDevice.id, {
      name: editDeviceName.trim(),
      room: editDeviceRoom.trim() || 'General',
      type: editDeviceType,
      pluginId: editDevicePluginId,
      webhookUrl: editDeviceWebhook.trim() || undefined,
    });

    if (updated) {
      showNotification(`Device "${updated.name}" updated successfully.`);
    }
    setEditingDevice(null);
  };

  const handleOpenEditPlugin = (plugin: HardwarePlugin) => {
    setEditingPlugin(plugin);
    setEditPluginName(plugin.name);
    setEditPluginDesc(plugin.description);
    setEditPluginCategory(plugin.category);
    setEditPluginProtocol(plugin.protocol || 'custom');
    setEditPluginEndpoint(String(plugin.configValues?.endpoint || ''));
    setEditPluginToken(String(plugin.configValues?.token || ''));
  };

  const handleSaveEditPlugin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlugin || !editPluginName.trim()) return;

    const updated = updatePersonalPlugin(editingPlugin.id, {
      name: editPluginName.trim(),
      description: editPluginDesc.trim(),
      category: editPluginCategory,
      protocol: editPluginProtocol,
      configValues: {
        ...(editingPlugin.configValues || {}),
        endpoint: editPluginEndpoint.trim(),
        token: editPluginToken.trim(),
      },
    });

    if (updated) {
      showNotification(`Plugin "${updated.name}" updated successfully.`);
    }
    setEditingPlugin(null);
  };

  const handleToggleDevice = (device: SmartDevice) => {
    const nextOn = !device.state.on;
    const res = executeSmartHomeAction({
      deviceId: device.id,
      action: nextOn ? 'turn_on' : 'turn_off',
    });
    if (res.ok) {
      showNotification(res.summary);
    }
  };

  const handleToggleLock = (device: SmartDevice) => {
    const nextLocked = !device.state.locked;
    const res = executeSmartHomeAction({
      deviceId: device.id,
      action: nextLocked ? 'lock' : 'unlock',
    });
    if (res.ok) {
      showNotification(res.summary);
    }
  };

  const handleBrightnessChange = (device: SmartDevice, brightness: number) => {
    updateDeviceState(device.id, { brightness, on: brightness > 0 });
  };

  const handleColorChange = (device: SmartDevice, color: string) => {
    executeSmartHomeAction({
      deviceId: device.id,
      action: 'set_color',
      params: { color },
    });
  };

  const handleTemperatureChange = (device: SmartDevice, delta: number) => {
    const current = device.state.targetTemperature ?? 72;
    const target = current + delta;
    executeSmartHomeAction({
      deviceId: device.id,
      action: 'set_temperature',
      params: { temperature: target },
    });
  };

  const handleExportJson = () => {
    const jsonStr = exportUserData();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `jarvis-hardware-${activeUser.name.toLowerCase().replace(/\s+/g, '_')}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showNotification('Exported personal hardware setup.');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      const ok = importUserData(content);
      if (ok) {
        showNotification('Personal configuration imported successfully!');
      } else {
        showNotification('Failed to parse hardware JSON.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Unique rooms
  const rooms = Array.from(new Set(devices.map((d) => d.room)));

  // Filtered devices
  const filteredDevices = devices.filter((d) => {
    if (selectedRoom !== 'all' && d.room !== selectedRoom) return false;
    if (selectedType !== 'all' && d.type !== selectedType) return false;
    return true;
  });

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#03060B] text-slate-100">
      {/* Toast Notification */}
      {notification && (
        <div className="absolute top-4 right-4 z-50 flex items-center gap-2 rounded-xl border border-[#38d4e0]/40 bg-[#071320]/95 px-4 py-2.5 text-xs text-[#dffaff] shadow-[0_8px_32px_rgba(0,0,0,0.6),0_0_16px_rgba(56,212,224,0.3)] backdrop-blur-md animate-in fade-in duration-200">
          <CheckCircle2 className="h-4 w-4 text-[#46e8f6]" />
          <span>{notification}</span>
        </div>
      )}

      {/* Top Header Bar with User Profile Switcher */}
      <div className="relative z-10 shrink-0 border-b border-white/[0.07] bg-[#050B14]/80 px-6 py-4 backdrop-blur-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#38d4e0]/30 bg-[#38d4e0]/10 text-[#46e8f6] shadow-[0_0_16px_rgba(56,212,224,0.15)]">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
                <h1 className="font-display text-base font-semibold text-[#EEF4FC] shrink-0">
                  Personal Hardware & Smart Home Hub
                </h1>
                <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 font-mono text-[10px] font-medium tracking-wide text-emerald-400 flex items-center gap-1.5 whitespace-nowrap shrink-0">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                  <span className="whitespace-nowrap">Local & Cloud</span>
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#7A879C]">
                Connected directly to J.A.R.V.I.S. neural voice & function execution tools
              </p>
            </div>
          </div>

          {/* Action Toolbar: Primary CTAs + Profile & Utilities */}
          <div className="flex items-center gap-2 justify-start lg:justify-end flex-wrap">
            {/* Primary Action: Add Device */}
            <button
              type="button"
              onClick={() => setIsCreateDeviceOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-[#38d4e0]/50 bg-gradient-to-r from-[#0d2e4d] to-[#124268] px-3.5 py-1.5 text-xs font-semibold text-[#eef9fb] hover:border-[#46e8f6] hover:shadow-[0_0_16px_rgba(56,212,224,0.35)] transition-all cursor-pointer shrink-0"
            >
              <Plus className="h-3.5 w-3.5 text-[#46e8f6]" />
              <span>Add Device</span>
            </button>

            {/* Secondary Action: New Plugin */}
            <button
              type="button"
              onClick={() => setIsCreatePluginOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-[#38d4e0]/30 bg-[#38d4e0]/10 px-3 py-1.5 text-xs font-medium text-[#46e8f6] hover:border-[#46e8f6] hover:bg-[#38d4e0]/20 hover:text-white transition-all cursor-pointer shadow-sm shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Plugin</span>
            </button>

            {/* Active User Switcher Pill */}
            <button
              type="button"
              onClick={() => setIsProfileModalOpen(true)}
              className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#081524]/80 px-3 py-1.5 text-xs text-[#eef9fb] hover:border-[#38d4e0]/40 hover:bg-[#0c1f35]/90 transition-all cursor-pointer shadow-sm shrink-0"
              title="Switch or create user hardware profiles"
            >
              <User className="h-3.5 w-3.5 text-[#46e8f6]" />
              <span className="font-medium">{activeUser.name}</span>
              <ChevronDown className="h-3 w-3 text-[#7A879C]" />
            </button>

            {/* Hidden JSON file input */}
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleImportJson}
              accept=".json"
              className="hidden"
            />

            {/* Import / Export utility group */}
            <div className="flex items-center gap-1 bg-white/[0.02] p-0.5 rounded-xl border border-white/[0.06] shrink-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Import hardware configuration JSON"
                className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-[#a8c7d0] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-[#38d4e0]" />
                <span className="hidden sm:inline">Import</span>
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                title="Export hardware configuration JSON"
                className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-[#a8c7d0] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-[#38d4e0]" />
                <span className="hidden sm:inline">Export</span>
              </button>
            </div>
          </div>
        </div>

        {/* Tab Switcher & Filter Controls */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.05] pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('devices')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                activeTab === 'devices'
                  ? 'border border-[#38d4e0]/40 bg-[#38d4e0]/15 text-[#46e8f6] shadow-sm'
                  : 'text-[#7A879C] hover:bg-white/[0.04] hover:text-white'
              }`}
            >
              Personal Devices ({devices.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('plugins')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                activeTab === 'plugins'
                  ? 'border border-[#38d4e0]/40 bg-[#38d4e0]/15 text-[#46e8f6] shadow-sm'
                  : 'text-[#7A879C] hover:bg-white/[0.04] hover:text-white'
              }`}
            >
              Active Plugins ({plugins.length})
            </button>
          </div>

          {activeTab === 'devices' && devices.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {/* Room Filter */}
              <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[#07101C]/80 px-2 py-1 text-xs">
                <span className="text-[#6F7C91] text-[11px]">Room:</span>
                <select
                  value={selectedRoom}
                  onChange={(e) => setSelectedRoom(e.target.value)}
                  className="bg-transparent font-medium text-[#cde6ec] outline-none cursor-pointer"
                >
                  <option value="all" className="bg-[#07101C]">All Rooms</option>
                  {rooms.map((r) => (
                    <option key={r} value={r} className="bg-[#07101C]">
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              {/* Type Filter */}
              <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[#07101C]/80 px-2 py-1 text-xs">
                <span className="text-[#6F7C91] text-[11px]">Type:</span>
                <select
                  value={selectedType}
                  onChange={(e) => setSelectedType(e.target.value)}
                  className="bg-transparent font-medium text-[#cde6ec] outline-none cursor-pointer"
                >
                  <option value="all" className="bg-[#07101C]">All Types</option>
                  <option value="light" className="bg-[#07101C]">Lights</option>
                  <option value="climate" className="bg-[#07101C]">Climate / HVAC</option>
                  <option value="switch" className="bg-[#07101C]">Switches & Plugs</option>
                  <option value="lock" className="bg-[#07101C]">Locks</option>
                  <option value="sensor" className="bg-[#07101C]">Sensors</option>
                  <option value="relay" className="bg-[#07101C]">Relays</option>
                </select>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 chat-scroll-area">
        {/* ========================================================================= */}
        {/* TAB 1: PERSONAL DEVICES */}
        {/* ========================================================================= */}
        {activeTab === 'devices' && (
          <div>
            {devices.length === 0 ? (
              /* Completely Clean Zero-Presets Empty State */
              <div className="my-auto flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#38d4e0]/20 bg-[#06101c]/40 p-12 text-center max-w-xl mx-auto mt-8">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#38d4e0]/30 bg-[#38d4e0]/10 text-[#46e8f6] shadow-[0_0_24px_rgba(56,212,224,0.2)] mb-4">
                  <Sliders className="h-7 w-7" />
                </div>
                <h3 className="font-display text-lg font-semibold text-slate-100">
                  No devices configured for {activeUser.name}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#7A879C] max-w-md">
                  No preset devices are installed. You have full freedom to add your personal smart home accessories, lights, thermostat, or custom hardware webhooks.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setIsCreateDeviceOpen(true)}
                    className="flex items-center gap-2 rounded-xl border border-[#38d4e0]/50 bg-[#38d4e0]/20 px-4 py-2 text-xs font-semibold text-[#eef9fb] hover:bg-[#38d4e0]/30 hover:border-[#46e8f6] transition-all cursor-pointer shadow-sm"
                  >
                    <Plus className="h-4 w-4 text-[#46e8f6]" />
                    <span>Add First Personal Device</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCreatePluginOpen(true)}
                    className="flex items-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.04] px-4 py-2 text-xs text-[#a8c7d0] hover:text-white transition-colors cursor-pointer"
                  >
                    <Cpu className="h-4 w-4" />
                    <span>Connect Bridge or Webhook</span>
                  </button>
                </div>
              </div>
            ) : (
              /* Grid of Personal Devices */
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredDevices.map((device) => {
                  const isLight = device.type === 'light';
                  const isClimate = device.type === 'climate';
                  const isLock = device.type === 'lock';
                  const isSwitch = device.type === 'switch' || device.type === 'relay';
                  const isSensor = device.type === 'sensor';

                  const parentPlugin = plugins.find((p) => p.id === device.pluginId);

                  return (
                    <div
                      key={device.id}
                      className="group relative flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#070E1A]/80 p-5 shadow-xl backdrop-blur-md transition-all duration-200 hover:border-[#38d4e0]/35 hover:bg-[#0A1424]/90"
                    >
                      {/* Top Header: Device Name & Quick Power Toggle */}
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div
                              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-all ${
                                device.state.on || (isLock && !device.state.locked)
                                  ? 'border-[#38d4e0]/60 bg-[#38d4e0]/20 text-[#46e8f6] shadow-[0_0_12px_rgba(56,212,224,0.35)]'
                                  : 'border-white/[0.08] bg-white/[0.03] text-[#6F7C91]'
                              }`}
                            >
                              {isLight ? (
                                <Lightbulb className="h-4.5 w-4.5" />
                              ) : isClimate ? (
                                <Thermometer className="h-4.5 w-4.5" />
                              ) : isLock ? (
                                device.state.locked ? <Lock className="h-4.5 w-4.5" /> : <Unlock className="h-4.5 w-4.5" />
                              ) : (
                                <Power className="h-4.5 w-4.5" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <h3 className="truncate font-display text-sm font-semibold text-slate-100 group-hover:text-[#46e8f6] transition-colors">
                                {device.name}
                              </h3>
                              <div className="flex items-center gap-1.5 mt-0.5 font-mono text-[10px] text-[#7A879C]">
                                <span>{device.room}</span>
                                <span>·</span>
                                <span className="uppercase text-[#46e8f6]">{device.type}</span>
                                {parentPlugin && (
                                  <>
                                    <span>·</span>
                                    <span className="truncate max-w-[90px]">{parentPlugin.name}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Header Power Toggle */}
                          <div className="shrink-0">
                            {isLock ? (
                              <button
                                type="button"
                                onClick={() => handleToggleLock(device)}
                                title={device.state.locked ? 'Click to Unlock' : 'Click to Lock'}
                                className={`flex h-8 w-8 items-center justify-center rounded-xl border transition-all cursor-pointer ${
                                  device.state.locked
                                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                                    : 'border-amber-500/40 bg-amber-500/15 text-amber-400'
                                }`}
                              >
                                {device.state.locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleToggleDevice(device)}
                                title={device.state.on ? 'Turn Off' : 'Turn On'}
                                className={`flex h-8 w-8 items-center justify-center rounded-xl border transition-all cursor-pointer ${
                                  device.state.on
                                    ? 'border-[#38d4e0]/60 bg-[#38d4e0]/20 text-[#46e8f6] shadow-[0_0_12px_rgba(56,212,224,0.35)]'
                                    : 'border-white/[0.08] bg-white/[0.03] text-[#556377] hover:border-white/[0.2] hover:text-white'
                                }`}
                              >
                                <Power className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Interactive Controls Body */}
                        <div className="mt-4 pt-3 border-t border-white/[0.06]">
                          {/* LIGHT CONTROLS: Brightness & Color Swatches */}
                          {isLight && (
                            <div className="space-y-3">
                              <div className="flex items-center justify-between text-xs">
                                <span className="flex items-center gap-1.5 text-[#7A879C]">
                                  <Sun className="h-3.5 w-3.5 text-[#46e8f6]" />
                                  <span>Brightness</span>
                                </span>
                                <span className="font-mono text-[11px] font-semibold text-[#EEF4FC]">
                                  {device.state.brightness ?? 80}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={100}
                                value={device.state.brightness ?? 80}
                                onChange={(e) => handleBrightnessChange(device, Number(e.target.value))}
                                className="h-1.5 w-full appearance-none rounded-full bg-[#03060C] accent-[#38d4e0] cursor-pointer"
                              />
                              <div className="flex items-center justify-between pt-1">
                                <span className="text-[10px] text-[#6F7C91]">Preset Color:</span>
                                <div className="flex items-center gap-1.5">
                                  {['#38d4e0', '#f59e0b', '#ec4899', '#a855f7', '#10b981', '#ffffff'].map((c) => (
                                    <button
                                      key={c}
                                      type="button"
                                      onClick={() => handleColorChange(device, c)}
                                      className="h-4 w-4 rounded-full border border-white/20 transition-transform hover:scale-125 cursor-pointer"
                                      style={{ backgroundColor: c }}
                                    />
                                  ))}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 pt-1">
                                <button
                                  type="button"
                                  onClick={() => handleColorChange(device, 'rainbow')}
                                  title="Trigger 60-zone Rainbow spectrum wave"
                                  className="flex-1 flex items-center justify-center gap-1 rounded-lg border border-[#38d4e0]/30 bg-gradient-to-r from-red-500/20 via-yellow-500/20 via-green-500/20 to-blue-500/20 px-2 py-1 text-[10px] font-semibold text-[#eef9fb] hover:border-[#46e8f6] cursor-pointer"
                                >
                                  <Sparkles className="h-2.5 w-2.5 text-amber-300" />
                                  <span>Rainbow Wave</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleColorChange(device, 'cyan')}
                                  title="Trigger J.A.R.V.I.S. Arc Reactor Cyan pulse"
                                  className="flex-1 flex items-center justify-center gap-1 rounded-lg border border-[#38d4e0]/40 bg-[#38d4e0]/15 px-2 py-1 text-[10px] font-semibold text-[#46e8f6] hover:bg-[#38d4e0]/30 cursor-pointer"
                                >
                                  <Zap className="h-2.5 w-2.5" />
                                  <span>J.A.R.V.I.S. Pulse</span>
                                </button>
                              </div>
                            </div>
                          )}

                          {/* CLIMATE CONTROLS: Thermostat Dial */}
                          {isClimate && (
                            <div className="flex items-center justify-between">
                              <div>
                                <div className="text-[10px] font-mono uppercase tracking-wider text-[#6F7C91]">
                                  Current Temp
                                </div>
                                <div className="font-mono text-xl font-bold text-[#EEF4FC]">
                                  {device.state.temperature ?? 71}°F
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleTemperatureChange(device, -1)}
                                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-[#03060C] text-sm text-[#cde6ec] hover:border-[#38d4e0]/40 cursor-pointer"
                                >
                                  -
                                </button>
                                <div className="text-center">
                                  <div className="font-mono text-xs font-semibold text-[#46e8f6]">
                                    {device.state.targetTemperature ?? 72}°F
                                  </div>
                                  <div className="text-[9px] text-[#6F7C91]">Target</div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleTemperatureChange(device, 1)}
                                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-[#03060C] text-sm text-[#cde6ec] hover:border-[#38d4e0]/40 cursor-pointer"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          )}

                          {/* SWITCH / RELAY: Wattage & State */}
                          {isSwitch && (
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-[#7A879C]">Status:</span>
                              <span
                                className={`font-mono text-xs font-semibold ${
                                  device.state.on ? 'text-emerald-400' : 'text-[#6F7C91]'
                                }`}
                              >
                                {device.state.on ? 'POWERED ON' : 'STANDBY'}
                              </span>
                            </div>
                          )}

                          {/* SENSOR: Live Reading */}
                          {isSensor && (
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-[#7A879C]">Telemetry:</span>
                              <span className="font-mono text-base font-bold text-[#46e8f6]">
                                {String(device.state.sensorValue ?? '0')} {device.state.unit || ''}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Footer: Webhook/Online status & Edit/Delete actions */}
                      <div className="mt-3 flex items-center justify-between pt-2.5 border-t border-white/[0.05] text-[10px] font-mono text-[#556377]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="flex items-center gap-1.5 text-emerald-400 font-medium shrink-0">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            <span>Online</span>
                          </span>
                          {device.webhookUrl && (
                            <span className="text-[#38d4e0]/70 truncate max-w-[110px]" title={device.webhookUrl}>
                              · bound
                            </span>
                          )}
                        </div>

                        {/* Subtle Edit / Delete action icons in card footer */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenEditDevice(device)}
                            title="Edit device configuration"
                            className="flex h-6 w-6 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.02] text-[#7A879C] hover:border-[#38d4e0]/50 hover:bg-[#38d4e0]/15 hover:text-[#46e8f6] transition-all cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deletePersonalDevice(device.id)}
                            title="Remove personal device"
                            className="flex h-6 w-6 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.02] text-[#7A879C] hover:border-rose-500/50 hover:bg-rose-500/15 hover:text-rose-400 transition-all cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Companion Voice Telemetry & Network Card */}
                {filteredDevices.length < 3 && (
                  <div className="relative flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#060D18]/60 p-5 backdrop-blur-md transition-all hover:border-[#38d4e0]/30">
                    <div>
                      <div className="flex items-center justify-between pb-3 border-b border-white/[0.06]">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#38d4e0]/30 bg-[#38d4e0]/10 text-[#46e8f6]">
                            <Sparkles className="h-4.5 w-4.5 text-[#38d4e0]" />
                          </div>
                          <div>
                            <h3 className="font-display text-sm font-semibold text-slate-100">
                              Voice & Neural Integration
                            </h3>
                            <p className="font-mono text-[10px] text-[#7A879C]">Active Voice Controller</p>
                          </div>
                        </div>
                        <span className="flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-mono text-emerald-400">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          <span>SYNCHRONIZED</span>
                        </span>
                      </div>

                      <div className="mt-3.5 space-y-2.5 text-xs text-[#9BB0C1]">
                        <p className="text-[11px] leading-relaxed">
                          Your hardware is mapped directly into Jarvis's live tool execution context. Speak to Jarvis at any time:
                        </p>
                        <div className="space-y-1.5 font-mono text-[11px]">
                          <div className="flex items-center gap-2 rounded-lg border border-white/[0.05] bg-[#03070E] px-3 py-1.5 text-[#cde6ec]">
                            <span className="text-[#38d4e0]">›</span>
                            <span>&quot;Turn on the light beam&quot;</span>
                          </div>
                          <div className="flex items-center gap-2 rounded-lg border border-white/[0.05] bg-[#03070E] px-3 py-1.5 text-[#cde6ec]">
                            <span className="text-[#38d4e0]">›</span>
                            <span>&quot;Set light brightness to 80%&quot;</span>
                          </div>
                          <div className="flex items-center gap-2 rounded-lg border border-white/[0.05] bg-[#03070E] px-3 py-1.5 text-[#cde6ec]">
                            <span className="text-[#38d4e0]">›</span>
                            <span>&quot;Change the beam color to cyan&quot;</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-white/[0.04] flex items-center justify-between text-[10px] font-mono text-[#556377]">
                      <span>{devices.length} {devices.length === 1 ? 'Device' : 'Devices'} Connected</span>
                      <button
                        type="button"
                        onClick={() => setIsCreateDeviceOpen(true)}
                        className="text-[#38d4e0] hover:underline cursor-pointer"
                      >
                        + Add Another Device
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: ACTIVE PLUGINS */}
        {/* ========================================================================= */}
        {activeTab === 'plugins' && (
          <div>
            {plugins.length === 0 ? (
              /* Zero-Presets Plugin Empty State */
              <div className="my-auto flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#38d4e0]/20 bg-[#06101c]/40 p-12 text-center max-w-xl mx-auto mt-8">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#38d4e0]/30 bg-[#38d4e0]/10 text-[#46e8f6] shadow-[0_0_24px_rgba(56,212,224,0.2)] mb-4">
                  <Cpu className="h-7 w-7" />
                </div>
                <h3 className="font-display text-lg font-semibold text-slate-100">
                  No personal plugins installed for {activeUser.name}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#7A879C] max-w-md">
                  Zero canned plugins. Add your local Home Assistant bridge, MQTT telemetry server, Shelly relays, or custom HTTP webhooks.
                </p>
                <div className="mt-6 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setIsCreatePluginOpen(true)}
                    className="flex items-center gap-2 rounded-xl border border-[#38d4e0]/50 bg-[#38d4e0]/20 px-4 py-2 text-xs font-semibold text-[#eef9fb] hover:bg-[#38d4e0]/30 hover:border-[#46e8f6] transition-all cursor-pointer shadow-sm"
                  >
                    <Plus className="h-4 w-4 text-[#46e8f6]" />
                    <span>Create Personal Plugin</span>
                  </button>
                </div>
              </div>
            ) : (
              /* Grid of Personal Plugins */
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {plugins.map((plugin) => {
                  const IconComponent = getPluginIcon(plugin.icon);
                  const pluginDevices = devices.filter((d) => d.pluginId === plugin.id);

                  return (
                    <div
                      key={plugin.id}
                      className="group relative flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#070E1A]/80 p-5 shadow-xl backdrop-blur-md transition-all duration-200 hover:border-[#38d4e0]/35 hover:bg-[#0A1424]/90"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#38d4e0]/30 bg-[#38d4e0]/10 text-[#46e8f6] shadow-[0_0_12px_rgba(56,212,224,0.25)]">
                              <IconComponent className="h-5 w-5" />
                            </div>
                            <div>
                              <h3 className="font-display text-sm font-semibold text-slate-100 group-hover:text-[#46e8f6] transition-colors">
                                {plugin.name}
                              </h3>
                              <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-[#7A879C]">
                                <span className="uppercase text-[#38d4e0]">{plugin.protocol || plugin.category}</span>
                                <span>·</span>
                                <span>By {plugin.author}</span>
                              </div>
                            </div>
                          </div>

                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[9px] font-semibold tracking-wider uppercase border ${
                              plugin.enabled
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                : 'border-slate-700 bg-slate-800 text-slate-400'
                            }`}
                          >
                            {plugin.enabled ? 'ACTIVE' : 'DISABLED'}
                          </span>
                        </div>

                        <p className="mt-3 text-xs leading-relaxed text-[#8E9EB5]">
                          {plugin.description}
                        </p>
                      </div>

                      <div className="mt-5 pt-3 border-t border-white/[0.06] flex items-center justify-between text-xs">
                        <span className="font-mono text-[11px] text-[#556377]">
                          {pluginDevices.length} bound devices
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => togglePluginEnabled(plugin.id, !plugin.enabled)}
                            className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-xs text-[#a8c7d0] hover:border-white/[0.2] hover:text-white transition-colors cursor-pointer"
                          >
                            {plugin.enabled ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditPlugin(plugin)}
                            title="Edit personal plugin configuration"
                            className="flex items-center gap-1 rounded-lg border border-[#38d4e0]/30 bg-[#38d4e0]/10 px-2.5 py-1 text-xs font-medium text-[#46e8f6] hover:bg-[#38d4e0]/20 hover:border-[#46e8f6] transition-colors cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => deletePersonalPlugin(plugin.id)}
                            title="Delete personal plugin"
                            className="rounded-lg border border-transparent p-1 text-[#556377] hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: CREATE PERSONAL PLUGIN */}
      {/* ========================================================================= */}
      {isCreatePluginOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="relative w-full max-w-lg rounded-2xl border border-[#38d4e0]/30 bg-[#07111D] p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#38d4e0]/40 bg-[#38d4e0]/15 text-[#46e8f6]">
                  <Cpu className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#eef9fb]">
                    New Personal Hardware Plugin
                  </h3>
                  <p className="text-[11px] text-[#7A879C]">Scoped to {activeUser.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCreatePluginOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreatePlugin} className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="block text-[#a8c7d0] mb-1">Plugin Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Master Bedroom HA, Office ESP32, Studio Zigbee"
                  value={newPluginName}
                  onChange={(e) => setNewPluginName(e.target.value)}
                  className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#eef9fb] placeholder-[#556377] outline-none focus:border-[#46e8f6]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#a8c7d0] mb-1">Category</label>
                  <select
                    value={newPluginCategory}
                    onChange={(e) => setNewPluginCategory(e.target.value as any)}
                    className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3 py-2 font-mono text-xs text-[#eef9fb] outline-none"
                  >
                    <option value="smarthome">Smart Home</option>
                    <option value="iot">IoT / Microcontrollers</option>
                    <option value="hardware">Relays & Power</option>
                    <option value="protocols">Protocols & Webhooks</option>
                    <option value="robotics">Robotics</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[#a8c7d0] mb-1">Protocol</label>
                  <select
                    value={newPluginProtocol}
                    onChange={(e) => setNewPluginProtocol(e.target.value as any)}
                    className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3 py-2 font-mono text-xs text-[#eef9fb] outline-none"
                  >
                    <option value="homeassistant">Home Assistant API</option>
                    <option value="lifx_cloud">LIFX Cloud REST API (Token)</option>
                    <option value="mqtt">MQTT / Mosquitto Broker</option>
                    <option value="rest_webhook">HTTP REST / Webhook</option>
                    <option value="matter">Matter / Thread Fabric</option>
                    <option value="philipshue">Philips Hue Bridge</option>
                    <option value="shelly">Shelly Local Relay</option>
                    <option value="custom">Custom Protocol</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[#a8c7d0] mb-1">
                  Host Endpoint / Broker URL (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. http://192.168.1.150:8123 or mqtt://192.168.1.20:1883"
                  value={newPluginEndpoint}
                  onChange={(e) => setNewPluginEndpoint(e.target.value)}
                  className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#eef9fb] placeholder-[#556377] outline-none focus:border-[#46e8f6]"
                />
              </div>

              <div>
                <label className="block text-[#a8c7d0] mb-1">
                  {newPluginProtocol === 'lifx_cloud' ? 'LIFX Cloud Personal Access Token' : 'Access Token / Secret Key (Optional)'}
                </label>
                <input
                  type="password"
                  placeholder={newPluginProtocol === 'lifx_cloud' ? 'Paste your LIFX Cloud API Token here' : 'Bearer token or API secret'}
                  value={newPluginToken}
                  onChange={(e) => setNewPluginToken(e.target.value)}
                  className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#eef9fb] placeholder-[#556377] outline-none focus:border-[#46e8f6]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setIsCreatePluginOpen(false)}
                  className="rounded-xl border border-white/[0.08] px-4 py-2 text-xs text-[#a8c7d0] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl border border-[#38d4e0]/50 bg-[#38d4e0]/20 px-5 py-2 text-xs font-semibold text-[#eef9fb] hover:bg-[#38d4e0]/30 hover:border-[#46e8f6] cursor-pointer"
                >
                  Register Plugin
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: ADD PERSONAL DEVICE */}
      {/* ========================================================================= */}
      {isCreateDeviceOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="relative w-full max-w-lg rounded-2xl border border-[#38d4e0]/30 bg-[#07111D] p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#38d4e0]/40 bg-[#38d4e0]/15 text-[#46e8f6]">
                  <Plus className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#eef9fb]">
                    Add Personal Smart Device
                  </h3>
                  <p className="text-[11px] text-[#7A879C]">Configured for {activeUser.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateDeviceOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateDevice} className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="block text-[#a8c7d0] mb-1">Device Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Desk Lamp, Ceiling Fan, Main AC, Front Door Lock"
                  value={newDeviceName}
                  onChange={(e) => setNewDeviceName(e.target.value)}
                  className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#eef9fb] placeholder-[#556377] outline-none focus:border-[#46e8f6]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#a8c7d0] mb-1">Room / Location</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Office, Living Room, Bedroom, Lab"
                    value={newDeviceRoom}
                    onChange={(e) => setNewDeviceRoom(e.target.value)}
                    className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#eef9fb] outline-none focus:border-[#46e8f6]"
                  />
                </div>

                <div>
                  <label className="block text-[#a8c7d0] mb-1">Device Type</label>
                  <select
                    value={newDeviceType}
                    onChange={(e) => setNewDeviceType(e.target.value as any)}
                    className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3 py-2 font-mono text-xs text-[#eef9fb] outline-none"
                  >
                    <option value="light">Light / Lamp</option>
                    <option value="climate">Climate / Thermostat</option>
                    <option value="switch">Switch / Smart Plug</option>
                    <option value="lock">Smart Door Lock</option>
                    <option value="sensor">Telemetry Sensor</option>
                    <option value="relay">Hardware Relay</option>
                  </select>
                </div>
              </div>

              {plugins.length > 0 && (
                <div>
                  <label className="block text-[#a8c7d0] mb-1">Parent Hardware Plugin</label>
                  <select
                    value={newDevicePluginId}
                    onChange={(e) => setNewDevicePluginId(e.target.value)}
                    className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3 py-2 font-mono text-xs text-[#eef9fb] outline-none"
                  >
                    {plugins.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.protocol || p.category})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[#a8c7d0] mb-1">Action Webhook Trigger URL (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. http://192.168.1.150/api/relay?action=trigger"
                  value={newDeviceWebhook}
                  onChange={(e) => setNewDeviceWebhook(e.target.value)}
                  className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#eef9fb] placeholder-[#556377] outline-none focus:border-[#46e8f6]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setIsCreateDeviceOpen(false)}
                  className="rounded-xl border border-white/[0.08] px-4 py-2 text-xs text-[#a8c7d0] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl border border-[#38d4e0]/50 bg-[#38d4e0]/20 px-5 py-2 text-xs font-semibold text-[#eef9fb] hover:bg-[#38d4e0]/30 hover:border-[#46e8f6] cursor-pointer"
                >
                  Add Device
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: USER PROFILES SWITCHER & CREATOR */}
      {/* ========================================================================= */}
      {isProfileModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="relative w-full max-w-md rounded-2xl border border-[#38d4e0]/30 bg-[#07111D] p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#38d4e0]/40 bg-[#38d4e0]/15 text-[#46e8f6]">
                  <Users className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#eef9fb]">
                    User Profiles & Environments
                  </h3>
                  <p className="text-[11px] text-[#7A879C]">Each user has distinct hardware</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsProfileModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* List Existing Profiles */}
            <div className="mt-4 space-y-2">
              <label className="block text-[11px] font-mono uppercase tracking-wider text-[#7A879C]">
                Available Profiles:
              </label>
              {profiles.map((p) => (
                <div
                  key={p.id}
                  onClick={() => handleSwitchProfile(p.id)}
                  className={`flex items-center justify-between rounded-xl border p-3 cursor-pointer transition-all ${
                    p.id === activeUser.id
                      ? 'border-[#38d4e0] bg-[#38d4e0]/15 text-[#eef9fb]'
                      : 'border-white/[0.08] bg-[#03060C]/60 text-[#a8c7d0] hover:border-white/[0.2] hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <User className="h-4 w-4 text-[#46e8f6]" />
                    <div>
                      <div className="font-semibold text-xs">{p.name}</div>
                      <div className="text-[10px] text-[#556377]">
                        Created {new Date(p.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {p.id === activeUser.id ? (
                      <span className="rounded bg-[#46e8f6]/20 px-2 py-0.5 font-mono text-[9px] font-semibold text-[#46e8f6]">
                        ACTIVE
                      </span>
                    ) : (
                      profiles.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteProfile(p.id);
                          }}
                          className="rounded p-1 text-[#556377] hover:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Create New User Profile Form */}
            <form onSubmit={handleCreateProfile} className="mt-5 pt-4 border-t border-white/[0.08]">
              <label className="block text-xs text-[#a8c7d0] mb-1.5">Create New User Profile</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="e.g. Work, Second Home, Guest"
                  value={newProfileName}
                  onChange={(e) => setNewProfileName(e.target.value)}
                  className="flex-1 rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3 py-2 font-mono text-xs text-[#eef9fb] placeholder-[#556377] outline-none focus:border-[#46e8f6]"
                />
                <button
                  type="submit"
                  className="rounded-xl border border-[#38d4e0]/50 bg-[#38d4e0]/20 px-4 py-2 text-xs font-semibold text-[#eef9fb] hover:bg-[#38d4e0]/30 cursor-pointer"
                >
                  Create
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: EDIT PERSONAL PLUGIN */}
      {/* ========================================================================= */}
      {editingPlugin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="relative w-full max-w-lg rounded-2xl border border-[#38d4e0]/30 bg-[#07111D] p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#38d4e0]/40 bg-[#38d4e0]/15 text-[#46e8f6]">
                  <Pencil className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#eef9fb]">
                    Edit Personal Plugin
                  </h3>
                  <p className="text-[11px] text-[#7A879C]">Scoped to {activeUser.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingPlugin(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditPlugin} className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="block text-[#a8c7d0] mb-1">Plugin Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Master Bedroom HA, Office ESP32, Studio Zigbee"
                  value={editPluginName}
                  onChange={(e) => setEditPluginName(e.target.value)}
                  className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#eef9fb] placeholder-[#556377] outline-none focus:border-[#46e8f6]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#a8c7d0] mb-1">Category</label>
                  <select
                    value={editPluginCategory}
                    onChange={(e) => setEditPluginCategory(e.target.value as any)}
                    className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3 py-2 font-mono text-xs text-[#eef9fb] outline-none"
                  >
                    <option value="smarthome">Smart Home</option>
                    <option value="iot">IoT / Microcontrollers</option>
                    <option value="hardware">Relays & Power</option>
                    <option value="protocols">Protocols & Webhooks</option>
                    <option value="robotics">Robotics</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[#a8c7d0] mb-1">Protocol</label>
                  <select
                    value={editPluginProtocol}
                    onChange={(e) => setEditPluginProtocol(e.target.value as any)}
                    className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3 py-2 font-mono text-xs text-[#eef9fb] outline-none"
                  >
                    <option value="homeassistant">Home Assistant API</option>
                    <option value="lifx_cloud">LIFX Cloud REST API (Token)</option>
                    <option value="mqtt">MQTT / Mosquitto Broker</option>
                    <option value="rest_webhook">HTTP REST / Webhook</option>
                    <option value="matter">Matter / Thread Fabric</option>
                    <option value="philipshue">Philips Hue Bridge</option>
                    <option value="shelly">Shelly Local Relay</option>
                    <option value="custom">Custom Protocol</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[#a8c7d0] mb-1">
                  Host Endpoint / Broker URL
                </label>
                <input
                  type="text"
                  placeholder="e.g. http://192.168.1.150:8123 or mqtt://192.168.1.20:1883"
                  value={editPluginEndpoint}
                  onChange={(e) => setEditPluginEndpoint(e.target.value)}
                  className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#eef9fb] placeholder-[#556377] outline-none focus:border-[#46e8f6]"
                />
              </div>

              <div>
                <label className="block text-[#a8c7d0] mb-1">
                  Access Token / Secret Key (Optional)
                </label>
                <input
                  type="password"
                  placeholder="Bearer token or API secret"
                  value={editPluginToken}
                  onChange={(e) => setEditPluginToken(e.target.value)}
                  className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#eef9fb] placeholder-[#556377] outline-none focus:border-[#46e8f6]"
                />
              </div>

              <div>
                <label className="block text-[#a8c7d0] mb-1">Description</label>
                <textarea
                  rows={2}
                  placeholder="Brief summary of devices attached to this integration..."
                  value={editPluginDesc}
                  onChange={(e) => setEditPluginDesc(e.target.value)}
                  className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 text-xs text-[#eef9fb] placeholder-[#556377] outline-none focus:border-[#46e8f6] resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setEditingPlugin(null)}
                  className="rounded-xl border border-white/[0.08] px-4 py-2 text-xs text-[#a8c7d0] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl border border-[#38d4e0]/50 bg-[#38d4e0]/20 px-5 py-2 text-xs font-semibold text-[#eef9fb] hover:bg-[#38d4e0]/30 hover:border-[#46e8f6] cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: EDIT PERSONAL DEVICE */}
      {/* ========================================================================= */}
      {editingDevice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="relative w-full max-w-lg rounded-2xl border border-[#38d4e0]/30 bg-[#07111D] p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#38d4e0]/40 bg-[#38d4e0]/15 text-[#46e8f6]">
                  <Pencil className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#eef9fb]">
                    Edit Personal Device
                  </h3>
                  <p className="text-[11px] text-[#7A879C]">Configure device properties and endpoints</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingDevice(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditDevice} className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="block text-[#a8c7d0] mb-1">Device Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Desk Lamp, Ceiling Fan, Main AC, Front Door Lock"
                  value={editDeviceName}
                  onChange={(e) => setEditDeviceName(e.target.value)}
                  className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#eef9fb] placeholder-[#556377] outline-none focus:border-[#46e8f6]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#a8c7d0] mb-1">Room / Location</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Office, Living Room, Bedroom, Lab"
                    value={editDeviceRoom}
                    onChange={(e) => setEditDeviceRoom(e.target.value)}
                    className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#eef9fb] outline-none focus:border-[#46e8f6]"
                  />
                </div>

                <div>
                  <label className="block text-[#a8c7d0] mb-1">Device Type</label>
                  <select
                    value={editDeviceType}
                    onChange={(e) => setEditDeviceType(e.target.value as any)}
                    className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3 py-2 font-mono text-xs text-[#eef9fb] outline-none"
                  >
                    <option value="light">Light / Lamp</option>
                    <option value="climate">Climate / Thermostat</option>
                    <option value="switch">Switch / Smart Plug</option>
                    <option value="lock">Smart Door Lock</option>
                    <option value="sensor">Telemetry Sensor</option>
                    <option value="relay">Hardware Relay</option>
                  </select>
                </div>
              </div>

              {plugins.length > 0 && (
                <div>
                  <label className="block text-[#a8c7d0] mb-1">Parent Hardware Plugin</label>
                  <select
                    value={editDevicePluginId}
                    onChange={(e) => setEditDevicePluginId(e.target.value)}
                    className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3 py-2 font-mono text-xs text-[#eef9fb] outline-none"
                  >
                    {plugins.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.protocol || p.category})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[#a8c7d0] mb-1">Action Webhook Trigger URL (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. http://192.168.1.150/api/relay?action=trigger"
                  value={editDeviceWebhook}
                  onChange={(e) => setEditDeviceWebhook(e.target.value)}
                  className="w-full rounded-xl border border-[#38d4e0]/20 bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#eef9fb] placeholder-[#556377] outline-none focus:border-[#46e8f6]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setEditingDevice(null)}
                  className="rounded-xl border border-white/[0.08] px-4 py-2 text-xs text-[#a8c7d0] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl border border-[#38d4e0]/50 bg-[#38d4e0]/20 px-5 py-2 text-xs font-semibold text-[#eef9fb] hover:bg-[#38d4e0]/30 hover:border-[#46e8f6] cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
