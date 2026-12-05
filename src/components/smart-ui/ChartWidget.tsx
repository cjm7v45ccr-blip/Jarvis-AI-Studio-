import React, { useState, useMemo, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { DrawnRule, useRealisticDrawChoreography } from './DrawnStrokePrimitives';

export type ChartType = 'bar' | 'line' | 'area' | 'donut';

export interface ChartSeries {
  name: string;
  data: number[];
  color?: string;
}

export interface ChartData {
  title?: string;
  description?: string;
  chartType?: ChartType;
  labels?: string[];
  series?: ChartSeries[];
  unit?: string;
  [key: string]: any;
}

export interface ChartWidgetProps {
  title?: string;
  data: ChartData;
  onAction?: (action: string, payload: any) => void;
  onClose?: () => void;
}

const SERIES_PALETTE = ['#78ffe2', '#60a5fa', '#fbbf24', '#f472b6'];

function buildCatmullRomPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;

  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  const tension = 0.22;

  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

function splitAxisLabel(label: string): string[] {
  const clean = String(label || '').trim();
  if (clean.length <= 11) return [clean];
  // Split neatly near the middle on spaces or hyphens
  const tokens = clean.split(/(\s+|-)/).filter(Boolean);
  if (tokens.length <= 1) {
    return clean.length > 14 ? [`${clean.slice(0, 12)}…`] : [clean];
  }
  const mid = clean.length / 2;
  let line1 = '';
  let line2 = '';
  for (const tok of tokens) {
    if (!line2 && (line1.length === 0 || line1.length + tok.length <= mid + 2)) {
      line1 += tok;
    } else {
      line2 += tok;
    }
  }
  return [line1.trim(), line2.trim()].filter(Boolean);
}

export function ChartWidget({
  title = 'Subsystem Performance Metrics',
  data,
  onClose,
}: ChartWidgetProps) {
  const widgetId = useId();

  const normalizedData = useMemo(() => {
    let raw = data;
    if (typeof raw === 'string') {
      try {
        raw = JSON.parse(raw);
      } catch {
        raw = {};
      }
    }
    if (raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)) {
      raw = { ...raw, ...raw.data };
    }

    const t = raw.title || title;
    const desc = raw.description || raw.summary;
    const unit = raw.unit || '';
    const rawChartType = String(raw.chartType || raw.chart_type || raw.type || '').toLowerCase();
    const chartType: ChartType = rawChartType.includes('bar')
      ? 'bar'
      : rawChartType.includes('donut') || rawChartType.includes('pie')
        ? 'donut'
        : rawChartType.includes('line')
          ? 'line'
          : 'area';

    let labels = Array.isArray(raw.labels) ? raw.labels.map((l: any) => String(l)) : [];
    let series: ChartSeries[] = Array.isArray(raw.series) ? raw.series : [];

    if (Array.isArray(raw.values) && (!series || series.length === 0)) {
      series = [{ name: 'Value', data: raw.values }];
    }

    if (series.length === 0) {
      const keys = Object.keys(raw).filter(
        (k) => !['title', 'description', 'unit', 'charttype', 'chart_type', 'labels', 'type'].includes(k.toLowerCase())
      );
      if (keys.length > 0 && Array.isArray(raw[keys[0]])) {
        series = keys.map((k) => ({ name: k, data: raw[k] }));
      }
    }

    if (series.length === 0) {
      series = [{ name: 'Subsystem Load', data: [42, 58, 64, 52, 79, 86] }];
    }

    if (labels.length === 0) {
      const len = series[0]?.data?.length || 6;
      labels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'].slice(0, len);
      while (labels.length < len) {
        labels.push(`T${labels.length + 1}`);
      }
    }

    return { title: t, description: desc, unit, chartType, labels, series };
  }, [data, title]);

  // null = show ALL series side-by-side; number = solo-highlight one series locally (no chat trigger!)
  const [soloSeriesIdx, setSoloSeriesIdx] = useState<number | null>(null);
  const [hoveredCell, setHoveredCell] = useState<{ label: string; val: number; seriesName: string; x: number; y: number } | null>(null);

  const visibleSeries = useMemo(() => {
    const all = normalizedData.series.map((s, idx) => ({
      ...s,
      originalIdx: idx,
      color: s.color || SERIES_PALETTE[idx % SERIES_PALETTE.length],
    }));
    if (soloSeriesIdx !== null && all[soloSeriesIdx]) {
      return [all[soloSeriesIdx]];
    }
    return all;
  }, [normalizedData.series, soloSeriesIdx]);

  const labels = normalizedData.labels;
  const maxLabelLen = labels.reduce((m, l) => Math.max(m, l.length), 0);
  const hasWrappedLabels = maxLabelLen > 11;

  const allValues = visibleSeries.flatMap((s) => s.data || []);
  const peakVal = allValues.length ? Math.max(...allValues) : 0;
  const yMax = Math.max(10, Math.ceil(peakVal * 1.15));

  const isMultiSeriesBar = normalizedData.chartType === 'bar' && visibleSeries.length > 1;
  const minSlotW = isMultiSeriesBar ? (hasWrappedLabels ? 112 : 96) : hasWrappedLabels ? 98 : 82;

  const width = Math.max(380, Math.min(680, labels.length * minSlotW + 58));
  const height = hasWrappedLabels ? 228 : 202;
  const padL = 40;
  const padR = 16;
  const padT = 26;
  const padB = hasWrappedLabels ? 44 : 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const baselineY = padT + plotH;

  const seriesGeom = useMemo(() => {
    return visibleSeries.map((s) => {
      const vals = s.data || [];
      const pts = labels.map((label, idx) => {
        const val = Number(vals[idx] ?? 0);
        const x =
          normalizedData.chartType === 'bar'
            ? padL + (plotW / Math.max(1, labels.length)) * (idx + 0.5)
            : labels.length === 1
              ? padL + plotW / 2
              : padL + (idx / (labels.length - 1)) * plotW;
        const y = baselineY - (val / yMax) * plotH;
        return { x, y, val, label };
      });
      const curveD = buildCatmullRomPath(pts);
      const areaD =
        pts.length > 0
          ? `${curveD} L ${pts[pts.length - 1].x.toFixed(2)} ${baselineY.toFixed(2)} L ${pts[0].x.toFixed(2)} ${baselineY.toFixed(2)} Z`
          : '';
      return { ...s, pts, curveD, areaD };
    });
  }, [visibleSeries, labels, normalizedData.chartType, padL, plotW, baselineY, yMax, plotH]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  useRealisticDrawChoreography(
    containerRef,
    `${normalizedData.title}:${normalizedData.chartType}:${normalizedData.series.length}:${labels.length}`
  );

  return (
    <div ref={containerRef} className="w-full py-1 text-[#eef9fb]">
      {/* Clean Hand-Drawn Title & Local Interactive Legend */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1">
        <div className="flex items-baseline gap-2.5 flex-wrap min-w-0">
          <h3
            data-draw-order={1}
            data-draw-ms={220}
            className="font-handwriting text-[22px] leading-snug font-semibold text-[#78ffe2]"
          >
            {normalizedData.title}
          </h3>
          {normalizedData.description && (
            <span
              data-draw-order={2}
              data-draw-fade
              data-draw-ms={180}
              className="font-handwriting text-[15px] text-[#8ab0c2]"
            >
              — {normalizedData.description}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {normalizedData.series.length > 1 && (
            <div className="flex items-center gap-2.5">
              {normalizedData.series.map((s, idx) => {
                const color = s.color || SERIES_PALETTE[idx % SERIES_PALETTE.length];
                const isSelected = soloSeriesIdx === null || soloSeriesIdx === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setHoveredCell(null);
                      setSoloSeriesIdx((cur) => (cur === idx ? null : idx));
                    }}
                    title={
                      soloSeriesIdx === idx
                        ? 'Click to show all series together'
                        : `Click to solo ${s.name}`
                    }
                    className={`flex items-center gap-1.5 font-handwriting text-[15px] transition-opacity cursor-pointer ${
                      isSelected ? 'opacity-100 text-[#eef9fb]' : 'opacity-40 text-[#6f8e9b] hover:opacity-75'
                    }`}
                  >
                    <span
                      className="inline-block h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: color, boxShadow: `0 0 6px ${color}` }}
                    />
                    <span className={soloSeriesIdx === idx ? 'underline underline-offset-4' : ''}>
                      {s.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close"
              className="p-0.5 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <DrawnRule order={3} durationMs={240} opacity={0.4} wobble={1.2} />

      {/* Unboxed SVG Sketch Chart */}
      <div className="relative mt-2 pt-1">
        {hoveredCell && (() => {
          const pctX = (hoveredCell.x / width) * 100;
          const pctY = Math.max(16, (hoveredCell.y / height) * 100 - 4);
          const posStyle: React.CSSProperties =
            pctX > 76
              ? { right: '2px', top: `${pctY}%` }
              : pctX < 24
                ? { left: '2px', top: `${pctY}%` }
                : { left: `${pctX}%`, top: `${pctY}%`, transform: 'translate(-50%, -100%)' };
          const translateClass = pctX > 76 || pctX < 24 ? '-translate-y-full' : '';
          return (
            <div
              className={`pointer-events-none absolute z-20 whitespace-nowrap px-2 py-0.5 font-handwriting text-[15px] text-[#eef9fb] transition-all duration-150 ${translateClass}`}
              style={posStyle}
            >
              {normalizedData.series.length > 1 ? `${hoveredCell.seriesName} · ` : ''}
              {hoveredCell.label}: {hoveredCell.val}{normalizedData.unit ? ` ${normalizedData.unit}` : ''}
            </div>
          );
        })()}

        <svg
          key={`svg-${soloSeriesIdx ?? 'all'}`}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto overflow-visible select-none"
        >
          <defs>
            {seriesGeom.map((sg) => (
              <linearGradient
                key={sg.originalIdx}
                id={`chartAreaGrad-${widgetId}-${sg.originalIdx}`}
                x1="0%"
                y1="0%"
                x2="0%"
                y2="100%"
              >
                <stop offset="0%" stopColor={sg.color} stopOpacity="0.22" />
                <stop offset="75%" stopColor={sg.color} stopOpacity="0.04" />
                <stop offset="100%" stopColor={sg.color} stopOpacity="0" />
              </linearGradient>
            ))}
            <filter id={`pointGlow-${widgetId}`} x="-50%" y="-50%" width="200%" height="200%">
              <feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="#78ffe2" floodOpacity="0.85" />
            </filter>
          </defs>

          {/* Sketch Axes & Light Dashed Guidelines */}
          {[0, 0.5, 1].map((pct, idx) => {
            const y = padT + plotH * (1 - pct);
            const val = Math.round(yMax * pct);
            return (
              <g key={idx}>
                <line
                  data-draw-order={pct === 0 ? 4 : undefined}
                  data-draw-ms={220}
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="#78ffe2"
                  strokeOpacity={pct === 0 ? '0.28' : '0.1'}
                  strokeDasharray={pct === 0 ? undefined : '4 5'}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="#6e92a3"
                  fontSize="13"
                  className="font-handwriting"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {normalizedData.chartType === 'bar' ? (
            /* Hand-drawn Single OR Grouped Multi-Series Glowing Vertical Bars */
            labels.map((label, catIdx) => {
              const slotW = plotW / Math.max(1, labels.length);
              const sCount = visibleSeries.length;
              const innerGap = sCount > 1 ? 5 : 0;
              const maxBarW = sCount > 1 ? 26 : 44;
              const barW = Math.min(
                maxBarW,
                Math.max(12, ((slotW * 0.72) - innerGap * (sCount - 1)) / Math.max(1, sCount))
              );
              const groupW = sCount * barW + Math.max(0, sCount - 1) * innerGap;
              const groupCenter = padL + slotW * (catIdx + 0.5);
              const groupLeft = groupCenter - groupW / 2;
              const labelLines = splitAxisLabel(label);

              return (
                <g key={catIdx}>
                  {seriesGeom.map((sg, sPos) => {
                    const pt = sg.pts[catIdx];
                    if (!pt) return null;
                    const bx = groupLeft + sPos * (barW + innerGap);
                    const bh = Math.max(3, baselineY - pt.y);
                    const isHovered =
                      hoveredCell?.label === pt.label && hoveredCell?.seriesName === sg.name;
                    const rTop = Math.min(4, barW / 2);
                    const outlinePath = `M ${bx.toFixed(1)} ${baselineY.toFixed(1)} L ${bx.toFixed(1)} ${(pt.y + rTop).toFixed(1)} Q ${bx.toFixed(1)} ${pt.y.toFixed(1)} ${(bx + rTop).toFixed(1)} ${pt.y.toFixed(1)} L ${(bx + barW - rTop).toFixed(1)} ${pt.y.toFixed(1)} Q ${(bx + barW).toFixed(1)} ${pt.y.toFixed(1)} ${(bx + barW).toFixed(1)} ${(pt.y + rTop).toFixed(1)} L ${(bx + barW).toFixed(1)} ${baselineY.toFixed(1)}`;
                    return (
                      <g
                        key={sg.originalIdx}
                        className="cursor-pointer"
                        onMouseEnter={() =>
                          setHoveredCell({
                            label: pt.label,
                            val: pt.val,
                            seriesName: sg.name,
                            x: bx + barW / 2,
                            y: pt.y,
                          })
                        }
                        onMouseLeave={() => setHoveredCell(null)}
                      >
                        <rect
                          data-draw-order={6 + catIdx}
                          data-draw-fade
                          data-draw-ms={160}
                          x={bx}
                          y={pt.y}
                          width={barW}
                          height={bh}
                          rx={rTop}
                          fill={sg.color}
                          fillOpacity={isHovered ? 0.3 : 0.15}
                        />
                        <path
                          data-draw-order={5 + catIdx}
                          data-draw-ms={240}
                          d={outlinePath}
                          fill="none"
                          stroke={isHovered ? '#eef9fb' : sg.color}
                          strokeWidth={isHovered ? 2.1 : 1.65}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          filter={isHovered ? `url(#pointGlow-${widgetId})` : undefined}
                        />
                        <text
                          data-draw-order={6 + catIdx}
                          data-draw-fade
                          data-draw-ms={150}
                          x={bx + barW / 2}
                          y={pt.y - 5}
                          textAnchor="middle"
                          fill={sg.color}
                          fontSize={sCount > 1 ? '12' : '14'}
                          className="font-handwriting"
                        >
                          {pt.val}
                        </text>
                      </g>
                    );
                  })}

                  {/* Clean wrapped category X-axis label (no collisions) */}
                  <text
                    x={groupCenter}
                    y={baselineY + 16}
                    textAnchor="middle"
                    fill="#8fb0bf"
                    fontSize={hasWrappedLabels ? '12.5' : '14'}
                    className="font-handwriting"
                  >
                    {labelLines.map((ln, lIdx) => (
                      <tspan key={lIdx} x={groupCenter} dy={lIdx === 0 ? 0 : 14}>
                        {ln}
                      </tspan>
                    ))}
                  </text>
                </g>
              );
            })
          ) : (
            <>
              {seriesGeom.map((sg) => (
                <g key={sg.originalIdx}>
                  {normalizedData.chartType !== 'line' && seriesGeom.length === 1 && (
                    <path
                      data-draw-order={6}
                      data-draw-fade
                      data-draw-ms={240}
                      d={sg.areaD}
                      fill={`url(#chartAreaGrad-${widgetId}-${sg.originalIdx})`}
                    />
                  )}
                  <path
                    data-draw-order={5 + sg.originalIdx}
                    data-draw-ms={680}
                    d={sg.curveD}
                    fill="none"
                    stroke={sg.color}
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {sg.pts.map((pt, idx) => {
                    const isHovered =
                      hoveredCell?.label === pt.label && hoveredCell?.seriesName === sg.name;
                    return (
                      <g
                        key={idx}
                        data-draw-order={6 + sg.originalIdx}
                        data-draw-fade
                        data-draw-ms={200}
                        className="cursor-pointer"
                        onMouseEnter={() =>
                          setHoveredCell({
                            label: pt.label,
                            val: pt.val,
                            seriesName: sg.name,
                            x: pt.x,
                            y: pt.y,
                          })
                        }
                        onMouseLeave={() => setHoveredCell(null)}
                      >
                        <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={isHovered ? 4.5 : 3}
                          fill="#03060B"
                          stroke={isHovered ? '#eef9fb' : sg.color}
                          strokeWidth={isHovered ? 2.2 : 1.6}
                          filter={isHovered ? `url(#pointGlow-${widgetId})` : undefined}
                        />
                      </g>
                    );
                  })}
                </g>
              ))}

              {/* Category labels rendered once along the bottom */}
              {labels.map((label, idx) => {
                const x =
                  labels.length === 1
                    ? padL + plotW / 2
                    : padL + (idx / (labels.length - 1)) * plotW;
                const labelLines = splitAxisLabel(label);
                return (
                  <text
                    key={idx}
                    x={x}
                    y={baselineY + 16}
                    textAnchor="middle"
                    fill="#8fb0bf"
                    fontSize={hasWrappedLabels ? '12.5' : '14'}
                    className="font-handwriting"
                  >
                    {labelLines.map((ln, lIdx) => (
                      <tspan key={lIdx} x={x} dy={lIdx === 0 ? 0 : 14}>
                        {ln}
                      </tspan>
                    ))}
                  </text>
                );
              })}
            </>
          )}
        </svg>
      </div>
    </div>
  );
}
