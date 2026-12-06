import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Cpu,
  EyeOff,
  Flame,
  Lock,
  MoonStar,
  Radio,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';
import { soundFx } from '../engine/soundFx';
import type { VisorIntensity } from './LiveVisorHud';

export type StarkProtocolId =
  | 'mark_vii_overdrive'
  | 'stealth_ops'
  | 'diagnostic_sweep'
  | 'executive_sitrep'
  | 'ambient_standby'
  | 'lockdown';

interface StarkProtocolsModalProps {
  isOpen: boolean;
  persona: HudPersona;
  visorIntensity: VisorIntensity;
  onClose: () => void;
  onExecuteProtocol: (protocol: StarkProtocolId) => void;
}

const PROTOCOLS: {
  id: StarkProtocolId;
  code: string;
  title: string;
  description: string;
  icon: typeof Zap;
  tag: string;
}[] = [
  {
    id: 'mark_vii_overdrive',
    code: 'MK-VII // 01',
    title: 'Overdrive Combat HUD',
    description: 'Boost full helmet visor optics, 360° telemetry density, audio spectrum, and core gyro speed.',
    icon: Flame,
    tag: 'High Optics',
  },
  {
    id: 'diagnostic_sweep',
    code: 'DIAG // 02',
    title: 'Full System Diagnostic',
    description: 'Run live laser-sweep probes across Gemini API, host CPU/RAM, OpenStreetMap tiles, and Vault.',
    icon: ShieldCheck,
    tag: 'Live Probe',
  },
  {
    id: 'executive_sitrep',
    code: 'BRIEF // 03',
    title: 'Executive Lab SITREP',
    description: 'Generate an immediate spoken & visual readiness briefing across active Vault notes and tasks.',
    icon: Radio,
    tag: 'AI Briefing',
  },
  {
    id: 'stealth_ops',
    code: 'GHOST // 04',
    title: 'Stealth Minimal Mode',
    description: 'Disengage visor overlays for distraction-free obsidian focus on Code, Maps, or reading.',
    icon: EyeOff,
    tag: 'Zero Overlay',
  },
  {
    id: 'ambient_standby',
    code: 'SLEEP // 05',
    title: 'Ambient Reactor Standby',
    description: 'Transition workspace into full-screen holographic ambient clock and reactor display.',
    icon: MoonStar,
    tag: 'Screensaver',
  },
  {
    id: 'lockdown',
    code: 'LOCK // 06',
    title: 'Tethered Security Lock',
    description: 'Mute microphone, secure the session behind the holographic PIN lock screen.',
    icon: Lock,
    tag: 'Security',
  },
];

/**
 * Stark Industries Protocol Matrix — instant multi-sensory HUD & workspace protocol launcher.
 * Triggered from the Home dock or Shift+P.
 */
export function StarkProtocolsModal({
  isOpen,
  persona,
  visorIntensity,
  onClose,
  onExecuteProtocol,
}: StarkProtocolsModalProps) {
  const theme = getHudTheme(persona);
  const accent = theme.accent;
  const glow = theme.glow;
  const soft = theme.soft;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="fixed inset-0 z-[115] flex items-center justify-center bg-[#02050B]/80 backdrop-blur-md p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="jarvis-hud-plate relative w-full max-w-2xl overflow-hidden rounded-2xl p-6"
            style={{
              boxShadow: `0 28px 80px -20px rgba(0, 0, 0, 0.92), 0 0 42px -12px ${glow}`,
            }}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
              <div className="flex items-center gap-3">
                <div
                  className="flex h-10 w-10 items-center justify-center rounded-xl border"
                  style={{
                    borderColor: `${accent}55`,
                    backgroundColor: soft,
                    boxShadow: `0 0 20px ${soft}`,
                  }}
                >
                  <Cpu className="h-5 w-5" style={{ color: accent }} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-base font-semibold tracking-tight text-[#F0F6FD]">
                      Stark Protocol Matrix
                    </h2>
                    <span
                      className="font-mono text-[10px] tracking-[0.16em] uppercase"
                      style={{ color: accent }}
                    >
                      {theme.label}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#88A0BB]">
                    Engage live visor states, hardware diagnostics, or workspace protocols instantly.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-[#88A0BB] hover:bg-white/[0.07] hover:text-white transition-colors cursor-pointer"
                aria-label="Close protocols"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Protocol Grid */}
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {PROTOCOLS.map((proto, idx) => {
                const Icon = proto.icon;
                const isActive =
                  (proto.id === 'mark_vii_overdrive' && visorIntensity === 'overdrive') ||
                  (proto.id === 'stealth_ops' && visorIntensity === 'off');

                return (
                  <motion.button
                    key={proto.id}
                    type="button"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.035, duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                    onMouseEnter={() => soundFx.play('hud_click')}
                    onClick={() => {
                      soundFx.play('repulsor');
                      onExecuteProtocol(proto.id);
                      onClose();
                    }}
                    style={
                      isActive
                        ? {
                            borderColor: `${accent}88`,
                            backgroundColor: soft,
                            boxShadow: `0 0 24px -8px ${glow}`,
                          }
                        : undefined
                    }
                    className="group relative flex flex-col items-start rounded-xl border border-white/[0.08] bg-[#060D1A]/80 p-4 text-left hover:border-white/[0.2] hover:bg-[#0A1426]/95 transition-all cursor-pointer"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] group-hover:scale-105 transition-transform"
                        style={
                          isActive
                            ? { borderColor: accent, color: accent }
                            : { color: accent }
                        }
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="font-mono text-[10px] tracking-[0.14em] text-[#7D95B0]">
                        {isActive ? 'ACTIVE' : proto.code}
                      </span>
                    </div>

                    <div className="mt-3 font-display text-[13.5px] font-semibold text-[#EEF5FD] group-hover:text-white">
                      {proto.title}
                    </div>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-[#8AA2BC]">
                      {proto.description}
                    </p>
                  </motion.button>
                );
              })}
            </div>

            {/* Footer Hotkey Hint */}
            <div className="mt-5 flex items-center justify-between border-t border-white/[0.07] pt-3.5 font-mono text-[10.5px] text-[#758DA8]">
              <div className="flex items-center gap-2">
                <Activity className="h-3.5 w-3.5" style={{ color: accent }} />
                <span>
                  Visor Mode:{' '}
                  <span className="text-[#E6F0FA] uppercase">{visorIntensity}</span>
                </span>
              </div>
              <span>Shift+P Protocols · Shift+S Scan · Esc Close</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
