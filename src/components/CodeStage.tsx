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
  Sparkles,
  Trash2,
  Upload,
  Plus,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { soundFx } from '../engine/soundFx';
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

  const starterBlueprints = [
    {
      code: 'APP-01',
      title: 'Tactical Focus Timer',
      desc: 'Interactive Pomodoro app with audio chime & session log',
      prompt: 'Build an interactive Pomodoro timer web app',
    },
    {
      code: 'API-02',
      title: 'FastAPI Microservice',
      desc: 'Python FastAPI starter with health & CRUD item routes',
      prompt: 'Write a Python FastAPI starter with health & items routes',
    },
    {
      code: 'GFX-03',
      title: 'Particle Constellation',
      desc: 'Real-time HTML5 canvas interactive orbital node field',
      prompt: 'Create an HTML5 particle constellation visualizer',
    },
  ];

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#03060C] text-[#EEF4FC]">
      {/* Ambient Persona Radial Glow & Blueprint Grid */}
      <div
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 80% 42% at 50% -10%, var(--hud-accent-soft) 0%, transparent 65%), linear-gradient(to right, rgba(255,255,255,0.016) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.016) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 40px 40px, 40px 40px',
        }}
      />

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
      <div className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {!activeProject ? (
          <div className="chat-scroll-area flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10 text-center">
            {/* Holographic Rotating Compiler Reticle */}
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
              className="relative mb-6 flex h-28 w-28 items-center justify-center"
            >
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
                  strokeDasharray="12 6 3 6"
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
                  strokeDasharray="2 7"
                />
              </svg>
              <div
                className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/14 text-[var(--hud-accent)]"
                style={{ boxShadow: '0 0 28px var(--hud-accent-soft)' }}
              >
                <Code2 className="h-7 w-7" />
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08, duration: 0.35 }}
            >
              <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-[var(--hud-accent)]">
                Holographic Compiler IDE
              </div>
              <h2 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-[#F5FAFF]">
                Stark Code Studio
              </h2>
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[#8297AE]">
                Synthesize complete web apps and scripts with live sandbox preview, upload local code files, or mount documents directly from your Vault.
              </p>
            </motion.div>

            {/* Primary Action Dock */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.14, duration: 0.35 }}
              className="mt-6 flex flex-wrap justify-center gap-2.5"
            >
              {onCreateFile && (
                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('hud_click');
                    onCreateFile(
                      null,
                      'index.html',
                      '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <title>My App</title>\n</head>\n<body>\n  <h1>Hello J.A.R.V.I.S.</h1>\n</body>\n</html>\n'
                    );
                    setIsEditingFile(true);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/18 px-4 py-2 text-xs font-semibold text-[#F5FAFF] transition-all hover:border-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/28"
                  style={{ boxShadow: '0 0 18px var(--hud-accent-soft)' }}
                >
                  <Plus className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                  <span>New Blank File</span>
                </button>
              )}
              {onUploadFiles && (
                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('hud_click');
                    uploadInputRef.current?.click();
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/[0.11] bg-white/[0.04] px-4 py-2 text-xs font-medium text-[#EEF4FC] transition-all hover:border-[var(--hud-accent)]/45 hover:bg-[var(--hud-accent)]/10"
                >
                  <Upload className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                  <span>Upload Code Files</span>
                </button>
              )}
              {onLoadVaultItem && vaultItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('hud_click');
                    setVaultPickerOpen((v) => !v);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/[0.11] bg-white/[0.04] px-4 py-2 text-xs font-medium text-slate-200 transition-all hover:border-[var(--hud-accent)]/45 hover:bg-[var(--hud-accent)]/10"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                  <span>Load from Vault</span>
                </button>
              )}
            </motion.div>

            {/* Vault File Picker Dropdown */}
            <AnimatePresence>
              {vaultPickerOpen && onLoadVaultItem && vaultItems.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  className="jarvis-hud-plate mt-3 max-h-48 w-full max-w-md overflow-y-auto rounded-xl p-2 text-left"
                >
                  {vaultItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        onLoadVaultItem(item);
                        setVaultPickerOpen(false);
                      }}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 transition-colors hover:bg-[var(--hud-accent)]/14"
                    >
                      <span className="truncate font-mono">{item.path}</span>
                      <span className="shrink-0 font-mono text-[10px] uppercase text-[var(--hud-accent)]/80">
                        {item.ext}
                      </span>
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Starter Blueprints Grid */}
            <div className="mt-8 grid w-full max-w-3xl grid-cols-1 gap-3 sm:grid-cols-3">
              {starterBlueprints.map((bp, idx) => (
                <motion.button
                  key={bp.code}
                  type="button"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.2 + idx * 0.06, duration: 0.3 }}
                  onClick={() => {
                    soundFx.play('target_lock');
                    onGenerateNew(bp.prompt);
                  }}
                  className="jarvis-hud-plate group flex cursor-pointer flex-col items-start rounded-xl p-4 text-left transition-transform hover:-translate-y-0.5"
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold tracking-widest text-[var(--hud-accent)]">
                      {bp.code}
                    </span>
                    <Sparkles className="h-3.5 w-3.5 text-[var(--hud-accent)]/60 transition-colors group-hover:text-[var(--hud-accent)]" />
                  </div>
                  <div className="mt-2 font-display text-sm font-semibold text-[#F5FAFF] transition-colors group-hover:text-[var(--hud-accent)]">
                    {bp.title}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#7F93AA]">{bp.desc}</p>
                </motion.button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Top Project Command Header */}
            <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#040914]/88 px-4 py-3 backdrop-blur-xl">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/12 text-[var(--hud-accent)]">
                    <Code2 className="h-3.5 w-3.5" />
                  </div>
                  {projects.length > 1 ? (
                    <select
                      value={activeProject.id}
                      onChange={(e) => {
                        soundFx.play('hud_click');
                        onSelectProject(e.target.value);
                      }}
                      className="max-w-[260px] cursor-pointer rounded-lg border border-white/[0.11] bg-[#060C18] px-2.5 py-1 font-display text-sm font-semibold text-[#F5FAFF] focus:border-[var(--hud-accent)]/60 focus:outline-none"
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <h2 className="truncate font-display text-sm font-semibold text-[#F5FAFF]">
                      {activeProject.title}
                    </h2>
                  )}
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#7F93AA]">
                    // {activeProject.modelUsed}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      soundFx.play('hud_click');
                      onDeleteProject(activeProject.id);
                    }}
                    title="Delete project"
                    className="cursor-pointer rounded-lg p-1 text-[#6F849B] transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  {activeProject.isGenerating && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/12 px-2.5 py-0.5 font-mono text-[10px] text-[var(--hud-accent)]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>
                        {activeFile
                          ? `Synthesizing ${activeFile.path} (${activeFile.content.split('\n').length}L)…`
                          : 'Initializing compiler stream…'}
                      </span>
                    </span>
                  )}
                </div>
                {activeProject.summary && (
                  <p className="mt-1 truncate pl-9.5 text-xs text-[#7F93AA]">
                    {activeProject.summary}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeProject.files.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        const blob = buildZipBlob(activeProject.files);
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `${activeProject.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'}.zip`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      title="Download all project files as a .zip bundle"
                      className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[var(--hud-accent)]/45 hover:text-white"
                    >
                      <Archive className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                      <span>ZIP</span>
                    </button>
                    {onSaveProjectToVault && (
                      <button
                        type="button"
                        onClick={() => {
                          soundFx.play('hud_click');
                          onSaveProjectToVault(activeProject);
                          setSavedProjectAll(true);
                          setTimeout(() => setSavedProjectAll(false), 2000);
                        }}
                        title="Save all project files into a folder in Vault"
                        className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[var(--hud-accent)]/45 hover:text-white"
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
                      soundFx.play('target_lock');
                      window.dispatchEvent(
                        new CustomEvent('jarvis-code-app-control', {
                          detail: { action: 'showcase' },
                        })
                      );
                    }}
                    title="Auto-showcase all interactive features in this app"
                    className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/14 px-2.5 py-1.5 text-xs font-medium text-[#F5FAFF] transition-colors hover:bg-[var(--hud-accent)]/24"
                  >
                    <Play className="h-3 w-3 fill-current text-[var(--hud-accent)]" />
                    <span>Showcase</span>
                  </button>
                )}
                {previewHtml && (
                  <div className="flex items-center rounded-xl border border-white/[0.09] bg-[#040812] p-0.5">
                    {(
                      [
                        { id: 'code', label: 'Code', Icon: Code2 },
                        { id: 'preview', label: 'Preview', Icon: Eye },
                      ] as const
                    ).map(({ id, label, Icon }) => {
                      const active = effectiveViewMode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            soundFx.play('hud_click');
                            setViewMode(id);
                          }}
                          className={`relative inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                            active ? 'text-[#F5FAFF]' : 'text-[#8499B0] hover:text-slate-200'
                          }`}
                        >
                          {active && (
                            <motion.div
                              layoutId="codeViewModePill"
                              transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                              className="absolute inset-0 rounded-lg border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/18"
                            />
                          )}
                          <Icon
                            className={`relative z-10 h-3 w-3 ${active ? 'text-[var(--hud-accent)]' : ''}`}
                          />
                          <span className="relative z-10">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Animated Laser Synthesis Progress Bar when Generating */}
              {activeProject.isGenerating && (
                <div className="pointer-events-none absolute right-0 bottom-0 left-0 h-[2px] overflow-hidden bg-white/[0.05]">
                  <motion.div
                    initial={{ x: '-100%' }}
                    animate={{ x: '200%' }}
                    transition={{ repeat: Infinity, duration: 1.4, ease: 'linear' }}
                    className="h-full w-1/2"
                    style={{
                      background:
                        'linear-gradient(90deg, transparent, var(--hud-accent), transparent)',
                    }}
                  />
                </div>
              )}
            </div>

            {/* File Tabs + Utilities Strip */}
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] bg-[#040811]/92 px-3 py-1.5 backdrop-blur-md">
              <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                {activeProject.files.map((file, idx) => {
                  const isActive = file.path === activeFile?.path;
                  return (
                    <button
                      key={`${file.path}::${idx}`}
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        setSelectedFilePath(file.path);
                      }}
                      className={`relative inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] transition-all ${
                        isActive
                          ? 'border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 text-[#F5FAFF]'
                          : 'border-transparent text-[#7D92A8] hover:bg-white/[0.04] hover:text-slate-200'
                      }`}
                    >
                      <FileCode2
                        className={`h-3 w-3 ${isActive ? 'text-[var(--hud-accent)]' : ''}`}
                      />
                      <span>{file.path}</span>
                      {isActive && (
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: 'var(--hud-accent)',
                            boxShadow: '0 0 8px var(--hud-accent-glow)',
                          }}
                        />
                      )}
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
                        soundFx.play('hud_click');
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
                        className="w-28 rounded-lg border border-[var(--hud-accent)]/50 bg-[#060C18] px-2 py-0.5 font-mono text-[11px] text-slate-100 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="cursor-pointer rounded-lg bg-[var(--hud-accent)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#041019]"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingFile(false);
                          setNewFileName('');
                        }}
                        className="cursor-pointer text-slate-400 hover:text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        setCreatingFile(true);
                      }}
                      title="Create a new file in this project"
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-dashed border-white/[0.14] px-2.5 py-1 font-mono text-[11px] text-[#7D92A8] transition-colors hover:border-[var(--hud-accent)]/45 hover:text-[#F5FAFF]"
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
                      onClick={() => {
                        soundFx.play('hud_click');
                        uploadInputRef.current?.click();
                      }}
                      title="Upload code file(s) to Code tab"
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-[var(--hud-accent)]/45 hover:text-white"
                    >
                      <Upload className="h-3 w-3" />
                      <span>Upload</span>
                    </button>
                  )}
                  {onLoadVaultItem && vaultItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        setVaultPickerOpen((v) => !v);
                      }}
                      title="Load file from Vault"
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-[var(--hud-accent)]/45 hover:text-white"
                    >
                      <FolderOpen className="h-3 w-3" />
                      <span>From Vault</span>
                    </button>
                  )}
                  {vaultPickerOpen && onLoadVaultItem && (
                    <div className="jarvis-hud-plate absolute top-8 right-0 z-30 max-h-60 w-72 overflow-y-auto rounded-xl p-1.5 shadow-2xl">
                      {vaultItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            soundFx.play('hud_click');
                            onLoadVaultItem(item);
                            setVaultPickerOpen(false);
                          }}
                          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[var(--hud-accent)]/14"
                        >
                          <span className="truncate font-mono text-[11px]">{item.path}</span>
                          <span className="shrink-0 font-mono text-[10px] text-[#7D92A8]">
                            {item.ext}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {onUpdateFileContent && (
                    <button
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        setIsEditingFile((v) => !v);
                      }}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                        isEditingFile
                          ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/[0.08] bg-white/[0.03] text-slate-300 hover:border-[var(--hud-accent)]/45 hover:text-white'
                      }`}
                    >
                      {isEditingFile ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Pencil className="h-3 w-3" />
                      )}
                      <span>{isEditingFile ? 'Done' : 'Edit'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      soundFx.play('hud_click');
                      void handleCopy();
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-[var(--hud-accent)]/45 hover:text-white"
                  >
                    {copied ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      soundFx.play('hud_click');
                      handleDownload();
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-[var(--hud-accent)]/45 hover:text-white"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download</span>
                  </button>
                  {onSaveFileToVault && (
                    <button
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        handleSaveToVault();
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-[var(--hud-accent)]/45 hover:text-white"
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
            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              {effectiveViewMode === 'code' && (
                <div
                  ref={codeScrollRef}
                  className="chat-scroll-area min-h-0 flex-1 overflow-auto bg-[#02050A]/90 p-4 font-mono text-xs leading-relaxed text-[#D6E6F2]"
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
                            <tr key={idx} className="hover:bg-[var(--hud-accent)]/[0.04]">
                              <td className="w-11 select-none border-r border-white/[0.05] pr-3 text-right align-top text-[11px] tabular-nums text-[#4E647B]">
                                {idx + 1}
                              </td>
                              <td className="whitespace-pre-wrap break-words pl-4 text-[#E2EFFA]">
                                {line || ' '}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )
                  ) : (
                    <div className="flex h-full items-center justify-center font-mono text-xs text-[#6B8098]">
                      {activeProject.isGenerating
                        ? 'Receiving holographic code stream…'
                        : 'No file selected.'}
                    </div>
                  )}
                </div>
              )}

              {effectiveViewMode === 'preview' && previewHtml && (
                <motion.div
                  key={`preview-${activeProject.id}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.25 }}
                  className="relative min-h-[260px] flex-1 bg-white"
                >
                  <iframe
                    ref={previewIframeRef}
                    title={`${activeProject.title} Preview`}
                    sandbox="allow-scripts allow-forms allow-modals allow-popups allow-same-origin"
                    srcDoc={previewHtml}
                    className="h-full w-full border-0"
                  />
                  {previewErrors.length > 0 && !activeProject.isGenerating && (
                    <div className="jarvis-hud-plate absolute right-3 bottom-3 left-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border-rose-500/45 bg-[#0A0710]/95 px-3.5 py-2.5 text-xs text-rose-200 shadow-2xl">
                      <div className="min-w-0 flex-1">
                        <span className="font-mono font-semibold text-rose-400">
                          {previewErrors.length} Preview{' '}
                          {previewErrors.length === 1 ? 'Error' : 'Errors'}:
                        </span>{' '}
                        <span className="truncate font-mono text-[11px] text-rose-100/90">
                          {previewErrors[previewErrors.length - 1]}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            soundFx.play('target_lock');
                            const errSummary = previewErrors.join('\n');
                            setPreviewErrors([]);
                            onEditActive(
                              `Fix these runtime console errors in the preview:\n${errSummary}`
                            );
                          }}
                          className="cursor-pointer rounded-lg bg-rose-500 px-3 py-1 text-[11px] font-medium text-white transition-colors hover:bg-rose-400"
                        >
                          Auto-Fix with J.A.R.V.I.S.
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewErrors([])}
                          className="cursor-pointer rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}
                </motion.div>
              )}
            </div>
          </>
        )}

        {/* Bottom Prompt Console */}
        <div className="border-t border-white/[0.08] bg-[#040914]/90 px-4 py-3 backdrop-blur-xl">
          <form
            onSubmit={handleSubmitPrompt}
            className="jarvis-hud-plate mx-auto flex max-w-3xl items-center gap-2.5 rounded-2xl px-3.5 py-1.5 transition-all focus-within:border-[var(--hud-accent)]/60"
          >
            <div
              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full transition-transform hover:scale-110"
              title={
                liveState !== 'connected'
                  ? 'Click to connect voice microphone'
                  : micMuted
                    ? 'Microphone muted — Click to unmute'
                    : 'Microphone active — Click to mute'
              }
            >
              <div className="origin-center scale-[0.44]">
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
                  ? `Iterate on "${activeProject.title}" or synthesize a new module…`
                  : 'Command Stark Code Studio to build an app or script…'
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
                  soundFx.play('target_lock');
                  onGenerateNew(q);
                  setPromptInput('');
                }}
                className="cursor-pointer rounded-lg border border-white/[0.11] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-[var(--hud-accent)]/45 hover:text-white disabled:opacity-40"
              >
                New
              </button>
            )}
            <button
              type="submit"
              disabled={!promptInput.trim() || Boolean(activeProject?.isGenerating)}
              title={activeProject ? 'Update Code' : 'Generate Code'}
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/20 text-[var(--hud-accent)] transition-all hover:bg-[var(--hud-accent)] hover:text-[#041019] disabled:opacity-40"
              style={{ boxShadow: '0 0 14px var(--hud-accent-soft)' }}
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
