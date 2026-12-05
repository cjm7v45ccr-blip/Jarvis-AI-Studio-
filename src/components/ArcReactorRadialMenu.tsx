import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Box,
  CheckSquare,
  Code2,
  Cpu,
  Folder,
  Home,
  Lock,
  MoonStar,
  Network,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import type { ActiveWorkspaceView } from '../types/jarvis';
import { soundFx } from '../engine/soundFx';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';

export type { HudPersona };

interface ArcReactorRadialMenuProps {
  isOpen: boolean;
  activeView: ActiveWorkspaceView;
  persona: HudPersona;
  telemetryOpen: boolean;
  onClose: () => void;
  onNavigate: (view: ActiveWorkspaceView) => void;
  onToggleAmbient: () => void;
  onLockScreen: () => void;
  onToggleTelemetry: () => void;
  onTogglePersona: () => void;
}

const RADIAL_NODES: Array<{
  id: ActiveWorkspaceView;
  label: string;
  sublabel: string;
  icon: typeof Home;
}> = [
  { id: 'home', label: 'Command', sublabel: 'Core HUD', icon: Home },
  { id: 'galaxy', label: 'Galaxy', sublabel: 'Memory 3D', icon: Network },
  { id: 'workshop', label: 'Fabrication', sublabel: '3D Studio', icon: Box },
  { id: 'code', label: 'Code Lab', sublabel: 'Runtime', icon: Code2 },
  { id: 'hardware', label: 'Hardware', sublabel: 'Rover & IoT', icon: Cpu },
  { id: 'vault', label: 'Vault', sublabel: 'Data Core', icon: Folder },
  { id: 'agent', label: 'Tasks', sublabel: 'Autonomy', icon: CheckSquare },
  { id: 'settings', label: 'Systems', sublabel: 'Config', icon: Settings },
];

export function ArcReactorRadialMenu({
  isOpen,
  activeView,
  persona,
  telemetryOpen,
  onClose,
  onNavigate,
  onToggleAmbient,
  onLockScreen,
  onToggleTelemetry,
  onTogglePersona,
}: ArcReactorRadialMenuProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    soundFx.play('repulsor');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const theme = getHudTheme(persona);
  const accent = theme.accent;
  const accentSoft = theme.soft;
  const accentGlow = theme.glow;
  const hoveredNode = RADIAL_NODES.find((n) => n.id === hoveredId) ?? RADIAL_NODES.find((n) => n.id === activeView);

  const radius = 168;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
          onClick={onClose}
          className="fixed inset-0 z-[85] flex flex-col items-center justify-center bg-[#02050b]/80 backdrop-blur-md select-none"
        >
          {/* Radial HUD Container */}
          <motion.div
            initial={{ scale: 0.82, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.86, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 280, damping: 24 }}
            onClick={(e) => e.stopPropagation()}
            className="relative flex h-[430px] w-[430px] items-center justify-center"
          >
            {/* Outer Counter-Rotating Arc Reactor SVG Rings */}
            <svg
              viewBox="0 0 420 420"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <defs>
                <radialGradient id="arcReactorGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor={accent} stopOpacity="0.28" />
                  <stop offset="55%" stopColor={accent} stopOpacity="0.06" />
                  <stop offset="100%" stopColor={accent} stopOpacity="0" />
                </radialGradient>
              </defs>
              <circle cx="210" cy="210" r="195" fill="url(#arcReactorGlow)" />

              {/* Outer dashed orbital ring */}
              <g style={{ transformOrigin: '210px 210px', animation: 'jarvis-spin-slow 26s linear infinite' }}>
                <circle
                  cx="210"
                  cy="210"
                  r="192"
                  fill="none"
                  stroke={accent}
                  strokeOpacity="0.25"
                  strokeWidth="1"
                  strokeDasharray="6 10"
                />
                <circle
                  cx="210"
                  cy="210"
                  r="168"
                  fill="none"
                  stroke={accent}
                  strokeOpacity="0.18"
                  strokeWidth="1"
                  strokeDasharray="28 14 6 14"
                />
              </g>

              {/* Middle segmented Arc Reactor ring */}
              <g style={{ transformOrigin: '210px 210px', animation: 'jarvis-spin-reverse 16s linear infinite' }}>
                <circle
                  cx="210"
                  cy="210"
                  r="112"
                  fill="none"
                  stroke={accent}
                  strokeOpacity="0.45"
                  strokeWidth="2.5"
                  strokeDasharray="36 18 12 18"
                />
                <circle
                  cx="210"
                  cy="210"
                  r="94"
                  fill="none"
                  stroke={accent}
                  strokeOpacity="0.3"
                  strokeWidth="1"
                  strokeDasharray="3 7"
                />
              </g>

              {/* Radial spoke lines */}
              {RADIAL_NODES.map((node, i) => {
                const angle = (i / RADIAL_NODES.length) * Math.PI * 2 - Math.PI / 2;
                const x1 = 210 + Math.cos(angle) * 76;
                const y1 = 210 + Math.sin(angle) * 76;
                const x2 = 210 + Math.cos(angle) * (radius - 26);
                const y2 = 210 + Math.sin(angle) * (radius - 26);
                const highlighted = hoveredId === node.id || activeView === node.id;
                return (
                  <line
                    key={node.id}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={accent}
                    strokeOpacity={highlighted ? 0.65 : 0.16}
                    strokeWidth={highlighted ? 1.5 : 1}
                    strokeDasharray={highlighted ? undefined : '3 5'}
                  />
                );
              })}
            </svg>

            {/* Central Arc Reactor Core */}
            <button
              type="button"
              onClick={onClose}
              title="Close Radial Menu (Esc)"
              style={{
                borderColor: accent,
                boxShadow: `0 0 28px ${accentSoft}, inset 0 0 22px ${accentSoft}`,
              }}
              className="group relative z-10 flex h-32 w-32 flex-col items-center justify-center rounded-full border bg-[#060d18]/90 text-center transition-transform hover:scale-105 cursor-pointer"
            >
              <span
                style={{ color: accent }}
                className="font-mono text-[10px] uppercase tracking-[0.26em]"
              >
                {theme.label}
              </span>
              <span className="mt-1 font-display text-sm font-semibold tracking-wider text-white">
                {hoveredNode?.label ?? 'ARC CORE'}
              </span>
              <span className="mt-0.5 font-mono text-[10px] text-slate-400">
                {hoveredNode?.sublabel ?? 'Select Module'}
              </span>
              <X className="mt-1.5 h-3.5 w-3.5 text-slate-500 group-hover:text-white transition-colors" />
            </button>

            {/* Orbital Workspace Nodes */}
            {RADIAL_NODES.map((node, index) => {
              const Icon = node.icon;
              const angle = (index / RADIAL_NODES.length) * Math.PI * 2 - Math.PI / 2;
              const x = Math.cos(angle) * radius;
              const y = Math.sin(angle) * radius;
              const isActive = activeView === node.id;
              const isHovered = hoveredId === node.id;

              return (
                <motion.button
                  key={node.id}
                  type="button"
                  initial={{ x: 0, y: 0, scale: 0.4, opacity: 0 }}
                  animate={{ x, y, scale: 1, opacity: 1 }}
                  exit={{ x: 0, y: 0, scale: 0.4, opacity: 0 }}
                  transition={{
                    type: 'spring',
                    stiffness: 320,
                    damping: 22,
                    delay: index * 0.025,
                  }}
                  onMouseEnter={() => {
                    setHoveredId(node.id);
                    soundFx.play('hud_click');
                  }}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => {
                    soundFx.play('target_lock');
                    onNavigate(node.id);
                    onClose();
                  }}
                  style={{
                    borderColor: isActive || isHovered ? accent : 'rgba(255,255,255,0.12)',
                    boxShadow:
                      isActive || isHovered
                        ? `0 0 22px ${accentGlow}`
                        : '0 8px 24px rgba(0,0,0,0.45)',
                  }}
                  className="absolute z-20 flex h-16 w-16 flex-col items-center justify-center rounded-full border bg-[#07101e]/95 text-slate-200 transition-colors cursor-pointer"
                >
                  <Icon
                    className="h-4 w-4"
                    style={{ color: isActive || isHovered ? accent : '#9fb4c8' }}
                    strokeWidth={1.8}
                  />
                  <span className="mt-1 font-mono text-[9px] uppercase tracking-wider text-slate-200">
                    {node.label}
                  </span>
                </motion.button>
              );
            })}
          </motion.div>

          {/* Bottom Quick-Action HUD Strip */}
          <motion.div
            initial={{ y: 18, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 18, opacity: 0 }}
            transition={{ delay: 0.12 }}
            onClick={(e) => e.stopPropagation()}
            className="mt-6 flex flex-wrap items-center justify-center gap-2.5 rounded-full border border-white/[0.1] bg-[#070e1a]/90 px-4 py-2 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => {
                soundFx.play('hud_click');
                onTogglePersona();
              }}
              className="flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] text-slate-200 hover:border-white/25 transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" style={{ color: accent }} />
              <span>Theme: {theme.label}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundFx.play('hud_click');
                onToggleTelemetry();
                onClose();
              }}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[11px] transition-colors cursor-pointer ${
                telemetryOpen
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/[0.08] bg-white/[0.03] text-slate-200 hover:border-white/25'
              }`}
            >
              <Activity className="h-3.5 w-3.5" style={{ color: accent }} />
              <span>OS Telemetry</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundFx.play('hud_click');
                onClose();
                onToggleAmbient();
              }}
              className="flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] text-slate-200 hover:border-white/25 transition-colors cursor-pointer"
            >
              <MoonStar className="h-3.5 w-3.5" style={{ color: accent }} />
              <span>Ambient HUD</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundFx.play('target_lock');
                onClose();
                onLockScreen();
              }}
              className="flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] text-slate-200 hover:border-rose-400/40 hover:text-rose-200 transition-colors cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5 text-rose-400" />
              <span>Lock HUD</span>
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
