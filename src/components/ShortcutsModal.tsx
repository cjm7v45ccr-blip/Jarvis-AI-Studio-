import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Keyboard, X } from 'lucide-react';
import { HUD_SPRING_ITEM, hudBackdropMotion, hudModalMotion } from '../engine/hudMotion';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ keys: string[]; action: string }>;
}> = [
  {
    title: 'Global Navigation & Control',
    items: [
      { keys: ['Cmd / Ctrl', 'K'], action: 'Open Command Palette (Quick Jump)' },
      { keys: ['\\'], action: 'Toggle Live Voice Microphone' },
      { keys: ['Esc'], action: 'Interrupt Speech / Close Active Modal' },
      { keys: ['?'], action: 'Toggle Keyboard Shortcuts Overlay' },
    ],
  },
  {
    title: '3D Workshop Stage',
    items: [
      { keys: ['Shift', 'G'], action: 'Toggle Optical Hand Gesture Mode' },
      { keys: ['Shift', 'P'], action: 'Toggle 6-DOF Rigid Body Physics' },
      { keys: ['Shift', 'E'], action: 'Toggle Exploded / Assembled View' },
    ],
  },
  {
    title: 'Command Bar & Vault',
    items: [
      { keys: ['Enter'], action: 'Send Message / Execute Command' },
      { keys: ['Shift', 'Enter'], action: 'Insert Newline in Prompt' },
      { keys: ['Arrow Up / Down'], action: 'Navigate Command Palette Results' },
    ],
  },
];

export function ShortcutsModal({ isOpen, onClose }: ShortcutsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          {...hudBackdropMotion}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
          onClick={onClose}
        >
          <motion.div
            {...hudModalMotion}
            onClick={(e) => e.stopPropagation()}
            className="jarvis-hud-plate w-full max-w-lg overflow-hidden rounded-2xl shadow-[0_32px_96px_rgba(0,0,0,0.88)] origin-center"
            role="dialog"
            aria-label="Keyboard Shortcuts"
          >
            <div className="jarvis-specular pointer-events-none h-px w-full opacity-75" aria-hidden="true" />
            <header className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <Keyboard className="h-4 w-4 text-[var(--hud-accent)]" />
                <h2 className="font-display text-sm font-semibold tracking-tight text-[#F1F6FC]">
                  Studio Keyboard Shortcuts
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1 text-[#7D93AA] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
                aria-label="Close shortcuts"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="p-5 space-y-5 max-h-[70vh] overflow-y-auto">
              {SHORTCUT_GROUPS.map((group, idx) => (
                <motion.div
                  key={group.title}
                  initial={{ opacity: 0, y: 10, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ ...HUD_SPRING_ITEM, delay: idx * 0.04 }}
                  className="space-y-2"
                >
                  <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#758CA3]">
                    {group.title}
                  </div>
                  <div className="rounded-xl border border-white/[0.06] bg-[#050A14]/85 divide-y divide-white/[0.05]">
                    {group.items.map((item) => (
                      <div
                        key={item.action}
                        className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-xs"
                      >
                        <span className="text-[#DCE8F4]">{item.action}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          {item.keys.map((k, i) => (
                            <span key={k} className="inline-flex items-center gap-1">
                              {i > 0 && <span className="text-[#6B829A] text-[10px]">+</span>}
                              <kbd className="rounded-md border border-white/[0.12] bg-[#0A1322] px-2 py-0.5 font-mono text-[10.5px] text-[var(--hud-accent)]">
                                {k}
                              </kbd>
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
