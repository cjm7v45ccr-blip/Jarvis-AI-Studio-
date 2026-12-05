import { useMemo, useRef, useState } from 'react';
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
import { ACCEPTED_UPLOAD_EXTENSIONS } from '../vault/fileProcessor';
import { triggerBrowserDownload } from '../engine/toolExecutor';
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
    await onCreateNote(newFolder, newTitle.trim(), newBody.trim() || `# ${newTitle.trim()}\n`);
    setNewTitle('');
    setNewBody('');
    setCreatingNote(false);
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#03060B] text-[#ECF2FA]">
      {/* Left Directory Rail */}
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
        className="relative flex w-[320px] lg:w-[350px] shrink-0 flex-col border-r border-white/[0.07] bg-[#040810]"
      >
        {/* Drag-over Holographic Drop Overlay */}
        {isDraggingOver && (
          <div className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#38d9f5]/70 bg-[#05111e]/90 backdrop-blur-md">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#38d9f5]/15 border border-[#38d9f5]/40 text-[#38d9f5]">
              <Upload className="h-5 w-5" />
            </div>
            <span className="text-xs font-medium text-[#dffaff]">Drop files to ingest into Vault</span>
          </div>
        )}

        {/* Top Directory Header */}
        <div className="border-b border-white/[0.06] px-4 pt-4 pb-3 bg-gradient-to-b from-[#08101c]/90 to-transparent">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2 w-2 rounded-full bg-[#38d9f5] shadow-[0_0_8px_#38d9f5] shrink-0" />
              <h2 className="font-display text-sm font-semibold tracking-wide text-[#f0f6fc] truncate">
                Neural Vault
              </h2>
              <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-[#7aa2b8] tabular-nums">
                {items.length}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setCreatingNote(true);
                  setEditing(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5 text-[11.5px] font-medium text-slate-200 hover:border-[#38d9f5]/40 hover:bg-[#38d9f5]/10 hover:text-white transition-all cursor-pointer"
                title="Create a new knowledge note"
              >
                <Plus className="h-3.5 w-3.5 text-[#38d9f5]" />
                <span>Note</span>
              </button>
              <button
                type="button"
                disabled={uploadingFiles}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#38d9f5] px-2.5 py-1.5 text-[11.5px] font-semibold text-[#03121a] shadow-[0_0_14px_rgba(56,217,245,0.28)] hover:bg-[#5ce3fa] disabled:opacity-50 transition-all cursor-pointer"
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
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#5d7c8f]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter files, tags, or content…"
              className="w-full rounded-xl border border-white/[0.07] bg-[#060d18] py-2 pr-8 pl-9 text-xs text-[#e6f1fa] placeholder:text-[#556d82] focus:border-[#38d9f5]/50 focus:outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#5d7c8f] hover:text-white cursor-pointer"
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
                  onClick={() => setActiveCategory(cat.id)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-all cursor-pointer ${
                    isActive
                      ? 'border border-[#38d9f5]/40 bg-[#38d9f5]/15 text-[#7ceeff]'
                      : 'border border-transparent text-[#7a8fa3] hover:bg-white/[0.04] hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>

          {/* Compact Selection / Batch Bar */}
          <div className="mt-2.5 flex items-center justify-between pt-2 border-t border-white/[0.05] text-[11px]">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="flex items-center gap-1.5 text-[#7c94aa] hover:text-white cursor-pointer transition-colors"
            >
              {selectedIds.size > 0 && selectedIds.size === filteredItems.length ? (
                <CheckSquare className="h-3.5 w-3.5 text-[#38d9f5]" />
              ) : (
                <SquareIcon className="h-3.5 w-3.5" />
              )}
              <span>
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
                    className="inline-flex items-center gap-1 rounded-md bg-[#38d9f5]/15 border border-[#38d9f5]/30 px-2 py-0.5 text-[11px] font-medium text-[#7ceeff] hover:bg-[#38d9f5]/25 transition-colors cursor-pointer"
                    title="Attach selected files to J.A.R.V.I.S. chat"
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
        <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-1">
          {filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center gap-2">
              <FolderOpen className="h-7 w-7 text-[#38d9f5]/30" />
              <p className="text-xs text-[#698096]">
                {query ? `No files matched "${query}".` : 'No files in this category yet.'}
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-1 text-[11px] font-medium text-[#38d9f5] hover:text-[#7ceeff] cursor-pointer"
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
                    setCreatingNote(false);
                    setEditing(false);
                    setConfirmSingleDelete(false);
                    onSelectItem(item);
                  }}
                  className={`group relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition-all cursor-pointer border ${
                    selected
                      ? 'border-[#38d9f5]/35 bg-[#38d9f5]/[0.09] shadow-[0_0_20px_rgba(56,217,245,0.08)]'
                      : 'border-transparent hover:border-white/[0.06] hover:bg-white/[0.03]'
                  }`}
                >
                  {/* Active left bar */}
                  {selected && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-r bg-[#38d9f5] shadow-[0_0_8px_#38d9f5]"
                    />
                  )}

                  {/* Select Checkbox */}
                  <button
                    type="button"
                    onClick={(e) => toggleSelectId(item.id, e)}
                    className={`shrink-0 transition-colors cursor-pointer ${
                      isChecked
                        ? 'text-[#38d9f5]'
                        : 'text-[#4e657a] opacity-60 group-hover:opacity-100 hover:text-[#38d9f5]'
                    }`}
                    aria-label={`Select ${item.title}`}
                  >
                    {isChecked ? (
                      <CheckSquare className="h-3.5 w-3.5" />
                    ) : (
                      <SquareIcon className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {/* Thumbnail or Type Icon */}
                  <div
                    className={`h-8 w-8 shrink-0 rounded-lg border flex items-center justify-center overflow-hidden ${
                      selected
                        ? 'border-[#38d9f5]/35 bg-[#071522] text-[#38d9f5]'
                        : 'border-white/[0.07] bg-[#060d17] text-[#6d879e]'
                    }`}
                  >
                    {item.previewDataUrl ? (
                      <img src={item.previewDataUrl} alt={item.title} className="h-full w-full object-cover" />
                    ) : (
                      <TypeIcon className="h-4 w-4" />
                    )}
                  </div>

                  {/* Title & Concise Metadata */}
                  <div className="min-w-0 flex-1">
                    <div className={`truncate text-xs font-medium ${selected ? 'text-white' : 'text-[#dbe7f3]'}`}>
                      {item.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[#60798f] font-mono">
                      <span>{ext || (item.kind === 'upload' ? 'FILE' : 'MD')}</span>
                      <span>·</span>
                      <span>{formatBytes(item.size)}</span>
                    </div>
                  </div>

                  {/* Quick Attach to Chat */}
                  {onAttachToChat && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAttachToChat([item]);
                      }}
                      title="Attach to chat"
                      className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg text-[#6f889e] hover:bg-[#38d9f5]/15 hover:text-[#38d9f5] transition-all cursor-pointer"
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
          <div className="border-t border-white/[0.06] px-3 py-2.5 bg-[#040913]">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-[#9cb5cb]">
              <span className="flex items-center gap-1.5 text-[#38d9f5]">
                <Download className="h-3.5 w-3.5" />
                <span>Generated Artifacts</span>
              </span>
              <span className="font-mono tabular-nums text-[#5d7c8f]">{downloads.length}</span>
            </div>
            <div className="max-h-28 space-y-1 overflow-y-auto">
              {downloads.map((dl) => (
                <button
                  key={dl.id}
                  type="button"
                  onClick={() => triggerBrowserDownload(dl)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#07101c] px-2.5 py-1.5 text-left text-[11px] text-slate-300 hover:border-[#38d9f5]/35 hover:text-white transition-all cursor-pointer"
                >
                  <span className="truncate font-mono">{dl.filename}</span>
                  <Download className="h-3 w-3 shrink-0 text-[#38d9f5]" />
                </button>
              ))}
            </div>
          </div>
        )}
      </aside>

      {/* Right Stage: Document Inspector / Editor */}
      <section className="flex flex-1 flex-col overflow-hidden bg-[#03060B]">
        {creatingNote ? (
          <form onSubmit={handleCreateSubmit} className="flex h-full flex-col gap-4 p-6 lg:p-8 max-w-4xl mx-auto w-full">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#f0f6fc]">
                  New Knowledge Note
                </h3>
                <p className="text-xs text-[#6f879d] mt-0.5">
                  Saved to IndexedDB and linked into the 3D Knowledge Galaxy.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreatingNote(false)}
                className="rounded-lg border border-white/[0.08] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.04] hover:text-white cursor-pointer"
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
                className="flex-1 rounded-xl border border-white/[0.08] bg-[#060c17] px-4 py-2.5 text-sm text-slate-100 placeholder:text-[#556d82] focus:border-[#38d9f5]/50 focus:outline-none"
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
                  className="rounded-xl border border-white/[0.08] bg-[#060c17] px-3.5 py-2.5 text-xs font-mono text-slate-200 focus:border-[#38d9f5]/50 focus:outline-none"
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
                      className="w-36 rounded-xl border border-[#38d9f5]/40 bg-[#060c17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-[#556d82] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomCategory}
                      className="rounded-xl bg-[#38d9f5]/20 border border-[#38d9f5]/40 px-2.5 py-2 text-[11px] font-mono text-[#7ceeff] hover:bg-[#38d9f5]/30 cursor-pointer"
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
              className="flex-1 resize-none rounded-2xl border border-white/[0.07] bg-[#060c17] p-5 font-mono text-xs leading-relaxed text-slate-200 placeholder:text-[#4e6478] focus:border-[#38d9f5]/50 focus:outline-none"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#38d9f5] px-5 py-2.5 text-xs font-semibold text-[#03121a] hover:bg-[#5ce3fa] shadow-[0_0_18px_rgba(56,217,245,0.28)] transition-all cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Save to Vault</span>
              </button>
            </div>
          </form>
        ) : activeItem ? (
          <>
            {/* Sleek Sticky Document Header */}
            <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] bg-[#050912]/85 backdrop-blur-md px-6 lg:px-8 py-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-[#658098]">
                  <span className="truncate max-w-[240px]">{activeItem.path}</span>
                  <span>·</span>
                  <span className="tabular-nums whitespace-nowrap">{formatBytes(activeItem.size)}</span>
                  <span>·</span>
                  <span className="whitespace-nowrap">Updated {new Date(activeItem.updatedAt).toLocaleTimeString()}</span>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <h3 className="truncate font-display text-lg lg:text-xl font-semibold text-[#f3f8fd]">
                    {activeItem.title}
                  </h3>
                  {activeItem.tags?.map((t) => (
                    <span
                      key={t}
                      className="rounded-full border border-[#38d9f5]/25 bg-[#38d9f5]/10 px-2 py-0.5 text-[10px] font-mono text-[#7ceeff]"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {!editing && (
                  <div className="inline-flex items-center rounded-lg border border-white/[0.08] bg-[#060c17] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setViewMode('preview')}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                        viewMode === 'preview'
                          ? 'bg-[#38d9f5]/20 text-[#7ceeff]'
                          : 'text-[#6e879d] hover:text-slate-200'
                      }`}
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('raw')}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                        viewMode === 'raw'
                          ? 'bg-[#38d9f5]/20 text-[#7ceeff]'
                          : 'text-[#6e879d] hover:text-slate-200'
                      }`}
                    >
                      Raw
                    </button>
                  </div>
                )}

                {onOpenInCode && /\.(html?|css|jsx?|tsx?|py|json|ino|c|cpp|h|rs|go|sh|ya?ml|sql|xml|svg)$/i.test(activeItem.ext ? (activeItem.ext.startsWith('.') ? activeItem.ext : `.${activeItem.ext}`) : activeItem.path) && (
                  <button
                    type="button"
                    onClick={() => onOpenInCode(activeItem)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#38d9f5]/35 bg-[#38d9f5]/12 px-2.5 py-1.5 text-xs font-medium text-[#7ceeff] hover:bg-[#38d9f5]/22 transition-all cursor-pointer"
                    title="Open & edit this file in Code tab"
                  >
                    <FileCode className="h-3.5 w-3.5" />
                    <span>Open in Code</span>
                  </button>
                )}

                {onAttachToChat && (
                  <button
                    type="button"
                    onClick={() => onAttachToChat([activeItem])}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#38d9f5]/35 bg-[#38d9f5]/12 px-3 py-1.5 text-xs font-medium text-[#7ceeff] hover:bg-[#38d9f5]/22 transition-all cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Attach</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleDownloadActiveItem}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-white/[0.18] hover:text-white transition-all cursor-pointer"
                  title="Download file to computer"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyContent()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-white/[0.18] hover:text-white transition-all cursor-pointer"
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
                      className="rounded-lg border border-white/[0.08] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.05] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveEdit()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#38d9f5] px-3.5 py-1.5 text-xs font-semibold text-[#03121a] hover:bg-[#5ce3fa] cursor-pointer"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>Save</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleStartEdit}
                    className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-white/[0.18] hover:text-white cursor-pointer"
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
                    className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-1.5 text-slate-400 hover:border-rose-500/35 hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </header>

            {/* Document Body */}
            <div className="flex-1 overflow-y-auto px-6 lg:px-8 py-6">
              <div className="max-w-4xl mx-auto space-y-5">
                {activeItem.previewDataUrl && (
                  <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#060c17] p-3 inline-block">
                    <img
                      src={activeItem.previewDataUrl}
                      alt={activeItem.title}
                      className="max-h-80 rounded-xl object-contain"
                    />
                  </div>
                )}

                {activeItem.csvStats && (
                  <div className="rounded-2xl border border-white/[0.08] bg-[#060c17] p-5">
                    <div className="mb-3 flex items-center justify-between text-xs">
                      <span className="font-medium text-[#7ceeff]">Dataset Summary</span>
                      <span className="font-mono tabular-nums text-[#6d879e]">
                        {activeItem.csvStats.rowCount.toLocaleString()} rows × {activeItem.csvStats.columns.length} columns
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left font-mono text-xs tabular-nums">
                        <thead>
                          <tr className="border-b border-white/[0.07] text-[#7a94ab]">
                            <th className="py-2 pr-4">Column</th>
                            <th className="py-2 pr-4">Type</th>
                            <th className="py-2 pr-4">Count</th>
                            <th className="py-2">Distribution</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.04] text-slate-200">
                          {activeItem.csvStats.columnStats.map((col) => (
                            <tr key={col.name}>
                              <td className="py-2 pr-4 font-medium text-white">{col.name}</td>
                              <td className="py-2 pr-4 text-[#38d9f5]">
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
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#6e879d]">
                    <span>Linked nodes:</span>
                    {activeItem.links.map((lk) => (
                      <button
                        key={lk}
                        type="button"
                        onClick={() => onNavigateWikilink(lk)}
                        className="rounded-md border border-[#38d9f5]/25 bg-[#38d9f5]/10 px-2 py-0.5 font-mono text-[11px] text-[#7ceeff] hover:bg-[#38d9f5]/20 cursor-pointer transition-colors"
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
                    className="h-[calc(100vh-260px)] w-full resize-none rounded-2xl border border-[#38d9f5]/30 bg-[#060c17] p-5 font-mono text-xs leading-relaxed text-slate-200 focus:border-[#38d9f5]/60 focus:outline-none"
                  />
                ) : viewMode === 'preview' && (activeItem.kind === 'note' || activeItem.ext === '.md' || !activeItem.ext) ? (
                  <div className="rounded-2xl border border-white/[0.06] bg-[#060c17]/75 p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
                    <ModernAIMessage
                      text={activeItem.content}
                      sourceVaultItems={items}
                      onOpenSourceItem={onSelectItem}
                    />
                  </div>
                ) : (
                  <div className="rounded-2xl border border-white/[0.06] bg-[#060c17]/75 p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
                    <pre className="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-7 text-[#d2e2f0]">
                      {activeItem.content}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.07] bg-[#060c17] text-[#38d9f5]/60">
              <FolderOpen className="h-7 w-7" />
            </div>
            <div>
              <p className="text-sm font-medium text-[#d8e6f3]">Select a file to inspect or edit</p>
              <p className="mt-1 text-xs text-[#5d778d]">
                Drag and drop documents into the directory rail or create a new note.
              </p>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCreatingNote(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#38d9f5]/40 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-[#38d9f5]" />
                <span>New Note</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#38d9f5] px-3 py-1.5 text-xs font-semibold text-[#03121a] hover:bg-[#5ce3fa] cursor-pointer"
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
