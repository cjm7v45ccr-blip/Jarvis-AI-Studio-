// Assistant-Synced Obsidian Audio Matrix Playlist Vault & Library Modal
import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { mediaControl, type Playlist, type MediaTrack } from '../engine/mediaControl';
import { hudBackdropMotion, hudModalMotion } from '../engine/hudMotion';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';

interface JarvisPlaylistVaultModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPlaylistId?: string;
  persona?: HudPersona;
}

function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function JarvisPlaylistVaultModal({
  isOpen,
  onClose,
  initialPlaylistId,
  persona = 'jarvis',
}: JarvisPlaylistVaultModalProps) {
  const theme = getHudTheme(persona);
  const [playlists, setPlaylists] = useState<Playlist[]>(mediaControl.getPlaylists());
  const [selectedId, setSelectedId] = useState<string>(
    initialPlaylistId || playlists[0]?.id || ''
  );
  const [filterQuery, setFilterQuery] = useState('');
  const [isEditingName, setIsEditingName] = useState(false);
  const [editNameText, setEditNameText] = useState('');
  const [isAddingSong, setIsAddingSong] = useState(false);
  const [newSongTitle, setNewSongTitle] = useState('');
  const [newSongArtist, setNewSongArtist] = useState('');
  const [isCreatingPlaylist, setIsCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [confirmAction, setConfirmAction] = useState<'clear' | 'delete' | null>(null);
  const [isPastingList, setIsPastingList] = useState(false);
  const [pastedSongText, setPastedSongText] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    const unsub = mediaControl.subscribePlaylists((pls) => {
      setPlaylists(pls);
      if (!selectedId && pls.length > 0) {
        setSelectedId(pls[0].id);
      }
    });
    return unsub;
  }, [selectedId]);

  useEffect(() => {
    if (initialPlaylistId) {
      setSelectedId(initialPlaylistId);
    }
  }, [initialPlaylistId]);

  const activePlaylist = playlists.find((p) => p.id === selectedId) || playlists[0];

  const tracks = activePlaylist ? activePlaylist.tracks : [];
  const filteredTracks = filterQuery.trim()
    ? tracks.filter(
        (t) =>
          t.title.toLowerCase().includes(filterQuery.toLowerCase()) ||
          t.artist.toLowerCase().includes(filterQuery.toLowerCase()) ||
          t.album.toLowerCase().includes(filterQuery.toLowerCase())
      )
    : tracks;

  const totalDurationMs = tracks.reduce((acc, t) => acc + (t.durationMs || 0), 0);
  const totalMinutes = Math.round(totalDurationMs / 60000);

  const handlePlayAll = () => {
    if (activePlaylist) {
      void mediaControl.playPlaylist(activePlaylist.id, 0);
      onClose();
    }
  };

  const handlePlayTrack = (track: MediaTrack) => {
    void mediaControl.playTrack(track);
  };

  const handleRemoveTrack = (trackId: string, title: string) => {
    if (activePlaylist) {
      mediaControl.removeFromPlaylist(activePlaylist.id, trackId);
      setStatusMessage(`Removed "${title}" from "${activePlaylist.name}".`);
      setTimeout(() => setStatusMessage(null), 3000);
    }
  };

  const handleCreatePlaylistSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    const res = mediaControl.createPlaylist(newPlaylistName.trim());
    setSelectedId(res.playlist.id);
    setNewPlaylistName('');
    setIsCreatingPlaylist(false);
    setConfirmAction(null);
    setStatusMessage(`Created playlist "${res.playlist.name}".`);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const handleSaveRename = () => {
    if (activePlaylist && editNameText.trim()) {
      mediaControl.renamePlaylist(activePlaylist.id, editNameText.trim());
      setIsEditingName(false);
    }
  };

  const handleClearPlaylist = () => {
    if (!activePlaylist) return;
    mediaControl.clearPlaylist(activePlaylist.id);
    setConfirmAction(null);
    setStatusMessage(`Cleared all songs from "${activePlaylist.name}".`);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const handleDeletePlaylist = () => {
    if (!activePlaylist || playlists.length <= 1) return;
    mediaControl.deletePlaylist(activePlaylist.id);
    setConfirmAction(null);
    const remaining = playlists.filter((p) => p.id !== activePlaylist.id);
    if (remaining.length > 0) setSelectedId(remaining[0].id);
  };

  const handleAddSingleSongSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlaylist || !newSongTitle.trim()) return;
    const query = newSongArtist.trim() ? `${newSongTitle.trim()} ${newSongArtist.trim()}` : newSongTitle.trim();
    setIsBusy(true);
    try {
      await mediaControl.addSearchToPlaylist(activePlaylist.id, query);
      setNewSongTitle('');
      setNewSongArtist('');
      setIsAddingSong(false);
      setStatusMessage(`Added "${query}" to "${activePlaylist.name}".`);
    } finally {
      setIsBusy(false);
      setTimeout(() => setStatusMessage(null), 3000);
    }
  };

  const handleImportSongListSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlaylist || !pastedSongText.trim()) return;
    setIsBusy(true);
    setStatusMessage(`Importing & resolving song list into "${activePlaylist.name}"...`);
    try {
      const res = await mediaControl.importSongList(activePlaylist.id, pastedSongText);
      setStatusMessage(res.summary);
      setPastedSongText('');
      setIsPastingList(false);
    } catch {
      setStatusMessage('Error importing songs. Please check connection.');
    } finally {
      setIsBusy(false);
      setTimeout(() => setStatusMessage(null), 4000);
    }
  };

  const handleExportJson = () => {
    const jsonStr = mediaControl.exportPlaylistsJson();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${persona}_playlists_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('Exported all playlists to JSON backup.');
    setTimeout(() => setStatusMessage(null), 3000);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          {...hudBackdropMotion}
          onClick={onClose}
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md"
        >
          <motion.div
            {...hudModalMotion}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-5xl h-[86vh] flex flex-col rounded-2xl bg-[#06090f]/95 border border-[color-mix(in_srgb,var(--hud-accent)_32%,transparent)] shadow-[0_32px_96px_rgba(0,0,0,0.95),0_0_52px_color-mix(in_srgb,var(--hud-accent)_16%,transparent)] overflow-hidden origin-center"
            role="dialog"
            aria-label="Playlist Vault"
          >
            {/* Modal Top Header */}
            <header className="flex items-center justify-between px-5 py-3.5 border-b border-[color-mix(in_srgb,var(--hud-accent)_22%,transparent)] bg-[#04070c]/90">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-[2.5px] h-4 w-3.5 justify-center text-[var(--hud-accent)]">
                  <span className="w-[2.5px] h-3.5 rounded-full bg-[var(--hud-accent)] shadow-[0_0_8px_var(--hud-glow)]" />
                  <span className="w-[2.5px] h-4 rounded-full bg-[var(--hud-secondary)] shadow-[0_0_8px_var(--hud-glow)]" />
                  <span className="w-[2.5px] h-2 rounded-full bg-[var(--hud-accent)] shadow-[0_0_8px_var(--hud-glow)]" />
                </span>
                <div className="flex flex-col">
                  <span className="font-mono text-xs font-semibold tracking-[0.16em] uppercase text-[var(--hud-accent)]">
                    {theme.label} AUDIO MATRIX // PLAYLIST VAULT
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Safely saved in browser storage • Total Playlists: {playlists.length}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <label
                  className="px-2.5 py-1 rounded-lg text-xs font-mono text-slate-300 border border-[color-mix(in_srgb,var(--hud-accent)_24%,transparent)] hover:text-white hover:bg-[color-mix(in_srgb,var(--hud-accent)_12%,transparent)] transition-all cursor-pointer"
                  title="Import playlist JSON backup"
                >
                  Import JSON
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        const res = mediaControl.importPlaylistsJson(String(reader.result || ''));
                        setStatusMessage(res.summary);
                        setTimeout(() => setStatusMessage(null), 3500);
                      };
                      reader.readAsText(file);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="px-2.5 py-1 rounded-lg text-xs font-mono text-slate-300 border border-[color-mix(in_srgb,var(--hud-accent)_24%,transparent)] hover:text-white hover:bg-[color-mix(in_srgb,var(--hud-accent)_12%,transparent)] transition-all cursor-pointer"
                  title="Download playlist JSON backup"
                >
                  Backup JSON
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-7 w-7 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
                  aria-label="Close Playlist Vault"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            </header>

            {/* Status Toast Banner */}
            {statusMessage && (
              <div className="px-4 py-2 bg-[color-mix(in_srgb,var(--hud-accent)_16%,transparent)] border-b border-[color-mix(in_srgb,var(--hud-accent)_32%,transparent)] text-xs text-white flex items-center justify-between">
                <span>{statusMessage}</span>
                <span className="font-mono text-[10px] text-[var(--hud-accent)]">SAVED</span>
              </div>
            )}

            {/* Modal Main Body (2 Columns) */}
            <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
              {/* Left Column: Playlist Browser */}
              <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-[color-mix(in_srgb,var(--hud-accent)_18%,transparent)] bg-[#03050a]/75 p-3 flex flex-col gap-2 shrink-0">
                <div className="flex items-center justify-between pb-1">
                  <span className="font-mono text-[11px] text-slate-400 uppercase tracking-wider">
                    Your Playlists
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsCreatingPlaylist((v) => !v)}
                    className="px-2 py-0.5 rounded text-[11px] font-medium text-[var(--hud-accent)] border border-[color-mix(in_srgb,var(--hud-accent)_34%,transparent)] hover:bg-[color-mix(in_srgb,var(--hud-accent)_16%,transparent)] transition-all cursor-pointer"
                  >
                    + New Playlist
                  </button>
                </div>

                {isCreatingPlaylist && (
                  <form
                    onSubmit={handleCreatePlaylistSubmit}
                    className="flex flex-col gap-1.5 p-2 rounded-xl bg-[#070b14] border border-[color-mix(in_srgb,var(--hud-accent)_32%,transparent)]"
                  >
                    <input
                      type="text"
                      value={newPlaylistName}
                      onChange={(e) => setNewPlaylistName(e.target.value)}
                      placeholder="Playlist name..."
                      autoFocus
                      className="h-7 px-2.5 rounded-lg bg-black/50 border border-[color-mix(in_srgb,var(--hud-accent)_28%,transparent)] text-white text-xs outline-none focus:border-[var(--hud-accent)]"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setIsCreatingPlaylist(false);
                          setNewPlaylistName('');
                        }}
                        className="px-2 py-1 text-[11px] text-slate-400 hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-2.5 py-1 rounded-md bg-[color-mix(in_srgb,var(--hud-accent)_24%,transparent)] border border-[color-mix(in_srgb,var(--hud-accent)_42%,transparent)] text-white text-[11px] font-medium hover:bg-[color-mix(in_srgb,var(--hud-accent)_38%,transparent)] cursor-pointer"
                      >
                        Create
                      </button>
                    </div>
                  </form>
                )}

                <div className="flex-1 overflow-y-auto flex flex-col gap-1 pr-1">
                  {playlists.map((pl) => {
                    const isSelected = activePlaylist && activePlaylist.id === pl.id;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          setSelectedId(pl.id);
                          setIsEditingName(false);
                          setIsAddingSong(false);
                          setConfirmAction(null);
                        }}
                        className={`w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer flex flex-col gap-0.5 ${
                          isSelected
                            ? 'bg-[color-mix(in_srgb,var(--hud-accent)_18%,transparent)] border-[color-mix(in_srgb,var(--hud-accent)_42%,transparent)] text-white shadow-[0_0_16px_color-mix(in_srgb,var(--hud-accent)_20%,transparent)]'
                            : 'bg-white/[0.02] border-transparent text-slate-300 hover:bg-[color-mix(in_srgb,var(--hud-accent)_10%,transparent)] hover:text-white'
                        }`}
                      >
                        <span className="text-[13px] font-semibold truncate leading-tight">
                          {pl.name}
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono">
                          {pl.tracks.length} songs
                        </span>
                      </button>
                    );
                  })}
                </div>
              </aside>

              {/* Right Column: Selected Playlist Songs View */}
              <main className="flex-1 flex flex-col bg-[#05080f]/55 p-4 sm:p-5 overflow-hidden">
                {activePlaylist ? (
                  <>
                    {/* Playlist Header Banner */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[color-mix(in_srgb,var(--hud-accent)_18%,transparent)]">
                      <div className="min-w-0 flex-1">
                        {isEditingName ? (
                          <div className="flex items-center gap-2 max-w-md">
                            <input
                              type="text"
                              value={editNameText}
                              onChange={(e) => setEditNameText(e.target.value)}
                              className="h-8 px-3 rounded-lg bg-black/60 border border-[color-mix(in_srgb,var(--hud-accent)_50%,transparent)] text-white text-sm outline-none w-full"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={handleSaveRename}
                              className="h-8 px-3 rounded-lg bg-[color-mix(in_srgb,var(--hud-accent)_30%,transparent)] text-white text-xs font-medium hover:bg-[color-mix(in_srgb,var(--hud-accent)_45%,transparent)] cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsEditingName(false)}
                              className="h-8 px-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2.5">
                            <h2 className="text-xl font-bold text-white tracking-tight truncate m-0">
                              {activePlaylist.name}
                            </h2>
                            <button
                              type="button"
                              onClick={() => {
                                setEditNameText(activePlaylist.name);
                                setIsEditingName(true);
                              }}
                              className="text-xs text-slate-400 hover:text-[var(--hud-accent)] cursor-pointer inline-flex items-center gap-1 transition-colors"
                              title="Rename playlist"
                            >
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 20h9" />
                                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                              </svg>
                              <span>Rename</span>
                            </button>
                          </div>
                        )}

                        <p className="text-xs text-slate-400 mt-1 m-0">
                          {activePlaylist.description || `Curated ${theme.label} Audio Matrix Playlist`} •{' '}
                          <span className="text-[var(--hud-accent)] font-mono">{tracks.length} songs</span> •{' '}
                          <span className="text-[var(--hud-accent)] font-mono">~{totalMinutes} mins total</span>
                        </p>
                      </div>

                      {/* Top Action Buttons */}
                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        <button
                          type="button"
                          onClick={handlePlayAll}
                          disabled={tracks.length === 0}
                          className="px-3.5 py-1.5 rounded-lg bg-[var(--hud-accent)] text-[#04070d] text-xs font-semibold hover:brightness-110 shadow-[0_0_18px_color-mix(in_srgb,var(--hud-accent)_42%,transparent)] transition-all cursor-pointer disabled:opacity-40 inline-flex items-center gap-1.5"
                        >
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
                            <polygon points="6 4 20 12 6 20 6 4" />
                          </svg>
                          <span>Play All</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (activePlaylist) {
                              void mediaControl.playPlaylistShuffled(activePlaylist.id);
                              onClose();
                            }
                          }}
                          disabled={tracks.length === 0}
                          className="px-3 py-1.5 rounded-lg bg-[color-mix(in_srgb,var(--hud-accent)_16%,transparent)] border border-[color-mix(in_srgb,var(--hud-accent)_36%,transparent)] text-[var(--hud-accent)] text-xs font-medium hover:bg-[color-mix(in_srgb,var(--hud-accent)_26%,transparent)] transition-all cursor-pointer disabled:opacity-40 inline-flex items-center gap-1.5"
                          title="Shuffle and play this playlist"
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="16 3 21 3 21 8" />
                            <line x1="4" y1="20" x2="21" y2="3" />
                            <polyline points="21 16 21 21 16 21" />
                            <line x1="15" y1="15" x2="21" y2="21" />
                            <line x1="4" y1="4" x2="9" y2="9" />
                          </svg>
                          <span>Shuffle</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setIsPastingList(!isPastingList);
                            setIsAddingSong(false);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[color-mix(in_srgb,var(--hud-accent)_20%,transparent)] border border-[color-mix(in_srgb,var(--hud-accent)_40%,transparent)] text-white text-xs font-medium hover:bg-[color-mix(in_srgb,var(--hud-accent)_32%,transparent)] transition-all cursor-pointer inline-flex items-center gap-1.5"
                          title="Paste multiple songs or full tracklist"
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                            <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
                          </svg>
                          <span>Paste List</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setIsAddingSong(!isAddingSong)}
                          className="px-3 py-1.5 rounded-lg border border-[color-mix(in_srgb,var(--hud-accent)_26%,transparent)] text-slate-300 text-xs hover:text-white hover:bg-white/5 transition-all cursor-pointer"
                        >
                          + Add Song
                        </button>

                        {confirmAction === 'clear' ? (
                          <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#ff8585]/10 border border-[#ff8585]/30">
                            <span className="text-[11px] text-[#ffb3b3]">Clear all?</span>
                            <button
                              type="button"
                              onClick={handleClearPlaylist}
                              className="text-[11px] font-semibold text-[#ff6b6b] hover:text-white cursor-pointer"
                            >
                              Yes
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction(null)}
                              className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmAction('clear')}
                            disabled={tracks.length === 0}
                            className="px-2 py-1.5 rounded-lg text-xs text-slate-400 hover:text-[#ff8585] transition-colors cursor-pointer disabled:opacity-30"
                            title="Clear all tracks"
                          >
                            Clear
                          </button>
                        )}

                        {playlists.length > 1 &&
                          (confirmAction === 'delete' ? (
                            <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#ff6b6b]/15 border border-[#ff6b6b]/40">
                              <span className="text-[11px] text-[#ffb3b3]">Delete?</span>
                              <button
                                type="button"
                                onClick={handleDeletePlaylist}
                                className="text-[11px] font-semibold text-[#ff6b6b] hover:text-white cursor-pointer"
                              >
                                Yes
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmAction(null)}
                                className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmAction('delete')}
                              className="px-2 py-1.5 rounded-lg text-xs text-slate-400 hover:text-[#ff6b6b] transition-colors cursor-pointer"
                              title="Delete playlist"
                            >
                              Delete
                            </button>
                          ))}
                      </div>
                    </div>

                    {/* Inline Paste Multiple Songs Form */}
                    {isPastingList && (
                      <form
                        onSubmit={handleImportSongListSubmit}
                        className="p-3.5 my-3 rounded-xl bg-[#070b14] border border-[color-mix(in_srgb,var(--hud-accent)_35%,transparent)] flex flex-col gap-2.5 animate-in fade-in"
                      >
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] font-mono text-[var(--hud-accent)] uppercase tracking-wider">
                            Paste Multiple Songs (10, 50, 100, 200+ songs at once):
                          </label>
                          <span className="text-[10.5px] font-mono text-slate-400">
                            {pastedSongText.split(/\r?\n/).filter((l) => l.trim()).length} songs detected
                          </span>
                        </div>
                        <textarea
                          value={pastedSongText}
                          onChange={(e) => setPastedSongText(e.target.value)}
                          rows={5}
                          placeholder={`Paste your song list here (one per line, e.g.):\nQueen - Bohemian Rhapsody\nEagles - Hotel California\nLed Zeppelin - Stairway to Heaven\nAC/DC - Thunderstruck\nGuns N' Roses - Sweet Child O' Mine`}
                          className="w-full p-2.5 rounded-lg bg-black/60 border border-[color-mix(in_srgb,var(--hud-accent)_30%,transparent)] text-white text-xs font-mono outline-none focus:border-[var(--hud-accent)] resize-y"
                          autoFocus
                        />
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-400">
                            Accepts "Artist - Title", "Title by Artist", or bare song names. {theme.label} automatically resolves album covers & metadata.
                          </span>
                          <div className="flex items-center gap-2 self-end sm:self-auto">
                            <button
                              type="submit"
                              disabled={isBusy || !pastedSongText.trim()}
                              className="h-8 px-4 rounded-lg bg-[var(--hud-accent)] text-[#04070d] text-xs font-semibold hover:brightness-110 cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? 'Importing…' : 'Import All Songs'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsPastingList(false)}
                              className="h-8 px-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </form>
                    )}

                    {/* Inline Single Track Add Form */}
                    {isAddingSong && (
                      <form
                        onSubmit={handleAddSingleSongSubmit}
                        className="p-3 my-3 rounded-xl bg-[#070b14] border border-[color-mix(in_srgb,var(--hud-accent)_30%,transparent)] grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto_auto] gap-2 items-center animate-in fade-in"
                      >
                        <input
                          type="text"
                          value={newSongTitle}
                          onChange={(e) => setNewSongTitle(e.target.value)}
                          placeholder="Song title (e.g. Back in Black)..."
                          className="h-8 px-3 rounded-lg bg-black/60 border border-[color-mix(in_srgb,var(--hud-accent)_30%,transparent)] text-white text-xs outline-none focus:border-[var(--hud-accent)]"
                          autoFocus
                        />
                        <input
                          type="text"
                          value={newSongArtist}
                          onChange={(e) => setNewSongArtist(e.target.value)}
                          placeholder="Artist (e.g. AC/DC)..."
                          className="h-8 px-3 rounded-lg bg-black/60 border border-[color-mix(in_srgb,var(--hud-accent)_30%,transparent)] text-white text-xs outline-none focus:border-[var(--hud-accent)]"
                        />
                        <button
                          type="submit"
                          disabled={isBusy}
                          className="h-8 px-3.5 rounded-lg bg-[color-mix(in_srgb,var(--hud-accent)_28%,transparent)] border border-[color-mix(in_srgb,var(--hud-accent)_48%,transparent)] text-white text-xs font-medium hover:bg-[color-mix(in_srgb,var(--hud-accent)_44%,transparent)] cursor-pointer"
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsAddingSong(false)}
                          className="h-8 px-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                      </form>
                    )}

                    {/* Filter and Search Bar */}
                    <div className="my-3 flex items-center justify-between gap-3">
                      <div className="relative flex-1 max-w-sm">
                        <input
                          type="text"
                          value={filterQuery}
                          onChange={(e) => setFilterQuery(e.target.value)}
                          placeholder="Search songs or artists in this playlist..."
                          className="h-8 w-full pl-8 pr-3 rounded-lg bg-black/45 border border-[color-mix(in_srgb,var(--hud-accent)_22%,transparent)] text-xs text-white outline-none focus:border-[color-mix(in_srgb,var(--hud-accent)_55%,transparent)]"
                        />
                        <svg
                          className="absolute left-2.5 top-2.5 text-slate-500"
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <circle cx="11" cy="11" r="8" />
                          <line x1="21" y1="21" x2="16.65" y2="16.65" />
                        </svg>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400">
                        Showing {filteredTracks.length} of {tracks.length}
                      </span>
                    </div>

                    {/* Scrollable Songs Table */}
                    <div className="flex-1 overflow-y-auto border border-[color-mix(in_srgb,var(--hud-accent)_18%,transparent)] rounded-xl bg-[#03050a]/65">
                      {filteredTracks.length === 0 ? (
                        <div className="h-48 flex flex-col items-center justify-center text-center p-6 text-slate-400 gap-2">
                          <p className="text-sm m-0">No songs found in this playlist.</p>
                          <button
                            type="button"
                            onClick={() => setIsPastingList(true)}
                            className="px-3 py-1.5 rounded-lg bg-[color-mix(in_srgb,var(--hud-accent)_18%,transparent)] text-[var(--hud-accent)] text-xs font-mono border border-[color-mix(in_srgb,var(--hud-accent)_38%,transparent)] hover:bg-[color-mix(in_srgb,var(--hud-accent)_28%,transparent)] cursor-pointer inline-flex items-center gap-1.5"
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                              <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
                            </svg>
                            <span>Paste a song list to add tracks</span>
                          </button>
                        </div>
                      ) : (
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-[color-mix(in_srgb,var(--hud-accent)_16%,transparent)] text-slate-400 font-mono text-[10.5px] uppercase">
                              <th className="py-2.5 px-3 w-10 text-center">#</th>
                              <th className="py-2.5 px-3">Title & Artist</th>
                              <th className="py-2.5 px-3 hidden sm:table-cell">Album</th>
                              <th className="py-2.5 px-3 w-16 text-right font-mono">Time</th>
                              <th className="py-2.5 px-3 w-20 text-center">Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredTracks.map((t, idx) => (
                              <tr
                                key={t.id || idx}
                                className="group border-b border-white/[0.04] hover:bg-[color-mix(in_srgb,var(--hud-accent)_8%,transparent)] transition-colors"
                              >
                                <td className="py-2 px-3 text-center text-slate-500 font-mono tabular-nums text-[11px]">
                                  {idx + 1}
                                </td>

                                <td className="py-2 px-3">
                                  <div className="flex items-center gap-3 min-w-0">
                                    {/* Real Song Cover Artwork */}
                                    <div className="w-10 h-10 rounded-md overflow-hidden bg-white/[0.04] border border-[color-mix(in_srgb,var(--hud-accent)_22%,transparent)] shrink-0 flex items-center justify-center">
                                      {t.albumArt ? (
                                        <img
                                          src={t.albumArt}
                                          alt={t.title}
                                          className="w-full h-full object-cover"
                                          loading="lazy"
                                        />
                                      ) : (
                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--hud-accent)" strokeWidth="1.7">
                                          <circle cx="12" cy="12" r="10" />
                                          <circle cx="12" cy="12" r="3" />
                                        </svg>
                                      )}
                                    </div>

                                    <div className="min-w-0 flex flex-col">
                                      <span className="text-white font-medium truncate text-[12.5px]">
                                        {t.title}
                                      </span>
                                      <span className="text-slate-400 truncate text-[11px]">
                                        {t.artist}
                                      </span>
                                    </div>
                                  </div>
                                </td>

                                <td className="py-2 px-3 text-slate-400 truncate max-w-[180px] hidden sm:table-cell text-[11.5px]">
                                  {t.album || 'Single'}
                                </td>

                                <td className="py-2 px-3 text-right text-slate-500 font-mono tabular-nums text-[11px]">
                                  {formatDuration(t.durationMs / 1000)}
                                </td>

                                <td className="py-2 px-3 text-center">
                                  <div className="flex items-center justify-center gap-1">
                                    {!filterQuery.trim() && activePlaylist && (
                                      <>
                                        <button
                                          type="button"
                                          disabled={idx === 0}
                                          onClick={() => mediaControl.moveTrackInPlaylist(activePlaylist.id, idx, idx - 1)}
                                          className="w-5 h-5 rounded text-slate-500 hover:text-[var(--hud-accent)] disabled:opacity-20 flex items-center justify-center transition-colors cursor-pointer opacity-0 group-hover:opacity-100"
                                          title="Move up"
                                          aria-label={`Move ${t.title} up`}
                                        >
                                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                            <polyline points="18 15 12 9 6 15" />
                                          </svg>
                                        </button>
                                        <button
                                          type="button"
                                          disabled={idx === filteredTracks.length - 1}
                                          onClick={() => mediaControl.moveTrackInPlaylist(activePlaylist.id, idx, idx + 1)}
                                          className="w-5 h-5 rounded text-slate-500 hover:text-[var(--hud-accent)] disabled:opacity-20 flex items-center justify-center transition-colors cursor-pointer opacity-0 group-hover:opacity-100"
                                          title="Move down"
                                          aria-label={`Move ${t.title} down`}
                                        >
                                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                            <polyline points="6 9 12 15 18 9" />
                                          </svg>
                                        </button>
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handlePlayTrack(t)}
                                      className="w-6 h-6 rounded-full bg-[color-mix(in_srgb,var(--hud-accent)_22%,transparent)] hover:bg-[var(--hud-accent)] text-[var(--hud-accent)] hover:text-[#04070d] flex items-center justify-center transition-colors cursor-pointer"
                                      title="Play song"
                                      aria-label={`Play ${t.title}`}
                                    >
                                      <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                                        <polygon points="6 4 20 12 6 20 6 4" />
                                      </svg>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleRemoveTrack(t.id, t.title)}
                                      className="w-6 h-6 rounded-full text-slate-500 hover:text-[#ff8585] hover:bg-[#ff8585]/15 flex items-center justify-center transition-colors cursor-pointer opacity-0 group-hover:opacity-100"
                                      title="Remove song"
                                      aria-label={`Remove ${t.title}`}
                                    >
                                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <line x1="18" y1="6" x2="6" y2="18" />
                                        <line x1="6" y1="6" x2="18" y2="18" />
                                      </svg>
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="h-full flex items-center justify-center text-slate-400">
                    Select or create a playlist on the left.
                  </div>
                )}
              </main>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
