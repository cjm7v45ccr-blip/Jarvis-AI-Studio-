import { useEffect, useRef, useState } from 'react';

interface JarvisMusicVisualizerPillProps {
  isPlaying: boolean;
  /** 'pill' renders the capsule pill (hidden when stopped); 'inline' renders bare bars for headers. */
  variant?: 'pill' | 'inline';
  className?: string;
}

const PILL_MIN_H = 4;
const PILL_MAX_H = 12;
const INLINE_MIN_H = 4;
const INLINE_MAX_H = 14;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function computeBeatTargets(timeSec: number): [number, number, number] {
  const bpm = 112;
  const beats = (timeSec * bpm) / 60;
  const beatFrac = beats % 1;
  const barStep = Math.floor(beats % 4);
  const eighthFrac = (beats * 2) % 1;

  const phraseSwell = 0.78 + 0.22 * Math.sin(beats * 0.39 + Math.sin(beats * 0.13));

  // Left: Bass / Kick pulse
  const kickHit = Math.exp(-beatFrac * 6.8);
  const syncopatedKick =
    barStep === 2 && eighthFrac > 0.5 ? Math.exp(-((eighthFrac - 0.5) * 2) * 7.5) * 0.52 : 0;
  const subWarmth = 0.14 + 0.1 * (0.5 + 0.5 * Math.sin(beats * 1.57));
  const bass = Math.min(0.95, (subWarmth + Math.max(kickHit, syncopatedKick) * 0.74) * phraseSwell);

  // Center: Vocal / Lead presence (tallest)
  const snareAccent = barStep === 1 || barStep === 3 ? Math.exp(-beatFrac * 5.2) * 0.42 : 0;
  const vocalFlow =
    0.5 +
    0.32 * Math.sin(beats * 2.1 + Math.cos(beats * 0.75) * 1.1) +
    0.18 * Math.sin(beats * 4.3 - 0.6);
  const lead = Math.min(
    1.0,
    (0.2 + Math.max(vocalFlow * 0.76, snareAccent + vocalFlow * 0.52) * 0.88) *
      (0.84 + 0.16 * phraseSwell)
  );

  // Right: Treble / Hi-hat sparkle
  const hatHit = Math.exp(-eighthFrac * 7.2);
  const shimmer = 0.1 + 0.12 * (0.5 + 0.5 * Math.cos(beats * 3.1 + 0.7));
  const treble = Math.min(0.92, (shimmer + hatHit * 0.64) * phraseSwell);

  return [bass, lead, treble];
}

export function JarvisMusicVisualizerPill({
  isPlaying,
  variant = 'pill',
  className = '',
}: JarvisMusicVisualizerPillProps) {
  const bar0Ref = useRef<HTMLSpanElement | null>(null);
  const bar1Ref = useRef<HTMLSpanElement | null>(null);
  const bar2Ref = useRef<HTMLSpanElement | null>(null);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  // Delay hiding the pill by 110ms so bars collapse smoothly first
  const [visible, setVisible] = useState(isPlaying);

  useEffect(() => {
    if (isPlaying) {
      setVisible(true);
      return;
    }
    const timer = window.setTimeout(() => setVisible(false), 110);
    return () => window.clearTimeout(timer);
  }, [isPlaying]);

  useEffect(() => {
    const springs = [
      { value: 0, velocity: 0 },
      { value: 0, velocity: 0 },
      { value: 0, velocity: 0 },
    ];
    let rafId = 0;
    let lastTime = performance.now();

    const minH = variant === 'pill' ? PILL_MIN_H : INLINE_MIN_H;
    const maxH = variant === 'pill' ? PILL_MAX_H : INLINE_MAX_H;

    const tick = (now: number) => {
      const dt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const active = isPlayingRef.current;

      const targets: [number, number, number] = active ? computeBeatTargets(now * 0.001) : [0, 0, 0];
      const stiffness = active ? 180 : 260;
      const damping = active ? 19 : 26;
      const refs = [bar0Ref.current, bar1Ref.current, bar2Ref.current];

      for (let i = 0; i < 3; i++) {
        const sp = springs[i];
        const accel = (targets[i] - sp.value) * stiffness - sp.velocity * damping;
        sp.velocity += accel * dt;
        sp.value += sp.velocity * dt;

        if (sp.value < 0) {
          sp.value = 0;
          sp.velocity = 0;
        } else if (sp.value > 1.04) {
          sp.value = 1.04;
          sp.velocity *= 0.25;
        }

        const el = refs[i];
        if (el) {
          const clamped = Math.max(0, Math.min(1, sp.value));
          const h = lerp(minH, maxH, clamped);
          const tint = Math.pow(clamped, 1.2);
          const r = Math.round(lerp(46, 126, tint));
          const g = Math.round(lerp(230, 248, tint));
          const glowPx = lerp(4, 11, tint);
          const glowAlpha = lerp(0.22, 0.66, tint);

          el.style.height = `${h.toFixed(2)}px`;
          el.style.backgroundColor = `rgb(${r}, ${g}, 255)`;
          el.style.boxShadow = `0 0 ${glowPx.toFixed(1)}px rgba(${r}, ${g}, 255, ${glowAlpha.toFixed(3)})`;
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [variant]);

  if (variant === 'inline') {
    return (
      <span className={`inline-flex items-center gap-[2.5px] h-3.5 justify-center shrink-0 ${className}`} aria-hidden="true">
        <span ref={bar0Ref} className="w-[2.5px] h-[4px] rounded-full bg-[#2ee6ff] will-change-[height]" />
        <span ref={bar1Ref} className="w-[2.5px] h-[4px] rounded-full bg-[#2ee6ff] will-change-[height]" />
        <span ref={bar2Ref} className="w-[2.5px] h-[4px] rounded-full bg-[#2ee6ff] will-change-[height]" />
      </span>
    );
  }

  return (
    <span
      aria-hidden={!visible}
      className={`inline-flex items-center justify-center gap-[2.5px] h-[18px] px-1.5 rounded-full bg-[#07121c]/95 border border-[#2ee6ff]/40 shadow-[0_0_10px_rgba(46,230,255,0.18),inset_0_0_6px_rgba(30,155,180,0.2)] pointer-events-none transition-all duration-300 ${
        visible ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-75 translate-y-1'
      } ${className}`}
    >
      <span ref={bar0Ref} className="w-[3px] h-[4px] rounded-full bg-[#2ee6ff] shrink-0 will-change-[height]" />
      <span ref={bar1Ref} className="w-[3px] h-[4px] rounded-full bg-[#2ee6ff] shrink-0 will-change-[height]" />
      <span ref={bar2Ref} className="w-[3px] h-[4px] rounded-full bg-[#2ee6ff] shrink-0 will-change-[height]" />
    </span>
  );
}
