import { useEffect, useRef, useState } from 'react';
import { Activity, Cpu, GripHorizontal, HardDrive, X } from 'lucide-react';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';

interface TelemetrySnapshot {
  ok: boolean;
  hostname: string;
  platform: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  cpuPercent: number;
  perCore: number[];
  loadAvg: number[];
  memTotalGb: number;
  memUsedGb: number;
  memPercent: number;
  uptimeSec: number;
}

interface FloatingTelemetryWidgetProps {
  isOpen: boolean;
  persona: HudPersona;
  onClose: () => void;
}

const STORAGE_POS_KEY = 'jarvis_telemetry_widget_pos';

function loadSavedPos(): { x: number; y: number } {
  try {
    const raw = localStorage.getItem(STORAGE_POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { x?: number; y?: number };
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        return { x: parsed.x, y: parsed.y };
      }
    }
  } catch {
    // ignore
  }
  return { x: 24, y: 68 };
}

function formatUptime(sec: number): string {
  const days = Math.floor(sec / 86400);
  const hrs = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (days > 0) return `${days}d ${hrs}h ${mins}m`;
  return `${hrs}h ${mins}m`;
}

function RingGauge({
  percent,
  label,
  sublabel,
  accent,
}: {
  percent: number;
  label: string;
  sublabel: string;
  accent: string;
}) {
  const r = 26;
  const circ = 2 * Math.PI * r;
  const offset = circ - (Math.max(0, Math.min(100, percent)) / 100) * circ;

  return (
    <div className="flex items-center gap-3">
      <div className="relative flex h-16 w-16 items-center justify-center">
        <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
          <circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="4.5"
          />
          <circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            stroke={accent}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            style={{ transition: 'stroke-dashoffset 0.5s ease' }}
          />
        </svg>
        <span className="absolute font-mono text-xs font-semibold text-white">
          {percent}%
        </span>
      </div>
      <div className="min-w-0">
        <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
          {label}
        </div>
        <div className="truncate font-mono text-xs text-slate-200">{sublabel}</div>
      </div>
    </div>
  );
}

export function FloatingTelemetryWidget({
  isOpen,
  persona,
  onClose,
}: FloatingTelemetryWidgetProps) {
  const [data, setData] = useState<TelemetrySnapshot | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(loadSavedPos);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const accent = getHudTheme(persona).accent;

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch('/api/system/telemetry');
        if (!res.ok) return;
        const json = (await res.json()) as TelemetrySnapshot;
        if (active && json.ok) setData(json);
      } catch {
        // ignore transient errors
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), 2000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [isOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_POS_KEY, JSON.stringify(pos));
    } catch {
      // ignore
    }
  }, [pos]);

  if (!isOpen) return null;

  return (
    <div
      style={{ right: pos.x, top: pos.y }}
      className="jarvis-glass fixed z-[75] w-80 overflow-hidden rounded-2xl border-white/[0.11] shadow-[0_24px_64px_rgba(0,0,0,0.78)] select-none"
    >
      {/* Draggable Header */}
      <div
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: pos.x,
            origY: pos.y,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const dx = e.clientX - dragRef.current.startX;
          const dy = e.clientY - dragRef.current.startY;
          setPos({
            x: Math.max(12, Math.min(window.innerWidth - 340, dragRef.current.origX - dx)),
            y: Math.max(12, Math.min(window.innerHeight - 240, dragRef.current.origY + dy)),
          });
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        className="flex items-center justify-between border-b border-white/[0.07] bg-[#060B14]/85 px-4 py-2.5 cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-2">
          <Activity className="h-3.5 w-3.5" style={{ color: accent }} />
          <span className="font-display text-xs font-semibold tracking-tight text-[#EEF4FC]">
            System Telemetry
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-[#7D92A8]">
          <GripHorizontal className="h-3.5 w-3.5 opacity-60" />
          <button
            type="button"
            onClick={onClose}
            className="flex h-6 w-6 items-center justify-center rounded-lg hover:bg-white/[0.07] hover:text-white transition-colors cursor-pointer"
            title="Close Telemetry Widget"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Telemetry Body */}
      <div className="p-4 space-y-4">
        {!data ? (
          <div className="py-6 text-center text-xs text-[#7D92A8]">
            Acquiring system telemetry…
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <RingGauge
                percent={data.cpuPercent}
                label="CPU Load"
                sublabel={`${data.cpuCores} Cores`}
                accent={accent}
              />
              <RingGauge
                percent={data.memPercent}
                label="Memory"
                sublabel={`${data.memUsedGb}/${data.memTotalGb} GB`}
                accent={accent}
              />
            </div>

            {/* Per-core activity bars */}
            <div>
              <div className="mb-2 flex items-center justify-between text-[11px] text-[#7D92A8]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#B8CCE0]">
                  <Cpu className="h-3 w-3" style={{ color: accent }} />
                  <span>Per-Core Load</span>
                </span>
                <span className="font-mono text-[10.5px] tabular-nums">{data.loadAvg.join(' · ')}</span>
              </div>
              <div className="grid grid-cols-8 gap-1">
                {data.perCore.slice(0, 16).map((pct, i) => (
                  <div
                    key={i}
                    title={`Core ${i + 1}: ${pct}%`}
                    className="h-6 w-full overflow-hidden rounded-sm bg-white/[0.06] flex items-end"
                  >
                    <div
                      style={{
                        height: `${Math.max(8, pct)}%`,
                        backgroundColor: accent,
                        opacity: 0.4 + (pct / 100) * 0.6,
                        transition: 'height 0.4s ease',
                      }}
                      className="w-full"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Host & Uptime Footer */}
            <div className="flex items-center justify-between border-t border-white/[0.07] pt-2.5 font-mono text-[10.5px] tabular-nums text-[#7D92A8]">
              <span className="inline-flex items-center gap-1.5 truncate max-w-[180px]">
                <HardDrive className="h-3 w-3 shrink-0" />
                <span className="truncate">{data.hostname} · {data.arch}</span>
              </span>
              <span>Up {formatUptime(data.uptimeSec)}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
