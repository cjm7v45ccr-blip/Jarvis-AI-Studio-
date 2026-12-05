import { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';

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

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#38d9f5]/30 bg-[#050b14]/95 shadow-[0_32px_96px_rgba(0,0,0,0.9),0_0_40px_rgba(56,217,245,0.14)] backdrop-blur-xl"
        role="dialog"
        aria-label="Keyboard Shortcuts"
      >
        <header className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Keyboard className="h-4 w-4 text-[#38d9f5]" />
            <h2 className="font-display text-sm font-semibold tracking-wide text-[#f0f6fc]">
              Studio Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#7aa2b8] hover:bg-white/[0.06] hover:text-white cursor-pointer"
            aria-label="Close shortcuts"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="p-5 space-y-5 max-h-[70vh] overflow-y-auto">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-[#5d7c8f]">
                {group.title}
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#040810]/80 divide-y divide-white/[0.04]">
                {group.items.map((item) => (
                  <div
                    key={item.action}
                    className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-xs"
                  >
                    <span className="text-[#d6e4f0]">{item.action}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k, i) => (
                        <span key={k} className="inline-flex items-center gap-1">
                          {i > 0 && <span className="text-[#5d7c8f] text-[10px]">+</span>}
                          <kbd className="rounded-md border border-white/[0.12] bg-[#0a1322] px-2 py-0.5 font-mono text-[10.5px] text-[#7ceeff]">
                            {k}
                          </kbd>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
