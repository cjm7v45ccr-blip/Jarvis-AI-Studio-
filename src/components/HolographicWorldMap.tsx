import { useEffect, useRef, useState } from 'react';
import { Globe, Maximize2, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';

const D3_CDN = 'https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js';
const TOPOJSON_CDN = 'https://cdn.jsdelivr.net/npm/topojson-client@3/dist/topojson-client.min.js';
const WORLD_ATLAS_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json';

let libsPromise: Promise<void> | null = null;
let worldDataCache: unknown | null = null;

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

function ensureMapLibs(): Promise<void> {
  const w = window as unknown as { d3?: unknown; topojson?: unknown };
  if (w.d3 && w.topojson) return Promise.resolve();
  if (!libsPromise) {
    libsPromise = loadScriptOnce(D3_CDN).then(() => loadScriptOnce(TOPOJSON_CDN));
  }
  return libsPromise;
}

function formatCoord(value: number, pos: string, neg: string): string {
  return `${Math.abs(value).toFixed(2)}° ${value >= 0 ? pos : neg}`;
}

interface HolographicWorldMapProps {
  persona: HudPersona;
  compact?: boolean;
  onExpand?: () => void;
  onClose?: () => void;
}

export function HolographicWorldMap({
  persona,
  compact = false,
  onExpand,
  onClose,
}: HolographicWorldMapProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef<{
    zoomIn: () => void;
    zoomOut: () => void;
    reset: () => void;
    panBy: (dx: number, dy: number) => void;
    scaleBy: (factor: number) => void;
  } | null>(null);

  const [gridVisible, setGridVisible] = useState(true);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [tooltip, setTooltip] = useState<{ visible: boolean; text: string; x: number; y: number }>({
    visible: false,
    text: '',
    x: 0,
    y: 0,
  });
  const [selected, setSelected] = useState<{ name: string; id: string; coords: string } | null>(null);

  const theme = getHudTheme(persona);
  const accent = theme.accent;

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        setStatus('loading');
        await ensureMapLibs();
        if (!worldDataCache) {
          const resp = await fetch(WORLD_ATLAS_URL);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          worldDataCache = await resp.json();
        }
        if (!active || !svgRef.current) return;

        const w = window as unknown as { d3: any; topojson: any };
        const d3 = w.d3;
        const topojson = w.topojson;
        const world = worldDataCache as any;

        const MAP_W = 960;
        const MAP_H = 480;

        const allCountries = topojson.feature(world, world.objects.countries).features;
        const countries = allCountries.filter((f: any) => {
          const idStr = String(f.id || '');
          const name = (f.properties && f.properties.name) || '';
          return idStr !== '010' && name.toLowerCase() !== 'antarctica';
        });

        const projection = d3
          .geoNaturalEarth1()
          .fitExtent(
            [
              [18, 12],
              [MAP_W - 18, MAP_H - 12],
            ],
            { type: 'FeatureCollection', features: countries }
          );
        const pathGenerator = d3.geoPath(projection);

        const svg = d3.select(svgRef.current);
        const zoomGroup = svg.select('.holo-zoom-group');
        const graticuleEl = zoomGroup.select('.holo-graticule');
        const countriesLayer = zoomGroup.select('.holo-countries');
        const scanlinesLayer = zoomGroup.select('.holo-scanlines');

        graticuleEl.attr('d', pathGenerator(d3.geoGraticule10()));

        countriesLayer.selectAll('*').remove();
        countriesLayer
          .selectAll('path')
          .data(countries)
          .join('path')
          .attr('d', pathGenerator)
          .attr('fill', `${accent}26`)
          .attr('stroke', accent)
          .attr('stroke-opacity', 0.72)
          .attr('stroke-width', 0.75)
          .attr('vector-effect', 'non-scaling-stroke')
          .style('cursor', 'pointer')
          .style('transition', 'fill 0.16s ease, stroke-opacity 0.16s ease')
          .on('mouseenter', function (this: SVGPathElement, event: MouseEvent, d: any) {
            d3.select(this).attr('fill', `${accent}55`).attr('stroke-opacity', 1);
            const rect = stageRef.current?.getBoundingClientRect();
            if (rect) {
              setTooltip({
                visible: true,
                text: (d.properties && d.properties.name) || 'Unknown Territory',
                x: Math.max(54, Math.min(rect.width - 54, event.clientX - rect.left)),
                y: Math.max(36, Math.min(rect.height - 10, event.clientY - rect.top)),
              });
            }
          })
          .on('mousemove', function (event: MouseEvent) {
            const rect = stageRef.current?.getBoundingClientRect();
            if (rect) {
              setTooltip((prev) => ({
                ...prev,
                x: Math.max(54, Math.min(rect.width - 54, event.clientX - rect.left)),
                y: Math.max(36, Math.min(rect.height - 10, event.clientY - rect.top)),
              }));
            }
          })
          .on('mouseleave', function (this: SVGPathElement) {
            d3.select(this).attr('fill', `${accent}26`).attr('stroke-opacity', 0.72);
            setTooltip((prev) => ({ ...prev, visible: false }));
          })
          .on('click', function (event: MouseEvent, d: any) {
            event.stopPropagation();
            const name = (d.properties && d.properties.name) || 'Unknown Territory';
            const idCode = d.id != null ? String(d.id).padStart(3, '0') : '—';
            const [lon, lat] = d3.geoCentroid(d);
            const coords =
              Number.isFinite(lat) && Number.isFinite(lon)
                ? `${formatCoord(lat, 'N', 'S')}, ${formatCoord(lon, 'E', 'W')}`
                : '—';
            setSelected({ name, id: idCode, coords });
          });

        scanlinesLayer.selectAll('*').remove();
        scanlinesLayer
          .selectAll('path')
          .data(countries)
          .join('path')
          .attr('d', pathGenerator)
          .attr('fill', `url(#holoScanlines-${compact ? 'sm' : 'lg'})`)
          .style('pointer-events', 'none');

        const zoomBehavior = d3
          .zoom()
          .scaleExtent([1, 7])
          .translateExtent([
            [-120, -80],
            [MAP_W + 120, MAP_H + 80],
          ])
          .on('zoom', (event: any) => {
            zoomGroup.attr('transform', event.transform);
          });

        svg.call(zoomBehavior);
        svg.on('click', () => setSelected(null));

        zoomRef.current = {
          zoomIn: () => svg.transition().duration(240).call(zoomBehavior.scaleBy, 1.45),
          zoomOut: () => svg.transition().duration(240).call(zoomBehavior.scaleBy, 1 / 1.45),
          reset: () => svg.transition().duration(280).call(zoomBehavior.transform, d3.zoomIdentity),
          panBy: (dx: number, dy: number) => svg.call(zoomBehavior.translateBy, dx, dy),
          scaleBy: (factor: number) => svg.call(zoomBehavior.scaleBy, factor),
        };

        setStatus('ready');
      } catch {
        if (active) setStatus('error');
      }
    }

    void init();
    return () => {
      active = false;
    };
  }, [accent, compact]);

  useEffect(() => {
    const onBarehandsHoloMap = (ev: Event) => {
      const stage = stageRef.current;
      const z = zoomRef.current;
      if (!stage || !z) return;
      const detail = (ev as CustomEvent<{
        type: 'pan' | 'zoom';
        dx?: number;
        dy?: number;
        delta?: number;
        clientX?: number;
        clientY?: number;
      }>).detail;
      if (!detail) return;
      // Only respond if the hand event is within this map instance's bounding box
      if (typeof detail.clientX === 'number' && typeof detail.clientY === 'number') {
        const rect = stage.getBoundingClientRect();
        if (
          detail.clientX < rect.left ||
          detail.clientX > rect.right ||
          detail.clientY < rect.top ||
          detail.clientY > rect.bottom
        ) {
          return;
        }
      }
      if (detail.type === 'pan') {
        z.panBy((detail.dx ?? 0) * 1.1, (detail.dy ?? 0) * 1.1);
      } else if (detail.type === 'zoom') {
        const factor = Math.pow(1.45, detail.delta ?? 0);
        z.scaleBy(Math.max(0.7, Math.min(1.45, factor)));
      }
    };
    window.addEventListener('jarvis-barehands-holomap', onBarehandsHoloMap);
    return () => window.removeEventListener('jarvis-barehands-holomap', onBarehandsHoloMap);
  }, []);

  const patternId = `holoScanlines-${compact ? 'sm' : 'lg'}`;

  return (
    <div
      data-jarvis-holo-map="1"
      className={`jarvis-glass relative flex flex-col overflow-hidden rounded-2xl ${
        compact ? 'w-full' : 'w-full max-w-4xl'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.07] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: accent }} />
          <span className="font-display text-[11px] font-medium tracking-[0.06em] text-[#DCE8F6]">
            World Map
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setGridVisible((v) => !v)}
            title="Toggle Grid"
            className={`rounded-md border px-1.5 py-1 transition-colors cursor-pointer ${
              gridVisible
                ? 'border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 text-[var(--hud-accent)]'
                : 'border-white/[0.08] text-slate-400 hover:bg-white/[0.05] hover:text-white'
            }`}
          >
            <Globe className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => zoomRef.current?.zoomIn()}
            title="Zoom In"
            className="rounded-md border border-white/[0.08] p-1 text-slate-400 hover:bg-white/[0.05] hover:text-white transition-colors cursor-pointer"
          >
            <Plus className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => zoomRef.current?.zoomOut()}
            title="Zoom Out"
            className="rounded-md border border-white/[0.08] p-1 text-slate-400 hover:bg-white/[0.05] hover:text-white transition-colors cursor-pointer"
          >
            <Minus className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => zoomRef.current?.reset()}
            title="Reset View"
            className="rounded-md border border-white/[0.08] p-1 text-slate-400 hover:bg-white/[0.05] hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              title="Expand Map"
              className="rounded-md border border-white/[0.08] p-1 text-slate-400 hover:bg-white/[0.05] hover:text-white transition-colors cursor-pointer"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close Map"
              className="rounded-md border border-white/[0.08] p-1 text-slate-400 hover:bg-white/[0.05] hover:text-white transition-colors cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Interactive D3 Map Stage */}
      <div
        ref={stageRef}
        className={`relative w-full overflow-hidden bg-[#040811] cursor-grab active:cursor-grabbing ${
          compact ? 'h-36' : 'aspect-[2/1] min-h-[320px] max-h-[520px]'
        }`}
      >
        <svg
          ref={svgRef}
          viewBox="0 0 960 480"
          preserveAspectRatio="xMidYMid meet"
          className="block h-full w-full touch-none"
        >
          <defs>
            <pattern id={patternId} width="4" height="4" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0.5" x2="4" y2="0.5" stroke={accent} strokeOpacity="0.16" strokeWidth="0.7" />
            </pattern>
          </defs>
          <g className="holo-zoom-group">
            <path
              className="holo-graticule"
              fill="none"
              stroke={accent}
              strokeOpacity={gridVisible ? 0.1 : 0}
              strokeWidth="0.65"
              vectorEffect="non-scaling-stroke"
            />
            <g className="holo-countries" style={{ filter: `drop-shadow(0 0 5px ${accent}44)` }} />
            <g className="holo-scanlines" />
          </g>
        </svg>

        {/* Tooltip */}
        {tooltip.visible && (
          <div
            style={{
              left: tooltip.x,
              top: tooltip.y,
              borderColor: `${accent}66`,
            }}
            className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-[calc(100%+10px)] whitespace-nowrap rounded-lg border bg-[#050c13]/95 px-2.5 py-1 font-mono text-[11px] text-white shadow-lg"
          >
            {tooltip.text}
          </div>
        )}

        {status !== 'ready' && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#030811]/70 font-mono text-[11px] text-slate-400">
            {status === 'loading' ? 'Loading world geometry...' : 'Unable to load world map data'}
          </div>
        )}
      </div>

      {/* Selection Footer */}
      <div className="flex items-center justify-between border-t border-white/[0.07] bg-[#040912]/90 px-3 py-1.5 font-mono text-[10px]">
        {selected ? (
          <>
            <span className="truncate text-slate-200">
              {selected.name} <span className="text-slate-500">·</span>{' '}
              <span style={{ color: accent }}>{selected.coords}</span>
            </span>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="ml-2 text-slate-400 hover:text-white cursor-pointer"
            >
              Clear
            </button>
          </>
        ) : (
          <span className="text-slate-500">Click any country to inspect coordinates</span>
        )}
      </div>
    </div>
  );
}
