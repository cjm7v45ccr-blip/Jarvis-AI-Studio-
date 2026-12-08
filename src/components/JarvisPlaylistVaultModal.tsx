// J.A.R.V.I.S. Obsidian Audio Matrix Playlist Vault & Library Modal
import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { mediaControl, type Playlist, type MediaTrack } from '../engine/mediaControl';
import { hudBackdropMotion, hudModalMotion } from '../engine/hudMotion';

interface JarvisPlaylistVaultModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPlaylistId?: string;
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
}: JarvisPlaylistVaultModalProps) {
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
    a.download = `jarvis_playlists_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('Exported all playlists to JSON backup.');
    setTimeout(() => setStatusMessage(null), 3000);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          {...hudBackdropMotion}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md"
        >
          <motion.div
            {...hudModalMotion}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-5xl h-[86vh] flex flex-col rounded-2xl bg-[#060c14]/95 border border-[#38d9f5]/30 shadow-[0_32px_96px_rgba(0,0,0,0.95),0_0_48px_rgba(56,217,245,0.15)] overflow-hidden origin-center"
            role="dialog"
            aria-label="Playlist Vault"
          >
        {/* Modal Top Header */}
        <header className="flex items-center justify-between px-5 py-3.5 border-b border-[#38d9f5]/20 bg-[#04080e]/90">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-[2.5px] h-4 w-3.5 justify-center text-[#38d9f5]">
              <span className="w-[2.5px] h-3.5 rounded-full bg-[#38d9f5] shadow-[0_0_8px_rgba(56,217,245,0.5)]" />
              <span className="w-[2.5px] h-4 rounded-full bg-[#6cf0ff] shadow-[0_0_8px_rgba(56,217,245,0.5)]" />
              <span className="w-[2.5px] h-2 rounded-full bg-[#38d9f5] shadow-[0_0_8px_rgba(56,217,245,0.5)]" />
            </span>
            <div className="flex flex-col">
              <span className="font-mono text-xs font-semibold tracking-[0.16em] uppercase text-[#7ceeff]">
                J.A.R.V.I.S. AUDIO MATRIX // PLAYLIST VAULT
              </span>
              <span className="text-[11px] text-[#7aa2b8]">
                Safely saved in browser storage • Total Playlists: {playlists.length}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label
              className="px-2.5 py-1 rounded-lg text-xs font-mono text-[#a8c7d8] border border-[#38d9f5]/20 hover:text-white hover:bg-[#38d9f5]/10 transition-all cursor-pointer"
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
              className="px-2.5 py-1 rounded-lg text-xs font-mono text-[#a8c7d8] border border-[#38d9f5]/20 hover:text-white hover:bg-[#38d9f5]/10 transition-all cursor-pointer"
              title="Download playlist JSON backup"
            >
              Backup JSON
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-7 w-7 rounded-lg text-[#7aa2b8] hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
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
          <div className="px-4 py-2 bg-[#38d9f5]/15 border-b border-[#38d9f5]/30 text-xs text-[#baf8ff] flex items-center justify-between">
            <span>{statusMessage}</span>
            <span className="font-mono text-[10px] text-[#7ceeff]">SAVED</span>
          </div>
        )}

        {/* Modal Main Body (2 Columns) */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          {/* Left Column: Playlist Browser */}
          <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-[#38d9f5]/15 bg-[#03060a]/70 p-3 flex flex-col gap-2 shrink-0">
            <div className="flex items-center justify-between pb-1">
              <span className="font-mono text-[11px] text-[#5d7c8f] uppercase tracking-wider">
                Your Playlists
              </span>
              <button
                type="button"
                onClick={() => setIsCreatingPlaylist((v) => !v)}
                className="px-2 py-0.5 rounded text-[11px] font-medium text-[#38d9f5] border border-[#38d9f5]/30 hover:bg-[#38d9f5]/15 transition-all cursor-pointer"
              >
                + New Playlist
              </button>
            </div>

            {isCreatingPlaylist && (
              <form onSubmit={handleCreatePlaylistSubmit} className="flex flex-col gap-1.5 p-2 rounded-xl bg-[#06101c] border border-[#38d9f5]/30">
                <input
                  type="text"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder="Playlist name..."
                  autoFocus
                  className="h-7 px-2.5 rounded-lg bg-black/50 border border-[#38d9f5]/25 text-white text-xs outline-none focus:border-[#38d9f5]"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreatingPlaylist(false);
                      setNewPlaylistName('');
                    }}
                    className="px-2 py-1 text-[11px] text-[#7aa2b8] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded-md bg-[#38d9f5]/25 border border-[#38d9f5]/40 text-[#dffcff] text-[11px] font-medium hover:bg-[#38d9f5]/40 cursor-pointer"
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
                        ? 'bg-[#38d9f5]/20 border-[#38d9f5]/40 text-white shadow-[0_0_14px_rgba(56,217,245,0.2)]'
                        : 'bg-[#06101a]/50 border-transparent text-[#9ec1d5] hover:bg-[#38d9f5]/08 hover:text-white'
                    }`}
                  >
                    <span className="text-[13px] font-semibold truncate leading-tight">
                      {pl.name}
                    </span>
                    <span className="text-[11px] text-[#7aa2b8] font-mono">
                      {pl.tracks.length} songs
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Right Column: Selected Playlist Songs View */}
          <main className="flex-1 flex flex-col bg-[#050b12]/50 p-4 sm:p-5 overflow-hidden">
            {activePlaylist ? (
              <>
                {/* Playlist Header Banner */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#38d9f5]/15">
                  <div className="min-w-0 flex-1">
                    {isEditingName ? (
                      <div className="flex items-center gap-2 max-w-md">
                        <input
                          type="text"
                          value={editNameText}
                          onChange={(e) => setEditNameText(e.target.value)}
                          className="h-8 px-3 rounded-lg bg-black/60 border border-[#38d9f5]/50 text-white text-sm outline-none w-full"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={handleSaveRename}
                          className="h-8 px-3 rounded-lg bg-[#38d9f5]/30 text-white text-xs font-medium hover:bg-[#38d9f5]/50 cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsEditingName(false)}
                          className="h-8 px-2 text-xs text-[#7aa2b8] hover:text-white cursor-pointer"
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
                          className="text-xs text-[#7aa2b8] hover:text-[#38d9f5] cursor-pointer inline-flex items-center gap-1"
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

                    <p className="text-xs text-[#7aa2b8] mt-1 m-0">
                      {activePlaylist.description || 'Curated Stark Audio Matrix Playlist'} •{' '}
                      <span className="text-[#a5f3fc] font-mono">{tracks.length} songs</span> •{' '}
                      <span className="text-[#a5f3fc] font-mono">~{totalMinutes} mins total</span>
                    </p>
                  </div>

                  {/* Top Action Buttons */}
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={handlePlayAll}
                      disabled={tracks.length === 0}
                      className="px-3.5 py-1.5 rounded-lg bg-[#38d9f5] text-[#03121a] text-xs font-semibold hover:bg-[#5ce3fa] shadow-[0_0_16px_rgba(56,217,245,0.4)] transition-all cursor-pointer disabled:opacity-40 inline-flex items-center gap-1.5"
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
                      className="px-3 py-1.5 rounded-lg bg-[#38d9f5]/15 border border-[#38d9f5]/35 text-[#7ceeff] text-xs font-medium hover:bg-[#38d9f5]/25 transition-all cursor-pointer disabled:opacity-40 inline-flex items-center gap-1.5"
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
                      className="px-3 py-1.5 rounded-lg bg-[#38d9f5]/20 border border-[#38d9f5]/40 text-[#dffcff] text-xs font-medium hover:bg-[#38d9f5]/35 transition-all cursor-pointer inline-flex items-center gap-1.5"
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
                      className="px-3 py-1.5 rounded-lg border border-[#38d9f5]/25 text-[#7aa2b8] text-xs hover:text-white hover:bg-white/5 transition-all cursor-pointer"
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
                          className="text-[11px] text-[#7aa2b8] hover:text-white cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmAction('clear')}
                        disabled={tracks.length === 0}
                        className="px-2 py-1.5 rounded-lg text-xs text-[#7aa2b8] hover:text-[#ff8585] transition-colors cursor-pointer disabled:opacity-30"
                        title="Clear all tracks"
                      >
                        Clear
                      </button>
                    )}

                    {playlists.length > 1 && (
                      confirmAction === 'delete' ? (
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
                            className="text-[11px] text-[#7aa2b8] hover:text-white cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmAction('delete')}
                          className="px-2 py-1.5 rounded-lg text-xs text-[#7aa2b8] hover:text-[#ff6b6b] transition-colors cursor-pointer"
                          title="Delete playlist"
                        >
                          Delete
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Inline Paste Multiple Songs Form */}
                {isPastingList && (
                  <form
                    onSubmit={handleImportSongListSubmit}
                    className="p-3.5 my-3 rounded-xl bg-[#06101c] border border-[#38d9f5]/35 flex flex-col gap-2.5 animate-in fade-in"
                  >
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-mono text-[#7ceeff] uppercase tracking-wider">
                        Paste Multiple Songs (10, 50, 100, 200+ songs at once):
                      </label>
                      <span className="text-[10.5px] font-mono text-[#7aa2b8]">
                        {pastedSongText.split(/\r?\n/).filter((l) => l.trim()).length} songs detected
                      </span>
                    </div>
                    <textarea
                      value={pastedSongText}
                      onChange={(e) => setPastedSongText(e.target.value)}
                      rows={5}
                      placeholder={`Paste your song list here (one per line, e.g.):\nQueen - Bohemian Rhapsody\nEagles - Hotel California\nLed Zeppelin - Stairway to Heaven\nAC/DC - Thunderstruck\nGuns N' Roses - Sweet Child O' Mine`}
                      className="w-full p-2.5 rounded-lg bg-black/60 border border-[#38d9f5]/30 text-white text-xs font-mono outline-none focus:border-[#38d9f5] resize-y"
                      autoFocus
                    />
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="text-[11px] text-[#7aa2b8]">
                        Accepts "Artist - Title", "Title by Artist", or bare song names. J.A.R.V.I.S. automatically resolves album covers & metadata.
                      </span>
                      <div className="flex items-center gap-2 self-end sm:self-auto">
                        <button
                          type="submit"
                          disabled={isBusy || !pastedSongText.trim()}
                          className="h-8 px-4 rounded-lg bg-[#38d9f5] text-[#03121a] text-xs font-semibold hover:bg-[#5ce3fa] cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? 'Importing…' : 'Import All Songs'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsPastingList(false)}
                          className="h-8 px-2 text-xs text-[#7aa2b8] hover:text-white cursor-pointer"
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
                    className="p-3 my-3 rounded-xl bg-[#06101c] border border-[#38d9f5]/30 grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto_auto] gap-2 items-center animate-in fade-in"
                  >
                    <input
                      type="text"
                      value={newSongTitle}
                      onChange={(e) => setNewSongTitle(e.target.value)}
                      placeholder="Song title (e.g. Back in Black)..."
                      className="h-8 px-3 rounded-lg bg-black/60 border border-[#38d9f5]/30 text-white text-xs outline-none"
                      autoFocus
                    />
                    <input
                      type="text"
                      value={newSongArtist}
                      onChange={(e) => setNewSongArtist(e.target.value)}
                      placeholder="Artist (e.g. AC/DC)..."
                      className="h-8 px-3 rounded-lg bg-black/60 border border-[#38d9f5]/30 text-white text-xs outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="h-8 px-3.5 rounded-lg bg-[#38d9f5]/30 border border-[#38d9f5]/50 text-white text-xs font-medium hover:bg-[#38d9f5]/50 cursor-pointer"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingSong(false)}
                      className="h-8 px-2 text-xs text-[#7aa2b8] hover:text-white cursor-pointer"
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
                      className="h-8 w-full pl-8 pr-3 rounded-lg bg-black/40 border border-[#38d9f5]/20 text-xs text-white outline-none focus:border-[#38d9f5]/50"
                    />
                    <svg
                      className="absolute left-2.5 top-2.5 text-[#5d7c8f]"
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
                  <span className="text-[11px] font-mono text-[#5d7c8f]">
                    Showing {filteredTracks.length} of {tracks.length}
                  </span>
                </div>

                {/* Scrollable Songs Table */}
                <div className="flex-1 overflow-y-auto border border-[#38d9f5]/15 rounded-xl bg-[#03070d]/60">
                  {filteredTracks.length === 0 ? (
                    <div className="h-48 flex flex-col items-center justify-center text-center p-6 text-[#5d7c8f] gap-2">
                      <p className="text-sm m-0">No songs found in this playlist.</p>
                      <button
                        type="button"
                        onClick={() => setIsPastingList(true)}
                        className="px-3 py-1.5 rounded-lg bg-[#38d9f5]/20 text-[#7ceeff] text-xs font-mono border border-[#38d9f5]/40 hover:bg-[#38d9f5]/30 cursor-pointer inline-flex items-center gap-1.5"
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
                        <tr className="border-b border-[#38d9f5]/15 text-[#5d7c8f] font-mono text-[10.5px] uppercase">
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
                            className="group border-b border-white/[0.04] hover:bg-[#38d9f5]/[0.06] transition-colors"
                          >
                            <td className="py-2 px-3 text-center text-[#5d7c8f] font-mono tabular-nums text-[11px]">
                              {idx + 1}
                            </td>

                            <td className="py-2 px-3">
                              <div className="flex items-center gap-3 min-w-0">
                                {/* Real Song Cover Artwork */}
                                <div className="w-10 h-10 rounded-md overflow-hidden bg-[#0c202b] border border-[#38d9f5]/20 shrink-0 flex items-center justify-center">
                                  {t.albumArt ? (
                                    <img
                                      src={t.albumArt}
                                      alt={t.title}
                                      className="w-full h-full object-cover"
                                      loading="lazy"
                                    />
                                  ) : (
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#38d9f5" strokeWidth="1.7">
                                      <circle cx="12" cy="12" r="10" />
                                      <circle cx="12" cy="12" r="3" />
                                    </svg>
                                  )}
                                </div>

                                <div className="min-w-0 flex flex-col">
                                  <span className="text-white font-medium truncate text-[12.5px]">
                                    {t.title}
                                  </span>
                                  <span className="text-[#7aa2b8] truncate text-[11px]">
                                    {t.artist}
                                  </span>
                                </div>
                              </div>
                            </td>

                            <td className="py-2 px-3 text-[#7aa2b8] truncate max-w-[180px] hidden sm:table-cell text-[11.5px]">
                              {t.album || 'Single'}
                            </td>

                            <td className="py-2 px-3 text-right text-[#5d7c8f] font-mono tabular-nums text-[11px]">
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
                                      className="w-5 h-5 rounded text-[#5d7c8f] hover:text-[#7ceeff] disabled:opacity-20 flex items-center justify-center transition-colors cursor-pointer opacity-0 group-hover:opacity-100"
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
                                      className="w-5 h-5 rounded text-[#5d7c8f] hover:text-[#7ceeff] disabled:opacity-20 flex items-center justify-center transition-colors cursor-pointer opacity-0 group-hover:opacity-100"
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
                                  className="w-6 h-6 rounded-full bg-[#38d9f5]/20 hover:bg-[#38d9f5] text-[#baf8ff] hover:text-[#03121a] flex items-center justify-center transition-colors cursor-pointer"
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
                                  className="w-6 h-6 rounded-full text-[#5d7c8f] hover:text-[#ff8585] hover:bg-[#ff8585]/15 flex items-center justify-center transition-colors cursor-pointer opacity-0 group-hover:opacity-100"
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
              <div className="h-full flex items-center justify-center text-[#7aa2b8]">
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
