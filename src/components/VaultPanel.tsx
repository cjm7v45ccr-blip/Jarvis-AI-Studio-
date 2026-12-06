import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  CheckSquare,
  Copy,
  Download,
  FileCode,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Plus,
  Save,
  Search,
  Send,
  Sparkles,
  Square as SquareIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { DownloadableFile, VaultFolder, VaultItem } from '../types/jarvis';
import { triggerBrowserDownload } from '../engine/toolExecutor';
import { soundFx } from '../engine/soundFx';
import { ModernAIMessage } from './smart-ui/MarkdownMessage';

interface VaultPanelProps {
  items: VaultItem[];
  downloads: DownloadableFile[];
  selectedItemId: string | null;
  uploadingFiles: boolean;
  onSelectItem: (item: VaultItem) => void;
  onUploadFiles: (files: FileList) => void;
  onSaveItem: (item: VaultItem) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onCreateNote: (folder: VaultFolder, title: string, content: string) => Promise<void>;
  onNavigateWikilink: (linkName: string) => void;
  onAttachToChat?: (items: VaultItem[]) => void;
  onOpenInCode?: (item: VaultItem) => void;
}

type FileCategory = 'all' | 'notes' | 'pdf' | 'code' | 'sheet' | 'image';

const CATEGORIES: Array<{ id: FileCategory; label: string; icon: typeof Layers }> = [
  { id: 'all', label: 'All', icon: Layers },
  { id: 'notes', label: 'Notes', icon: Sparkles },
  { id: 'pdf', label: 'Docs', icon: FileText },
  { id: 'code', label: 'Code', icon: FileCode },
  { id: 'sheet', label: 'Data', icon: FileSpreadsheet },
  { id: 'image', label: 'Media', icon: ImageIcon },
];

function matchesFileCategory(item: VaultItem, cat: FileCategory): boolean {
  if (cat === 'all') return true;
  const ext = (item.ext || '').replace('.', '').toLowerCase();
  if (cat === 'pdf') {
    return ['pdf', 'doc', 'docx'].includes(ext) || Boolean(item.mimeType?.includes('pdf'));
  }
  if (cat === 'code') {
    return ['js', 'ts', 'tsx', 'jsx', 'py', 'html', 'htm', 'css', 'json', 'ino', 'c', 'cpp', 'h', 'rs', 'go', 'sh', 'sql', 'yaml', 'yml', 'xml', 'svg'].includes(ext);
  }
  if (cat === 'sheet') {
    return ['csv', 'xlsx', 'xls'].includes(ext) || Boolean(item.csvStats);
  }
  if (cat === 'image') {
    return (
      ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'heic', 'avif', 'mp4', 'webm', 'mov', 'mp3', 'wav', 'm4a'].includes(ext) ||
      Boolean(item.mimeType?.startsWith('image/') || item.mimeType?.startsWith('video/') || item.mimeType?.startsWith('audio/'))
    );
  }
  if (cat === 'notes') {
    return item.kind === 'note' || ext === 'md' || ext === 'txt';
  }
  return true;
}

function getFileTypeIcon(item: VaultItem) {
  const ext = (item.ext || '').replace('.', '').toLowerCase();
  if (['csv', 'xlsx', 'xls'].includes(ext) || item.csvStats) return FileSpreadsheet;
  if (['js', 'ts', 'tsx', 'jsx', 'py', 'html', 'css', 'json', 'ino', 'c', 'cpp', 'h', 'sh', 'sql'].includes(ext)) {
    return FileCode;
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext) || item.mimeType?.startsWith('image/')) {
    return ImageIcon;
  }
  if (item.kind === 'note' || ext === 'md') return Sparkles;
  return FileText;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function VaultPanel({
  items,
  downloads,
  selectedItemId,
  uploadingFiles,
  onSelectItem,
  onUploadFiles,
  onSaveItem,
  onDeleteItem,
  onCreateNote,
  onNavigateWikilink,
  onAttachToChat,
  onOpenInCode,
}: VaultPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeCategory, setActiveCategory] = useState<FileCategory>('all');
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [confirmSingleDelete, setConfirmSingleDelete] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [copiedContent, setCopiedContent] = useState(false);
  const [viewMode, setViewMode] = useState<'preview' | 'raw'>('preview');
  const [editing, setEditing] = useState(false);
  const [draftContent, setDraftContent] = useState('');
  const [creatingNote, setCreatingNote] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newFolder, setNewFolder] = useState<VaultFolder>('captures');
  const [newBody, setNewBody] = useState('');
  const [customCategories, setCustomCategories] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('jarvis_custom_categories');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [addingCategory, setAddingCategory] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');

  const allCategories = useMemo(() => {
    const base = ['captures', 'projects', 'study', 'routines'];
    const fromItems = items.map((i) => i.folder).filter((f) => f && f !== 'uploads');
    return Array.from(new Set([...base, ...customCategories, ...fromItems]));
  }, [customCategories, items]);

  const handleAddCustomCategory = () => {
    const slug = customCategoryInput
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
    if (!slug) return;
    if (!allCategories.includes(slug)) {
      const updated = [...customCategories, slug];
      setCustomCategories(updated);
      try {
        localStorage.setItem('jarvis_custom_categories', JSON.stringify(updated));
      } catch {}
    }
    setNewFolder(slug);
    setCustomCategoryInput('');
    setAddingCategory(false);
  };

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (!matchesFileCategory(item, activeCategory)) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q) ||
        (item.tags?.some((t) => t.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [items, activeCategory, query]);

  const activeItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? filteredItems[0] ?? null,
    [items, selectedItemId, filteredItems]
  );

  const toggleSelectId = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmBatchDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setConfirmBatchDelete(false);
    if (selectedIds.size === filteredItems.length && filteredItems.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map((i) => i.id)));
    }
  };

  const handleBatchAttach = () => {
    if (!onAttachToChat || selectedIds.size === 0) return;
    const selectedItems = items.filter((i) => selectedIds.has(i.id));
    onAttachToChat(selectedItems);
  };

  const handleBatchDelete = async () => {
    if (selectedIds.size === 0) return;
    for (const id of Array.from(selectedIds)) {
      await onDeleteItem(id);
    }
    setSelectedIds(new Set());
    setConfirmBatchDelete(false);
  };

  const handleStartEdit = () => {
    if (!activeItem) return;
    setDraftContent(activeItem.content);
    setEditing(true);
  };

  const handleSaveEdit = async () => {
    if (!activeItem) return;
    soundFx.play('target_lock');
    await onSaveItem({
      ...activeItem,
      content: draftContent,
      summary: draftContent.replace(/[#*_`[\]]/g, '').slice(0, 180) || activeItem.title,
    });
    setEditing(false);
  };

  const handleCopyContent = async () => {
    if (!activeItem?.content) return;
    try {
      await navigator.clipboard.writeText(activeItem.content);
      setCopiedContent(true);
      setTimeout(() => setCopiedContent(false), 1800);
    } catch {}
  };

  const handleDownloadActiveItem = () => {
    if (!activeItem) return;
    const ext = activeItem.ext || (activeItem.kind === 'note' ? '.md' : '.txt');
    const filename = activeItem.title.endsWith(ext) ? activeItem.title : `${activeItem.title}${ext}`;
    const blob = new Blob([activeItem.content], { type: activeItem.mimeType || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    soundFx.play('target_lock');
    await onCreateNote(newFolder, newTitle.trim(), newBody.trim() || `# ${newTitle.trim()}\n`);
    setNewTitle('');
    setNewBody('');
    setCreatingNote(false);
  };

  return (
    <div
      className="relative flex h-full w-full overflow-hidden bg-[#04070D] text-[#EEF4FC]"
      style={{
        backgroundImage:
          'radial-gradient(ellipse 80% 42% at 68% -8%, var(--hud-accent-soft) 0%, transparent 64%)',
      }}
    >
      {/* Left Holographic Directory Rail */}
      <aside
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setIsDraggingOver(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingOver(false);
          if (e.dataTransfer.files?.length) {
            onUploadFiles(e.dataTransfer.files);
          }
        }}
        className="relative flex w-[320px] lg:w-[356px] shrink-0 flex-col border-r border-white/[0.08] bg-[#050A14]/88 backdrop-blur-xl"
      >
        {/* Drag-over Holographic Ingestion Portal */}
        <AnimatePresence>
          {isDraggingOver && (
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              className="pointer-events-none absolute inset-2.5 z-30 flex flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed border-[var(--hud-accent)] bg-[#040B17]/94 backdrop-blur-md"
              style={{ boxShadow: 'inset 0 0 42px var(--hud-accent-soft)' }}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--hud-accent)]/18 border border-[var(--hud-accent)]/45 text-[var(--hud-accent)]">
                <Upload className="h-5 w-5" />
              </div>
              <span className="font-mono text-xs tracking-wide text-[#EEF5FD]">
                Drop files to ingest into Vault
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Top Directory Header */}
        <div className="border-b border-white/[0.08] px-4 pt-4 pb-3.5 bg-[#060C18]/80">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-mono text-[9.5px] tracking-[0.2em] uppercase text-[var(--hud-accent)]">
                Archive Core
              </div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <h2 className="font-display text-base font-semibold tracking-tight text-[#F2F7FD] truncate">
                  Neural Vault
                </h2>
                <span className="font-mono text-[11px] text-[#7D95B0] tabular-nums">
                  {items.length}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  soundFx.play('hud_click');
                  setCreatingNote(true);
                  setEditing(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-[11.5px] font-medium text-[#DCE8F6] hover:border-[var(--hud-accent)]/45 hover:bg-[var(--hud-accent)]/12 hover:text-white transition-all cursor-pointer"
                title="Create a new knowledge note"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                <span>Note</span>
              </button>
              <button
                type="button"
                disabled={uploadingFiles}
                onClick={() => {
                  soundFx.play('hud_click');
                  fileInputRef.current?.click();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--hud-accent)] px-2.5 py-1.5 text-[11.5px] font-semibold text-[#04070D] hover:brightness-110 disabled:opacity-50 transition-all cursor-pointer"
                style={{ boxShadow: '0 0 18px -4px var(--hud-accent-glow)' }}
                title="Upload documents, code, spreadsheets, or images"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{uploadingFiles ? 'Ingesting…' : 'Upload'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onUploadFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
                className="hidden"
              />
            </div>
          </div>

          {/* Search Input */}
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#647B95]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter files, tags, or content…"
              className="w-full rounded-xl border border-white/[0.09] bg-[#070E1C]/90 py-2 pr-8 pl-9 text-xs text-[#EEF5FD] placeholder:text-[#607791] focus:border-[var(--hud-accent)]/55 focus:outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#647B95] hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Category Filter Strip */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    soundFx.play('hud_click');
                    setActiveCategory(cat.id);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-all cursor-pointer ${
                    isActive
                      ? 'border border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/16 text-[var(--hud-accent)]'
                      : 'border border-transparent text-[#7D93AD] hover:bg-white/[0.05] hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>

          {/* Compact Selection / Batch Bar */}
          <div className="mt-2.5 flex items-center justify-between pt-2 border-t border-white/[0.06] text-[11px]">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="flex items-center gap-1.5 text-[#7c94aa] hover:text-white cursor-pointer transition-colors"
            >
              {selectedIds.size > 0 && selectedIds.size === filteredItems.length ? (
                <CheckSquare className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
              ) : (
                <SquareIcon className="h-3.5 w-3.5" />
              )}
              <span className="font-mono text-[10.5px] tabular-nums">
                {selectedIds.size > 0
                  ? `${selectedIds.size} selected`
                  : `${filteredItems.length} ${filteredItems.length === 1 ? 'item' : 'items'}`}
              </span>
            </button>

            {selectedIds.size > 0 && (
              <div className="flex items-center gap-1.5">
                {onAttachToChat && (
                  <button
                    type="button"
                    onClick={handleBatchAttach}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--hud-accent)]/15 border border-[var(--hud-accent)]/35 px-2 py-0.5 text-[11px] font-medium text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/25 transition-colors cursor-pointer"
                    title="Attach selected files to chat"
                  >
                    <Send className="h-2.5 w-2.5" />
                    <span>Attach</span>
                  </button>
                )}
                {confirmBatchDelete ? (
                  <div className="inline-flex items-center gap-1.5 rounded-md bg-rose-500/15 border border-rose-500/35 px-2 py-0.5 text-[11px]">
                    <span className="text-rose-200">Delete?</span>
                    <button
                      type="button"
                      onClick={() => void handleBatchDelete()}
                      className="font-semibold text-rose-300 hover:text-white cursor-pointer"
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBatchDelete(false)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmBatchDelete(true)}
                    className="inline-flex items-center gap-1 rounded-md bg-rose-500/10 border border-rose-500/20 px-2 py-0.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* File List */}
        <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-1 chat-scroll-area">
          {filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center gap-2">
              <FolderOpen className="h-7 w-7 text-[var(--hud-accent)]/40" />
              <p className="text-xs text-[#738AA5]">
                {query ? `No files matched "${query}".` : 'No files in this category yet.'}
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-1 text-[11px] font-medium text-[var(--hud-accent)] hover:underline cursor-pointer"
              >
                Upload or drop files here
              </button>
            </div>
          ) : (
            filteredItems.map((item) => {
              const selected = activeItem?.id === item.id && !creatingNote;
              const isChecked = selectedIds.has(item.id);
              const ext = (item.ext || '').replace('.', '').toUpperCase();
              const TypeIcon = getFileTypeIcon(item);

              return (
                <div
                  key={item.id}
                  onClick={() => {
                    soundFx.play('hud_click');
                    setCreatingNote(false);
                    setEditing(false);
                    setConfirmSingleDelete(false);
                    onSelectItem(item);
                  }}
                  className={`group relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition-all cursor-pointer border ${
                    selected
                      ? 'border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/[0.11] shadow-[0_0_20px_-8px_var(--hud-accent-soft)]'
                      : 'border-transparent hover:border-white/[0.07] hover:bg-white/[0.04]'
                  }`}
                >
                  {/* Illuminated Active Light-Bar */}
                  {selected && (
                    <span
                      className="absolute left-0 top-2 bottom-2 w-[2.5px] rounded-r-full bg-[var(--hud-accent)]"
                      style={{ boxShadow: '0 0 10px var(--hud-accent-glow)' }}
                    />
                  )}

                  <button
                    type="button"
                    onClick={(e) => toggleSelectId(item.id, e)}
                    className={`shrink-0 transition-colors cursor-pointer ${
                      isChecked
                        ? 'text-[var(--hud-accent)]'
                        : 'text-[#59708A] opacity-60 group-hover:opacity-100 hover:text-[var(--hud-accent)]'
                    }`}
                    aria-label={`Select ${item.title}`}
                  >
                    {isChecked ? (
                      <CheckSquare className="h-3.5 w-3.5" />
                    ) : (
                      <SquareIcon className="h-3.5 w-3.5" />
                    )}
                  </button>

                  <div
                    className={`h-8 w-8 shrink-0 rounded-lg border flex items-center justify-center overflow-hidden transition-colors ${
                      selected
                        ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/15 text-[var(--hud-accent)]'
                        : 'border-white/[0.08] bg-[#081020] text-[#7389A2]'
                    }`}
                  >
                    {item.previewDataUrl ? (
                      <img src={item.previewDataUrl} alt={item.title} className="h-full w-full object-cover" />
                    ) : (
                      <TypeIcon className="h-4 w-4" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className={`truncate text-xs font-medium ${selected ? 'text-white' : 'text-[#DCE8F6]'}`}>
                      {item.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[#68809B] font-mono tabular-nums">
                      <span className={selected ? 'text-[var(--hud-accent)]' : ''}>
                        {ext || (item.kind === 'upload' ? 'FILE' : 'MD')}
                      </span>
                      <span>·</span>
                      <span>{formatBytes(item.size)}</span>
                    </div>
                  </div>

                  {onAttachToChat && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        soundFx.play('hud_click');
                        onAttachToChat([item]);
                      }}
                      title="Attach to chat"
                      className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg text-[#758EA8] hover:bg-[var(--hud-accent)]/16 hover:text-[var(--hud-accent)] transition-all cursor-pointer"
                    >
                      <Send className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Downloads Tray */}
        {downloads.length > 0 && (
          <div className="border-t border-white/[0.07] px-3 py-2.5 bg-[#040913]/95">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-[#9cb5cb]">
              <span className="flex items-center gap-1.5 text-[var(--hud-accent)]">
                <Download className="h-3.5 w-3.5" />
                <span>Generated Artifacts</span>
              </span>
              <span className="font-mono tabular-nums text-[#6B849E]">{downloads.length}</span>
            </div>
            <div className="max-h-28 space-y-1 overflow-y-auto">
              {downloads.map((dl) => (
                <button
                  key={dl.id}
                  type="button"
                  onClick={() => triggerBrowserDownload(dl)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#07101c] px-2.5 py-1.5 text-left text-[11px] text-slate-300 hover:border-[var(--hud-accent)]/40 hover:text-white transition-all cursor-pointer"
                >
                  <span className="truncate font-mono">{dl.filename}</span>
                  <Download className="h-3 w-3 shrink-0 text-[var(--hud-accent)]" />
                </button>
              ))}
            </div>
          </div>
        )}
      </aside>

      {/* Right Holographic Document Stage */}
      <section className="flex flex-1 flex-col overflow-hidden bg-transparent">
        {creatingNote ? (
          <motion.form
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            onSubmit={handleCreateSubmit}
            className="flex h-full flex-col gap-4 p-6 lg:p-8 max-w-4xl mx-auto w-full"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
              <div>
                <div className="font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--hud-accent)]">
                  Vault Synthesis
                </div>
                <h3 className="mt-0.5 font-display text-lg font-semibold text-[#f0f6fc]">
                  New Knowledge Note
                </h3>
                <p className="text-xs text-[#758DA6] mt-0.5">
                  Saved to IndexedDB and linked directly into the 3D Knowledge Galaxy.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreatingNote(false)}
                className="rounded-lg border border-white/[0.09] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.05] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Note title..."
                autoFocus
                className="flex-1 rounded-xl border border-white/[0.09] bg-[#060D1A]/90 px-4 py-2.5 text-sm text-slate-100 placeholder:text-[#556d82] focus:border-[var(--hud-accent)]/55 focus:outline-none"
                required
              />
              <div className="flex items-center gap-2">
                <select
                  value={newFolder}
                  onChange={(e) => {
                    if (e.target.value === '__new__') {
                      setAddingCategory(true);
                    } else {
                      setNewFolder(e.target.value as VaultFolder);
                    }
                  }}
                  className="rounded-xl border border-white/[0.09] bg-[#060D1A]/90 px-3.5 py-2.5 text-xs font-mono text-slate-200 focus:border-[var(--hud-accent)]/55 focus:outline-none"
                >
                  {allCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}/
                    </option>
                  ))}
                  <option value="__new__">+ New category...</option>
                </select>
                {addingCategory && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={customCategoryInput}
                      onChange={(e) => setCustomCategoryInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomCategory();
                        } else if (e.key === 'Escape') {
                          setAddingCategory(false);
                        }
                      }}
                      placeholder="Category name..."
                      autoFocus
                      className="w-36 rounded-xl border border-[var(--hud-accent)]/45 bg-[#060D1A] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-[#556d82] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomCategory}
                      className="rounded-xl bg-[var(--hud-accent)]/20 border border-[var(--hud-accent)]/45 px-2.5 py-2 text-[11px] font-mono text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/30 cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>
            </div>

            <textarea
              value={newBody}
              onChange={(e) => setNewBody(e.target.value)}
              placeholder="Write markdown content. Use [[note-name]] to link nodes in the 3D Knowledge Galaxy..."
              className="jarvis-hud-plate flex-1 resize-none rounded-2xl p-5 font-mono text-xs leading-relaxed text-slate-200 placeholder:text-[#4e6478] focus:outline-none"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--hud-accent)] px-5 py-2.5 text-xs font-semibold text-[#04070D] hover:brightness-110 transition-all cursor-pointer"
                style={{ boxShadow: '0 0 22px -4px var(--hud-accent-glow)' }}
              >
                <Save className="h-3.5 w-3.5" />
                <span>Save to Vault</span>
              </button>
            </div>
          </motion.form>
        ) : activeItem ? (
          <>
            {/* Illuminated Sticky Document Header */}
            <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] bg-[#060C18]/84 backdrop-blur-xl px-6 lg:px-8 py-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-[#738AA5]">
                  <span className="truncate max-w-[260px] text-[var(--hud-accent)]/90">{activeItem.path}</span>
                  <span>·</span>
                  <span className="tabular-nums whitespace-nowrap">{formatBytes(activeItem.size)}</span>
                  <span>·</span>
                  <span className="whitespace-nowrap">
                    Updated {new Date(activeItem.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  {activeItem.tags && activeItem.tags.length > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-[var(--hud-accent)]/85">
                        {activeItem.tags.map((t) => `#${t}`).join('  ')}
                      </span>
                    </>
                  )}
                </div>

                <h3 className="mt-1 truncate font-display text-lg lg:text-xl font-semibold text-[#F2F7FD]">
                  {activeItem.title}
                </h3>
              </div>

              <div className="flex shrink-0 items-center gap-2 flex-wrap">
                {!editing && (
                  <div className="inline-flex items-center rounded-lg border border-white/[0.09] bg-[#081020] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setViewMode('preview')}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                        viewMode === 'preview'
                          ? 'bg-[var(--hud-accent)]/18 text-[var(--hud-accent)]'
                          : 'text-[#7A91AA] hover:text-slate-200'
                      }`}
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('raw')}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                        viewMode === 'raw'
                          ? 'bg-[var(--hud-accent)]/18 text-[var(--hud-accent)]'
                          : 'text-[#7A91AA] hover:text-slate-200'
                      }`}
                    >
                      Raw
                    </button>
                  </div>
                )}

                {onOpenInCode && /\.(html?|css|jsx?|tsx?|py|json|ino|c|cpp|h|rs|go|sh|ya?ml|sql|xml|svg)$/i.test(activeItem.ext ? (activeItem.ext.startsWith('.') ? activeItem.ext : `.${activeItem.ext}`) : activeItem.path) && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFx.play('target_lock');
                      onOpenInCode(activeItem);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 px-2.5 py-1.5 text-xs font-medium text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/24 transition-all cursor-pointer"
                    title="Open & edit this file in Code tab"
                  >
                    <FileCode className="h-3.5 w-3.5" />
                    <span>Open in Code</span>
                  </button>
                )}

                {onAttachToChat && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFx.play('hud_click');
                      onAttachToChat([activeItem]);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 px-3 py-1.5 text-xs font-medium text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/24 transition-all cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Attach</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleDownloadActiveItem}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-[var(--hud-accent)]/40 hover:text-white transition-all cursor-pointer"
                  title="Download file to computer"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyContent()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-[var(--hud-accent)]/40 hover:text-white transition-all cursor-pointer"
                  title="Copy content to clipboard"
                >
                  {copiedContent ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-300">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>

                {editing ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="rounded-lg border border-white/[0.09] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.05] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveEdit()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--hud-accent)] px-3.5 py-1.5 text-xs font-semibold text-[#04070D] hover:brightness-110 cursor-pointer"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>Save</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleStartEdit}
                    className="rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[var(--hud-accent)]/40 hover:text-white cursor-pointer"
                  >
                    Edit
                  </button>
                )}

                {confirmSingleDelete ? (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/15 px-2.5 py-1.5 text-xs">
                    <span className="text-rose-200">Delete?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmSingleDelete(false);
                        void onDeleteItem(activeItem.id);
                      }}
                      className="font-semibold text-rose-300 hover:text-white cursor-pointer"
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmSingleDelete(false)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmSingleDelete(true)}
                    title="Delete from Vault"
                    className="rounded-lg border border-white/[0.09] bg-white/[0.03] p-1.5 text-slate-400 hover:border-rose-500/35 hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </header>

            {/* Holographic Document Body with Smooth Materialization */}
            <div className="flex-1 overflow-y-auto px-6 lg:px-8 py-6 chat-scroll-area">
              <motion.div
                key={activeItem.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className="max-w-4xl mx-auto space-y-5"
              >
                {activeItem.previewDataUrl && (
                  <div className="jarvis-hud-plate overflow-hidden rounded-2xl p-3 inline-block">
                    <img
                      src={activeItem.previewDataUrl}
                      alt={activeItem.title}
                      className="max-h-80 rounded-xl object-contain"
                    />
                  </div>
                )}

                {activeItem.csvStats && (
                  <div className="jarvis-hud-plate rounded-2xl p-5">
                    <div className="mb-3 flex items-center justify-between text-xs">
                      <span className="font-display font-semibold text-[var(--hud-accent)]">Dataset Summary</span>
                      <span className="font-mono tabular-nums text-[#7C95B0]">
                        {activeItem.csvStats.rowCount.toLocaleString()} rows × {activeItem.csvStats.columns.length} columns
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left font-mono text-xs tabular-nums">
                        <thead>
                          <tr className="border-b border-white/[0.08] text-[#7a94ab]">
                            <th className="py-2 pr-4">Column</th>
                            <th className="py-2 pr-4">Type</th>
                            <th className="py-2 pr-4">Count</th>
                            <th className="py-2">Distribution</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05] text-slate-200">
                          {activeItem.csvStats.columnStats.map((col) => (
                            <tr key={col.name} className="hover:bg-white/[0.025]">
                              <td className="py-2 pr-4 font-medium text-white">{col.name}</td>
                              <td className="py-2 pr-4 text-[var(--hud-accent)]">
                                {col.numeric ? 'numeric' : 'categorical'}
                              </td>
                              <td className="py-2 pr-4">{col.count}</td>
                              <td className="py-2 text-[#98b3ca]">
                                {col.numeric
                                  ? `min ${col.min} · max ${col.max} · mean ${col.mean}`
                                  : `${col.uniqueCount} unique (${(col.topValues ?? [])
                                      .slice(0, 2)
                                      .map((tv) => `${tv.value}:${tv.count}`)
                                      .join(', ')})`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {activeItem.links.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#758EA8]">
                    <span className="font-mono text-[10.5px] uppercase tracking-wider">Linked Nodes:</span>
                    {activeItem.links.map((lk) => (
                      <button
                        key={lk}
                        type="button"
                        onClick={() => onNavigateWikilink(lk)}
                        className="rounded-md border border-[var(--hud-accent)]/30 bg-[var(--hud-accent)]/12 px-2 py-0.5 font-mono text-[11px] text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/24 cursor-pointer transition-colors"
                      >
                        [[{lk}]]
                      </button>
                    ))}
                  </div>
                )}

                {editing ? (
                  <textarea
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    className="jarvis-hud-plate h-[calc(100vh-260px)] w-full resize-none rounded-2xl p-5 font-mono text-xs leading-relaxed text-slate-200 focus:outline-none"
                  />
                ) : viewMode === 'preview' && (activeItem.kind === 'note' || activeItem.ext === '.md' || !activeItem.ext) ? (
                  <div className="jarvis-hud-plate rounded-2xl p-6">
                    <ModernAIMessage
                      text={activeItem.content}
                      sourceVaultItems={items}
                      onOpenSourceItem={onSelectItem}
                    />
                  </div>
                ) : (
                  <div className="jarvis-hud-plate rounded-2xl p-6">
                    <pre className="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-7 text-[#d2e2f0]">
                      {activeItem.content}
                    </pre>
                  </div>
                )}
              </motion.div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="relative flex h-24 w-24 items-center justify-center">
              <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
                <g style={{ transformOrigin: '50px 50px', animation: 'jarvis-spin-slow 24s linear infinite' }}>
                  <circle
                    cx="50"
                    cy="50"
                    r="44"
                    fill="none"
                    stroke="var(--hud-accent)"
                    strokeOpacity="0.38"
                    strokeWidth="1.2"
                    strokeDasharray="16 10"
                  />
                </g>
              </svg>
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--hud-accent)]/35 bg-[#060D1A] text-[var(--hud-accent)]">
                <FolderOpen className="h-7 w-7" />
              </div>
            </div>
            <div>
              <p className="font-display text-base font-semibold text-[#EEF5FD]">
                Select a file to inspect or edit
              </p>
              <p className="mt-1 text-xs text-[#738AA5]">
                Drag and drop documents into the directory rail or synthesize a new knowledge note.
              </p>
            </div>
            <div className="mt-1 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setCreatingNote(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-[var(--hud-accent)]/45 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                <span>New Note</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--hud-accent)] px-3.5 py-2 text-xs font-semibold text-[#04070D] hover:brightness-110 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Upload File</span>
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

