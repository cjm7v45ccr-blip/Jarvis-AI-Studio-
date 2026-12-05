import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Lock, RotateCcw, ShieldCheck, Unlock } from 'lucide-react';
import { soundFx } from '../engine/soundFx';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';

interface TetheredLockScreenProps {
  isLocked: boolean;
  persona: HudPersona;
  pinCode: string;
  onUnlock: () => void;
  onChangePin?: (newPin: string) => void;
}

interface BubbleDragState {
  digit: number;
  dx: number;
  dy: number;
  startX: number;
  startY: number;
  moved: boolean;
}

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];

export function TetheredLockScreen({
  isLocked,
  persona,
  pinCode,
  onUnlock,
}: TetheredLockScreenProps) {
  const [entered, setEntered] = useState<string>('');
  const [errorShake, setErrorShake] = useState(false);
  const [unlockedFlash, setUnlockedFlash] = useState(false);
  const [drag, setDrag] = useState<BubbleDragState | null>(null);
  const [phase, setPhase] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const theme = getHudTheme(persona);
  const accent = theme.accent;
  const accentGlow = theme.glow;

  // Gentle orbital float animation for tethered bubbles
  useEffect(() => {
    if (!isLocked) return;
    setEntered('');
    setUnlockedFlash(false);
    setDrag(null);
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setPhase((now - start) / 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isLocked]);

  // Keyboard digit entry support while locked
  useEffect(() => {
    if (!isLocked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handleDigitCommit(Number(e.key));
      } else if (e.key === 'Backspace') {
        setEntered((prev) => prev.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const basePositions = useMemo(() => {
    const orbitR = 178;
    return DIGITS.map((digit, i) => {
      const angle = (i / DIGITS.length) * Math.PI * 2 - Math.PI / 2;
      const floatX = Math.cos(phase * 1.1 + i * 0.9) * 6;
      const floatY = Math.sin(phase * 1.3 + i * 1.1) * 6;
      return {
        digit,
        x: Math.cos(angle) * orbitR + floatX,
        y: Math.sin(angle) * orbitR + floatY,
      };
    });
  }, [phase]);

  const handleDigitCommit = (digit: number) => {
    if (unlockedFlash) return;
    soundFx.play('hud_click');
    const next = (entered + String(digit)).slice(0, pinCode.length);
    setEntered(next);

    if (next.length === pinCode.length) {
      if (next === pinCode) {
        soundFx.play('complete');
        setUnlockedFlash(true);
        window.setTimeout(() => {
          setEntered('');
          setUnlockedFlash(false);
          onUnlock();
        }, 380);
      } else {
        soundFx.play('alert');
        setErrorShake(true);
        window.setTimeout(() => {
          setErrorShake(false);
          setEntered('');
        }, 480);
      }
    }
  };

  const getCurrentPos = (digit: number, bx: number, by: number) => {
    if (drag && drag.digit === digit) {
      return { x: bx + drag.dx, y: by + drag.dy };
    }
    return { x: bx, y: by };
  };

  const isHoveringCore = (x: number, y: number) => Math.hypot(x, y) < 72;

  return (
    <AnimatePresence>
      {isLocked && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28 }}
          className="fixed inset-0 z-[120] flex flex-col items-center justify-center bg-[#02050b]/85 backdrop-blur-2xl select-none"
        >
          {/* Top Security Header */}
          <div className="mb-4 flex flex-col items-center text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.03] px-3.5 py-1 font-mono text-[11px] tracking-[0.22em] text-slate-300">
              <ShieldCheck className="h-3.5 w-3.5" style={{ color: accent }} />
              <span>{theme.label} SECURITY LOCK</span>
            </div>
            <p className="mt-2 font-mono text-[11px] text-slate-400">
              Drag floating numbers into the core (or click/type) • Default PIN:{' '}
              <span className="text-slate-200">{pinCode}</span>
            </p>
          </div>

          {/* Interactive Tethered Field */}
          <motion.div
            ref={containerRef}
            animate={errorShake ? { x: [-12, 12, -8, 8, -4, 4, 0] } : { x: 0 }}
            transition={{ duration: 0.42 }}
            onPointerMove={(e) => {
              if (!drag) return;
              const dx = e.clientX - drag.startX;
              const dy = e.clientY - drag.startY;
              setDrag((prev) =>
                prev
                  ? {
                      ...prev,
                      dx,
                      dy,
                      moved: prev.moved || Math.hypot(dx, dy) > 6,
                    }
                  : null
              );
            }}
            onPointerUp={() => {
              if (!drag) return;
              const base = basePositions.find((p) => p.digit === drag.digit);
              if (base) {
                const finalPos = getCurrentPos(drag.digit, base.x, base.y);
                if (isHoveringCore(finalPos.x, finalPos.y) || !drag.moved) {
                  handleDigitCommit(drag.digit);
                }
              }
              setDrag(null);
            }}
            className="relative flex h-[450px] w-[450px] items-center justify-center touch-none"
          >
            {/* Tether Lines SVG */}
            <svg
              viewBox="-225 -225 450 450"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <circle
                cx="0"
                cy="0"
                r="178"
                fill="none"
                stroke={accent}
                strokeOpacity="0.1"
                strokeWidth="1"
                strokeDasharray="4 8"
              />
              {basePositions.map((pos) => {
                const cur = getCurrentPos(pos.digit, pos.x, pos.y);
                const active = drag?.digit === pos.digit;
                const lockedIn = active && isHoveringCore(cur.x, cur.y);
                return (
                  <g key={pos.digit}>
                    <line
                      x1="0"
                      y1="0"
                      x2={cur.x}
                      y2={cur.y}
                      stroke={lockedIn ? '#34d399' : accent}
                      strokeOpacity={active ? 0.8 : 0.25}
                      strokeWidth={active ? 2 : 1}
                      strokeDasharray={active ? undefined : '3 5'}
                    />
                    <circle
                      cx={cur.x * 0.5}
                      cy={cur.y * 0.5}
                      r={active ? 2.5 : 1.5}
                      fill={accent}
                      fillOpacity={active ? 0.9 : 0.35}
                    />
                  </g>
                );
              })}
            </svg>

            {/* Central Lock Core */}
            <div
              style={{
                borderColor: unlockedFlash ? '#34d399' : errorShake ? '#fb7185' : accent,
                boxShadow: unlockedFlash
                  ? '0 0 40px rgba(52, 211, 153, 0.65)'
                  : `0 0 32px ${accentGlow}, inset 0 0 22px rgba(56,217,245,0.16)`,
              }}
              className="relative z-10 flex h-32 w-32 flex-col items-center justify-center rounded-full border-2 bg-[#060d18]/95 transition-all"
            >
              {unlockedFlash ? (
                <Unlock className="h-7 w-7 text-emerald-400" />
              ) : (
                <Lock
                  className="h-6 w-6"
                  style={{ color: errorShake ? '#fb7185' : accent }}
                />
              )}
              <div className="mt-2.5 flex items-center gap-2">
                {Array.from({ length: pinCode.length }).map((_, idx) => {
                  const filled = idx < entered.length;
                  return (
                    <span
                      key={idx}
                      style={{
                        backgroundColor: filled
                          ? unlockedFlash
                            ? '#34d399'
                            : accent
                          : 'rgba(255,255,255,0.14)',
                        boxShadow: filled ? `0 0 10px ${accent}` : undefined,
                      }}
                      className="h-2.5 w-2.5 rounded-full transition-all"
                    />
                  );
                })}
              </div>
              <span className="mt-2 font-mono text-[9px] uppercase tracking-[0.2em] text-slate-400">
                {unlockedFlash ? 'Access Granted' : errorShake ? 'Invalid PIN' : 'Drop Here'}
              </span>
            </div>

            {/* Floating Numbered Bubbles */}
            {basePositions.map((pos) => {
              const cur = getCurrentPos(pos.digit, pos.x, pos.y);
              const isDragging = drag?.digit === pos.digit;
              const inCore = isDragging && isHoveringCore(cur.x, cur.y);

              return (
                <button
                  key={pos.digit}
                  type="button"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    setDrag({
                      digit: pos.digit,
                      dx: 0,
                      dy: 0,
                      startX: e.clientX,
                      startY: e.clientY,
                      moved: false,
                    });
                  }}
                  style={{
                    transform: `translate(${cur.x}px, ${cur.y}px) scale(${isDragging ? 1.15 : 1})`,
                    borderColor: inCore
                      ? '#34d399'
                      : isDragging
                        ? accent
                        : 'rgba(255,255,255,0.18)',
                    boxShadow: inCore
                      ? '0 0 24px rgba(52, 211, 153, 0.7)'
                      : isDragging
                        ? `0 0 22px ${accentGlow}`
                        : '0 6px 18px rgba(0,0,0,0.45)',
                  }}
                  className="absolute z-20 flex h-12 w-12 items-center justify-center rounded-full border bg-[#081222]/95 font-mono text-base font-semibold text-white transition-colors cursor-grab active:cursor-grabbing"
                >
                  {pos.digit}
                </button>
              );
            })}
          </motion.div>

          {/* Clear PIN button */}
          {entered.length > 0 && (
            <button
              type="button"
              onClick={() => setEntered('')}
              className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1 font-mono text-[11px] text-slate-300 hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Clear</span>
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
