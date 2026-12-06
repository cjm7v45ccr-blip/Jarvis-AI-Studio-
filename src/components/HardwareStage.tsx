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
  Power,
  Plus,
  CheckCircle2,
  Sliders,
  Sun,
  ShieldCheck,
  X,
  User,
  Users,
  Download,
  Upload,
  Trash2,
  Bot,
  Sparkles,
  ChevronDown,
  Pencil,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { soundFx } from '../engine/soundFx';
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
  updatePersonalPlugin,
  addPersonalDevice,
  deletePersonalDevice,
  updatePersonalDevice,
  subscribeSmartHome,
  executeSmartHomeAction,
  updateDeviceState,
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
  const [newPluginIcon] = useState('Home');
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
  const fileInputRef = useRef<HTMLInputElement>(null);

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
    soundFx.play('target_lock');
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
    soundFx.play('target_lock');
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
    soundFx.play('hud_click');
    executeSmartHomeAction({
      deviceId: device.id,
      action: 'set_color',
      params: { color },
    });
  };

  const handleTemperatureChange = (device: SmartDevice, delta: number) => {
    soundFx.play('hud_click');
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

  const poweredCount = devices.filter(
    (d) => d.state.on || (d.type === 'lock' && !d.state.locked)
  ).length;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#03060C] text-[#EEF4FC]">
      {/* Ambient Persona Radial Lighting & Subtle Architectural Grid */}
      <div
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 85% 42% at 50% -10%, var(--hud-accent-soft) 0%, transparent 65%), linear-gradient(to right, rgba(255,255,255,0.018) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.018) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 44px 44px, 44px 44px',
        }}
      />

      {/* Animated Toast Notification */}
      <AnimatePresence>
        {notification && (
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="jarvis-hud-plate absolute top-4 right-4 z-50 flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-xs text-[#F1F6FC] shadow-2xl"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--hud-accent)]" />
            <span className="font-medium">{notification}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Stark Command Deck Header */}
      <div className="relative z-10 shrink-0 border-b border-white/[0.08] bg-[#040914]/88 px-6 py-4 backdrop-blur-xl">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex items-center gap-3.5">
            <div
              className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/12 text-[var(--hud-accent)]"
              style={{ boxShadow: '0 0 24px var(--hud-accent-soft)' }}
            >
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-[var(--hud-accent)]">
                  Hardware Matrix
                </span>
                <span className="h-1 w-1 rounded-full bg-[var(--hud-accent)]/60" />
                <span className="font-mono text-[10px] tabular-nums text-[#7F93AA]">
                  {poweredCount}/{devices.length} ACTIVE
                </span>
              </div>
              <h1 className="font-display text-lg font-semibold tracking-tight text-[#F5FAFF]">
                Stark Command Deck
              </h1>
            </div>
          </div>

          {/* Action Toolbar: Primary CTAs + Profile & Utilities */}
          <div className="flex flex-wrap items-center justify-start gap-2 lg:justify-end">
            {/* Primary Action: Add Device */}
            <button
              type="button"
              onClick={() => {
                soundFx.play('hud_click');
                setIsCreateDeviceOpen(true);
              }}
              className="flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/18 px-3.5 py-1.5 text-xs font-semibold text-[#F5FAFF] transition-all hover:border-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/28"
              style={{ boxShadow: '0 0 18px var(--hud-accent-soft)' }}
            >
              <Plus className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
              <span>Add Device</span>
            </button>

            {/* Secondary Action: New Plugin */}
            <button
              type="button"
              onClick={() => {
                soundFx.play('hud_click');
                setIsCreatePluginOpen(true);
              }}
              className="flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.11] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#DCE8F4] transition-all hover:border-[var(--hud-accent)]/45 hover:bg-[var(--hud-accent)]/10 hover:text-white"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
              <span>New Plugin</span>
            </button>

            {/* Launch Centered Rover HUD Popup */}
            <button
              type="button"
              onClick={async () => {
                soundFx.play('target_lock');
                try {
                  await fetch('/api/rover/hud', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ visible: true }),
                  });
                } catch {
                  // ignore
                }
                window.dispatchEvent(new CustomEvent('jarvis-rover-hud-open'));
              }}
              className="flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/12 px-3 py-1.5 text-xs font-medium text-[#EEF4FC] transition-all hover:border-[var(--hud-accent)]/70 hover:bg-[var(--hud-accent)]/22"
              title="Open centered holographic Rover Pilot HUD"
            >
              <Bot className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
              <span>Rover HUD</span>
            </button>

            {/* Active User Switcher */}
            <button
              type="button"
              onClick={() => {
                soundFx.play('hud_click');
                setIsProfileModalOpen(true);
              }}
              className="flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border border-white/[0.09] bg-[#070E1A]/90 px-3 py-1.5 text-xs text-[#EEF4FC] transition-all hover:border-[var(--hud-accent)]/45"
              title="Switch or create user hardware profiles"
            >
              <User className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
              <span className="font-medium">{activeUser.name}</span>
              <ChevronDown className="h-3 w-3 text-[#7F93AA]" />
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
            <div className="flex shrink-0 items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.025] p-0.5">
              <button
                type="button"
                onClick={() => {
                  soundFx.play('hud_click');
                  fileInputRef.current?.click();
                }}
                title="Import hardware configuration JSON"
                className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-[#9BB0C6] transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                <Upload className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                <span className="hidden sm:inline">Import</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundFx.play('hud_click');
                  handleExportJson();
                }}
                title="Export hardware configuration JSON"
                className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-[#9BB0C6] transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                <Download className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                <span className="hidden sm:inline">Export</span>
              </button>
            </div>
          </div>
        </div>

        {/* Illuminated Tab Switcher & Filter Controls */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <div className="flex items-center gap-2">
            {(
              [
                { id: 'devices', label: 'Personal Devices', count: devices.length },
                { id: 'plugins', label: 'Active Plugins', count: plugins.length },
              ] as const
            ).map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    soundFx.play('hud_click');
                    setActiveTab(tab.id);
                  }}
                  className={`relative cursor-pointer whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-medium tabular-nums transition-colors ${
                    isSelected
                      ? 'text-[#F5FAFF]'
                      : 'text-[#859BB2] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  {isSelected && (
                    <motion.div
                      layoutId="hwActiveTabBg"
                      transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                      className="absolute inset-0 rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14"
                      style={{ boxShadow: '0 0 16px var(--hud-accent-soft)' }}
                    />
                  )}
                  <span className="relative z-10">
                    {tab.label} <span className="font-mono text-[11px] opacity-80">({tab.count})</span>
                  </span>
                </button>
              );
            })}
          </div>

          {activeTab === 'devices' && devices.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {/* Room Filter */}
              <div className="flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-[#060C18]/90 px-2.5 py-1.5 text-xs">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#758CA3]">
                  Room
                </span>
                <select
                  value={selectedRoom}
                  onChange={(e) => setSelectedRoom(e.target.value)}
                  className="cursor-pointer bg-transparent font-medium text-[#E5EFFA] outline-none"
                >
                  <option value="all" className="bg-[#07101C]">
                    All Rooms
                  </option>
                  {rooms.map((r) => (
                    <option key={r} value={r} className="bg-[#07101C]">
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              {/* Type Filter */}
              <div className="flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-[#060C18]/90 px-2.5 py-1.5 text-xs">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#758CA3]">
                  Type
                </span>
                <select
                  value={selectedType}
                  onChange={(e) => setSelectedType(e.target.value)}
                  className="cursor-pointer bg-transparent font-medium text-[#E5EFFA] outline-none"
                >
                  <option value="all" className="bg-[#07101C]">
                    All Types
                  </option>
                  <option value="light" className="bg-[#07101C]">
                    Lights
                  </option>
                  <option value="climate" className="bg-[#07101C]">
                    Climate / HVAC
                  </option>
                  <option value="switch" className="bg-[#07101C]">
                    Switches & Plugs
                  </option>
                  <option value="lock" className="bg-[#07101C]">
                    Locks
                  </option>
                  <option value="sensor" className="bg-[#07101C]">
                    Sensors
                  </option>
                  <option value="relay" className="bg-[#07101C]">
                    Relays
                  </option>
                </select>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="chat-scroll-area relative z-10 min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <AnimatePresence mode="wait">
          {/* ========================================================================= */}
          {/* TAB 1: PERSONAL DEVICES */}
          {/* ========================================================================= */}
          {activeTab === 'devices' && (
            <motion.div
              key="devices-tab"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22 }}
            >
              {devices.length === 0 ? (
                /* Holographic Reticle Empty State */
                <div className="jarvis-hud-plate mx-auto mt-10 flex max-w-xl flex-col items-center justify-center rounded-2xl p-10 text-center">
                  <div className="relative mb-6 flex h-24 w-24 items-center justify-center">
                    <svg
                      viewBox="0 0 120 120"
                      className="jarvis-spin-slow absolute inset-0 h-full w-full text-[var(--hud-accent)]/45"
                    >
                      <circle
                        cx="60"
                        cy="60"
                        r="54"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1"
                        strokeDasharray="10 6 2 6"
                      />
                    </svg>
                    <svg
                      viewBox="0 0 120 120"
                      className="jarvis-spin-reverse absolute inset-2 h-[calc(100%-16px)] w-[calc(100%-16px)] text-[var(--hud-accent)]/30"
                    >
                      <circle
                        cx="60"
                        cy="60"
                        r="44"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1"
                        strokeDasharray="3 8"
                      />
                    </svg>
                    <div
                      className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/12 text-[var(--hud-accent)]"
                      style={{ boxShadow: '0 0 24px var(--hud-accent-soft)' }}
                    >
                      <Sliders className="h-6 w-6" />
                    </div>
                  </div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-[var(--hud-accent)]">
                    Array Standby // {activeUser.name}
                  </div>
                  <h3 className="mt-1.5 font-display text-xl font-semibold text-[#F5FAFF]">
                    No Hardware Nodes Linked
                  </h3>
                  <p className="mt-2 max-w-md text-xs leading-relaxed text-[#8297AE]">
                    Connect your personal lights, climate controls, smart locks, or custom HTTP webhooks to control them directly from the HUD or by voice.
                  </p>
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        setIsCreateDeviceOpen(true);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/18 px-4 py-2 text-xs font-semibold text-[#F5FAFF] transition-all hover:border-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/28"
                      style={{ boxShadow: '0 0 18px var(--hud-accent-soft)' }}
                    >
                      <Plus className="h-4 w-4 text-[var(--hud-accent)]" />
                      <span>Add First Device</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        setIsCreatePluginOpen(true);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/[0.11] bg-white/[0.04] px-4 py-2 text-xs font-medium text-[#C7D7E8] transition-colors hover:border-[var(--hud-accent)]/40 hover:text-white"
                    >
                      <Cpu className="h-4 w-4 text-[var(--hud-accent)]" />
                      <span>Connect Bridge or Webhook</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* Grid of Personal Devices */
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {filteredDevices.map((device, idx) => {
                    const isLight = device.type === 'light';
                    const isClimate = device.type === 'climate';
                    const isLock = device.type === 'lock';
                    const isSwitch = device.type === 'switch' || device.type === 'relay';
                    const isSensor = device.type === 'sensor';
                    const isActive = Boolean(device.state.on || (isLock && !device.state.locked));

                    const parentPlugin = plugins.find((p) => p.id === device.pluginId);

                    return (
                      <motion.div
                        key={device.id}
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: idx * 0.04, duration: 0.28, ease: 'easeOut' }}
                        className="jarvis-hud-plate group relative flex flex-col justify-between overflow-hidden rounded-2xl p-5"
                        style={
                          isActive
                            ? {
                                borderColor: 'color-mix(in srgb, var(--hud-accent) 42%, transparent)',
                                boxShadow: '0 0 28px -10px var(--hud-accent-soft)',
                              }
                            : undefined
                        }
                      >
                        {/* Illuminated top status rim when device is powered */}
                        {isActive && (
                          <div
                            className="pointer-events-none absolute top-0 right-6 left-6 h-[1.5px]"
                            style={{
                              background:
                                'linear-gradient(90deg, transparent, var(--hud-accent), transparent)',
                            }}
                          />
                        )}

                        {/* Top Header: Device Name & Quick Power Toggle */}
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <div
                                className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-all ${
                                  isActive
                                    ? 'border-[var(--hud-accent)]/60 bg-[var(--hud-accent)]/18 text-[var(--hud-accent)]'
                                    : 'border-white/[0.08] bg-white/[0.03] text-[#6F7C91]'
                                }`}
                                style={
                                  isActive
                                    ? { boxShadow: '0 0 18px var(--hud-accent-soft)' }
                                    : undefined
                                }
                              >
                                {isLight ? (
                                  <Lightbulb className="h-4.5 w-4.5" />
                                ) : isClimate ? (
                                  <Thermometer className="h-4.5 w-4.5" />
                                ) : isLock ? (
                                  device.state.locked ? (
                                    <Lock className="h-4.5 w-4.5" />
                                  ) : (
                                    <Unlock className="h-4.5 w-4.5" />
                                  )
                                ) : (
                                  <Power className="h-4.5 w-4.5" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <h3 className="truncate font-display text-sm font-semibold text-slate-100 transition-colors group-hover:text-[var(--hud-accent)]">
                                  {device.name}
                                </h3>
                                <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-[#7A879C]">
                                  <span>{device.room}</span>
                                  <span>·</span>
                                  <span className="uppercase text-[var(--hud-accent)]">
                                    {device.type}
                                  </span>
                                  {parentPlugin && (
                                    <>
                                      <span>·</span>
                                      <span className="max-w-[90px] truncate">
                                        {parentPlugin.name}
                                      </span>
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
                                  className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition-all ${
                                    device.state.locked
                                      ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-400'
                                      : 'border-amber-500/45 bg-amber-500/15 text-amber-400'
                                  }`}
                                >
                                  {device.state.locked ? (
                                    <Lock className="h-4 w-4" />
                                  ) : (
                                    <Unlock className="h-4 w-4" />
                                  )}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleToggleDevice(device)}
                                  title={device.state.on ? 'Turn Off' : 'Turn On'}
                                  className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition-all ${
                                    device.state.on
                                      ? 'border-[var(--hud-accent)]/60 bg-[var(--hud-accent)]/20 text-[var(--hud-accent)]'
                                      : 'border-white/[0.09] bg-white/[0.03] text-[#5F7188] hover:border-white/[0.22] hover:text-white'
                                  }`}
                                  style={
                                    device.state.on
                                      ? { boxShadow: '0 0 16px var(--hud-accent-soft)' }
                                      : undefined
                                  }
                                >
                                  <Power className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Interactive Controls Body */}
                          <div className="mt-4 border-t border-white/[0.07] pt-3.5">
                            {/* LIGHT CONTROLS: Brightness & Color Swatches */}
                            {isLight && (
                              <div className="space-y-3">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="flex items-center gap-1.5 text-[#859BB2]">
                                    <Sun className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                                    <span>Luminance</span>
                                  </span>
                                  <span className="font-mono text-[11px] font-semibold tabular-nums text-[#F5FAFF]">
                                    {device.state.brightness ?? 80}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={100}
                                  value={device.state.brightness ?? 80}
                                  onChange={(e) =>
                                    handleBrightnessChange(device, Number(e.target.value))
                                  }
                                  className="jarvis-slider w-full cursor-pointer"
                                />
                                <div className="flex items-center justify-between pt-1">
                                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#6F8299]">
                                    Spectrum
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    {[
                                      '#38d9f5',
                                      '#f59e0b',
                                      '#ec4899',
                                      '#a855f7',
                                      '#10b981',
                                      '#ffffff',
                                    ].map((c) => (
                                      <button
                                        key={c}
                                        type="button"
                                        onClick={() => handleColorChange(device, c)}
                                        className="h-4 w-4 cursor-pointer rounded-full border border-white/25 transition-transform hover:scale-125"
                                        style={{
                                          backgroundColor: c,
                                          boxShadow: `0 0 8px ${c}55`,
                                        }}
                                      />
                                    ))}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => handleColorChange(device, 'rainbow')}
                                    title="Trigger 60-zone Rainbow spectrum wave"
                                    className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-white/[0.12] bg-gradient-to-r from-red-500/20 via-emerald-500/20 to-blue-500/20 px-2 py-1.5 text-[10px] font-semibold text-[#F1F6FC] transition-colors hover:border-[var(--hud-accent)]/60"
                                  >
                                    <Sparkles className="h-2.5 w-2.5 text-amber-300" />
                                    <span>Rainbow Wave</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleColorChange(device, 'cyan')}
                                    title="Trigger Arc Reactor pulse"
                                    className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/15 px-2 py-1.5 text-[10px] font-semibold text-[var(--hud-accent)] transition-colors hover:bg-[var(--hud-accent)]/25"
                                  >
                                    <Zap className="h-2.5 w-2.5" />
                                    <span>Arc Pulse</span>
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* CLIMATE CONTROLS: Thermostat Dial */}
                            {isClimate && (
                              <div className="flex items-center justify-between">
                                <div>
                                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#6F8299]">
                                    Ambient
                                  </div>
                                  <div className="font-mono text-xl font-bold tabular-nums text-[#F5FAFF]">
                                    {device.state.temperature ?? 71}°F
                                  </div>
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleTemperatureChange(device, -1)}
                                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/[0.1] bg-[#040914] text-sm font-semibold text-[#DCE8F4] transition-colors hover:border-[var(--hud-accent)]/50 hover:text-[var(--hud-accent)]"
                                  >
                                    -
                                  </button>
                                  <div className="min-w-[44px] text-center">
                                    <div className="font-mono text-xs font-semibold tabular-nums text-[var(--hud-accent)]">
                                      {device.state.targetTemperature ?? 72}°F
                                    </div>
                                    <div className="font-mono text-[9px] uppercase text-[#6F8299]">
                                      Target
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleTemperatureChange(device, 1)}
                                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/[0.1] bg-[#040914] text-sm font-semibold text-[#DCE8F4] transition-colors hover:border-[var(--hud-accent)]/50 hover:text-[var(--hud-accent)]"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* SWITCH / RELAY: State */}
                            {isSwitch && (
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-mono text-[10px] uppercase tracking-wider text-[#7A879C]">
                                  Circuit State
                                </span>
                                <span
                                  className={`font-mono text-xs font-semibold ${
                                    device.state.on ? 'text-emerald-400' : 'text-[#6F7C91]'
                                  }`}
                                >
                                  {device.state.on ? 'ENERGIZED' : 'STANDBY'}
                                </span>
                              </div>
                            )}

                            {/* SENSOR: Live Reading */}
                            {isSensor && (
                              <div className="flex items-center justify-between">
                                <span className="font-mono text-[10px] uppercase tracking-wider text-[#7A879C]">
                                  Sensor Feed
                                </span>
                                <span className="font-mono text-base font-bold tabular-nums text-[var(--hud-accent)]">
                                  {String(device.state.sensorValue ?? '0')} {device.state.unit || ''}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Footer: Webhook/Online status & Edit/Delete actions */}
                        <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px] text-[#7D92A8]">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="flex shrink-0 items-center gap-1.5 font-medium text-emerald-400">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
                              <span>Linked</span>
                            </span>
                            {device.webhookUrl && (
                              <span
                                className="max-w-[110px] truncate font-mono text-[10px] text-[var(--hud-accent)]/85"
                                title={device.webhookUrl}
                              >
                                · webhook
                              </span>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                soundFx.play('hud_click');
                                handleOpenEditDevice(device);
                              }}
                              title="Edit device configuration"
                              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.02] text-[#7A879C] transition-all hover:border-[var(--hud-accent)]/50 hover:bg-[var(--hud-accent)]/15 hover:text-[var(--hud-accent)]"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                soundFx.play('hud_click');
                                deletePersonalDevice(device.id);
                              }}
                              title="Remove personal device"
                              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.02] text-[#7A879C] transition-all hover:border-rose-500/50 hover:bg-rose-500/15 hover:text-rose-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}

                  {/* Companion Voice Control Card */}
                  {filteredDevices.length < 3 && (
                    <motion.div
                      initial={{ opacity: 0, y: 14 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: filteredDevices.length * 0.04, duration: 0.28 }}
                      className="jarvis-hud-plate relative flex flex-col justify-between rounded-2xl p-5"
                    >
                      <div>
                        <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/12 text-[var(--hud-accent)]">
                              <Sparkles className="h-4 w-4" />
                            </div>
                            <div>
                              <h3 className="font-display text-sm font-semibold text-[#F5FAFF]">
                                Voice Command Bridge
                              </h3>
                              <p className="font-mono text-[10px] uppercase tracking-wider text-[#7F93AA]">
                                Direct Tool Dispatch
                              </p>
                            </div>
                          </div>
                          <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-300">
                            Ready
                          </span>
                        </div>

                        <div className="mt-3.5 space-y-2.5 text-xs text-[#9BB0C6]">
                          <p className="text-[11.5px] leading-relaxed">
                            Every device in this deck is addressable by voice command. Try saying:
                          </p>
                          <div className="space-y-1.5 font-mono text-[11px]">
                            <div className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-[#040914]/90 px-3 py-1.5 text-[#DCE8F4]">
                              <span className="text-[var(--hud-accent)]">›</span>
                              <span>&quot;Turn on the studio lights&quot;</span>
                            </div>
                            <div className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-[#040914]/90 px-3 py-1.5 text-[#DCE8F4]">
                              <span className="text-[var(--hud-accent)]">›</span>
                              <span>&quot;Dim desk lamp to 40%&quot;</span>
                            </div>
                            <div className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-[#040914]/90 px-3 py-1.5 text-[#DCE8F4]">
                              <span className="text-[var(--hud-accent)]">›</span>
                              <span>&quot;Set living room to 70 degrees&quot;</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3 text-[11px] text-[#7D92A8]">
                        <span className="font-mono tabular-nums">
                          {devices.length} {devices.length === 1 ? 'node' : 'nodes'} linked
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            soundFx.play('hud_click');
                            setIsCreateDeviceOpen(true);
                          }}
                          className="cursor-pointer font-medium text-[var(--hud-accent)] hover:underline"
                        >
                          + Add device
                        </button>
                      </div>
                    </motion.div>
                  )}
                </div>
              )}
            </motion.div>
          )}

          {/* ========================================================================= */}
          {/* TAB 2: ACTIVE PLUGINS */}
          {/* ========================================================================= */}
          {activeTab === 'plugins' && (
            <motion.div
              key="plugins-tab"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22 }}
            >
              {plugins.length === 0 ? (
                /* Holographic Plugin Empty State */
                <div className="jarvis-hud-plate mx-auto mt-10 flex max-w-xl flex-col items-center justify-center rounded-2xl p-10 text-center">
                  <div className="relative mb-6 flex h-24 w-24 items-center justify-center">
                    <svg
                      viewBox="0 0 120 120"
                      className="jarvis-spin-slow absolute inset-0 h-full w-full text-[var(--hud-accent)]/45"
                    >
                      <circle
                        cx="60"
                        cy="60"
                        r="54"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1"
                        strokeDasharray="10 6 2 6"
                      />
                    </svg>
                    <div
                      className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/12 text-[var(--hud-accent)]"
                      style={{ boxShadow: '0 0 24px var(--hud-accent-soft)' }}
                    >
                      <Cpu className="h-6 w-6" />
                    </div>
                  </div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-[var(--hud-accent)]">
                    Bridge Layer // {activeUser.name}
                  </div>
                  <h3 className="mt-1.5 font-display text-xl font-semibold text-[#F5FAFF]">
                    No Hardware Plugins Installed
                  </h3>
                  <p className="mt-2 max-w-md text-xs leading-relaxed text-[#8297AE]">
                    Register your local Home Assistant server, LIFX Cloud token, MQTT broker, Shelly relays, or custom REST webhooks.
                  </p>
                  <div className="mt-6 flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        setIsCreatePluginOpen(true);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/18 px-4 py-2 text-xs font-semibold text-[#F5FAFF] transition-all hover:border-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/28"
                      style={{ boxShadow: '0 0 18px var(--hud-accent-soft)' }}
                    >
                      <Plus className="h-4 w-4 text-[var(--hud-accent)]" />
                      <span>Register Hardware Plugin</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* Grid of Personal Plugins */
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {plugins.map((plugin, idx) => {
                    const IconComponent = getPluginIcon(plugin.icon);
                    const pluginDevices = devices.filter((d) => d.pluginId === plugin.id);

                    return (
                      <motion.div
                        key={plugin.id}
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: idx * 0.04, duration: 0.28 }}
                        className="jarvis-hud-plate group relative flex flex-col justify-between rounded-2xl p-5"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <div
                                className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/12 text-[var(--hud-accent)]"
                                style={{ boxShadow: '0 0 16px var(--hud-accent-soft)' }}
                              >
                                <IconComponent className="h-5 w-5" />
                              </div>
                              <div>
                                <h3 className="font-display text-sm font-semibold text-[#F5FAFF] transition-colors group-hover:text-[var(--hud-accent)]">
                                  {plugin.name}
                                </h3>
                                <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-[#7F93AA]">
                                  <span className="uppercase text-[var(--hud-accent)]">
                                    {plugin.protocol || plugin.category}
                                  </span>
                                  <span>·</span>
                                  <span>By {plugin.author}</span>
                                </div>
                              </div>
                            </div>

                            <span
                              className={`flex shrink-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider ${
                                plugin.enabled ? 'text-emerald-300' : 'text-[#6D8298]'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  plugin.enabled
                                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]'
                                    : 'bg-[#56697F]'
                                }`}
                              />
                              {plugin.enabled ? 'Active' : 'Offline'}
                            </span>
                          </div>

                          <p className="mt-3 text-xs leading-relaxed text-[#8FA4BC]">
                            {plugin.description}
                          </p>
                        </div>

                        <div className="mt-5 flex items-center justify-between border-t border-white/[0.07] pt-3 text-xs">
                          <span className="font-mono text-[11px] tabular-nums text-[#758CA3]">
                            {pluginDevices.length} bound {pluginDevices.length === 1 ? 'node' : 'nodes'}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                soundFx.play('hud_click');
                                togglePluginEnabled(plugin.id, !plugin.enabled);
                              }}
                              className="cursor-pointer rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-1 text-xs text-[#C7D7E8] transition-colors hover:border-white/[0.22] hover:text-white"
                            >
                              {plugin.enabled ? 'Disable' : 'Enable'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                soundFx.play('hud_click');
                                handleOpenEditPlugin(plugin);
                              }}
                              title="Edit personal plugin configuration"
                              className="flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/12 px-2.5 py-1 text-xs font-medium text-[#EEF4FC] transition-colors hover:bg-[var(--hud-accent)]/24"
                            >
                              <Pencil className="h-3 w-3 text-[var(--hud-accent)]" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                soundFx.play('hud_click');
                                deletePersonalPlugin(plugin.id);
                              }}
                              title="Delete personal plugin"
                              className="cursor-pointer rounded-lg border border-transparent p-1 text-[#758CA3] transition-colors hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: CREATE PERSONAL PLUGIN */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isCreatePluginOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="jarvis-hud-plate relative w-full max-w-lg rounded-2xl bg-[#050C18]/96 p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 text-[var(--hud-accent)]">
                    <Cpu className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#F5FAFF]">
                      New Personal Hardware Plugin
                    </h3>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#7A879C]">
                      Profile // {activeUser.name}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCreatePluginOpen(false)}
                  className="cursor-pointer rounded-lg p-1 text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleCreatePlugin} className="mt-4 space-y-3.5 text-xs">
                <div>
                  <label className="mb-1 block text-[#9FB5CA]">Plugin Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Master Bedroom HA, Office ESP32, Studio Zigbee"
                    value={newPluginName}
                    onChange={(e) => setNewPluginName(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#F5FAFF] placeholder-[#556377] outline-none transition-colors focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[#9FB5CA]">Category</label>
                    <select
                      value={newPluginCategory}
                      onChange={(e) => setNewPluginCategory(e.target.value as any)}
                      className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3 py-2 font-mono text-xs text-[#F5FAFF] outline-none focus:border-[var(--hud-accent)]"
                    >
                      <option value="smarthome">Smart Home</option>
                      <option value="iot">IoT / Microcontrollers</option>
                      <option value="hardware">Relays & Power</option>
                      <option value="protocols">Protocols & Webhooks</option>
                      <option value="robotics">Robotics</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[#9FB5CA]">Protocol</label>
                    <select
                      value={newPluginProtocol}
                      onChange={(e) => setNewPluginProtocol(e.target.value as any)}
                      className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3 py-2 font-mono text-xs text-[#F5FAFF] outline-none focus:border-[var(--hud-accent)]"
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
                  <label className="mb-1 block text-[#9FB5CA]">
                    Host Endpoint / Broker URL (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. http://192.168.1.150:8123 or mqtt://192.168.1.20:1883"
                    value={newPluginEndpoint}
                    onChange={(e) => setNewPluginEndpoint(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#F5FAFF] placeholder-[#556377] outline-none transition-colors focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[#9FB5CA]">
                    {newPluginProtocol === 'lifx_cloud'
                      ? 'LIFX Cloud Personal Access Token'
                      : 'Access Token / Secret Key (Optional)'}
                  </label>
                  <input
                    type="password"
                    placeholder={
                      newPluginProtocol === 'lifx_cloud'
                        ? 'Paste your LIFX Cloud API Token here'
                        : 'Bearer token or API secret'
                    }
                    value={newPluginToken}
                    onChange={(e) => setNewPluginToken(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#F5FAFF] placeholder-[#556377] outline-none transition-colors focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div className="flex justify-end gap-2 border-t border-white/[0.08] pt-3.5">
                  <button
                    type="button"
                    onClick={() => setIsCreatePluginOpen(false)}
                    className="cursor-pointer rounded-xl border border-white/[0.09] px-4 py-2 text-xs text-[#9FB5CA] transition-colors hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="cursor-pointer rounded-xl border border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/20 px-5 py-2 text-xs font-semibold text-[#F5FAFF] transition-all hover:border-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/30"
                  >
                    Register Plugin
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 2: ADD PERSONAL DEVICE */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isCreateDeviceOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="jarvis-hud-plate relative w-full max-w-lg rounded-2xl bg-[#050C18]/96 p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 text-[var(--hud-accent)]">
                    <Plus className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#F5FAFF]">
                      Add Personal Smart Device
                    </h3>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#7A879C]">
                      Profile // {activeUser.name}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCreateDeviceOpen(false)}
                  className="cursor-pointer rounded-lg p-1 text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleCreateDevice} className="mt-4 space-y-3.5 text-xs">
                <div>
                  <label className="mb-1 block text-[#9FB5CA]">Device Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Desk Lamp, Ceiling Fan, Main AC, Front Door Lock"
                    value={newDeviceName}
                    onChange={(e) => setNewDeviceName(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#F5FAFF] placeholder-[#556377] outline-none transition-colors focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[#9FB5CA]">Room / Location</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Office, Living Room, Bedroom, Lab"
                      value={newDeviceRoom}
                      onChange={(e) => setNewDeviceRoom(e.target.value)}
                      className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#F5FAFF] outline-none transition-colors focus:border-[var(--hud-accent)]"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[#9FB5CA]">Device Type</label>
                    <select
                      value={newDeviceType}
                      onChange={(e) => setNewDeviceType(e.target.value as any)}
                      className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3 py-2 font-mono text-xs text-[#F5FAFF] outline-none focus:border-[var(--hud-accent)]"
                    >
                      <option value="light">Light / Lamp</option>
                      <option value="climate">Climate / Thermostat</option>
                      <option value="switch">Switch / Smart Plug</option>
                      <option value="lock">Smart Door Lock</option>
                      <option value="sensor">Environmental Sensor</option>
                      <option value="relay">Hardware Relay</option>
                    </select>
                  </div>
                </div>

                {plugins.length > 0 && (
                  <div>
                    <label className="mb-1 block text-[#9FB5CA]">Parent Hardware Plugin</label>
                    <select
                      value={newDevicePluginId}
                      onChange={(e) => setNewDevicePluginId(e.target.value)}
                      className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3 py-2 font-mono text-xs text-[#F5FAFF] outline-none focus:border-[var(--hud-accent)]"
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
                  <label className="mb-1 block text-[#9FB5CA]">
                    Action Webhook Trigger URL (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. http://192.168.1.150/api/relay?action=trigger"
                    value={newDeviceWebhook}
                    onChange={(e) => setNewDeviceWebhook(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#F5FAFF] placeholder-[#556377] outline-none transition-colors focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div className="flex justify-end gap-2 border-t border-white/[0.08] pt-3.5">
                  <button
                    type="button"
                    onClick={() => setIsCreateDeviceOpen(false)}
                    className="cursor-pointer rounded-xl border border-white/[0.09] px-4 py-2 text-xs text-[#9FB5CA] transition-colors hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="cursor-pointer rounded-xl border border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/20 px-5 py-2 text-xs font-semibold text-[#F5FAFF] transition-all hover:border-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/30"
                  >
                    Add Device
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 3: USER PROFILES SWITCHER & CREATOR */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isProfileModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="jarvis-hud-plate relative w-full max-w-md rounded-2xl bg-[#050C18]/96 p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 text-[var(--hud-accent)]">
                    <Users className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#F5FAFF]">
                      User Profiles & Environments
                    </h3>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#7A879C]">
                      Isolated Hardware Sets
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsProfileModalOpen(false)}
                  className="cursor-pointer rounded-lg p-1 text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* List Existing Profiles */}
              <div className="mt-4 space-y-2">
                <label className="block font-mono text-[10px] uppercase tracking-wider text-[#7A879C]">
                  Available Profiles
                </label>
                {profiles.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      soundFx.play('hud_click');
                      handleSwitchProfile(p.id);
                    }}
                    className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 transition-all ${
                      p.id === activeUser.id
                        ? 'border-[var(--hud-accent)]/60 bg-[var(--hud-accent)]/15 text-[#F5FAFF]'
                        : 'border-white/[0.08] bg-[#03060C]/70 text-[#9FB5CA] hover:border-white/[0.2] hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <User className="h-4 w-4 text-[var(--hud-accent)]" />
                      <div>
                        <div className="text-xs font-semibold">{p.name}</div>
                        <div className="font-mono text-[10px] text-[#64788F]">
                          Created {new Date(p.createdAt).toLocaleDateString()}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {p.id === activeUser.id ? (
                        <span className="rounded-md border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/15 px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-[var(--hud-accent)]">
                          Active
                        </span>
                      ) : (
                        profiles.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              soundFx.play('hud_click');
                              handleDeleteProfile(p.id);
                            }}
                            className="cursor-pointer rounded p-1 text-[#556377] transition-colors hover:text-rose-400"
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
              <form
                onSubmit={handleCreateProfile}
                className="mt-5 border-t border-white/[0.08] pt-4"
              >
                <label className="mb-1.5 block text-xs text-[#9FB5CA]">
                  Create New User Profile
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="e.g. Work, Second Home, Lab"
                    value={newProfileName}
                    onChange={(e) => setNewProfileName(e.target.value)}
                    className="flex-1 rounded-xl border border-white/[0.12] bg-[#03060C] px-3 py-2 font-mono text-xs text-[#F5FAFF] placeholder-[#556377] outline-none transition-colors focus:border-[var(--hud-accent)]"
                  />
                  <button
                    type="submit"
                    className="cursor-pointer rounded-xl border border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/20 px-4 py-2 text-xs font-semibold text-[#F5FAFF] transition-all hover:border-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/30"
                  >
                    Create
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 4: EDIT PERSONAL PLUGIN */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {editingPlugin && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="jarvis-hud-plate relative w-full max-w-lg rounded-2xl bg-[#050C18]/96 p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 text-[var(--hud-accent)]">
                    <Pencil className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#F5FAFF]">
                      Edit Personal Plugin
                    </h3>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#7A879C]">
                      Profile // {activeUser.name}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingPlugin(null)}
                  className="cursor-pointer rounded-lg p-1 text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSaveEditPlugin} className="mt-4 space-y-3.5 text-xs">
                <div>
                  <label className="mb-1 block text-[#9FB5CA]">Plugin Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Master Bedroom HA, Office ESP32, Studio Zigbee"
                    value={editPluginName}
                    onChange={(e) => setEditPluginName(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#F5FAFF] placeholder-[#556377] outline-none transition-colors focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[#9FB5CA]">Category</label>
                    <select
                      value={editPluginCategory}
                      onChange={(e) => setEditPluginCategory(e.target.value as any)}
                      className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3 py-2 font-mono text-xs text-[#F5FAFF] outline-none focus:border-[var(--hud-accent)]"
                    >
                      <option value="smarthome">Smart Home</option>
                      <option value="iot">IoT / Microcontrollers</option>
                      <option value="hardware">Relays & Power</option>
                      <option value="protocols">Protocols & Webhooks</option>
                      <option value="robotics">Robotics</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[#9FB5CA]">Protocol</label>
                    <select
                      value={editPluginProtocol}
                      onChange={(e) => setEditPluginProtocol(e.target.value as any)}
                      className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3 py-2 font-mono text-xs text-[#F5FAFF] outline-none focus:border-[var(--hud-accent)]"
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
                  <label className="mb-1 block text-[#9FB5CA]">Host Endpoint / Broker URL</label>
                  <input
                    type="text"
                    placeholder="e.g. http://192.168.1.150:8123 or mqtt://192.168.1.20:1883"
                    value={editPluginEndpoint}
                    onChange={(e) => setEditPluginEndpoint(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#F5FAFF] placeholder-[#556377] outline-none transition-colors focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[#9FB5CA]">
                    Access Token / Secret Key (Optional)
                  </label>
                  <input
                    type="password"
                    placeholder="Bearer token or API secret"
                    value={editPluginToken}
                    onChange={(e) => setEditPluginToken(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#F5FAFF] placeholder-[#556377] outline-none transition-colors focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[#9FB5CA]">Description</label>
                  <textarea
                    rows={2}
                    placeholder="Brief summary of devices attached to this integration..."
                    value={editPluginDesc}
                    onChange={(e) => setEditPluginDesc(e.target.value)}
                    className="w-full resize-none rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 text-xs text-[#F5FAFF] placeholder-[#556377] outline-none transition-colors focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div className="flex justify-end gap-2 border-t border-white/[0.08] pt-3.5">
                  <button
                    type="button"
                    onClick={() => setEditingPlugin(null)}
                    className="cursor-pointer rounded-xl border border-white/[0.09] px-4 py-2 text-xs text-[#9FB5CA] transition-colors hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="cursor-pointer rounded-xl border border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/20 px-5 py-2 text-xs font-semibold text-[#F5FAFF] transition-all hover:border-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/30"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 5: EDIT PERSONAL DEVICE */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {editingDevice && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="jarvis-hud-plate relative w-full max-w-lg rounded-2xl bg-[#050C18]/96 p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 text-[var(--hud-accent)]">
                    <Pencil className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#F5FAFF]">
                      Edit Personal Device
                    </h3>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#7A879C]">
                      Node Configuration
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingDevice(null)}
                  className="cursor-pointer rounded-lg p-1 text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSaveEditDevice} className="mt-4 space-y-3.5 text-xs">
                <div>
                  <label className="mb-1 block text-[#9FB5CA]">Device Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Desk Lamp, Ceiling Fan, Main AC, Front Door Lock"
                    value={editDeviceName}
                    onChange={(e) => setEditDeviceName(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#F5FAFF] placeholder-[#556377] outline-none transition-colors focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[#9FB5CA]">Room / Location</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Office, Living Room, Bedroom, Lab"
                      value={editDeviceRoom}
                      onChange={(e) => setEditDeviceRoom(e.target.value)}
                      className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#F5FAFF] outline-none transition-colors focus:border-[var(--hud-accent)]"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[#9FB5CA]">Device Type</label>
                    <select
                      value={editDeviceType}
                      onChange={(e) => setEditDeviceType(e.target.value as any)}
                      className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3 py-2 font-mono text-xs text-[#F5FAFF] outline-none focus:border-[var(--hud-accent)]"
                    >
                      <option value="light">Light / Lamp</option>
                      <option value="climate">Climate / Thermostat</option>
                      <option value="switch">Switch / Smart Plug</option>
                      <option value="lock">Smart Door Lock</option>
                      <option value="sensor">Environmental Sensor</option>
                      <option value="relay">Hardware Relay</option>
                    </select>
                  </div>
                </div>

                {plugins.length > 0 && (
                  <div>
                    <label className="mb-1 block text-[#9FB5CA]">Parent Hardware Plugin</label>
                    <select
                      value={editDevicePluginId}
                      onChange={(e) => setEditDevicePluginId(e.target.value)}
                      className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3 py-2 font-mono text-xs text-[#F5FAFF] outline-none focus:border-[var(--hud-accent)]"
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
                  <label className="mb-1 block text-[#9FB5CA]">
                    Action Webhook Trigger URL (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. http://192.168.1.150/api/relay?action=trigger"
                    value={editDeviceWebhook}
                    onChange={(e) => setEditDeviceWebhook(e.target.value)}
                    className="w-full rounded-xl border border-white/[0.12] bg-[#03060C] px-3.5 py-2 font-mono text-xs text-[#F5FAFF] placeholder-[#556377] outline-none transition-colors focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div className="flex justify-end gap-2 border-t border-white/[0.08] pt-3.5">
                  <button
                    type="button"
                    onClick={() => setEditingDevice(null)}
                    className="cursor-pointer rounded-xl border border-white/[0.09] px-4 py-2 text-xs text-[#9FB5CA] transition-colors hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="cursor-pointer rounded-xl border border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/20 px-5 py-2 text-xs font-semibold text-[#F5FAFF] transition-all hover:border-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/30"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
