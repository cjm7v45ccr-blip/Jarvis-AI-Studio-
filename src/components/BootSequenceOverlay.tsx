import { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Radio, Sparkles, Volume2, VolumeX, ArrowRight } from 'lucide-react';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';
import { HUD_SPRING_ITEM, HUD_SPRING_MODAL, HUD_SPRING_PANEL, HUD_SPRING_WING } from '../engine/hudMotion';
import { StartupOrbCanvas } from './StartupOrbCanvas';

export interface BootSequenceOverlayProps {
  persona: HudPersona;
  bootProgress: number;
  bootStage: string;
  isSpeaking: boolean;
  liveConnected: boolean;
  liveTranscript: string;
  audioNeedsGesture: boolean;
  speakerMuted: boolean;
  getOutputLevel: () => number;
  onUnlockAudio: () => void;
  onToggleMute: () => void;
  onSkip: () => void;
}

const PROGRESS_TICKS = 24;

function VoiceSpectrumCanvas({
  accent,
  isSpeaking,
  getOutputLevel,
}: {
  accent: string;
  isSpeaking: boolean;
  getOutputLevel: () => number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ accent, isSpeaking, getOutputLevel });
  stateRef.current = { accent, isSpeaking, getOutputLevel };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bars = 28;
    const heights = new Float32Array(bars).fill(0.12);
    let rafId = 0;

    const draw = (now: number) => {
      const t = now * 0.001;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 220;
      const h = canvas.clientHeight || 48;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const { accent: color, isSpeaking: speaking, getOutputLevel: readLvl } = stateRef.current;
      const lvl = Math.min(1, readLvl() * 1.65);

      const gap = 3;
      const barW = Math.max(2, (w - gap * (bars - 1)) / bars);
      const center = (bars - 1) / 2;

      for (let i = 0; i < bars; i++) {
        const distNorm = Math.abs(i - center) / Math.max(1, center);
        const envelope = Math.max(0.18, 1 - distNorm * 0.72);
        const idleWave = 0.1 + 0.08 * Math.sin(t * 3.4 + i * 0.45);
        const speechWave = speaking
          ? (0.28 + lvl * 0.82) *
            envelope *
            (0.62 + 0.38 * Math.abs(Math.sin(t * 11.5 + i * 0.68)))
          : idleWave * envelope;
        const target = Math.max(0.08, Math.min(0.96, speechWave));
        heights[i] += (target - heights[i]) * (target > heights[i] ? 0.35 : 0.16);

        const barH = Math.max(3, heights[i] * (h - 6));
        const x = i * (barW + gap);
        const y = (h - barH) * 0.5;

        ctx.fillStyle = color;
        ctx.globalAlpha = speaking ? 0.48 + heights[i] * 0.5 : 0.32 + heights[i] * 0.3;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return <canvas ref={canvasRef} className="h-12 w-full" aria-hidden="true" />;
}

export function BootSequenceOverlay({
  persona,
  bootProgress,
  bootStage,
  isSpeaking,
  liveConnected,
  liveTranscript,
  audioNeedsGesture,
  speakerMuted,
  getOutputLevel,
  onUnlockAudio,
  onToggleMute,
  onSkip,
}: BootSequenceOverlayProps) {
  const theme = getHudTheme(persona);
  const accent = theme.accent;
  const glow = theme.glow;
  const soft = theme.soft;

  // Allow pressing Space or Enter while booting to engage live audio immediately
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onSkip();
      } else if ((e.key === ' ' || e.key === 'Enter') && audioNeedsGesture && !speakerMuted) {
        e.preventDefault();
        onUnlockAudio();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [audioNeedsGesture, onSkip, onUnlockAudio, speakerMuted]);

  const subsystems = useMemo(
    () => [
      { id: 'core', label: `${theme.label} Neural Core`, threshold: 16 },
      { id: 'vault', label: 'Knowledge Vault & Memory', threshold: 36 },
      { id: 'optics', label: 'Spatial Visor & HUD Grid', threshold: 56 },
      { id: 'audio', label: 'Acoustic DSP Bus', threshold: 74 },
      {
        id: 'voice',
        label: `Live Voice (${theme.voiceName})`,
        threshold: 88,
        forceReady: liveConnected,
      },
    ],
    [liveConnected, theme.label, theme.voiceName]
  );

  const clampedPct = Math.max(0, Math.min(100, Math.round(bootProgress)));
  const activeTicks = Math.round((clampedPct / 100) * PROGRESS_TICKS);

  const handleSurfaceInteract = () => {
    if (audioNeedsGesture && !speakerMuted) {
      onUnlockAudio();
    }
  };

  return (
    <motion.div
      key="jarvis-boot-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.07 }}
      transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
      onPointerDown={handleSurfaceInteract}
      className={`fixed inset-0 z-[100] flex flex-col justify-between overflow-hidden bg-[#03060B] text-[#EEF4FC] select-none ${
        audioNeedsGesture && !speakerMuted ? 'cursor-pointer' : ''
      }`}
    >
      {/* Layer 1: Persona-Adaptive Voice-Reactive Holographic Core */}
      <StartupOrbCanvas
        accentHex={theme.accent}
        secondaryHex={theme.secondary}
        progress={clampedPct}
        isSpeaking={isSpeaking}
        getAudioLevel={getOutputLevel}
      />

      {/* Layer 2: Tactical Micro-Grid + Vertical Calibration Scan Beam */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.14]"
        style={{
          backgroundImage: `radial-gradient(${accent} 1px, transparent 1px)`,
          backgroundSize: '38px 38px',
        }}
      />
      <motion.div
        aria-hidden="true"
        initial={{ y: '-14vh', opacity: 0 }}
        animate={{ y: '112vh', opacity: [0, 0.85, 0.85, 0] }}
        transition={{ duration: 3.1, repeat: Infinity, ease: 'linear' }}
        className="pointer-events-none fixed inset-x-0 top-0 h-24"
        style={{
          background: `linear-gradient(180deg, transparent 0%, ${accent}14 60%, ${accent}52 94%, transparent 100%)`,
        }}
      />

      {/* Layer 3: Animated Optical Corner Brackets */}
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0, scale: 1.06 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={HUD_SPRING_MODAL}
        className="pointer-events-none fixed inset-4 sm:inset-7"
      >
        <div
          className="absolute top-0 left-0 h-9 w-9 border-t-2 border-l-2 rounded-tl-sm"
          style={{ borderColor: accent, boxShadow: `0 0 18px ${soft}` }}
        />
        <div
          className="absolute top-0 right-0 h-9 w-9 border-t-2 border-r-2 rounded-tr-sm"
          style={{ borderColor: accent, boxShadow: `0 0 18px ${soft}` }}
        />
        <div
          className="absolute bottom-0 left-0 h-9 w-9 border-b-2 border-l-2 rounded-bl-sm"
          style={{ borderColor: accent, boxShadow: `0 0 18px ${soft}` }}
        />
        <div
          className="absolute bottom-0 right-0 h-9 w-9 border-b-2 border-r-2 rounded-br-sm"
          style={{ borderColor: accent, boxShadow: `0 0 18px ${soft}` }}
        />
      </motion.div>

      {/* Layer 4: Top Stark Designation Bar */}
      <motion.header
        initial={{ opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...HUD_SPRING_PANEL, delay: 0.08 }}
        className="relative z-10 flex items-center justify-between px-7 sm:px-12 pt-6 sm:pt-9"
      >
        <div className="flex items-center gap-3">
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{
              backgroundColor: accent,
              boxShadow: `0 0 14px ${glow}`,
            }}
          />
          <div>
            <div className="font-display text-xs sm:text-sm font-semibold tracking-[0.28em] text-[#F4F8FE]">
              {theme.label}
            </div>
            <div className="font-mono text-[9.5px] tracking-[0.2em] uppercase text-[#7E96B0]">
              {theme.bootDesignation}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 font-mono text-[10.5px] uppercase tracking-[0.16em]">
          <span
            className="inline-flex items-center gap-2 rounded-full border px-3 py-1 backdrop-blur-md"
            style={{
              borderColor: isSpeaking ? `${accent}88` : 'rgba(255,255,255,0.12)',
              backgroundColor: isSpeaking ? soft : 'rgba(6, 12, 22, 0.72)',
              color: isSpeaking ? '#F8FBFF' : '#8EA6C0',
            }}
          >
            <Radio
              className={`h-3 w-3 ${isSpeaking ? 'animate-pulse' : ''}`}
              style={{ color: liveConnected ? accent : '#647991' }}
            />
            <span>
              {isSpeaking
                ? 'Voice Active'
                : liveConnected
                  ? `Voice · ${theme.voiceName}`
                  : 'Linking Voice'}
            </span>
          </span>
        </div>
      </motion.header>

      {/* Layer 5: Left & Right 3D Helmet Calibration Wings */}
      <div className="pointer-events-none relative z-10 flex-1 w-full">
        {/* Left Wing: Subsystem Initialization Matrix */}
        <motion.aside
          initial={{ opacity: 0, x: -34, scale: 0.94, rotateY: 14 }}
          animate={{ opacity: 1, x: 0, scale: 1, rotateY: 8 }}
          transition={{ ...HUD_SPRING_WING, delay: 0.14 }}
          style={{ transformPerspective: 1100, transformOrigin: 'left center' }}
          className="hidden lg:flex absolute left-10 xl:left-14 top-1/2 -translate-y-1/2 w-[256px] xl:w-[278px] flex-col gap-3"
        >
          <div className="jarvis-hud-plate rounded-2xl p-4 backdrop-blur-xl">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5 font-mono text-[10px] uppercase tracking-[0.18em]">
              <span style={{ color: accent }}>Subsystem Matrix</span>
              <span className="text-[#7E95AF] tabular-nums">{clampedPct}%</span>
            </div>

            <div className="mt-3 space-y-2.5">
              {subsystems.map((sub, idx) => {
                const ready = Boolean(sub.forceReady) || clampedPct >= sub.threshold;
                const active = !ready && clampedPct >= sub.threshold - 20;
                return (
                  <motion.div
                    key={sub.id}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ ...HUD_SPRING_ITEM, delay: 0.18 + idx * 0.06 }}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-md border transition-colors duration-300"
                        style={{
                          borderColor: ready ? `${accent}88` : 'rgba(255,255,255,0.12)',
                          backgroundColor: ready ? soft : 'rgba(255,255,255,0.02)',
                          color: ready ? accent : '#6E849D',
                        }}
                      >
                        {ready ? (
                          <Check className="h-2.5 w-2.5" />
                        ) : (
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${active ? 'animate-pulse' : ''}`}
                            style={{ backgroundColor: active ? accent : '#4A5F77' }}
                          />
                        )}
                      </span>
                      <span
                        className={`truncate font-mono text-[10.5px] ${
                          ready ? 'text-[#EBF3FC]' : active ? 'text-[#B5CBE0]' : 'text-[#667C94]'
                        }`}
                      >
                        {sub.label}
                      </span>
                    </div>
                    <span
                      className="shrink-0 font-mono text-[9.5px] tracking-[0.12em] uppercase"
                      style={{ color: ready ? accent : active ? '#9AB2CB' : '#4E6278' }}
                    >
                      {ready ? 'OK' : active ? 'SYNC' : 'WAIT'}
                    </span>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </motion.aside>

        {/* Right Wing: Live Voice Spectrum & Calibration Dial */}
        <motion.aside
          initial={{ opacity: 0, x: 34, scale: 0.94, rotateY: -14 }}
          animate={{ opacity: 1, x: 0, scale: 1, rotateY: -8 }}
          transition={{ ...HUD_SPRING_WING, delay: 0.18 }}
          style={{ transformPerspective: 1100, transformOrigin: 'right center' }}
          className="hidden lg:flex absolute right-10 xl:right-14 top-1/2 -translate-y-1/2 w-[256px] xl:w-[278px] flex-col gap-3"
        >
          <div className="jarvis-hud-plate rounded-2xl p-4 backdrop-blur-xl">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5 font-mono text-[10px] uppercase tracking-[0.18em]">
              <span style={{ color: accent }}>Vocal Telemetry</span>
              <span className="text-[#7E95AF]">{theme.voiceName}</span>
            </div>

            <div className="mt-3 rounded-xl border border-white/[0.06] bg-[#040811]/90 px-2.5 py-2">
              <VoiceSpectrumCanvas
                accent={accent}
                isSpeaking={isSpeaking}
                getOutputLevel={getOutputLevel}
              />
            </div>

            <div className="mt-3 flex items-center justify-between text-[10.5px] font-mono">
              <span className="text-[#7A91AA]">LINK STATUS</span>
              <span style={{ color: isSpeaking ? accent : liveConnected ? '#34d399' : '#94AAC2' }}>
                {isSpeaking ? 'TRANSMITTING' : liveConnected ? 'ONLINE' : 'CALIBRATING'}
              </span>
            </div>
          </div>
        </motion.aside>
      </div>

      {/* Layer 6: Bottom Center Subtitle, Segmented Progress & Controls */}
      <motion.footer
        initial={{ opacity: 0, y: 18, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ ...HUD_SPRING_PANEL, delay: 0.12 }}
        className="relative z-10 flex flex-col items-center px-6 pb-8 sm:pb-11 text-center"
      >
        {/* Live Spoken Subtitle / Voice Prompt */}
        <div className="min-h-[44px] flex items-center justify-center mb-3 max-w-xl">
          <AnimatePresence mode="wait">
            {liveTranscript.trim() ? (
              <motion.div
                key="live-caption"
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.97 }}
                transition={HUD_SPRING_ITEM}
                className="jarvis-hud-plate inline-flex items-center gap-2.5 rounded-2xl px-4 py-2 text-xs sm:text-[13px] leading-relaxed text-[#F1F7FE] backdrop-blur-xl"
                style={{ boxShadow: `0 0 28px -10px ${glow}` }}
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} />
                <span>“{liveTranscript.trim()}”</span>
              </motion.div>
            ) : audioNeedsGesture && !speakerMuted ? (
              <motion.button
                key="audio-unlock-cta"
                type="button"
                initial={{ opacity: 0, y: 8, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94 }}
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                transition={HUD_SPRING_ITEM}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onUnlockAudio();
                }}
                style={{
                  borderColor: `${accent}AA`,
                  backgroundColor: soft,
                  boxShadow: `0 0 36px -6px ${glow}`,
                }}
                className="inline-flex items-center gap-2.5 rounded-full border px-5 py-2.5 font-mono text-[11px] font-semibold tracking-[0.14em] uppercase text-white backdrop-blur-xl cursor-pointer"
              >
                <Volume2 className="h-4 w-4 animate-pulse" style={{ color: accent }} />
                <span>Initialize {theme.label} Voice · Click Anywhere or Press Space</span>
              </motion.button>
            ) : (
              <motion.div
                key="boot-subtitle"
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.8 }}
                exit={{ opacity: 0 }}
                className="font-mono text-[10.5px] tracking-[0.22em] uppercase text-[#7E96B0]"
              >
                {theme.subtitle}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Segmented Holographic Progress Bar */}
        <div className="w-full max-w-md space-y-2">
          <div className="flex items-center justify-between font-mono text-[10.5px] tracking-wide">
            <span style={{ color: accent }} className="truncate pr-3">
              {bootStage}
            </span>
            <span className="shrink-0 tabular-nums text-[#DCE8F6]">{clampedPct}%</span>
          </div>

          <div className="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-1" aria-hidden="true">
            {Array.from({ length: PROGRESS_TICKS }, (_, idx) => {
              const lit = idx < activeTicks;
              return (
                <div
                  key={idx}
                  className="h-1.5 rounded-[2px] transition-all duration-200"
                  style={{
                    backgroundColor: lit ? accent : 'rgba(255,255,255,0.09)',
                    boxShadow: lit ? `0 0 10px ${glow}` : 'none',
                    opacity: lit ? 0.95 : 0.55,
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* Bottom-Right Quick Controls (Mute + Skip) */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="fixed bottom-6 right-6 sm:bottom-9 sm:right-10 z-20 flex items-center gap-2"
        >
          <button
            type="button"
            onClick={onToggleMute}
            title={speakerMuted ? 'Unmute boot voice' : 'Mute boot voice'}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.12] bg-[#060D1A]/80 text-[#96AEC8] hover:border-white/[0.25] hover:text-white transition-colors backdrop-blur-md cursor-pointer"
          >
            {speakerMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onSkip}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/[0.12] bg-[#060D1A]/80 px-3 font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#C6D8EC] hover:border-white/[0.28] hover:text-white transition-colors backdrop-blur-md cursor-pointer"
          >
            <span>Enter Studio</span>
            <ArrowRight className="h-3 w-3" style={{ color: accent }} />
          </button>
        </div>
      </motion.footer>
    </motion.div>
  );
}
