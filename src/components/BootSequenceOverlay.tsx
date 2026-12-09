import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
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
      exit={{ opacity: 0, scale: 1.05 }}
      transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
      onPointerDown={handleSurfaceInteract}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-between overflow-hidden bg-[#020509] text-[#EEF4FC] select-none ${
        audioNeedsGesture && !speakerMuted ? 'cursor-pointer' : ''
      }`}
    >
      {/* Full-Bleed 3-Act Holographic Intro Canvas (Fluid Plasma Ring + Particle Wordmark Morph + Synaptic Core + Voice Crest) */}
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

      {/* Top Architectural Stark Rail */}
      <motion.header
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...HUD_SPRING_PANEL, delay: 0.15 }}
        className="relative z-10 flex w-full items-center justify-center px-6 pt-5 pb-3"
      >
        <div
          className="pointer-events-none absolute inset-x-10 bottom-0 h-px opacity-30"
          style={{
            background: `linear-gradient(90deg, transparent, ${accent}, transparent)`,
          }}
        />
        <span
          className="font-display text-xs sm:text-[13px] font-semibold italic tracking-[0.34em] pl-[0.34em] text-[#E8F3FF]/90"
          style={{ textShadow: `0 0 18px ${glow}` }}
        >
          {cleanWordmark}
        </span>
      </motion.header>

      {/* Bottom Floating Spoken Subtitle, Razor Progress Beam & Minimal Sculpted Bezel */}
      <motion.footer
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...HUD_SPRING_PANEL, delay: 0.18 }}
        className="relative z-10 flex w-full flex-col items-center px-6 pb-7 sm:pb-9 text-center"
      >
        {/* Floating Spoken Caption or Tap-to-Wake Prompt */}
        <div className="mb-4 min-h-[42px] max-w-lg flex items-center justify-center">
          <AnimatePresence mode="wait">
            {liveTranscript.trim() ? (
              <motion.p
                key="boot-caption"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 0.94, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={HUD_SPRING_ITEM}
                className="text-[13px] sm:text-sm font-normal leading-relaxed tracking-wide text-[#DCE9F8]"
              >
                {liveTranscript.trim()}
              </motion.p>
            ) : audioNeedsGesture && !speakerMuted ? (
              <motion.p
                key="boot-wake"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: [0.55, 1, 0.55], y: 0 }}
                exit={{ opacity: 0 }}
                transition={{
                  opacity: { duration: 2.0, repeat: Infinity, ease: 'easeInOut' },
                  y: { duration: 0.3 },
                }}
                className="font-mono text-[11px] uppercase tracking-[0.26em]"
                style={{ color: accent }}
              >
                Click anywhere to wake {theme.label}
              </motion.p>
            ) : (
              <motion.p
                key="boot-stage"
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.55 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="font-mono text-[10.5px] uppercase tracking-[0.26em] text-[#8DA4BE]"
              >
                {bootStage}
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        {/* Sculpted Minimalist Stark Bottom Architectural Contour + Luminous Progress Seam */}
        <div className="relative flex w-full max-w-2xl items-center justify-center">
          <svg
            aria-hidden="true"
            viewBox="0 0 640 24"
            preserveAspectRatio="none"
            className="pointer-events-none h-6 w-full opacity-45"
          >
            <path
              d="M 0 18 L 195 18 L 218 6 L 422 6 L 445 18 L 640 18"
              fill="none"
              stroke={accent}
              strokeOpacity="0.45"
              strokeWidth="1"
            />
          </svg>
          <div
            className="absolute top-[5px] h-[2px] w-44 sm:w-52 overflow-hidden rounded-full bg-white/[0.08]"
            aria-hidden="true"
          >
            <motion.div
              className="h-full rounded-full"
              initial={{ width: '6%' }}
              animate={{ width: `${clampedPct}%` }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              style={{
                backgroundColor: accent,
                boxShadow: `0 0 14px ${glow}`,
              }}
            />
          </div>
        </div>

        {/* Quiet Skip Control */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            soundFx.play('hud_click');
            onSkip();
          }}
          className="absolute right-6 bottom-6 sm:right-8 sm:bottom-8 font-mono text-[10px] uppercase tracking-[0.2em] text-[#6E85A0] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
        >
          Skip · Esc
        </button>
      </motion.footer>
    </motion.div>
  );
}
