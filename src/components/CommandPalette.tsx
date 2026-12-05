import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  CheckSquare,
  Code2,
  Cpu,
  FileText,
  Folder,
  Home,
  Keyboard,
  Map as MapIcon,
  Mic,
  Monitor,
  Music,
  Network,
  PanelLeft,
  Play,
  Search,
  Settings,
  Shuffle,
  SkipForward,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type { ActiveWorkspaceView, VaultItem } from '../types/jarvis';
import { mediaControl } from '../engine/mediaControl';
import { HUD_THEMES, HUD_THEME_ORDER, type HudPersona } from '../engine/hudTheme';

export interface CommandPaletteAction {
  id: string;
  category: 'Navigation' | 'Assistant' | 'System' | 'Vault' | 'Playlists' | 'Quick Prompt';
  label: string;
  subtitle?: string;
  shortcut?: string;
  icon: typeof Home;
  run: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  persona: HudPersona;
  onSwitchPersona: (persona: HudPersona) => void;
  vaultItems: VaultItem[];
  onNavigate: (view: ActiveWorkspaceView) => void;
  onOpenVaultItem: (item: VaultItem) => void;
  onOpenPlaylistVault: () => void;
  onToggleSidebar: () => void;
  onToggleVoice: () => void;
  onToggleMute: () => void;
  onToggleScreen: () => void;
  onOpenShortcuts: () => void;
  onSendPrompt: (prompt: string) => void;
}

export function CommandPalette({
  isOpen,
  onClose,
  persona,
  onSwitchPersona,
  vaultItems,
  onNavigate,
  onOpenVaultItem,
  onOpenPlaylistVault,
  onToggleSidebar,
  onToggleVoice,
  onToggleMute,
  onToggleScreen,
  onOpenShortcuts,
  onSendPrompt,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  const allActions = useMemo<CommandPaletteAction[]>(() => {
    const base: CommandPaletteAction[] = [
      {
        id: 'nav-home',
        category: 'Navigation',
        label: 'Go to Home Stage',
        subtitle: 'J.A.R.V.I.S. primary voice & chat interface',
        icon: Home,
        run: () => onNavigate('home'),
      },
      {
        id: 'nav-galaxy',
        category: 'Navigation',
        label: 'Open Knowledge Galaxy',
        subtitle: '3D neural graph of notes & connections',
        icon: Network,
        run: () => onNavigate('galaxy'),
      },
      {
        id: 'nav-workshop',
        category: 'Navigation',
        label: 'Open 3D Workshop',
        subtitle: 'Interactive CAD & physics stage',
        icon: Box,
        run: () => onNavigate('workshop'),
      },
      {
        id: 'nav-code',
        category: 'Navigation',
        label: 'Open Code Studio',
        subtitle: 'AI-generated code files & live preview',
        icon: Code2,
        run: () => onNavigate('code'),
      },
      {
        id: 'nav-hardware',
        category: 'Navigation',
        label: 'Open Hardware & Plugins',
        subtitle: 'Smart home bridges, 3D printer & telemetry',
        icon: Cpu,
        run: () => onNavigate('hardware'),
      },
      {
        id: 'nav-maps',
        category: 'Navigation',
        label: 'Open Maps & Route Planner',
        subtitle: 'Free OpenStreetMap search, nearby places & trip routing',
        icon: MapIcon,
        run: () => onNavigate('maps'),
      },
      {
        id: 'nav-vault',
        category: 'Navigation',
        label: 'Open Files & Neural Vault',
        subtitle: 'Inspect, edit, preview, and upload documents',
        icon: Folder,
        run: () => onNavigate('vault'),
      },
      {
        id: 'nav-tasks',
        category: 'Navigation',
        label: 'Open Agent & Tasks',
        subtitle: 'Multi-step autonomous runs & checklist',
        icon: CheckSquare,
        run: () => onNavigate('agent'),
      },
      {
        id: 'nav-settings',
        category: 'Navigation',
        label: 'Open Settings',
        subtitle: 'Voice, vision privacy, and studio preferences',
        icon: Settings,
        run: () => onNavigate('settings'),
      },
      {
        id: 'nav-playlists',
        category: 'Navigation',
        label: 'Open Playlist Vault',
        subtitle: 'Manage playlists, import lists & play music',
        icon: Music,
        run: onOpenPlaylistVault,
      },
      {
        id: 'sys-sidebar',
        category: 'System',
        label: 'Toggle Navigation Sidebar',
        subtitle: 'Collapse or expand the left rail',
        icon: PanelLeft,
        run: onToggleSidebar,
      },
      {
        id: 'sys-voice',
        category: 'System',
        label: 'Toggle Live Voice Microphone',
        subtitle: 'Connect or mute Gemini Live audio',
        shortcut: '\\',
        icon: Mic,
        run: onToggleVoice,
      },
      {
        id: 'sys-mute',
        category: 'System',
        label: 'Toggle Speaker Mute',
        subtitle: 'Mute or unmute J.A.R.V.I.S. speech output',
        icon: Volume2,
        run: onToggleMute,
      },
      {
        id: 'sys-screen',
        category: 'System',
        label: 'Toggle Screen Share',
        subtitle: 'Share your screen with J.A.R.V.I.S.',
        icon: Monitor,
        run: onToggleScreen,
      },
      {
        id: 'media-toggle',
        category: 'System',
        label: 'Play / Pause Audio Matrix',
        subtitle: 'Toggle current music track',
        icon: Play,
        run: () => mediaControl.togglePlay(),
      },
      {
        id: 'media-next',
        category: 'System',
        label: 'Next Track',
        subtitle: 'Skip to the next song in queue',
        icon: SkipForward,
        run: () => void mediaControl.nextTrack(),
      },
      {
        id: 'media-shuffle',
        category: 'System',
        label: 'Toggle Music Shuffle',
        subtitle: 'Randomize upcoming queue playback',
        icon: Shuffle,
        run: () => mediaControl.toggleShuffle(),
      },
      {
        id: 'sys-shortcuts',
        category: 'System',
        label: 'Keyboard Shortcuts',
        subtitle: 'View all Studio hotkeys & controls',
        shortcut: '?',
        icon: Keyboard,
        run: onOpenShortcuts,
      },
      {
        id: 'prompt-briefing',
        category: 'Quick Prompt',
        label: 'Generate Executive Daily Briefing',
        subtitle: 'Ask J.A.R.V.I.S. for today’s priorities & status',
        icon: Sparkles,
        run: () => onSendPrompt('Give me my daily briefing'),
      },
    ];

    const assistantActions: CommandPaletteAction[] = HUD_THEME_ORDER.map((id) => {
      const cfg = HUD_THEMES[id];
      return {
        id: `assistant-${id}`,
        category: 'Assistant',
        label: `Switch Assistant: ${cfg.label}`,
        subtitle: `${persona === id ? 'Active · ' : ''}Voice: ${cfg.voiceName}`,
        icon: Sparkles,
        run: () => onSwitchPersona(id),
      };
    });

    const playlistActions: CommandPaletteAction[] = mediaControl.getPlaylists().map((pl) => ({
      id: `pl-${pl.id}`,
      category: 'Playlists',
      label: `Play Playlist: ${pl.name}`,
      subtitle: `${pl.tracks.length} tracks`,
      icon: Music,
      run: () => void mediaControl.playPlaylist(pl.id, 0),
    }));

    const vaultActions: CommandPaletteAction[] = vaultItems.slice(0, 40).map((item) => ({
      id: `vault-${item.id}`,
      category: 'Vault',
      label: item.title,
      subtitle: item.path,
      icon: FileText,
      run: () => onOpenVaultItem(item),
    }));

    return [...base, ...assistantActions, ...playlistActions, ...vaultActions];
  }, [
    persona,
    onSwitchPersona,
    vaultItems,
    onNavigate,
    onOpenVaultItem,
    onOpenPlaylistVault,
    onToggleSidebar,
    onToggleVoice,
    onToggleMute,
    onToggleScreen,
    onOpenShortcuts,
    onSendPrompt,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allActions.slice(0, 14);
    return allActions
      .filter(
        (a) =>
          a.label.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q) ||
          (a.subtitle && a.subtitle.toLowerCase().includes(q))
      )
      .slice(0, 18);
  }, [allActions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const execute = (action?: CommandPaletteAction) => {
    if (!action) return;
    onClose();
    action.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="jarvis-glass w-full max-w-xl overflow-hidden rounded-2xl border-[var(--hud-accent)]/25 shadow-[0_32px_96px_rgba(0,0,0,0.88)]"
        role="dialog"
        aria-label="Command Palette"
      >
        {/* Search Header */}
        <div className="flex items-center gap-3 border-b border-white/[0.07] px-4 py-3.5">
          <Search className="h-4 w-4 text-[var(--hud-accent)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) =>
                  filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
                );
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(filtered[activeIndex]);
              }
            }}
            placeholder="Jump to view, file, playlist, or system action…"
            className="flex-1 bg-transparent text-sm text-[#F1F6FC] placeholder:text-[#667C94] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#7D93AA] hover:bg-white/[0.06] hover:text-white cursor-pointer"
            aria-label="Close command palette"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[54vh] overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#7389A0]">
              No matching commands, files, or playlists for &quot;{query}&quot;.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => execute(item)}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--hud-accent)]/14 border border-[var(--hud-accent)]/30 text-white'
                      : 'border border-transparent text-[#D1E0EE] hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                        isSelected
                          ? 'border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/15 text-[var(--hud-accent)]'
                          : 'border-white/[0.07] bg-[#070E1A] text-[#7D93AA]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium">{item.label}</div>
                      {item.subtitle && (
                        <div className="truncate text-[11px] text-[#758CA3]">{item.subtitle}</div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-[10.5px] font-medium text-[#758CA3]">
                      {item.category}
                    </span>
                    {item.shortcut && (
                      <kbd className="rounded-md border border-white/[0.1] bg-[#08101E] px-1.5 py-0.5 font-mono text-[10px] text-[var(--hud-accent)]">
                        {item.shortcut}
                      </kbd>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between border-t border-white/[0.06] bg-[#040811]/90 px-4 py-2 text-[11px] text-[#6B829A]">
          <span>Arrows to navigate · Enter to run</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
