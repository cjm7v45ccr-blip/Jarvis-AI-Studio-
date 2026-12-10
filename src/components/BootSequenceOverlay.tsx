import { useCallback, useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';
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

const STAGE_LABELS = [
  'SYNCHRONIZING NEURAL CORE',
  'CALIBRATING OPTICAL MATRIX',
  'INITIALIZING VOICE PIPELINE',
  'MOUNTING KNOWLEDGE VAULT',
  'SYSTEM VERIFIED',
] as const;

const SUBSYSTEMS = [
  { name: 'Neural Core', state: 'SYNCED', threshold: 0.16 },
  { name: 'Optical Matrix', state: 'CALIBRATED', threshold: 0.42 },
  { name: 'Voice Pipeline', state: 'ACTIVE', threshold: 0.68 },
  { name: 'Memory Vault', state: 'MOUNTED', threshold: 0.90 },
] as const;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function rangeProgress(t: number, start: number, end: number): number {
  return clamp01((t - start) / (end - start));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function BootSequenceOverlay({
  persona,
  isSpeaking,
  liveTranscript,
  audioNeedsGesture,
  speakerMuted,
  getOutputLevel,
  onUnlockAudio,
  onSkip,
}: BootSequenceOverlayProps) {
  const theme = getHudTheme(persona);
  const isDefaultJarvis = persona === 'jarvis';
  const accent = isDefaultJarvis ? '#2ee6ff' : theme.accent;
  const accentIce = isDefaultJarvis ? '#8cf3ff' : theme.secondary;

  const letterboxTopRef = useRef<HTMLDivElement | null>(null);
  const letterboxBottomRef = useRef<HTMLDivElement | null>(null);
  const telemetryBlockRef = useRef<HTMLElement | null>(null);
  const telemetryStageRef = useRef<HTMLSpanElement | null>(null);
  const telemetryPctRef = useRef<HTMLSpanElement | null>(null);
  const telemetryFillRef = useRef<HTMLDivElement | null>(null);
  const subItemRefs = useRef<(HTMLDivElement | null)[]>([]);
  const brandTitleRef = useRef<HTMLHeadingElement | null>(null);
  const brandHairlineRef = useRef<HTMLDivElement | null>(null);
  const brandSubtitleRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    if (!speakerMuted && !audioNeedsGesture) {
      soundFx.play('repulsor');
    }
  }, [audioNeedsGesture, persona, speakerMuted]);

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

  const handleSurfaceInteract = () => {
    if (audioNeedsGesture && !speakerMuted) {
      soundFx.play('target_lock');
      onUnlockAudio();
    }
  };

  const handleTimelineTick = useCallback((t: number) => {
    // Act III: Subsystem Calibration Strip (1.25s -> 3.65s)
    const telIn = easeOutCubic(rangeProgress(t, 1.25, 1.75));
    const telOut = easeInOutCubic(rangeProgress(t, 3.35, 3.80));
    const telAlpha = telIn * (1 - telOut);

    if (telemetryBlockRef.current) {
      telemetryBlockRef.current.style.opacity = telAlpha.toFixed(3);
      telemetryBlockRef.current.style.transform = `translateY(${lerp(
        10,
        -8,
        telOut * 0.6 + (1 - telIn) * -0.4
      ).toFixed(2)}px)`;
    }

    const calProg = easeInOutCubic(rangeProgress(t, 1.35, 3.25));
    if (telemetryFillRef.current) {
      telemetryFillRef.current.style.width = `${(calProg * 100).toFixed(2)}%`;
    }
    if (telemetryPctRef.current) {
      telemetryPctRef.current.textContent = `${Math.round(calProg * 100)}%`;
    }
    if (telemetryStageRef.current) {
      const stageIdx = Math.min(STAGE_LABELS.length - 1, Math.floor(calProg * 4.2));
      telemetryStageRef.current.textContent = STAGE_LABELS[stageIdx];
    }

    SUBSYSTEMS.forEach((sub, idx) => {
      const el = subItemRefs.current[idx];
      if (!el) return;
      const hit = calProg >= sub.threshold;
      const ready = calProg >= sub.threshold + 0.08;
      el.style.opacity = hit ? '1' : '0';
      el.style.transform = hit ? 'translateY(0)' : 'translateY(4px)';
      el.style.color = ready ? '#a6c4d4' : '#506c7d';
    });

    // Act IV: Identity Reveal (3.55s -> 5.05s)
    const titleP = easeOutExpo(rangeProgress(t, 3.55, 4.60));
    const clipBottom = (1 - titleP) * 100;
    const tracking = lerp(0.60, 0.36, titleP);
    const sheenP = easeInOutCubic(rangeProgress(t, 3.70, 5.15));

    if (brandTitleRef.current) {
      brandTitleRef.current.style.opacity = clamp01(titleP * 1.25).toFixed(3);
      brandTitleRef.current.style.clipPath = `inset(0 0 ${clipBottom.toFixed(2)}% 0)`;
      brandTitleRef.current.style.letterSpacing = `${tracking.toFixed(3)}em`;
      brandTitleRef.current.style.textIndent = `${tracking.toFixed(3)}em`;
      brandTitleRef.current.style.backgroundPosition = `${lerp(100, 0, sheenP).toFixed(1)}% 0%`;
    }

    const lineP = easeOutCubic(rangeProgress(t, 3.85, 4.55));
    if (brandHairlineRef.current) {
      brandHairlineRef.current.style.opacity = lineP.toFixed(3);
      brandHairlineRef.current.style.transform = `scaleX(${lineP.toFixed(4)})`;
    }

    const subP = easeOutCubic(rangeProgress(t, 4.18, 4.90));
    if (brandSubtitleRef.current) {
      brandSubtitleRef.current.style.opacity = subP.toFixed(3);
      brandSubtitleRef.current.style.transform = `translateY(${lerp(6, 0, subP).toFixed(2)}px)`;
    }

    // Act V: Retract cinematic letterbox bars into living ready state
    const openLetterbox = t >= 4.45;
    if (letterboxTopRef.current) {
      letterboxTopRef.current.style.transform = openLetterbox ? 'scaleY(0)' : 'scaleY(1)';
    }
    if (letterboxBottomRef.current) {
      letterboxBottomRef.current.style.transform = openLetterbox ? 'scaleY(0)' : 'scaleY(1)';
    }
  }, []);

  const subtitleText =
    liveTranscript.trim() ||
    (audioNeedsGesture && !speakerMuted
      ? 'CLICK ANYWHERE TO ENGAGE VOICE'
      : 'ALL SYSTEMS ONLINE');

  return (
    <motion.div
      key="jarvis-boot-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.07, filter: 'blur(10px)' }}
      transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
      onPointerDown={handleSurfaceInteract}
      className="fixed inset-0 z-[100] overflow-hidden bg-[#020508] text-[#eef8fb] select-none"
    >
      {/* Full-Viewport High-DPI Canvas for the 5-Act Boot Choreography */}
      <StartupOrbCanvas
        accentHex={theme.accent}
        secondaryHex={theme.secondary}
        isSpeaking={isSpeaking}
        getAudioLevel={getOutputLevel}
        onTimelineTick={handleTimelineTick}
      />

      {/* Subtle Cinematic Vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[2]"
        style={{
          background:
            'radial-gradient(ellipse 72% 68% at 50% 45%, rgba(2, 5, 8, 0) 48%, rgba(1, 3, 6, 0.54) 100%)',
        }}
      />

      {/* Subtle Retracting Cinematic Letterbox Bars */}
      <div
        ref={letterboxTopRef}
        aria-hidden="true"
        className="pointer-events-none fixed top-0 right-0 left-0 z-[15] h-[clamp(26px,5.5vh,52px)] origin-top bg-[#010305] will-change-transform"
        style={{
          borderBottom: `1px solid ${accent}14`,
          transition: 'transform 1.15s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />
      <div
        ref={letterboxBottomRef}
        aria-hidden="true"
        className="pointer-events-none fixed right-0 bottom-0 left-0 z-[15] h-[clamp(26px,5.5vh,52px)] origin-bottom bg-[#010305] will-change-transform"
        style={{
          borderTop: `1px solid ${accent}14`,
          transition: 'transform 1.15s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />

      {/* Minimal Typography Overlay */}
      <main className="pointer-events-none fixed inset-0 z-10 flex flex-col items-center justify-center px-4 pt-6 pb-[88px]">
        {/* Spacer reserved for the centered 3D orb drawn on canvas above the typography */}
        <div className="h-[clamp(240px,42vh,375px)] w-full shrink-0" aria-hidden="true" />

        {/* Act III: Quiet Subsystem Calibration Strip */}
        <section
          ref={telemetryBlockRef}
          aria-live="polite"
          className="relative flex w-[min(370px,86vw)] flex-col items-center gap-3 opacity-0 will-change-[opacity,transform]"
          style={{ transform: 'translateY(10px)' }}
        >
          <div className="flex w-full items-baseline justify-between font-mono text-[10.5px] tracking-[0.16em] text-[#86a6b8] uppercase">
            <span ref={telemetryStageRef}>INITIALIZING CORE</span>
            <span
              ref={telemetryPctRef}
              className="tabular-nums"
              style={{ color: accentIce }}
            >
              0%
            </span>
          </div>

          <div
            className="h-[2px] w-full overflow-hidden rounded-full"
            style={{ backgroundColor: `${accent}1f` }}
          >
            <div
              ref={telemetryFillRef}
              className="h-full w-0 rounded-full will-change-[width]"
              style={{
                background: `linear-gradient(90deg, ${accent}8c 0%, ${accentIce} 100%)`,
                boxShadow: `0 0 12px ${accent}a6`,
              }}
            />
          </div>

          <div className="grid w-full grid-cols-1 gap-x-4 gap-y-1.5 pt-0.5 sm:grid-cols-2 sm:gap-y-[7px]">
            {SUBSYSTEMS.map((sub, idx) => (
              <div
                key={sub.name}
                ref={(el) => {
                  subItemRefs.current[idx] = el;
                }}
                className="flex items-center justify-between gap-2 font-mono text-[10px] tracking-[0.08em] text-[#506c7d] uppercase opacity-0"
                style={{
                  transform: 'translateY(4px)',
                  transition:
                    'opacity 0.36s ease, transform 0.36s cubic-bezier(0.22, 1, 0.36, 1), color 0.3s ease',
                }}
              >
                <span>{sub.name}</span>
                <span className="text-[9.5px]" style={{ color: `${accent}d9` }}>
                  {sub.state}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Act IV & V: Pure Cinematic Identity Reveal */}
        <section
          aria-live="polite"
          className="pointer-events-none absolute top-[calc(50%+clamp(124px,21vh,192px))] left-1/2 flex w-[min(580px,90vw)] -translate-x-1/2 flex-col items-center gap-3.5 text-center"
        >
          <h1
            ref={brandTitleRef}
            className="m-0 bg-clip-text text-[clamp(24px,4vw,38px)] font-normal text-transparent opacity-0 will-change-[opacity,letter-spacing,clip-path,background-position]"
            style={{
              letterSpacing: '0.60em',
              textIndent: '0.60em',
              clipPath: 'inset(0 0 100% 0)',
              backgroundImage: isDefaultJarvis
                ? 'linear-gradient(110deg, #cbe9f5 0%, #eefaff 38%, #ffffff 50%, #9bf2ff 62%, #cbe9f5 100%)'
                : `linear-gradient(110deg, #e2e8f0 0%, #ffffff 42%, ${accentIce} 62%, #e2e8f0 100%)`,
              backgroundSize: '240% 100%',
              backgroundPosition: '100% 0%',
              filter: `drop-shadow(0 0 24px ${accent}42)`,
            }}
          >
            {theme.label}
          </h1>

          <div
            ref={brandHairlineRef}
            aria-hidden="true"
            className="h-px w-[min(240px,52vw)] scale-x-0 opacity-0 will-change-[transform,opacity]"
            style={{
              background: `linear-gradient(90deg, ${accent}00 0%, ${accent}7a 50%, ${accent}00 100%)`,
            }}
          />

          <p
            ref={brandSubtitleRef}
            className="m-0 font-mono text-[clamp(10.5px,1.4vw,12px)] font-normal tracking-[0.28em] text-pretty uppercase opacity-0 will-change-[opacity,transform]"
            style={{
              textIndent: '0.28em',
              color: isDefaultJarvis ? 'rgba(140, 224, 240, 0.78)' : `${accentIce}c7`,
              transform: 'translateY(6px)',
            }}
          >
            {subtitleText}
          </p>
        </section>
      </main>
    </motion.div>
  );
}
