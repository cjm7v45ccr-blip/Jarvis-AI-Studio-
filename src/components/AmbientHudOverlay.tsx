import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Radio, Sparkles } from 'lucide-react';
import type { LiveConnectionState } from '../types/jarvis';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';
import { HUD_SPRING_MODAL, HUD_SPRING_PANEL, hudBackdropMotion } from '../engine/hudMotion';

interface AmbientHudOverlayProps {
  isOpen: boolean;
  persona: HudPersona;
  liveState: LiveConnectionState;
  onDismiss: () => void;
}

export function AmbientHudOverlay({
  isOpen,
  persona,
  liveState,
  onDismiss,
}: AmbientHudOverlayProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!isOpen) return;
    const id = window.setInterval(() => setNow(new Date()), 1000);
    const onKey = () => onDismiss();
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onDismiss]);

  const theme = getHudTheme(persona);
  const accent = theme.accent;
  const sec = now.getSeconds();
  const secAngle = (sec / 60) * 360;

  const timeStr = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const secStr = String(sec).padStart(2, '0');
  const dateStr = now.toLocaleDateString([], {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          {...hudBackdropMotion}
          onClick={onDismiss}
          className="fixed inset-0 z-[110] flex flex-col items-center justify-center bg-[#02050a]/95 backdrop-blur-xl select-none cursor-pointer overflow-hidden"
        >
          {/* Subtle HUD Grid Background */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{
              backgroundImage: `radial-gradient(${accent} 1px, transparent 1px)`,
              backgroundSize: '36px 36px',
            }}
          />

          {/* Corner Tactical Reticles */}
          <motion.div
            initial={{ opacity: 0, scale: 1.04 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.03 }}
            transition={HUD_SPRING_PANEL}
            className="pointer-events-none absolute inset-6"
          >
            <div className="absolute top-0 left-0 h-8 w-8 border-t-2 border-l-2" style={{ borderColor: accent }} />
            <div className="absolute top-0 right-0 h-8 w-8 border-t-2 border-r-2" style={{ borderColor: accent }} />
            <div className="absolute bottom-0 left-0 h-8 w-8 border-b-2 border-l-2" style={{ borderColor: accent }} />
            <div className="absolute bottom-0 right-0 h-8 w-8 border-b-2 border-r-2" style={{ borderColor: accent }} />
          </motion.div>

          {/* Central Orbital Clock & Arc Reactor Sweep */}
          <motion.div
            initial={{ opacity: 0, scale: 0.86 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.92 }}
            transition={HUD_SPRING_MODAL}
            className="relative flex h-[340px] w-[340px] items-center justify-center"
          >
            <svg viewBox="0 0 340 340" className="absolute inset-0 h-full w-full">
              <circle
                cx="170"
                cy="170"
                r="156"
                fill="none"
                stroke={accent}
                strokeOpacity="0.16"
                strokeWidth="1"
                strokeDasharray="4 8"
              />
              <g style={{ transformOrigin: '170px 170px', animation: 'jarvis-spin-slow 40s linear infinite' }}>
                <circle
                  cx="170"
                  cy="170"
                  r="142"
                  fill="none"
                  stroke={accent}
                  strokeOpacity="0.32"
                  strokeWidth="2"
                  strokeDasharray="44 22 10 22"
                />
              </g>
              <g style={{ transformOrigin: '170px 170px', animation: 'jarvis-spin-reverse 24s linear infinite' }}>
                <circle
                  cx="170"
                  cy="170"
                  r="122"
                  fill="none"
                  stroke={accent}
                  strokeOpacity="0.22"
                  strokeWidth="1"
                  strokeDasharray="2 6"
                />
              </g>
              {/* Live Second Sweep Indicator */}
              <g style={{ transformOrigin: '170px 170px', transform: `rotate(${secAngle}deg)` }}>
                <circle cx="170" cy="14" r="4" fill={accent} />
                <line
                  x1="170"
                  y1="18"
                  x2="170"
                  y2="34"
                  stroke={accent}
                  strokeOpacity="0.8"
                  strokeWidth="1.5"
                />
              </g>
            </svg>

            <div className="relative z-10 flex flex-col items-center text-center">
              <div className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.28em]" style={{ color: accent }}>
                <Sparkles className="h-3 w-3" />
                <span>{theme.label} STANDBY</span>
              </div>
              <div className="mt-2 flex items-baseline font-mono tracking-tight text-white">
                <span className="text-6xl font-light">{timeStr}</span>
                <span className="ml-1.5 text-xl font-light" style={{ color: accent }}>
                  :{secStr}
                </span>
              </div>
              <div className="mt-2 font-mono text-xs uppercase tracking-[0.2em] text-slate-400">
                {dateStr}
              </div>
            </div>
          </motion.div>

          {/* Bottom Status Strip */}
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.95 }}
            transition={{ ...HUD_SPRING_PANEL, delay: 0.06 }}
            className="mt-8 flex items-center gap-4 rounded-full border border-white/[0.08] bg-white/[0.03] px-5 py-2 font-mono text-[11px] text-slate-300"
          >
            <span className="inline-flex items-center gap-1.5">
              <Radio
                className="h-3.5 w-3.5"
                style={{ color: liveState === 'connected' ? '#34d399' : accent }}
              />
              <span>Voice Core: {liveState === 'connected' ? 'LIVE' : 'STANDBY'}</span>
            </span>
            <span className="text-white/20">|</span>
            <span className="text-slate-400">Click or press any key to wake HUD</span>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
