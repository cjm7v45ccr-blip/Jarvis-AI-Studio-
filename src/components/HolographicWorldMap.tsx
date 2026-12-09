import { useEffect, useRef, useState } from 'react';
import { Globe, Map as MapIcon, Maximize2, Minus, Pause, Play, Plus, RotateCcw, X } from 'lucide-react';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';
import { dispatchMapsCommand } from '../engine/mapsBridge';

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

  const [projectionMode, setProjectionMode] = useState<'globe' | 'flat'>('globe');
  const [autoSpin, setAutoSpin] = useState(true);
  const [gridVisible, setGridVisible] = useState(true);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [tooltip, setTooltip] = useState<{ visible: boolean; text: string; x: number; y: number }>({
    visible: false,
    text: '',
    x: 0,
    y: 0,
  });
  const [selected, setSelected] = useState<{
    name: string;
    id: string;
    coords: string;
    lat: number;
    lon: number;
  } | null>(null);

  const autoSpinRef = useRef(autoSpin);
  autoSpinRef.current = autoSpin;

  const theme = getHudTheme(persona);
  const accent = theme.accent;

  useEffect(() => {
    let active = true;
    let rafId: number | null = null;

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

        const svg = d3.select(svgRef.current);
        svg.on('.zoom', null).on('.drag', null);

        const zoomGroup = svg.select('.holo-zoom-group');
        zoomGroup.attr('transform', null);
        const sphereEl = zoomGroup.select('.holo-sphere');
        const graticuleEl = zoomGroup.select('.holo-graticule');
        const countriesLayer = zoomGroup.select('.holo-countries');
        const scanlinesLayer = zoomGroup.select('.holo-scanlines');
        const graticuleData = d3.geoGraticule10();

        const bindCountryInteractions = (selection: any) => {
          selection
            .style('cursor', 'pointer')
            .style('transition', 'fill 0.16s ease, stroke-opacity 0.16s ease')
            .on('mouseenter', function (this: SVGPathElement, event: MouseEvent, d: any) {
              d3.select(this).attr('fill', `${accent}66`).attr('stroke-opacity', 1);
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
              d3.select(this).attr('fill', `${accent}2b`).attr('stroke-opacity', 0.78);
              setTooltip((prev) => ({ ...prev, visible: false }));
            })
            .on('click', function (event: MouseEvent, d: any) {
              event.stopPropagation();
              const name = (d.properties && d.properties.name) || 'Unknown Territory';
              const idCode = d.id != null ? String(d.id).padStart(3, '0') : '—';
              const [lon, lat] = d3.geoCentroid(d);
              const valid = Number.isFinite(lat) && Number.isFinite(lon);
              const coords = valid
                ? `${formatCoord(lat, 'N', 'S')}, ${formatCoord(lon, 'E', 'W')}`
                : '—';
              setSelected({
                name,
                id: idCode,
                coords,
                lat: valid ? lat : 0,
                lon: valid ? lon : 0,
              });
            });
        };

        if (projectionMode === 'globe') {
          let rotLon = -18;
          let rotLat = -18;
          let baseScale = compact ? 210 : 212;
          let isDragging = false;

          const projection = d3
            .geoOrthographic()
            .scale(baseScale)
            .translate([MAP_W / 2, MAP_H / 2])
            .rotate([rotLon, rotLat])
            .clipAngle(90);

          const pathGenerator = d3.geoPath(projection);

          countriesLayer.selectAll('*').remove();
          const countryPaths = countriesLayer
            .selectAll('path')
            .data(countries)
            .join('path')
            .attr('fill', `${accent}2b`)
            .attr('stroke', accent)
            .attr('stroke-opacity', 0.78)
            .attr('stroke-width', 0.8)
            .attr('vector-effect', 'non-scaling-stroke');
          bindCountryInteractions(countryPaths);

          scanlinesLayer.selectAll('*').remove();
          const scanPaths = scanlinesLayer
            .selectAll('path')
            .data(countries)
            .join('path')
            .attr('fill', `url(#holoScanlines-${compact ? 'sm' : 'lg'})`)
            .style('pointer-events', 'none');

          const redrawGlobe = () => {
            projection.rotate([rotLon, rotLat]).scale(baseScale);
            sphereEl.attr('d', pathGenerator({ type: 'Sphere' })).attr('opacity', 1);
            graticuleEl.attr('d', pathGenerator(graticuleData));
            countryPaths.attr('d', pathGenerator);
            scanPaths.attr('d', pathGenerator);
          };

          redrawGlobe();

          const dragBehavior = d3
            .drag()
            .on('start', () => {
              isDragging = true;
            })
            .on('drag', (event: any) => {
              const sensitivity = 72 / Math.max(120, baseScale);
              rotLon += event.dx * sensitivity;
              rotLat = Math.max(-75, Math.min(75, rotLat - event.dy * sensitivity));
              redrawGlobe();
            })
            .on('end', () => {
              isDragging = false;
            });

          svg.call(dragBehavior);
          svg.on('click', () => setSelected(null));

          zoomRef.current = {
            zoomIn: () => {
              baseScale = Math.min(540, baseScale * 1.25);
              redrawGlobe();
            },
            zoomOut: () => {
              baseScale = Math.max(135, baseScale / 1.25);
              redrawGlobe();
            },
            reset: () => {
              rotLon = -18;
              rotLat = -18;
              baseScale = compact ? 210 : 212;
              redrawGlobe();
            },
            panBy: (dx: number, dy: number) => {
              rotLon += dx * 0.35;
              rotLat = Math.max(-75, Math.min(75, rotLat - dy * 0.35));
              redrawGlobe();
            },
            scaleBy: (factor: number) => {
              baseScale = Math.max(135, Math.min(540, baseScale * factor));
              redrawGlobe();
            },
          };

          let lastTick = performance.now();
          const spinTick = (now: number) => {
            if (!active) return;
            const dt = Math.min(0.05, (now - lastTick) / 1000);
            lastTick = now;
            if (autoSpinRef.current && !isDragging) {
              rotLon = (rotLon + dt * 6.5) % 360;
              redrawGlobe();
            }
            rafId = requestAnimationFrame(spinTick);
          };
          rafId = requestAnimationFrame(spinTick);
        } else {
          sphereEl.attr('d', null).attr('opacity', 0);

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

          graticuleEl.attr('d', pathGenerator(graticuleData));

          countriesLayer.selectAll('*').remove();
          const countryPaths = countriesLayer
            .selectAll('path')
            .data(countries)
            .join('path')
            .attr('d', pathGenerator)
            .attr('fill', `${accent}2b`)
            .attr('stroke', accent)
            .attr('stroke-opacity', 0.78)
            .attr('stroke-width', 0.75)
            .attr('vector-effect', 'non-scaling-stroke');
          bindCountryInteractions(countryPaths);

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
        }

        setStatus('ready');
      } catch {
        if (active) setStatus('error');
      }
    }

    void init();
    return () => {
      active = false;
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [accent, compact, projectionMode]);

  useEffect(() => {
    const onBarehandsHoloMap = (ev: Event) => {
      const stage = stageRef.current;
      const z = zoomRef.current;
      if (!stage || !z) return;
      const detail = (
        ev as CustomEvent<{
          type: 'pan' | 'zoom';
          dx?: number;
          dy?: number;
          delta?: number;
          clientX?: number;
          clientY?: number;
        }>
      ).detail;
      if (!detail) return;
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
  const sphereGradId = `holoSphere-${compact ? 'sm' : 'lg'}`;

  return (
    <div
      data-jarvis-holo-map="1"
      className={`jarvis-glass relative flex flex-col overflow-hidden rounded-2xl ${
        compact ? 'w-full' : 'w-full max-w-4xl'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Globe className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} />
          <span className="font-display text-[11px] font-medium tracking-[0.04em] text-[#DCE8F6] whitespace-nowrap truncate">
            {compact
              ? projectionMode === 'globe'
                ? 'Globe'
                : 'World Map'
              : projectionMode === 'globe'
                ? 'Orbital Globe'
                : 'World Map'}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setProjectionMode((m) => (m === 'globe' ? 'flat' : 'globe'))}
            title={projectionMode === 'globe' ? 'Switch to Flat Map' : 'Switch to 3D Globe'}
            className="rounded-md border border-white/[0.08] p-1 text-slate-300 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
          >
            {projectionMode === 'globe' ? (
              <MapIcon className="h-3 w-3" />
            ) : (
              <Globe className="h-3 w-3" />
            )}
          </button>

          {projectionMode === 'globe' && (
            <button
              type="button"
              onClick={() => setAutoSpin((s) => !s)}
              title={autoSpin ? 'Pause rotation' : 'Resume rotation'}
              className={`rounded-md border p-1 transition-colors cursor-pointer ${
                autoSpin
                  ? 'border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 text-[var(--hud-accent)]'
                  : 'border-white/[0.08] text-slate-400 hover:bg-white/[0.05] hover:text-white'
              }`}
            >
              {autoSpin ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            </button>
          )}

          {!compact && (
            <>
              <button
                type="button"
                onClick={() => setGridVisible((v) => !v)}
                title="Toggle Grid"
                className={`rounded-md border px-1.5 py-1 font-mono text-[9.5px] transition-colors cursor-pointer whitespace-nowrap ${
                  gridVisible
                    ? 'border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 text-[var(--hud-accent)]'
                    : 'border-white/[0.08] text-slate-400 hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                Grid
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
            </>
          )}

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

      {/* Interactive D3 Orbital Globe / Map Stage */}
      <div
        ref={stageRef}
        className={`relative w-full overflow-hidden bg-[#040811] cursor-grab active:cursor-grabbing ${
          compact ? 'h-40' : 'aspect-[2/1] min-h-[340px] max-h-[540px]'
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
              <line
                x1="0"
                y1="0.5"
                x2="4"
                y2="0.5"
                stroke={accent}
                strokeOpacity="0.14"
                strokeWidth="0.7"
              />
            </pattern>
            <radialGradient id={sphereGradId} cx="42%" cy="38%" r="62%">
              <stop offset="0%" stopColor={accent} stopOpacity="0.14" />
              <stop offset="68%" stopColor="#061022" stopOpacity="0.88" />
              <stop offset="100%" stopColor={accent} stopOpacity="0.28" />
            </radialGradient>
          </defs>
          <g className="holo-zoom-group">
            <path
              className="holo-sphere"
              fill={`url(#${sphereGradId})`}
              stroke={accent}
              strokeOpacity="0.5"
              strokeWidth="1.2"
              style={{ filter: `drop-shadow(0 0 18px ${accent}44)` }}
            />
            <path
              className="holo-graticule"
              fill="none"
              stroke={accent}
              strokeOpacity={gridVisible ? 0.14 : 0}
              strokeWidth="0.65"
              vectorEffect="non-scaling-stroke"
            />
            <g className="holo-countries" style={{ filter: `drop-shadow(0 0 5px ${accent}44)` }} />
            <g className="holo-scanlines" />
          </g>
        </svg>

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
            {status === 'loading' ? 'Loading world geometry…' : 'Unable to load world map data'}
          </div>
        )}
      </div>

      {/* Selection Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] bg-[#040912]/90 px-3 py-1.5 font-mono text-[10px]">
        {selected ? (
          <>
            <span className="truncate text-slate-200">
              {selected.name} <span className="text-slate-500">·</span>{' '}
              <span style={{ color: accent }}>{selected.coords}</span>
            </span>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  dispatchMapsCommand({
                    type: 'fly_to',
                    lat: selected.lat,
                    lon: selected.lon,
                    zoom: 5.5,
                  });
                }}
                className="text-[var(--hud-accent)] hover:underline cursor-pointer"
              >
                Queue 3D Target
              </button>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                Clear
              </button>
            </div>
          </>
        ) : (
          <span className="truncate text-slate-500">
            {compact
              ? projectionMode === 'globe'
                ? 'Drag to spin · Click to inspect'
                : 'Scroll to zoom · Click to inspect'
              : projectionMode === 'globe'
                ? 'Drag to spin Earth · click any country to inspect'
                : 'Scroll to zoom · click any country to inspect'}
          </span>
        )}
      </div>
    </div>
  );
}
