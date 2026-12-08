import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';
import { HUD_SPRING_ITEM, HUD_SPRING_PANEL } from '../engine/hudMotion';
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
        onUnlockAudio();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [audioNeedsGesture, onSkip, onUnlockAudio, speakerMuted]);

  const clampedPct = Math.max(0, Math.min(100, Math.round(bootProgress)));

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
      exit={{ opacity: 0, scale: 1.06 }}
      transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
      onPointerDown={handleSurfaceInteract}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-end overflow-hidden bg-[#03060B] text-[#EEF4FC] select-none ${
        audioNeedsGesture && !speakerMuted ? 'cursor-pointer' : ''
      }`}
    >
      {/* Unobstructed Voice-Reactive Holographic Core */}
      <StartupOrbCanvas
        accentHex={theme.accent}
        secondaryHex={theme.secondary}
        progress={clampedPct}
        isSpeaking={isSpeaking}
        getAudioLevel={getOutputLevel}
      />

      {/* Minimal Floating Wordmark, Luminous Hairline Progress & Spoken Subtitle */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...HUD_SPRING_PANEL, delay: 0.1 }}
        className="relative z-10 flex w-full max-w-lg flex-col items-center px-8 pb-12 sm:pb-16 text-center"
      >
        <h1
          className="font-display text-lg sm:text-xl font-medium tracking-[0.42em] text-[#F4F9FF] pl-[0.42em]"
          style={{ textShadow: `0 0 28px ${glow}` }}
        >
          {theme.label}
        </h1>

        {/* Razor-thin Luminous Progress Beam */}
        <div
          className="mt-4 h-[2px] w-48 sm:w-56 overflow-hidden rounded-full bg-white/[0.08]"
          aria-hidden="true"
        >
          <motion.div
            className="h-full rounded-full"
            initial={{ width: '8%' }}
            animate={{ width: `${clampedPct}%` }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            style={{
              backgroundColor: accent,
              boxShadow: `0 0 14px ${glow}`,
            }}
          />
        </div>

        {/* Floating Spoken Caption or Subtle Status Line */}
        <div className="mt-5 min-h-[44px] flex items-center justify-center">
          <AnimatePresence mode="wait">
            {liveTranscript.trim() ? (
              <motion.p
                key="boot-caption"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 0.94, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={HUD_SPRING_ITEM}
                className="max-w-md text-[13px] sm:text-sm font-normal leading-relaxed tracking-wide text-[#DCE9F8]"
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
                  opacity: { duration: 2.2, repeat: Infinity, ease: 'easeInOut' },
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
                animate={{ opacity: 0.6 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="font-mono text-[10.5px] uppercase tracking-[0.24em] text-[#8DA4BE]"
              >
                {bootStage}
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </motion.div>
  );
}
