import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FolderOpen,
  FolderPlus,
  Loader2,
  Pencil,
  Play,
  Send,
  Trash2,
  Upload,
  Plus,
  X,
} from 'lucide-react';
import type { CodeFile, CodeProject, LiveConnectionState, VaultItem } from '../types/jarvis';
import { JarvisRing } from './JarvisRing';

interface CodeStageProps {
  projects: CodeProject[];
  activeProjectId: string | null;
  vaultItems?: VaultItem[];
  liveState?: LiveConnectionState;
  isJarvisSpeaking?: boolean;
  isThinking?: boolean;
  micMuted?: boolean;
  getOutputLevel?: () => number;
  getInputLevel?: () => number;
  onToggleVoiceOrMic?: () => void;
  onSelectProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onGenerateNew: (prompt: string) => void;
  onEditActive: (prompt: string) => void;
  onCreateFile?: (projectId: string | null, filePath: string, initialContent?: string) => void;
  onUpdateFileContent?: (projectId: string, filePath: string, content: string) => void;
  onUploadFiles?: (files: FileList) => void;
  onLoadVaultItem?: (item: VaultItem) => void;
  onSaveFileToVault?: (file: CodeFile, projectTitle: string) => void;
  onSaveProjectToVault?: (project: CodeProject) => void;
}

function buildZipBlob(files: CodeFile[]): Blob {
  const enc = new TextEncoder();
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  const crc32 = (bytes: Uint8Array) => {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = enc.encode(file.path.replace(/^\/+/, ''));
    const dataBytes = enc.encode(file.content);
    const crc = crc32(dataBytes);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    localParts.push(local, dataBytes);
    centralParts.push(central);
    offset += local.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  return new Blob([...localParts, ...centralParts, eocd] as BlobPart[], { type: 'application/zip' });
}

function buildPreviewHtml(files: CodeFile[]): string | null {
  const htmlFile =
    files.find((f) => f.path.toLowerCase() === 'index.html') ||
    files.find((f) => f.path.toLowerCase().endsWith('.html'));
  if (!htmlFile) return null;

  let html = htmlFile.content;
  const cssFiles = files.filter((f) => f.path.toLowerCase().endsWith('.css'));
  const jsFiles = files.filter((f) => f.path.toLowerCase().endsWith('.js'));

  if (cssFiles.length > 0) {
    const cssTag = `<style>\n${cssFiles.map((c) => c.content).join('\n')}\n</style>`;
    if (html.includes('</head>')) {
      html = html.replace('</head>', `${cssTag}\n</head>`);
    } else {
      html = `${cssTag}\n${html}`;
    }
  }
  if (jsFiles.length > 0) {
    const jsTag = `<script>\n${jsFiles.map((j) => j.content).join('\n')}\n</script>`;
    if (html.includes('</body>')) {
      html = html.replace('</body>', `${jsTag}\n</body>`);
    } else {
      html = `${html}\n${jsTag}`;
    }
  }
  const guardScript = `<script>
(function(){
  document.addEventListener('click', function(e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (href.startsWith('#')) {
      e.preventDefault();
      var el = href.length > 1 ? document.querySelector(href) : null;
      if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth' });
    } else if (!/^https?:\\/\\//i.test(href) && !/^mailto:/i.test(href)) {
      e.preventDefault();
    } else {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    }
  }, true);
  document.addEventListener('submit', function(e) {
    var form = e.target;
    var action = form && form.getAttribute ? (form.getAttribute('action') || '') : '';
    if (!/^https?:\\/\\//i.test(action)) {
      e.preventDefault();
    }
  }, true);
  window.addEventListener('message', function(e) {
    var d = e.data;
    if (!d || d.type !== 'jarvis-code-app-control') return;
    var action = d.action || 'click';
    var target = String(d.target || '').trim();
    var value = String(d.value || '');
    var findByText = function(selector, text) {
      var lower = text.toLowerCase();
      var els = Array.prototype.slice.call(document.querySelectorAll(selector));
      return els.find(function(el) {
        var t = (el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || '').trim().toLowerCase();
        return t === lower || t.indexOf(lower) !== -1;
      });
    };
    if (action === 'showcase') {
      var candidates = Array.prototype.slice.call(
        document.querySelectorAll('nav button, nav a, [role="tab"], [data-route], [data-tab], button')
      ).filter(function(el) {
        var r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !el.disabled;
      });
      var seen = new Set();
      var steps = [];
      for (var i = 0; i < candidates.length && steps.length < 8; i++) {
        var lbl = (candidates[i].innerText || candidates[i].textContent || candidates[i].getAttribute('aria-label') || '').trim();
        if (lbl && !seen.has(lbl)) {
          seen.add(lbl);
          steps.push(candidates[i]);
        }
      }
      var idx = 0;
      var runStep = function() {
        if (idx >= steps.length) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        var el = steps[idx++];
        var prevShadow = el.style.boxShadow;
        var prevTransition = el.style.transition;
        el.style.transition = 'box-shadow 0.25s ease';
        el.style.boxShadow = '0 0 0 2px #38d9f5, 0 0 18px rgba(56,217,245,0.65)';
        if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(function() {
          el.click();
          setTimeout(function() {
            el.style.boxShadow = prevShadow;
            el.style.transition = prevTransition;
            runStep();
          }, 950);
        }, 350);
      };
      runStep();
      return;
    }
    if (action === 'scroll') {
      if (target) {
        var sec = null;
        try { sec = document.querySelector(target); } catch(_) {}
        if (!sec) sec = findByText('h1,h2,h3,section,div', target);
        if (sec && sec.scrollIntoView) { sec.scrollIntoView({ behavior: 'smooth' }); return; }
      }
      window.scrollBy({ top: value === 'up' ? -420 : 420, behavior: 'smooth' });
    } else if (action === 'fill') {
      var inp = null;
      try { if (target) inp = document.querySelector(target); } catch(_) {}
      if (!inp && target) inp = findByText('input,textarea,select', target);
      if (inp) {
        inp.focus();
        inp.value = value;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else {
      var btn = null;
      try { if (target) btn = document.querySelector(target); } catch(_) {}
      if (!btn && target) btn = findByText('button,a,[role="button"],[role="tab"],[data-route],[data-tab],input[type="submit"]', target);
      if (btn) {
        if (btn.scrollIntoView) btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        btn.click();
      }
    }
  });
})();
</script>`;

  if (html.includes('<head>')) {
    html = html.replace('<head>', `<head>\n${guardScript}`);
  } else {
    html = `${guardScript}\n${html}`;
  }
  return html;
}

export function CodeStage({
  projects,
  activeProjectId,
  vaultItems = [],
  liveState = 'disconnected',
  isJarvisSpeaking = false,
  isThinking = false,
  micMuted = false,
  getOutputLevel,
  getInputLevel,
  onToggleVoiceOrMic,
  onSelectProject,
  onDeleteProject,
  onGenerateNew,
  onEditActive,
  onCreateFile,
  onUpdateFileContent,
  onUploadFiles,
  onLoadVaultItem,
  onSaveFileToVault,
  onSaveProjectToVault,
}: CodeStageProps) {
  const activeProject =
    projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;

  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'code' | 'preview'>('code');
  const [isEditingFile, setIsEditingFile] = useState(false);
  const [vaultPickerOpen, setVaultPickerOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [savedProjectAll, setSavedProjectAll] = useState(false);
  const [promptInput, setPromptInput] = useState('');
  const [previewErrors, setPreviewErrors] = useState<string[]>([]);
  const [creatingFile, setCreatingFile] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const codeScrollRef = useRef<HTMLDivElement | null>(null);
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const wasGeneratingRef = useRef(false);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (!detail) return;
      if (detail.action === 'read' || detail.action === 'read_screen' || detail.action === 'get_text') {
        const text =
          previewIframeRef.current?.contentDocument?.body?.innerText
            ?.replace(/\n{3,}/g, '\n\n')
            .trim() || '';
        if (typeof detail.onResult === 'function') {
          detail.onResult(text);
        }
        return;
      }
      setViewMode('preview');
      setTimeout(() => {
        previewIframeRef.current?.contentWindow?.postMessage(
          { type: 'jarvis-code-app-control', ...detail },
          '*'
        );
      }, 60);
    };
    window.addEventListener('jarvis-code-app-control', handler);
    return () => window.removeEventListener('jarvis-code-app-control', handler);
  }, []);

  const rawPreviewHtml = useMemo(
    () => (activeProject ? buildPreviewHtml(activeProject.files) : null),
    [activeProject]
  );

  const previewHtml = useMemo(() => {
    if (!rawPreviewHtml) return null;
    const hook = `<script>(function(){var send=function(m){try{window.parent.postMessage({type:'jarvis-code-preview-error',message:String(m).slice(0,400)},'*');}catch(e){}};window.addEventListener('error',function(e){send(e.message||(e.error&&e.error.message)||'Runtime error');});window.addEventListener('unhandledrejection',function(e){send('Unhandled Promise Rejection: '+(e.reason&&(e.reason.message||e.reason)));});var origErr=console.error;console.error=function(){try{send(Array.prototype.slice.call(arguments).join(' '));}catch(e){}return origErr.apply(console,arguments);};})();</script>`;
    return /<head[^>]*>/i.test(rawPreviewHtml)
      ? rawPreviewHtml.replace(/<head[^>]*>/i, (m) => `${m}\n${hook}`)
      : `${hook}\n${rawPreviewHtml}`;
  }, [rawPreviewHtml]);

  useEffect(() => {
    setPreviewErrors([]);
  }, [activeProject?.id, rawPreviewHtml]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'jarvis-code-preview-error' && typeof e.data.message === 'string') {
        const msg = e.data.message.trim();
        if (!msg) return;
        setPreviewErrors((prev) => (prev.includes(msg) ? prev : [...prev.slice(-4), msg]));
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  useEffect(() => {
    if (!activeProject || activeProject.files.length === 0) {
      setSelectedFilePath(null);
      setIsEditingFile(false);
      wasGeneratingRef.current = Boolean(activeProject?.isGenerating);
      return;
    }

    if (activeProject.isGenerating) {
      // Follow the newest file as it streams in
      const latestFile = activeProject.files[activeProject.files.length - 1];
      if (latestFile && latestFile.path !== selectedFilePath) {
        setSelectedFilePath(latestFile.path);
      }
      setViewMode('code');
    } else {
      const stillExists = activeProject.files.some((f) => f.path === selectedFilePath);
      if (!stillExists) {
        setSelectedFilePath(activeProject.files[0].path);
      }
      // Automatically switch to Preview when generation finishes
      if (wasGeneratingRef.current && previewHtml) {
        setViewMode('preview');
      }
    }

    wasGeneratingRef.current = Boolean(activeProject.isGenerating);

    if (activeProject.modelUsed === 'vault-file' || activeProject.modelUsed === 'local-upload' || activeProject.modelUsed === 'manual') {
      setIsEditingFile(true);
    }
  }, [activeProject?.id, activeProject?.files.length, activeProject?.isGenerating, previewHtml]);

  const activeFile =
    activeProject?.files.find((f) => f.path === selectedFilePath) ??
    activeProject?.files[0] ??
    null;

  const effectiveViewMode = previewHtml ? viewMode : 'code';

  // Auto-scroll code pane to bottom while streaming
  useEffect(() => {
    if (activeProject?.isGenerating && effectiveViewMode === 'code' && codeScrollRef.current) {
      codeScrollRef.current.scrollTop = codeScrollRef.current.scrollHeight;
    }
  }, [activeProject?.isGenerating, activeFile?.content, effectiveViewMode]);

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleDownload = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path.split('/').pop() || 'code.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveToVault = () => {
    if (!activeFile || !activeProject || !onSaveFileToVault) return;
    onSaveFileToVault(activeFile, activeProject.title);
    setSavedPath(activeFile.path);
    setTimeout(() => setSavedPath(null), 2000);
  };

  const handleSubmitPrompt = (e: React.FormEvent) => {
    e.preventDefault();
    const q = promptInput.trim();
    if (!q) return;
    if (activeProject) {
      onEditActive(q);
    } else {
      onGenerateNew(q);
    }
    setPromptInput('');
  };

  return (
    <div className="flex h-full w-full flex-col bg-[#04070D] text-[#EEF4FC]">
      <input
        ref={uploadInputRef}
        type="file"
        multiple
        accept=".html,.htm,.css,.js,.jsx,.ts,.tsx,.py,.json,.md,.txt,.ino,.c,.cpp,.h,.rs,.go,.sh,.yaml,.yml,.sql,.svg"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onUploadFiles?.(e.target.files);
            e.target.value = '';
          }
        }}
      />
      {/* Main Code & Preview Stage */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {!activeProject ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--hud-accent)]/25 bg-[var(--hud-accent)]/10 text-[var(--hud-accent)]">
              <Code2 className="h-7 w-7" />
            </div>
            <h2 className="font-display text-xl font-semibold tracking-tight text-[#F1F6FC]">
              J.A.R.V.I.S. Code Studio
            </h2>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#7F93AA]">
              Ask J.A.R.V.I.S. to write an app or script, upload existing code files, or open a file from your Vault to edit and preview it here.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {onCreateFile && (
                <button
                  type="button"
                  onClick={() => {
                    onCreateFile(
                      null,
                      'index.html',
                      '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <title>My App</title>\n</head>\n<body>\n  <h1>Hello J.A.R.V.I.S.</h1>\n</body>\n</html>\n'
                    );
                    setIsEditingFile(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/14 px-3.5 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-500/22 transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Blank File</span>
                </button>
              )}
              {onUploadFiles && (
                <button
                  type="button"
                  onClick={() => uploadInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 px-3.5 py-2 text-xs font-medium text-[#EEF4FC] hover:bg-[var(--hud-accent)]/24 transition-colors cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                  <span>Upload Code Files</span>
                </button>
              )}
              {onLoadVaultItem && vaultItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setVaultPickerOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-[var(--hud-accent)]/40 transition-colors cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                  <span>Load from Vault</span>
                </button>
              )}
            </div>
            {vaultPickerOpen && onLoadVaultItem && vaultItems.length > 0 && (
              <div className="jarvis-glass mt-3 max-h-48 w-full max-w-md overflow-y-auto rounded-xl p-2 text-left">
                {vaultItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onLoadVaultItem(item);
                      setVaultPickerOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 hover:bg-[var(--hud-accent)]/12 cursor-pointer"
                  >
                    <span className="truncate font-mono">{item.path}</span>
                    <span className="shrink-0 text-[10px] text-[#7D92A8]">{item.ext}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="mt-6 flex flex-wrap justify-center gap-2 max-w-2xl">
              {[
                'Build an interactive Pomodoro timer web app',
                'Write a Python FastAPI starter with health & items routes',
                'Create an HTML5 particle constellation visualizer',
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => onGenerateNew(sample)}
                  className="rounded-xl border border-white/[0.09] bg-white/[0.03] px-3.5 py-2 text-xs text-[#C7D7E8] hover:border-[var(--hud-accent)]/40 hover:bg-[var(--hud-accent)]/10 hover:text-white transition-colors cursor-pointer"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Top Project Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#050A13]/92 px-4 py-2.5 backdrop-blur-md">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  {projects.length > 1 ? (
                    <select
                      value={activeProject.id}
                      onChange={(e) => onSelectProject(e.target.value)}
                      className="max-w-[260px] rounded-lg border border-white/[0.1] bg-[#060C18] px-2.5 py-1 font-display text-sm font-semibold text-[#F1F6FC] focus:border-[var(--hud-accent)]/50 focus:outline-none"
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <h2 className="truncate font-display text-sm font-semibold text-[#F1F6FC]">
                      {activeProject.title}
                    </h2>
                  )}
                  <span className="font-mono text-[11px] text-[#7F93AA]">
                    · {activeProject.modelUsed}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteProject(activeProject.id)}
                    title="Delete project"
                    className="rounded-lg p-1 text-[#6F849B] hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  {activeProject.isGenerating && (
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-300">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>
                        {activeFile
                          ? `Writing ${activeFile.path} (${activeFile.content.split('\n').length} lines)…`
                          : 'Initializing Workshop coding model…'}
                      </span>
                    </span>
                  )}
                </div>
                {activeProject.summary && (
                  <p className="mt-0.5 truncate text-xs text-[#7F93AA]">
                    {activeProject.summary}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {activeProject.files.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const blob = buildZipBlob(activeProject.files);
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `${activeProject.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'}.zip`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      title="Download all project files as a .zip bundle"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-[var(--hud-accent)]/40 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Archive className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                      <span>ZIP</span>
                    </button>
                    {onSaveProjectToVault && (
                      <button
                        type="button"
                        onClick={() => {
                          onSaveProjectToVault(activeProject);
                          setSavedProjectAll(true);
                          setTimeout(() => setSavedProjectAll(false), 2000);
                        }}
                        title="Save all project files into a folder in Vault"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-[var(--hud-accent)]/40 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {savedProjectAll ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <FolderPlus className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                        )}
                        <span>{savedProjectAll ? 'Saved Folder' : 'Save to Vault'}</span>
                      </button>
                    )}
                  </>
                )}
                {previewHtml && (
                  <button
                    type="button"
                    onClick={() => {
                      window.dispatchEvent(
                        new CustomEvent('jarvis-code-app-control', {
                          detail: { action: 'showcase' },
                        })
                      );
                    }}
                    title="Auto-showcase all interactive features in this app"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/12 px-2.5 py-1.5 text-xs font-medium text-[#EEF4FC] hover:bg-[var(--hud-accent)]/22 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Play className="h-3 w-3 fill-current text-[var(--hud-accent)]" />
                    <span>Showcase</span>
                  </button>
                )}
                {previewHtml && (
                  <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#050A14] p-0.5">
                    <button
                      type="button"
                      onClick={() => setViewMode('code')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        effectiveViewMode === 'code'
                          ? 'bg-[var(--hud-accent)]/18 text-[#F1F6FC]'
                          : 'text-[#8499B0] hover:text-slate-200'
                      }`}
                    >
                      <Code2 className="h-3 w-3" />
                      Code
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('preview')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        effectiveViewMode === 'preview'
                          ? 'bg-[var(--hud-accent)]/18 text-[#F1F6FC]'
                          : 'text-[#8499B0] hover:text-slate-200'
                      }`}
                    >
                      <Eye className="h-3 w-3" />
                      Preview
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* File Tabs + Actions */}
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] bg-[#050912] px-3 py-1.5">
              <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                {activeProject.files.map((file, idx) => {
                  const isActive = file.path === activeFile?.path;
                  return (
                    <button
                      key={`${file.path}::${idx}`}
                      type="button"
                      onClick={() => setSelectedFilePath(file.path)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                        isActive
                          ? 'border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/12 text-[#F1F6FC]'
                          : 'border-transparent text-[#7D92A8] hover:bg-white/[0.04] hover:text-slate-200'
                      }`}
                    >
                      <FileCode2 className={`h-3 w-3 ${isActive ? 'text-[var(--hud-accent)]' : ''}`} />
                      <span>{file.path}</span>
                    </button>
                  );
                })}
                {onCreateFile && !activeProject.isGenerating && (
                  creatingFile ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = newFileName.trim();
                        if (!clean) return;
                        onCreateFile(activeProject.id, clean, '');
                        setSelectedFilePath(clean);
                        setIsEditingFile(true);
                        setCreatingFile(false);
                        setNewFileName('');
                      }}
                      className="inline-flex shrink-0 items-center gap-1"
                    >
                      <input
                        type="text"
                        value={newFileName}
                        onChange={(e) => setNewFileName(e.target.value)}
                        placeholder="app.js"
                        autoFocus
                        className="w-28 rounded-lg border border-[var(--hud-accent)]/45 bg-[#060C18] px-2 py-0.5 font-mono text-[11px] text-slate-100 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-[var(--hud-accent)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#041019] cursor-pointer"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingFile(false);
                          setNewFileName('');
                        }}
                        className="text-slate-400 hover:text-white cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setCreatingFile(true)}
                      title="Create a new file in this project"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-dashed border-white/[0.14] px-2.5 py-1 font-mono text-[11px] text-[#7D92A8] hover:border-[var(--hud-accent)]/45 hover:text-[#F1F6FC] transition-colors cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      <span>New File</span>
                    </button>
                  )
                )}
              </div>

              {activeFile && (
                <div className="relative flex shrink-0 items-center gap-1">
                  {onUploadFiles && (
                    <button
                      type="button"
                      onClick={() => uploadInputRef.current?.click()}
                      title="Upload code file(s) to Code tab"
                      className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-[var(--hud-accent)]/40 hover:text-white transition-colors cursor-pointer"
                    >
                      <Upload className="h-3 w-3" />
                      <span>Upload</span>
                    </button>
                  )}
                  {onLoadVaultItem && vaultItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setVaultPickerOpen((v) => !v)}
                      title="Load file from Vault"
                      className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-[var(--hud-accent)]/40 hover:text-white transition-colors cursor-pointer"
                    >
                      <FolderOpen className="h-3 w-3" />
                      <span>From Vault</span>
                    </button>
                  )}
                  {vaultPickerOpen && onLoadVaultItem && (
                    <div className="jarvis-glass absolute top-8 right-0 z-30 max-h-60 w-72 overflow-y-auto rounded-xl border-[var(--hud-accent)]/25 p-1.5 shadow-2xl">
                      {vaultItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onLoadVaultItem(item);
                            setVaultPickerOpen(false);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[var(--hud-accent)]/14 cursor-pointer"
                        >
                          <span className="truncate font-mono text-[11px]">{item.path}</span>
                          <span className="shrink-0 font-mono text-[10px] text-[#7D92A8]">{item.ext}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {onUpdateFileContent && (
                    <button
                      type="button"
                      onClick={() => setIsEditingFile((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        isEditingFile
                          ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/[0.08] bg-white/[0.03] text-slate-300 hover:border-[var(--hud-accent)]/40 hover:text-white'
                      }`}
                    >
                      {isEditingFile ? <Check className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                      <span>{isEditingFile ? 'Done' : 'Edit'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-[var(--hud-accent)]/40 hover:text-white transition-colors cursor-pointer"
                  >
                    {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-[var(--hud-accent)]/40 hover:text-white transition-colors cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download</span>
                  </button>
                  {onSaveFileToVault && (
                    <button
                      type="button"
                      onClick={handleSaveToVault}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-[var(--hud-accent)]/40 hover:text-white transition-colors cursor-pointer"
                    >
                      {savedPath === activeFile.path ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <FolderPlus className="h-3 w-3" />
                      )}
                      <span>{savedPath === activeFile.path ? 'Saved' : 'Vault'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {activeProject.error && (
              <div className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
                {activeProject.error}
              </div>
            )}

            {/* Code or Live Preview Pane */}
            <div className="flex min-h-0 flex-1 flex-col">
              {effectiveViewMode === 'code' && (
                <div
                  ref={codeScrollRef}
                  className="min-h-0 flex-1 overflow-auto bg-[#03060C] p-4 font-mono text-xs leading-relaxed text-[#D6E6F2]"
                >
                  {activeFile ? (
                    isEditingFile && onUpdateFileContent ? (
                      <textarea
                        value={activeFile.content}
                        onChange={(e) =>
                          onUpdateFileContent(activeProject.id, activeFile.path, e.target.value)
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Tab') {
                            e.preventDefault();
                            const target = e.currentTarget;
                            const start = target.selectionStart;
                            const end = target.selectionEnd;
                            const next =
                              activeFile.content.slice(0, start) +
                              '  ' +
                              activeFile.content.slice(end);
                            onUpdateFileContent(activeProject.id, activeFile.path, next);
                            requestAnimationFrame(() => {
                              target.selectionStart = target.selectionEnd = start + 2;
                            });
                          }
                        }}
                        spellCheck={false}
                        className="h-full min-h-[320px] w-full resize-none bg-transparent font-mono text-xs leading-relaxed text-[#E7F3FC] focus:outline-none"
                      />
                    ) : (
                      <table className="w-full border-collapse">
                        <tbody>
                          {activeFile.content.split('\n').map((line, idx) => (
                            <tr key={idx} className="hover:bg-white/[0.025]">
                              <td className="w-10 select-none pr-4 text-right text-[11px] tabular-nums text-[#53687E] align-top">
                                {idx + 1}
                              </td>
                              <td className="whitespace-pre-wrap break-words text-[#E2EFFA]">
                                {line || ' '}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-[#6B8098]">
                      {activeProject.isGenerating ? 'Receiving code stream…' : 'No file selected.'}
                    </div>
                  )}
                </div>
              )}

              {effectiveViewMode === 'preview' && previewHtml && (
                <div className="relative min-h-[260px] flex-1 bg-white">
                  <iframe
                    ref={previewIframeRef}
                    title={`${activeProject.title} Preview`}
                    sandbox="allow-scripts allow-forms allow-modals allow-popups allow-same-origin"
                    srcDoc={previewHtml}
                    className="h-full w-full border-0"
                  />
                  {previewErrors.length > 0 && !activeProject.isGenerating && (
                    <div className="jarvis-glass absolute bottom-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200 shadow-2xl">
                      <div className="min-w-0 flex-1">
                        <span className="font-mono font-semibold text-rose-400">
                          {previewErrors.length} Preview {previewErrors.length === 1 ? 'Error' : 'Errors'}:
                        </span>{' '}
                        <span className="truncate font-mono text-[11px] text-rose-100/90">
                          {previewErrors[previewErrors.length - 1]}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const errSummary = previewErrors.join('\n');
                            setPreviewErrors([]);
                            onEditActive(`Fix these runtime console errors in the preview:\n${errSummary}`);
                          }}
                          className="rounded-lg bg-rose-500 px-3 py-1 font-medium text-[11px] text-white hover:bg-rose-400 transition-colors cursor-pointer"
                        >
                          Auto-Fix with J.A.R.V.I.S.
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewErrors([])}
                          className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* Bottom Prompt Bar for New Code or Iterating on Active Project */}
        <div className="border-t border-white/[0.07] bg-[#050A13]/92 px-4 py-3 backdrop-blur-md">
          <form
            onSubmit={handleSubmitPrompt}
            className="jarvis-glass mx-auto flex max-w-3xl items-center gap-2.5 rounded-2xl border-white/[0.11] px-3.5 py-1.5 focus-within:border-[var(--hud-accent)]/50 transition-colors"
          >
            <div
              className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full hover:scale-110 transition-transform cursor-pointer"
              title={
                liveState !== 'connected'
                  ? 'Click to connect voice microphone'
                  : micMuted
                    ? 'Microphone muted — Click to unmute'
                    : 'Microphone active — Click to mute'
              }
            >
              <div className="scale-[0.44] origin-center">
                <JarvisRing
                  size="sm"
                  liveState={liveState}
                  isSpeaking={isJarvisSpeaking}
                  isThinking={isThinking || Boolean(activeProject?.isGenerating)}
                  getOutputLevel={getOutputLevel}
                  getInputLevel={getInputLevel}
                  onClick={onToggleVoiceOrMic}
                  title={
                    liveState !== 'connected'
                      ? 'Click to connect voice microphone'
                      : micMuted
                        ? 'Microphone muted — Click to unmute'
                        : 'Microphone active — Click to mute'
                  }
                />
              </div>
            </div>
            <div className="h-4 w-px bg-white/[0.1]" />
            <input
              type="text"
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              placeholder={
                activeProject
                  ? `Iterate on "${activeProject.title}" or ask to build something new…`
                  : 'Ask J.A.R.V.I.S. to build an app or script…'
              }
              className="min-w-0 flex-1 bg-transparent py-1 text-xs text-slate-100 placeholder:text-[#6B8098] focus:outline-none"
            />
            {activeProject && (
              <button
                type="button"
                disabled={!promptInput.trim() || activeProject.isGenerating}
                onClick={() => {
                  const q = promptInput.trim();
                  if (!q) return;
                  onGenerateNew(q);
                  setPromptInput('');
                }}
                className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-[var(--hud-accent)]/40 hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
              >
                New
              </button>
            )}
            <button
              type="submit"
              disabled={!promptInput.trim() || Boolean(activeProject?.isGenerating)}
              title={activeProject ? 'Update Code' : 'Generate Code'}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--hud-accent)]/18 text-[var(--hud-accent)] hover:bg-[var(--hud-accent)] hover:text-[#041019] disabled:opacity-40 transition-colors cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
