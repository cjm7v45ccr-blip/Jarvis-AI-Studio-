import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Volume2 } from 'lucide-react';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';
import { HUD_SPRING_ITEM, HUD_SPRING_PANEL } from '../engine/hudMotion';
import { soundFx } from '../engine/soundFx';
import { StartupOrbCanvas } from './StartupOrbCanvas';

export interface BootSequenceOverlayProps {
  persona: HudPersona;
  bootProgress: number;
  bootStage: string;
  isSpeaking: boolean;
  liveTranscript: string;
  audioNeedsGesture: boolean;
  speakerMuted: boolean;
  getOutputLevel: () => number;
  onUnlockAudio: () => void;
  onSkip: () => void;
}

export function BootSequenceOverlay({
  persona,
  bootProgress,
  bootStage,
  isSpeaking,
  liveTranscript,
  audioNeedsGesture,
  speakerMuted,
  getOutputLevel,
  onUnlockAudio,
  onSkip,
}: BootSequenceOverlayProps) {
  const theme = getHudTheme(persona);
  const accent = theme.accent;
  const glow = theme.glow;
  const cleanWordmark = theme.label.replace(/\./g, '').trim();

  // Subtle holographic ignition tone when audio is already unlocked on replay
  useEffect(() => {
    if (!speakerMuted && !audioNeedsGesture) {
      soundFx.play('repulsor');
    }
  }, [audioNeedsGesture, persona, speakerMuted]);

  // Any key press or tap immediately engages voice if browser paused autoplay; Escape quietly dismisses
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onSkip();
      } else if (
        audioNeedsGesture &&
        !speakerMuted &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        soundFx.play('target_lock');
        onUnlockAudio();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [audioNeedsGesture, onSkip, onUnlockAudio, speakerMuted]);

  const clampedPct = Math.max(0, Math.min(100, Math.round(bootProgress)));

  const handleSurfaceInteract = () => {
    if (audioNeedsGesture && !speakerMuted) {
      soundFx.play('target_lock');
      onUnlockAudio();
    }
  };

  return (
    <motion.div
      key="jarvis-boot-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.07, filter: 'blur(10px)' }}
      transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
      onPointerDown={handleSurfaceInteract}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-between overflow-hidden bg-[#030407] text-[#EEF4FC] select-none ${
        audioNeedsGesture && !speakerMuted ? 'cursor-pointer' : ''
      }`}
    >
      {/* Full-Bleed 2026 4-Act Spatial Cinema Canvas */}
      <StartupOrbCanvas
        persona={persona}
        wordmark={cleanWordmark}
        accentHex={theme.accent}
        secondaryHex={theme.secondary}
        progress={clampedPct}
        isSpeaking={isSpeaking}
        audioNeedsGesture={audioNeedsGesture && !speakerMuted}
        getAudioLevel={getOutputLevel}
      />

      {/* Minimalist Top Cinema Metadata (Zero 2013 Chrome) */}
      <motion.header
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...HUD_SPRING_PANEL, delay: 0.35 }}
        className="relative z-10 flex w-full items-center justify-between px-7 sm:px-10 pt-6"
      >
        <div className="flex items-center gap-2.5 text-[11px] font-medium tracking-[0.22em] text-white/45 uppercase">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: accent, boxShadow: `0 0 10px ${glow}` }}
          />
          <span>{cleanWordmark}</span>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            soundFx.play('hud_click');
            onSkip();
          }}
          className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-white/55 hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-white transition-all cursor-pointer backdrop-blur-md whitespace-nowrap"
        >
          Skip · Esc
        </button>
      </motion.header>

      {/* Bottom Floating Spoken Subtitle & Specular Progress Hairline */}
      <motion.footer
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...HUD_SPRING_PANEL, delay: 0.4 }}
        className="relative z-10 flex w-full flex-col items-center px-6 pb-10 sm:pb-12 text-center"
      >
        <div className="mb-6 min-h-[48px] max-w-xl flex items-center justify-center">
          <AnimatePresence mode="wait">
            {liveTranscript.trim() ? (
              <motion.p
                key="boot-caption"
                initial={{ opacity: 0, y: 8, filter: 'blur(4px)' }}
                animate={{ opacity: 0.94, y: 0, filter: 'blur(0px)' }}
                exit={{ opacity: 0, y: -4, filter: 'blur(4px)' }}
                transition={HUD_SPRING_ITEM}
                className="text-[14px] sm:text-[15px] font-normal leading-relaxed tracking-wide text-[#E8F1FB]"
              >
                {liveTranscript.trim()}
              </motion.p>
            ) : audioNeedsGesture && !speakerMuted ? (
              <motion.button
                key="boot-wake"
                type="button"
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                transition={HUD_SPRING_ITEM}
                onClick={(e) => {
                  e.stopPropagation();
                  handleSurfaceInteract();
                }}
                className="inline-flex items-center gap-2.5 rounded-full border border-white/[0.12] bg-white/[0.05] px-5 py-2.5 text-xs font-medium tracking-wide text-white/90 hover:border-white/[0.24] hover:bg-white/[0.09] transition-all cursor-pointer backdrop-blur-xl shadow-[0_12px_36px_rgba(0,0,0,0.5)]"
              >
                <Volume2 className="h-3.5 w-3.5" style={{ color: accent }} />
                <span>Click anywhere to wake {theme.label}</span>
              </motion.button>
            ) : (
              <motion.p
                key={`boot-stage-${bootStage}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 0.55, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.3 }}
                className="text-[11.5px] font-medium tracking-[0.2em] uppercase text-white/50"
              >
                {bootStage}
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        {/* Ultra-Clean Full-Span Specular Progress Line */}
        <div className="relative flex w-full max-w-sm flex-col items-center gap-2.5">
          <div
            className="h-[1.5px] w-full overflow-hidden rounded-full bg-white/[0.08]"
            aria-hidden="true"
          >
            <motion.div
              className="h-full rounded-full"
              initial={{ width: '4%' }}
              animate={{ width: `${clampedPct}%` }}
              transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
              style={{
                background: `linear-gradient(90deg, ${theme.secondary}, ${accent}, #ffffff)`,
                boxShadow: `0 0 18px ${glow}`,
              }}
            />
          </div>
          <div className="flex w-full items-center justify-between font-mono text-[10px] tracking-[0.14em] text-white/30 tabular-nums">
            <span>SPATIAL CORE</span>
            <span>{clampedPct}%</span>
          </div>
        </div>
      </motion.footer>
    </motion.div>
  );
}
