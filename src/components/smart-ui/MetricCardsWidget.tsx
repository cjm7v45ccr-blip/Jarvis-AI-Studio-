import React, { useState, useEffect, useMemo, useRef } from 'react';
import { TrendingUp, TrendingDown, Radio, X } from 'lucide-react';
import { DrawnRule, useRealisticDrawChoreography } from './DrawnStrokePrimitives';

export interface MetricCardItem {
  id?: string;
  label: string;
  value: string | number;
  change?: string;
  trend?: 'up' | 'down' | 'neutral';
  history?: number[];
  unit?: string;
  target?: number;
  progress?: number;
}

export interface MetricCardsData {
  title?: string;
  description?: string;
  metrics?: MetricCardItem[];
  items?: MetricCardItem[];
  [key: string]: any;
}

export interface MetricCardsWidgetProps {
  title?: string;
  data: MetricCardsData;
  onAction?: (action: string, payload: any) => void;
  onClose?: () => void;
}

export function MetricCardsWidget({
  title = 'System Telemetry & KPI Metrics',
  data,
  onAction,
  onClose,
}: MetricCardsWidgetProps) {
  // Normalize metrics items
  const initialItems: MetricCardItem[] = useMemo(() => {
    let d = data;
    if (typeof d === 'string') {
      try {
        d = JSON.parse(d);
      } catch {
        d = {};
      }
    }
    if (d && typeof d === 'object' && d.data && typeof d.data === 'object' && !Array.isArray(d.data)) {
      d = { ...d, ...d.data };
    }

    const rawList = Array.isArray(d.metrics)
      ? d.metrics
      : Array.isArray(d.items)
        ? d.items
        : Array.isArray(d.cards)
          ? d.cards
          : Array.isArray(d.values)
            ? d.values
            : null;

    if (rawList && rawList.length > 0) {
      return rawList.map((m: any, idx: number) => ({
        id: m.id || `m_${idx}`,
        label: m.label || m.title || m.name || `Metric ${idx + 1}`,
        value: m.value ?? 0,
        change: m.change,
        trend: m.trend || (String(m.change || '').includes('-') ? 'down' : 'up'),
        history: Array.isArray(m.history) ? m.history : [20, 35, 45, 30, 55, 70, 85],
        unit: m.unit || '',
        progress: m.progress ?? (typeof m.value === 'number' ? Math.min(100, m.value) : 65),
      }));
    }

    // Fallback: key-value dictionary (e.g. { Battery: "88%", Temp: "71F" } or { Battery: { value: 88, unit: "%" } })
    const metaKeys = new Set(['title', 'description', 'name', 'summary', 'widgettitle', 'type', 'widgettype', 'id']);
    const dictKeys = Object.keys(d || {}).filter((k) => !metaKeys.has(k.toLowerCase()));
    if (dictKeys.length > 0) {
      return dictKeys.map((k, idx) => {
        const v = d[k];
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          return {
            id: `m_${idx}`,
            label: v.label || v.title || k,
            value: v.value ?? '—',
            change: v.change,
            trend: v.trend || (String(v.change || '').includes('-') ? 'down' : 'up'),
            history: Array.isArray(v.history) ? v.history : [28, 42, 38, 56, 68, 76],
            unit: v.unit || '',
            progress: v.progress ?? 65,
          };
        }
        return {
          id: `m_${idx}`,
          label: k,
          value: v ?? '—',
          trend: 'up' as const,
          history: [28, 42, 48, 58, 66, 74],
          unit: '',
          progress: 70,
        };
      });
    }

    return [
      {
        id: 'cpu',
        label: 'Quantum Core Compute',
        value: '78.4%',
        change: '+3.1%',
        trend: 'up',
        history: [45, 52, 60, 58, 72, 78],
        progress: 78,
      },
      {
        id: 'memory',
        label: 'Synaptic Memory Pool',
        value: '14.2 GB',
        change: '-1.4%',
        trend: 'down',
        history: [68, 65, 62, 59, 58, 55],
        progress: 58,
      },
      {
        id: 'latency',
        label: 'Sub-Orbital Ping',
        value: '8.4 ms',
        change: '-0.8ms',
        trend: 'down',
        history: [18, 15, 12, 10, 9, 8],
        progress: 30,
      },
      {
        id: 'throughput',
        label: 'I/O Bus Throughput',
        value: '4.8 GB/s',
        change: '+12.4%',
        trend: 'up',
        history: [30, 42, 55, 68, 80, 92],
        progress: 92,
      },
    ];
  }, [data]);

  const [isLiveStream, setIsLiveStream] = useState(false);
  const [metrics, setMetrics] = useState<MetricCardItem[]>(initialItems);

  // Live telemetry drift simulation when live stream is enabled
  useEffect(() => {
    if (!isLiveStream) return;
    const interval = setInterval(() => {
      setMetrics((prev) =>
        prev.map((item) => {
          const delta = (Math.random() - 0.48) * 4;
          const newHist = [...(item.history || [50, 50, 50]), Math.max(10, Math.min(95, (item.history?.[item.history.length - 1] ?? 50) + delta))].slice(-8);
          return {
            ...item,
            history: newHist,
            progress: Math.round(newHist[newHist.length - 1]),
          };
        })
      );
    }, 1200);

    return () => clearInterval(interval);
  }, [isLiveStream]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  useRealisticDrawChoreography(containerRef, `${data.title || title}:${metrics.length}`);

  return (
    <div ref={containerRef} className="w-full py-1 text-[#eef9fb]">
      {/* Minimal Open Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1">
        <div className="flex items-baseline gap-2.5">
          <h3 className="font-handwriting text-[22px] leading-none font-semibold text-[#78ffe2]">
            {data.title || title}
          </h3>
          {data.description && (
            <span className="font-handwriting text-[15px] text-[#8ab0c2]">
              — {data.description}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 opacity-0 group-hover/card:opacity-100 transition-opacity duration-150">
          <button
            type="button"
            onClick={() => {
              const next = !isLiveStream;
              setIsLiveStream(next);
              if (onAction) onAction('toggle_live_telemetry', { isLive: next });
            }}
            className={`flex items-center gap-1.5 px-2 py-0.5 font-handwriting text-[15px] transition-colors cursor-pointer ${
              isLiveStream ? 'text-emerald-300' : 'text-[#7ea1ad] hover:text-[#78ffe2]'
            }`}
          >
            <Radio className={`h-3 w-3 ${isLiveStream ? 'animate-pulse text-emerald-400' : 'text-[#5f8691]'}`} />
            <span>{isLiveStream ? 'live' : 'snapshot'}</span>
          </button>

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

      <DrawnRule order={2} durationMs={240} opacity={0.4} wobble={1.2} />

      {/* Open Unboxed Metrics Grid with Choreographed Pen Drawing */}
      <div
        className={`mt-2 grid gap-x-5 gap-y-4 ${
          metrics.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
        }`}
      >
        {metrics.map((item, idx) => {
          const hist = item.history || [20, 40, 60, 80];
          const minH = Math.min(...hist);
          const maxH = Math.max(...hist);
          const range = maxH - minH || 1;

          const pts = hist.map((val, hIdx) => {
            const x = (hIdx / (hist.length - 1)) * 58;
            const y = 24 - ((val - minH) / range) * 18;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          });
          const sparklineD = `M ${pts.join(' L ')}`;
          const isUp = item.trend === 'up';
          const baseOrder = 3 + idx * 3;

          return (
            <div key={item.id || idx} className="min-w-0 pt-1">
              <div
                data-draw-order={baseOrder}
                data-draw-ms={180}
                className="flex items-baseline justify-between gap-1.5"
              >
                <span className="truncate font-handwriting text-[16px] text-[#9ebcc9]">{item.label}</span>
                {item.change && (
                  <span
                    className={`shrink-0 inline-flex items-center gap-0.5 font-mono text-[10px] font-medium ${
                      isUp ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {isUp ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
                    {item.change}
                  </span>
                )}
              </div>

              <div className="mt-1 flex items-baseline justify-between gap-2">
                <div
                  data-draw-order={baseOrder}
                  data-draw-fade
                  data-draw-ms={180}
                  className="min-w-0 truncate font-mono text-lg font-semibold text-[#eef9fb]"
                >
                  {item.value}{' '}
                  {item.unit && <span className="font-handwriting text-[15px] font-normal text-[#6f8e9b]">{item.unit}</span>}
                </div>

                {/* Self-Drawing Micro Sparkline traced directly by Jarvis orb */}
                <svg width="58" height="26" className="shrink-0 overflow-visible">
                  <path
                    data-draw-order={baseOrder + 1}
                    data-draw-ms={240}
                    d={sparklineD}
                    fill="none"
                    stroke={isUp ? '#34d399' : '#78ffe2'}
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              <div className="mt-1.5">
                <DrawnRule order={baseOrder + 2} durationMs={180} opacity={0.2} wobble={0.7} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
