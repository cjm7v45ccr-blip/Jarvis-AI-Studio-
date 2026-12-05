import { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  Cpu,
  Eye,
  MapPin,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Music,
  Plus,
  Printer,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sun,
  Trash2,
  User,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { LiveConnectionState, VisionPrecheckResult } from '../types/jarvis';
import type { VisionSourceKind } from '../engine/visionCapture';
import { soundFx } from '../engine/soundFx';
import { dailyBriefingEngine, type BriefingEvent, type WeatherSnapshot } from '../engine/dailyBriefing';
import { printerBridge, type PrinterPlatform } from '../engine/printerBridge';
import { userProfileEngine, type CommunicationStyle, type UserProfile } from '../engine/userProfile';

interface SettingsPanelProps {
  liveState: LiveConnectionState;
  activeLiveModel: string;
  isJarvisSpeaking: boolean;
  micMuted: boolean;
  speakerMuted: boolean;
  urlMuted: boolean;
  visionKind: VisionSourceKind;
  visionStream: MediaStream | null;
  lastVisionPrecheck: VisionPrecheckResult | null;
  vaultCount: number;
  taskCount: number;
  downloadCount: number;
  visionConfirmRequired: boolean;
  onToggleVisionConfirmRequired: (required: boolean) => void;
  onToggleLiveSession: () => void;
  onToggleMicMute: () => void;
  onToggleSpeakerMute: () => void;
  onToggleScreenShare: () => void;
  onToggleWebcam: () => void;
  onInspectVisionFrame: () => void;
  onRunDailyBriefing: () => void;
}

type SettingsTab = 'all' | 'profile' | 'voice' | 'briefing' | 'hardware' | 'system';

export function SettingsPanel({
  liveState,
  activeLiveModel,
  isJarvisSpeaking,
  micMuted,
  speakerMuted,
  urlMuted,
  visionKind,
  visionStream,
  lastVisionPrecheck,
  vaultCount,
  taskCount,
  downloadCount,
  visionConfirmRequired,
  onToggleVisionConfirmRequired,
  onToggleLiveSession,
  onToggleMicMute,
  onToggleSpeakerMute,
  onToggleScreenShare,
  onToggleWebcam,
  onInspectVisionFrame,
  onRunDailyBriefing,
}: SettingsPanelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [activeTab, setActiveTab] = useState<SettingsTab>('all');
  const [userProfile, setUserProfile] = useState<UserProfile>(() => userProfileEngine.getProfile());
  const [profileSavedFlash, setProfileSavedFlash] = useState(false);

  const handleUpdateProfile = (patch: Partial<UserProfile>) => {
    const updated = userProfileEngine.updateProfile(patch);
    setUserProfile(updated);
    setProfileSavedFlash(true);
    window.setTimeout(() => setProfileSavedFlash(false), 1800);
  };
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(() => soundFx.isEnabled());
  const [sfxVolume, setSfxVolume] = useState<number>(() => soundFx.getVolume());
  const [dailyBriefingEnabled, setDailyBriefingEnabled] = useState<boolean>(() => dailyBriefingEngine.isEnabled());
  const [weatherLocation, setWeatherLocation] = useState<string>(() => dailyBriefingEngine.getLocation());
  const [weatherPreview, setWeatherPreview] = useState<WeatherSnapshot | null>(null);
  const [weatherLoading, setWeatherLoading] = useState<boolean>(false);
  const [briefingEvents, setBriefingEvents] = useState<BriefingEvent[]>(() => dailyBriefingEngine.getEvents());
  const [allowRunCode, setAllowRunCode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('jarvis_allow_run_code') !== 'no';
    } catch {
      return true;
    }
  });
  const [allowMacLauncher, setAllowMacLauncher] = useState<boolean>(() => {
    try {
      return localStorage.getItem('jarvis_allow_mac_launcher') !== 'no';
    } catch {
      return true;
    }
  });
  const [requireToolApproval, setRequireToolApproval] = useState<boolean>(() => {
    try {
      return localStorage.getItem('jarvis_require_tool_approval') !== 'no';
    } catch {
      return true;
    }
  });
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDate, setNewEventDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [newEventTime, setNewEventTime] = useState('');
  const [printerConfig, setPrinterConfig] = useState(() => printerBridge.getConfig());

  const refreshWeatherPreview = async (locOverride?: string) => {
    setWeatherLoading(true);
    const snap = await dailyBriefingEngine.fetchCurrentWeather(locOverride);
    setWeatherPreview(snap);
    setWeatherLoading(false);
  };

  useEffect(() => {
    void refreshWeatherPreview();
  }, []);

  const handleSaveWeatherLocation = async () => {
    dailyBriefingEngine.setLocation(weatherLocation);
    await refreshWeatherPreview(weatherLocation);
  };

  const handleDetectGpsLocation = () => {
    if (!navigator.geolocation) return;
    setWeatherLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const label = weatherLocation.trim() || `${pos.coords.latitude.toFixed(2)}, ${pos.coords.longitude.toFixed(2)}`;
        dailyBriefingEngine.setCoords(pos.coords.latitude, pos.coords.longitude, label);
        const snap = await dailyBriefingEngine.fetchCurrentWeather();
        if (snap.location && snap.location !== 'Unset') {
          setWeatherLocation(snap.location);
        }
        setWeatherPreview(snap);
        setWeatherLoading(false);
      },
      () => {
        setWeatherLoading(false);
      },
      { timeout: 8000 }
    );
  };

  const handleAddBriefingEvent = () => {
    if (!newEventTitle.trim()) return;
    const updated = dailyBriefingEngine.addEvent(newEventTitle, newEventDate, newEventTime);
    setBriefingEvents(updated);
    setNewEventTitle('');
    setNewEventTime('');
  };

  const handleRemoveBriefingEvent = (id: string) => {
    setBriefingEvents(dailyBriefingEngine.removeEvent(id));
  };

  const handleToggleSfx = (enabled: boolean) => {
    soundFx.setEnabled(enabled);
    setSfxEnabled(enabled);
    if (enabled) soundFx.play('chirp');
  };

  const handleChangeSfxVol = (vol: number) => {
    soundFx.setVolume(vol);
    setSfxVolume(vol);
  };

  const handleToggleDailyBriefing = (enabled: boolean) => {
    dailyBriefingEngine.setEnabled(enabled);
    setDailyBriefingEnabled(enabled);
  };

  const handleUpdatePrinter = (updated: Partial<typeof printerConfig>) => {
    const next = { ...printerConfig, ...updated };
    setPrinterConfig(next);
    printerBridge.updateConfig(next);
  };

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (visionStream) {
      v.srcObject = visionStream;
      void v.play().catch(() => {});
    } else {
      v.srcObject = null;
    }
  }, [visionStream]);

  const showSection = (tab: SettingsTab) => activeTab === 'all' || activeTab === tab;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#03060B] text-[#ECF2FA]">
      {/* Top Studio Header Bar */}
      <header className="shrink-0 border-b border-white/[0.07] bg-[#040811]/95 px-6 py-4 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#38d9f5]/30 bg-[#38d9f5]/10 text-[#38d9f5]">
              <Sliders className="h-4 w-4" />
            </div>
            <div>
              <h1 className="font-display text-lg font-semibold tracking-wide text-[#F0F5FC]">
                System Settings
              </h1>
              <p className="text-xs text-[#73849c]">
                Gemini Live voice pipeline, multimodal sight, weather briefing, and hardware telemetry
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
            <span
              className={`rounded-lg border px-2.5 py-1 ${
                liveState === 'connected'
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                  : 'border-white/[0.08] bg-[#070d18] text-[#7a92a8]'
              }`}
            >
              VOICE: {liveState.toUpperCase()}
            </span>
            <span className="rounded-lg border border-white/[0.08] bg-[#070d18] px-2.5 py-1 text-[#8ea6bc]">
              SIGHT: {visionKind === 'none' ? 'STANDBY' : visionKind.toUpperCase()}
            </span>
            <span className="rounded-lg border border-[#38d9f5]/25 bg-[#38d9f5]/10 px-2.5 py-1 text-[#7ceeff]">
              VAULT: {vaultCount} ITEMS
            </span>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="mx-auto mt-3 flex max-w-5xl flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All Settings' },
              { id: 'profile', label: 'Personal Profile' },
              { id: 'voice', label: 'Voice & Sight' },
              { id: 'briefing', label: 'Briefing & Weather' },
              { id: 'hardware', label: 'Audio & Hardware' },
              { id: 'system', label: 'Architecture & Vault' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                activeTab === tab.id
                  ? 'border-[#38d9f5]/45 bg-[#38d9f5]/15 text-[#7ceeff]'
                  : 'border-transparent bg-white/[0.02] text-[#7b91a8] hover:border-white/[0.08] hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-5xl space-y-6">
          {/* Personal Profile & Memory */}
          {showSection('profile') && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#060C16]/90 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#38d9f5]/30 bg-[#38d9f5]/10 text-[#38d9f5]">
                    <User className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-medium text-[#EEF4FC]">
                      Personal Profile & Identity
                    </h2>
                    <p className="text-xs text-[#78859A]">
                      Shared automatically with J.A.R.V.I.S. across Live Voice, text chat, and Daily Briefings
                    </p>
                  </div>
                </div>
                <span className="rounded-lg border border-white/[0.08] bg-[#040810] px-2.5 py-1 font-mono text-[10.5px] text-[#7ceeff]">
                  {profileSavedFlash ? 'SAVED TO PROFILE' : 'AUTO-SYNCED'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="block font-mono text-[10px] uppercase text-[#5d7c8f] mb-1">
                    Your Name
                  </label>
                  <input
                    type="text"
                    value={userProfile.preferredName}
                    onChange={(e) => handleUpdateProfile({ preferredName: e.target.value })}
                    placeholder="e.g. Remberto"
                    className="w-full rounded-lg border border-white/[0.08] bg-[#040810] px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-[#38d9f5]/50 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase text-[#5d7c8f] mb-1">
                    Address You As
                  </label>
                  <input
                    type="text"
                    value={userProfile.salutation}
                    onChange={(e) => handleUpdateProfile({ salutation: e.target.value })}
                    placeholder="e.g. sir, Remberto, Boss"
                    className="w-full rounded-lg border border-white/[0.08] bg-[#040810] px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-[#38d9f5]/50 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase text-[#5d7c8f] mb-1">
                    Role / Focus
                  </label>
                  <input
                    type="text"
                    value={userProfile.role}
                    onChange={(e) => handleUpdateProfile({ role: e.target.value })}
                    placeholder="e.g. Hardware & AI Engineer"
                    className="w-full rounded-lg border border-white/[0.08] bg-[#040810] px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-[#38d9f5]/50 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase text-[#5d7c8f] mb-1">
                    Communication Style
                  </label>
                  <select
                    value={userProfile.communicationStyle}
                    onChange={(e) =>
                      handleUpdateProfile({ communicationStyle: e.target.value as CommunicationStyle })
                    }
                    className="w-full rounded-lg border border-white/[0.08] bg-[#040810] px-2.5 py-1.5 text-xs text-[#7ceeff] focus:border-[#38d9f5]/50 focus:outline-none"
                  >
                    <option value="butler">British Butler (Classic)</option>
                    <option value="warm">Warm & Conversational</option>
                    <option value="technical">Technical Deep-Dive</option>
                    <option value="concise">Ultra-Concise</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div>
                  <label className="block font-mono text-[10px] uppercase text-[#5d7c8f] mb-1">
                    Active Projects & Goals
                  </label>
                  <input
                    type="text"
                    value={userProfile.currentProjects}
                    onChange={(e) => handleUpdateProfile({ currentProjects: e.target.value })}
                    placeholder="e.g. Jarvis AI Studio, robotics, 3D printing..."
                    className="w-full rounded-lg border border-white/[0.08] bg-[#040810] px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-[#38d9f5]/50 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase text-[#5d7c8f] mb-1">
                    Interests & Topics
                  </label>
                  <input
                    type="text"
                    value={userProfile.interests}
                    onChange={(e) => handleUpdateProfile({ interests: e.target.value })}
                    placeholder="e.g. Spaceflight, embedded electronics, music..."
                    className="w-full rounded-lg border border-white/[0.08] bg-[#040810] px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-[#38d9f5]/50 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-mono text-[10px] uppercase text-[#5d7c8f] mb-1">
                  Personal Notes & Context for J.A.R.V.I.S.
                </label>
                <textarea
                  rows={2}
                  value={userProfile.personalNotes}
                  onChange={(e) => handleUpdateProfile({ personalNotes: e.target.value })}
                  placeholder="Anything you want J.A.R.V.I.S. to remember: schedule habits, hardware setup, preferences, hobbies..."
                  className="w-full rounded-lg border border-white/[0.08] bg-[#040810] px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-[#38d9f5]/50 focus:outline-none resize-none"
                />
              </div>
            </section>
          )}
          {/* Voice & Sight */}
          {showSection('voice') && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Voice & Native Audio Card */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#060C16]/90 p-5 flex flex-col justify-between gap-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#38d9f5]">
                      Audio Pipeline
                    </div>
                    <h2 className="mt-0.5 font-display text-base font-medium text-[#EEF4FC]">
                      Voice & Native Audio
                    </h2>
                    <p className="mt-1 text-xs text-[#78859A]">
                      16 kHz PCM capture · 24 kHz gapless playback · Self-Echo Guard & FIFO queue
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleLiveSession}
                    className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      liveState === 'connected'
                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                        : 'border-[#38d9f5]/45 bg-[#38d9f5]/15 text-[#7ceeff] hover:bg-[#38d9f5]/25'
                    }`}
                  >
                    {liveState === 'connected'
                      ? 'End Live Voice'
                      : liveState === 'connecting'
                        ? 'Connecting...'
                        : 'Connect Live Voice'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 border-t border-white/[0.07] pt-4 text-xs">
                  <div className="rounded-xl border border-white/[0.05] bg-[#040810] p-3">
                    <div className="font-mono text-[10px] uppercase text-[#5d7c8f]">Live Model</div>
                    <div className="mt-1 font-mono text-[11px] text-slate-200 truncate">
                      {activeLiveModel || 'gemini-3.1-flash-live-preview'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.05] bg-[#040810] p-3">
                    <div className="font-mono text-[10px] uppercase text-[#5d7c8f]">State</div>
                    <div className="mt-1 text-[11px] text-slate-200">
                      {urlMuted
                        ? 'Silenced (?mute=1)'
                        : isJarvisSpeaking
                          ? 'Speaking (24 kHz PCM)'
                          : liveState === 'connected'
                            ? 'Listening (16 kHz PCM)'
                            : 'Standby (Text Ready)'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={liveState !== 'connected'}
                    onClick={onToggleMicMute}
                    className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer ${
                      micMuted
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                        : 'border-white/[0.08] bg-[#040810] text-slate-200 hover:border-[#38d9f5]/40'
                    }`}
                  >
                    {micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    {micMuted ? 'Mic Muted' : 'Mic Active'}
                  </button>
                  <button
                    type="button"
                    disabled={urlMuted}
                    onClick={onToggleSpeakerMute}
                    className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer ${
                      speakerMuted || urlMuted
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                        : 'border-white/[0.08] bg-[#040810] text-slate-200 hover:border-[#38d9f5]/40'
                    }`}
                  >
                    {speakerMuted || urlMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                    {speakerMuted || urlMuted ? 'Audio Muted' : 'Audio On'}
                  </button>
                </div>
              </section>

              {/* Multimodal Sight Card */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#060C16]/90 p-5 flex flex-col justify-between gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#38d9f5]">
                      Visual Telemetry
                    </div>
                    <h2 className="mt-0.5 font-display text-base font-medium text-[#EEF4FC]">
                      Multimodal Sight
                    </h2>
                    <p className="mt-1 text-xs text-[#78859A]">
                      1024px JPEG stream into Gemini Live & 3D Workshop pre-checks
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onToggleScreenShare}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        visionKind === 'screen'
                          ? 'border-[#38d9f5]/50 bg-[#38d9f5]/15 text-[#7ceeff]'
                          : 'border-white/[0.08] bg-[#040810] text-slate-200 hover:border-[#38d9f5]/40'
                      }`}
                    >
                      {visionKind === 'screen' ? <MonitorOff className="h-3.5 w-3.5" /> : <Monitor className="h-3.5 w-3.5" />}
                      <span>{visionKind === 'screen' ? 'Stop Screen' : 'Screen'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onToggleWebcam}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        visionKind === 'webcam'
                          ? 'border-[#38d9f5]/50 bg-[#38d9f5]/15 text-[#7ceeff]'
                          : 'border-white/[0.08] bg-[#040810] text-slate-200 hover:border-[#38d9f5]/40'
                      }`}
                    >
                      {visionKind === 'webcam' ? <VideoOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
                      <span>{visionKind === 'webcam' ? 'Stop Cam' : 'Webcam'}</span>
                    </button>
                  </div>
                </div>

                {/* Privacy Authorization Control */}
                <div className="rounded-xl border border-white/[0.07] bg-[#040810] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-[#38d9f5]" />
                      <span className="text-xs font-medium text-slate-200">
                        Privacy Confirmation Prompt
                      </span>
                    </div>
                    <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#070D17] p-0.5">
                      <button
                        type="button"
                        onClick={() => onToggleVisionConfirmRequired(true)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-all cursor-pointer ${
                          visionConfirmRequired
                            ? 'bg-[#38d9f5]/20 text-[#7ceeff]'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Require Approval
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleVisionConfirmRequired(false)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-all cursor-pointer ${
                          !visionConfirmRequired
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Immediate
                      </button>
                    </div>
                  </div>
                  <div className="font-mono text-[10.5px] text-[#6d859c]">
                    {visionConfirmRequired
                      ? 'Privacy Shield Active: asks before opening camera or screen share.'
                      : 'Direct Activation Active: opens visual stream immediately on command.'}
                  </div>
                </div>

                {/* Local Capability Security Toggles */}
                <div className="rounded-xl border border-white/[0.06] bg-[#040810] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-medium text-slate-200">Sandboxed Code Interpreter (`run_code`)</div>
                      <div className="text-[11px] text-[#7D8B9F]">Allows Jarvis to run isolated JS (VM) and Python scripts locally.</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !allowRunCode;
                        setAllowRunCode(next);
                        try { localStorage.setItem('jarvis_allow_run_code', next ? 'yes' : 'no'); } catch {}
                      }}
                      className={`rounded-lg px-3 py-1 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                        allowRunCode
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                          : 'bg-slate-800 text-slate-400 border border-white/[0.08]'
                      }`}
                    >
                      {allowRunCode ? 'ENABLED' : 'DISABLED'}
                    </button>
                  </div>
                  <div className="h-px bg-white/[0.05]" />
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-medium text-slate-200">Mac App Launcher (`launch_mac_app`)</div>
                      <div className="text-[11px] text-[#7D8B9F]">Allows Jarvis to open whitelisted macOS apps and URLs.</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !allowMacLauncher;
                        setAllowMacLauncher(next);
                        try { localStorage.setItem('jarvis_allow_mac_launcher', next ? 'yes' : 'no'); } catch {}
                      }}
                      className={`rounded-lg px-3 py-1 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                        allowMacLauncher
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                          : 'bg-slate-800 text-slate-400 border border-white/[0.08]'
                      }`}
                    >
                      {allowMacLauncher ? 'ENABLED' : 'DISABLED'}
                    </button>
                  </div>
                  <div className="h-px bg-white/[0.05]" />
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-medium text-slate-200">Per-Action Confirmation (`skipAllow: false`)</div>
                      <div className="text-[11px] text-[#7D8B9F]">Pauses and asks your approval before running code, launching apps, or shutting down.</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !requireToolApproval;
                        setRequireToolApproval(next);
                        try { localStorage.setItem('jarvis_require_tool_approval', next ? 'yes' : 'no'); } catch {}
                      }}
                      className={`rounded-lg px-3 py-1 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                        requireToolApproval
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-400/35'
                          : 'bg-slate-800 text-slate-400 border border-white/[0.08]'
                      }`}
                    >
                      {requireToolApproval ? 'ASK FIRST' : 'AUTO-ALLOW'}
                    </button>
                  </div>
                </div>

                {visionKind !== 'none' && (
                  <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-black">
                    <div className="relative aspect-video max-h-48 w-full">
                      <video ref={videoRef} muted playsInline className="h-full w-full object-contain" />
                      {lastVisionPrecheck && lastVisionPrecheck.kind !== 'nothing' && (
                        <div
                          className="pointer-events-none absolute border border-[#38d9f5]"
                          style={{
                            left: `${Math.max(0, Math.min(95, lastVisionPrecheck.bbox.x / 10))}%`,
                            top: `${Math.max(0, Math.min(95, lastVisionPrecheck.bbox.y / 10))}%`,
                            width: `${Math.max(5, Math.min(100, lastVisionPrecheck.bbox.w / 10))}%`,
                            height: `${Math.max(5, Math.min(100, lastVisionPrecheck.bbox.h / 10))}%`,
                          }}
                        />
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] bg-[#040810] px-3 py-2 text-[11px] text-[#8A97AC]">
                      <span className="truncate">
                        {lastVisionPrecheck
                          ? `${lastVisionPrecheck.kind} · ${lastVisionPrecheck.title}`
                          : `Active ${visionKind} stream`}
                      </span>
                      <button
                        type="button"
                        onClick={onInspectVisionFrame}
                        className="inline-flex items-center gap-1 rounded-md border border-[#38d9f5]/35 bg-[#38d9f5]/15 px-2.5 py-1 text-[11px] font-medium text-[#7ceeff] hover:bg-[#38d9f5]/25 shrink-0 cursor-pointer"
                      >
                        <Eye className="h-3 w-3" />
                        <span>Inspect Frame</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* Executive Daily Briefing, Weather & Events */}
          {showSection('briefing') && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#060C16]/90 p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-400/30 bg-amber-500/10 text-amber-300">
                    <Sun className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-medium text-[#EEF4FC]">
                      Executive Daily Briefing
                    </h2>
                    <p className="text-xs text-[#78859A]">
                      Personalized startup & voice briefing with live local weather, calendar observances, and your scheduled events
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onRunDailyBriefing}
                    className="rounded-lg border border-[#38d9f5]/40 bg-[#38d9f5]/15 px-3.5 py-1.5 text-xs font-medium text-[#7ceeff] hover:bg-[#38d9f5]/25 transition-colors cursor-pointer"
                  >
                    Run Briefing Aloud
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleDailyBriefing(!dailyBriefingEnabled)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-mono font-medium transition-colors cursor-pointer ${
                      dailyBriefingEnabled
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        : 'border-white/[0.08] bg-[#040810] text-slate-400'
                    }`}
                  >
                    {dailyBriefingEnabled ? 'AUTO ON' : 'DISABLED'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {/* Weather Location Column */}
                <div className="min-w-0 rounded-xl border border-white/[0.06] bg-[#040810] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-200 min-w-0">
                      <MapPin className="h-3.5 w-3.5 text-[#38d9f5] shrink-0" />
                      <span className="truncate">Local Weather Telemetry</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleDetectGpsLocation}
                      disabled={weatherLoading}
                      className="rounded-md border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[10.5px] font-mono text-[#7ceeff] hover:border-[#38d9f5]/40 disabled:opacity-50 shrink-0 cursor-pointer"
                    >
                      Use GPS
                    </button>
                  </div>

                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="text"
                      value={weatherLocation}
                      onChange={(e) => setWeatherLocation(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleSaveWeatherLocation();
                      }}
                      placeholder="City, State or ZIP (e.g. Austin, TX)"
                      className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#070D17] px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-[#38d9f5]/50 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveWeatherLocation()}
                      disabled={weatherLoading}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#38d9f5]/35 bg-[#38d9f5]/15 px-3 py-1.5 text-xs font-medium text-[#7ceeff] hover:bg-[#38d9f5]/25 disabled:opacity-50 shrink-0 cursor-pointer"
                    >
                      <RefreshCw className={`h-3 w-3 ${weatherLoading ? 'animate-spin' : ''}`} />
                      <span>Save</span>
                    </button>
                  </div>

                  <div className="rounded-lg border border-white/[0.05] bg-black/30 px-3 py-2 font-mono text-[11px] text-[#8ea6bc] break-words">
                    {weatherLoading
                      ? 'Fetching live weather telemetry...'
                      : weatherPreview?.available
                        ? `Live: ${weatherPreview.tempF}°F · ${weatherPreview.condition} · Humidity ${weatherPreview.humidity}% (${weatherPreview.location})`
                        : 'No live weather loaded yet. Enter a city/ZIP or click Use GPS.'}
                  </div>
                </div>

                {/* Briefing Events Column */}
                <div className="min-w-0 rounded-xl border border-white/[0.06] bg-[#040810] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
                      <Calendar className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                      <span>Briefing Events ({briefingEvents.length})</span>
                    </div>
                    <span className="font-mono text-[10px] text-[#6d859c]">
                      Today + 3 days ahead
                    </span>
                  </div>

                  <div className="space-y-2">
                    <input
                      type="text"
                      value={newEventTitle}
                      onChange={(e) => setNewEventTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddBriefingEvent();
                      }}
                      placeholder="Event title (e.g. Design Review)"
                      className="w-full min-w-0 rounded-lg border border-white/[0.08] bg-[#070D17] px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-[#38d9f5]/50 focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="date"
                        value={newEventDate}
                        onChange={(e) => setNewEventDate(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#070D17] px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:border-[#38d9f5]/50 focus:outline-none"
                      />
                      <input
                        type="time"
                        value={newEventTime}
                        onChange={(e) => setNewEventTime(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#070D17] px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:border-[#38d9f5]/50 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleAddBriefingEvent}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/25 shrink-0 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>

                  {briefingEvents.length > 0 ? (
                    <div className="max-h-28 space-y-1.5 overflow-y-auto pr-0.5">
                      {briefingEvents.map((evt) => (
                        <div
                          key={evt.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-black/30 px-2.5 py-1.5 text-xs"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="font-mono text-[10.5px] text-amber-300 shrink-0">
                              {evt.date}{evt.time ? ` ${evt.time}` : ''}
                            </span>
                            <span className="text-slate-200 truncate">{evt.title}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveBriefingEvent(evt.id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-300 shrink-0 cursor-pointer"
                            title="Remove event"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="font-mono text-[11px] text-[#5c7288]">
                      No events scheduled yet.
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Audio FX, 3D Printer & Desktop Media */}
          {showSection('hardware') && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* Sci-Fi Sound Effects Card */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#060C16]/90 p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Radio className="h-4 w-4 text-[#38d9f5]" />
                      <span className="font-display text-sm font-medium text-[#EEF4FC]">
                        Sound Effects
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleSfx(!sfxEnabled)}
                      className={`rounded-md border px-2.5 py-1 text-[10.5px] font-mono font-medium transition-colors cursor-pointer ${
                        sfxEnabled
                          ? 'border-[#38d9f5]/40 bg-[#38d9f5]/15 text-[#7ceeff]'
                          : 'border-white/[0.08] bg-[#040810] text-slate-400'
                      }`}
                    >
                      {sfxEnabled ? 'ENABLED' : 'MUTED'}
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs text-[#78859A]">
                    Web Audio synthesizer for gestures, tool execution, and CAD events.
                  </p>
                </div>

                {sfxEnabled && (
                  <div className="space-y-2.5 border-t border-white/[0.06] pt-3">
                    <div className="flex items-center justify-between font-mono text-[10.5px] text-slate-400">
                      <span>VOLUME</span>
                      <span className="text-[#38d9f5]">{(sfxVolume * 100).toFixed(0)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={sfxVolume}
                      onChange={(e) => handleChangeSfxVol(parseFloat(e.target.value))}
                      className="w-full accent-[#38d9f5] cursor-pointer"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => soundFx.play('repulsor')}
                        className="rounded-md border border-[#38d9f5]/25 bg-[#38d9f5]/10 px-2 py-1 text-[10px] font-mono text-[#7ceeff] hover:bg-[#38d9f5]/20 cursor-pointer"
                      >
                        Repulsor
                      </button>
                      <button
                        type="button"
                        onClick={() => soundFx.play('chirp')}
                        className="rounded-md border border-[#38d9f5]/25 bg-[#38d9f5]/10 px-2 py-1 text-[10px] font-mono text-[#7ceeff] hover:bg-[#38d9f5]/20 cursor-pointer"
                      >
                        Chirp
                      </button>
                      <button
                        type="button"
                        onClick={() => soundFx.play('target_lock')}
                        className="rounded-md border border-[#38d9f5]/25 bg-[#38d9f5]/10 px-2 py-1 text-[10px] font-mono text-[#7ceeff] hover:bg-[#38d9f5]/20 cursor-pointer"
                      >
                        Lock
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* 3D Printer Bridge Card */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#060C16]/90 p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Printer className="h-4 w-4 text-[#38d9f5]" />
                  <h2 className="font-display text-sm font-medium text-[#EEF4FC]">
                    3D Printer Bridge
                  </h2>
                </div>
                <p className="text-xs text-[#78859A]">
                  Send Workshop CAD builds directly to Bambu, Klipper, OctoPrint, or simulator.
                </p>

                <div className="space-y-2.5 pt-1 font-mono text-[11px]">
                  <div>
                    <label className="block text-[10px] uppercase text-[#5d7c8f] mb-1">
                      Platform
                    </label>
                    <select
                      value={printerConfig.platform}
                      onChange={(e) => handleUpdatePrinter({ platform: e.target.value as PrinterPlatform })}
                      className="w-full rounded-lg border border-white/[0.08] bg-[#040810] px-2.5 py-1.5 text-xs text-[#7ceeff] focus:border-[#38d9f5]/50 focus:outline-none"
                    >
                      <option value="simulation">Hardware Simulator (Active)</option>
                      <option value="bambu">Bambu Lab (MQTT/Cloud)</option>
                      <option value="klipper">Klipper / Moonraker</option>
                      <option value="octoprint">OctoPrint REST</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase text-[#5d7c8f] mb-1">
                      Printer Model
                    </label>
                    <input
                      type="text"
                      value={printerConfig.printerModel}
                      onChange={(e) => handleUpdatePrinter({ printerModel: e.target.value })}
                      className="w-full rounded-lg border border-white/[0.08] bg-[#040810] px-2.5 py-1.5 text-xs text-slate-200 focus:border-[#38d9f5]/50 focus:outline-none"
                    />
                  </div>
                </div>
              </section>

              {/* Desktop Media Controls Card */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#060C16]/90 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Music className="h-4 w-4 text-[#1DB954]" />
                    <h2 className="font-display text-sm font-medium text-[#EEF4FC]">
                      Media Playback
                    </h2>
                  </div>
                  <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                    Browser API
                  </span>
                </div>
                <p className="text-xs text-[#78859A]">
                  Control Spotify and ambient audio playback by voice or the floating media HUD.
                </p>
                <div className="rounded-xl border border-white/[0.06] bg-[#040810] p-3 font-mono text-[11px] text-slate-400 space-y-1.5">
                  <div className="flex justify-between">
                    <span>Engine</span>
                    <span className="text-[#1DB954]">Spotify Web Engine</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Voice Command</span>
                    <span className="text-slate-200">"Play AC/DC on Spotify"</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Player HUD</span>
                    <span className="text-[#7ceeff]">Floating Media Dock</span>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* Model Architecture & Storage */}
          {showSection('system') && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#060C16]/90 p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[#38d9f5]" />
                <h2 className="font-display text-base font-medium text-[#EEF4FC]">
                  Model Architecture & Local Vault
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
                <div className="rounded-xl border border-white/[0.06] bg-[#040810] p-4">
                  <div className="font-mono text-[10px] uppercase text-[#5d7c8f]">Fast Reasoning & Agent</div>
                  <div className="mt-1.5 font-mono text-slate-200">gemini-3.5-flash-lite</div>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-[#040810] p-4">
                  <div className="font-mono text-[10px] uppercase text-[#5d7c8f]">3D CAD & Spatial Forge</div>
                  <div className="mt-1.5 font-mono text-slate-200">gemini-4-hydrogen</div>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-[#040810] p-4">
                  <div className="font-mono text-[10px] uppercase text-[#5d7c8f]">IndexedDB Records</div>
                  <div className="mt-1.5 font-mono tabular-nums text-[#7ceeff]">
                    {vaultCount} notes · {taskCount} tasks · {downloadCount} files
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
