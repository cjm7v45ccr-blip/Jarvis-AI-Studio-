import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { GripHorizontal, Maximize2, Minimize2, Plus, Sparkles, X } from 'lucide-react';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';
import {
  HUD_SPRING_POPOVER,
  hudBackdropMotion,
  hudFloatingPanelMotion,
  hudModalMotion,
} from '../engine/hudMotion';
import { soundFx } from '../engine/soundFx';

export interface PersistentHudWidget {
  id: string;
  title: string;
  prompt?: string;
  html: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized?: boolean;
  createdAt: number;
}

const STORAGE_KEY = 'jarvis_persistent_hud_widgets_v1';

export function loadPersistentHudWidgets(): PersistentHudWidget[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePersistentHudWidgets(widgets: PersistentHudWidget[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(widgets));
  } catch {
    // ignore quota errors
  }
}

interface PersistentHudWidgetsProps {
  widgets: PersistentHudWidget[];
  persona: HudPersona;
  onUpdateWidget: (id: string, patch: Partial<PersistentHudWidget>) => void;
  onRemoveWidget: (id: string) => void;
  onCreateWidgetFromPrompt: (prompt: string) => Promise<void>;
  isCreatorOpen: boolean;
  onCloseCreator: () => void;
}

export function PersistentHudWidgets({
  widgets,
  persona,
  onUpdateWidget,
  onRemoveWidget,
  onCreateWidgetFromPrompt,
  isCreatorOpen,
  onCloseCreator,
}: PersistentHudWidgetsProps) {
  const [prompt, setPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const accent = getHudTheme(persona).accent;

  useEffect(() => {
    if (!isCreatorOpen) {
      setError(null);
    }
  }, [isCreatorOpen]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = prompt.trim();
    if (!q || isGenerating) return;
    setIsGenerating(true);
    setError(null);
    soundFx.play('repulsor');
    try {
      await onCreateWidgetFromPrompt(q);
      setPrompt('');
      onCloseCreator();
      soundFx.play('complete');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate widget');
      soundFx.play('alert');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <>
      {/* Draggable Persistent Custom Widgets */}
      <AnimatePresence>
        {widgets.map((w) => (
          <motion.div
            key={w.id}
            {...hudFloatingPanelMotion}
            style={{
              left: w.x,
              top: w.y,
              width: w.minimized ? 230 : w.width,
              borderColor: `${accent}44`,
            }}
            className="fixed z-[65] rounded-xl border bg-[#050d17]/90 backdrop-blur-xl shadow-[0_18px_48px_rgba(0,0,0,0.6)] overflow-hidden select-none origin-top-left"
          >
            {/* Draggable Header */}
            <div
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                dragRef.current = {
                  id: w.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: w.x,
                  origY: w.y,
                };
              }}
              onPointerMove={(e) => {
                if (!dragRef.current || dragRef.current.id !== w.id) return;
                const dx = e.clientX - dragRef.current.startX;
                const dy = e.clientY - dragRef.current.startY;
                onUpdateWidget(w.id, {
                  x: Math.max(8, Math.min(window.innerWidth - 200, dragRef.current.origX + dx)),
                  y: Math.max(8, Math.min(window.innerHeight - 80, dragRef.current.origY + dy)),
                });
              }}
              onPointerUp={() => {
                dragRef.current = null;
              }}
              className="flex items-center justify-between border-b border-white/[0.08] px-3 py-2 cursor-grab active:cursor-grabbing"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="h-1.5 w-1.5 rotate-45 shrink-0" style={{ backgroundColor: accent }} />
                <span className="truncate font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-200">
                  {w.title}
                </span>
              </div>
              <div className="flex items-center gap-1 text-slate-400 shrink-0">
                <GripHorizontal className="h-3.5 w-3.5 opacity-50" />
                <button
                  type="button"
                  onClick={() => onUpdateWidget(w.id, { minimized: !w.minimized })}
                  className="rounded p-0.5 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                  title={w.minimized ? 'Expand widget' : 'Minimize widget'}
                >
                  {w.minimized ? <Maximize2 className="h-3 w-3" /> : <Minimize2 className="h-3 w-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('hud_click');
                    onRemoveWidget(w.id);
                  }}
                  className="rounded p-0.5 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
                  title="Remove widget"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>

            {/* Sandboxed Custom HTML/JS Widget Body */}
            <AnimatePresence initial={false}>
              {!w.minimized && (
                <motion.div
                  key="widget-body"
                  initial={{ opacity: 0, scaleY: 0.94 }}
                  animate={{ opacity: 1, scaleY: 1 }}
                  exit={{ opacity: 0, scaleY: 0.94 }}
                  transition={HUD_SPRING_POPOVER}
                  className="origin-top"
                >
                  <iframe
                    title={w.title}
                    sandbox="allow-scripts"
                    srcDoc={w.html}
                    style={{ height: w.height }}
                    className="w-full border-0 bg-transparent"
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        ))}
      </AnimatePresence>

      {/* Custom Widget Builder Modal */}
      <AnimatePresence>
        {isCreatorOpen && (
          <motion.div
            {...hudBackdropMotion}
            onClick={onCloseCreator}
            className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
          >
            <motion.div
              {...hudModalMotion}
              onClick={(e) => e.stopPropagation()}
              style={{ borderColor: `${accent}55` }}
              className="jarvis-hud-plate w-full max-w-md rounded-2xl border bg-[#060e1a]/95 p-5 shadow-2xl origin-center"
            >
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4" style={{ color: accent }} />
                <h3 className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-white">
                  Create Persistent HUD Widget
                </h3>
              </div>
              <button
                type="button"
                onClick={onCloseCreator}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleGenerate(e)} className="mt-4 space-y-3">
              <p className="font-mono text-[11px] text-slate-400 leading-relaxed">
                Describe any custom widget (Pomodoro timer, crypto ticker, scratchpad, unit converter, live checklist). Jarvis will code it and pin it permanently to your HUD.
              </p>

              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g. A 25-minute Pomodoro focus timer with start/pause/reset buttons and progress ring"
                className="w-full rounded-xl border border-white/[0.1] bg-[#03070f] p-3 font-mono text-xs text-white placeholder-slate-500 outline-none focus:border-[#38d9f5]/50"
              />

              <div className="flex flex-wrap gap-1.5">
                {[
                  'Pomodoro focus timer',
                  'Quick sticky notes pad',
                  'World clock (NYC, London, Tokyo)',
                  'Ohm’s Law & RC calculator',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setPrompt(preset)}
                    className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] text-slate-300 hover:border-[#38d9f5]/40 hover:text-white cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              {error && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 font-mono text-[11px] text-rose-300">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onCloseCreator}
                  className="rounded-lg border border-white/[0.1] px-3.5 py-1.5 font-mono text-xs text-slate-300 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!prompt.trim() || isGenerating}
                  style={{ backgroundColor: accent }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 font-mono text-xs font-semibold text-[#030811] disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isGenerating ? 'Coding Widget...' : 'Build & Pin'}</span>
                </button>
              </div>
            </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
