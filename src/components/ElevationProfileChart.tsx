import { useMemo, useState } from 'react';
import { Mountain } from 'lucide-react';

export interface ElevationProfileData {
  elevations: number[];
  sampledPoints: Array<[number, number]>;
  minMeters: number;
  maxMeters: number;
  gainMeters: number;
  lossMeters: number;
}

interface ElevationProfileChartProps {
  profile: ElevationProfileData;
  accentHex: string;
  onHoverPoint?: (pt: { lat: number; lon: number; elevationMeters: number } | null) => void;
}

export function ElevationProfileChart({
  profile,
  accentHex,
  onHoverPoint,
}: ElevationProfileChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chart = useMemo(() => {
    const vals = profile.elevations;
    const n = vals.length;
    const width = 300;
    const height = 74;
    const padTop = 8;
    const padBottom = 6;
    const span = Math.max(8, profile.maxMeters - profile.minMeters);

    const coords = vals.map((v, idx) => {
      const x = n <= 1 ? 0 : (idx / (n - 1)) * width;
      const norm = (v - profile.minMeters) / span;
      const y = height - padBottom - norm * (height - padTop - padBottom);
      return { x, y, v };
    });

    const linePath = coords
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

    return { width, height, coords, linePath, areaPath };
  }, [profile]);

  const activePoint = hoverIdx !== null ? chart.coords[hoverIdx] : null;
  const gradientId = `elev-fill-${accentHex.replace('#', '')}`;

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#060D1A]/90 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#CFE0F0]">
          <Mountain className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
          <span>Elevation Profile</span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[10.5px] tabular-nums text-[#8BA3BC]">
          <span className="text-emerald-400">+{profile.gainMeters}m</span>
          <span aria-hidden="true">·</span>
          <span className="text-amber-300">-{profile.lossMeters}m</span>
          <span aria-hidden="true">·</span>
          <span>Peak {profile.maxMeters}m</span>
        </div>
      </div>

      <div className="relative">
        <svg
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          className="h-[74px] w-full overflow-visible cursor-crosshair select-none"
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            const idx = Math.round(relX * (profile.elevations.length - 1));
            setHoverIdx(idx);
            const sample = profile.sampledPoints[idx];
            if (sample && onHoverPoint) {
              onHoverPoint({
                lat: sample[0],
                lon: sample[1],
                elevationMeters: profile.elevations[idx],
              });
            }
          }}
          onMouseLeave={() => {
            setHoverIdx(null);
            onHoverPoint?.(null);
          }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accentHex} stopOpacity="0.38" />
              <stop offset="100%" stopColor={accentHex} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal baseline grid */}
          <line
            x1="0"
            y1={chart.height - 6}
            x2={chart.width}
            y2={chart.height - 6}
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="1"
          />

          <path d={chart.areaPath} fill={`url(#${gradientId})`} />
          <path
            d={chart.linePath}
            fill="none"
            stroke={accentHex}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {activePoint && (
            <>
              <line
                x1={activePoint.x}
                y1={0}
                x2={activePoint.x}
                y2={chart.height}
                stroke="rgba(255,255,255,0.28)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="4"
                fill="#FFFFFF"
                stroke={accentHex}
                strokeWidth="2"
              />
            </>
          )}
        </svg>

        {activePoint && (
          <div className="pointer-events-none absolute top-1 right-1 rounded-md border border-white/[0.12] bg-[#040914]/95 px-2 py-0.5 font-mono text-[10px] tabular-nums text-white shadow-lg">
            {activePoint.v} m ({Math.round(activePoint.v * 3.28084)} ft)
          </div>
        )}
      </div>
    </div>
  );
}
