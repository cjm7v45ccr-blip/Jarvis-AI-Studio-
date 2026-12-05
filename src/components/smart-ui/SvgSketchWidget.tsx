import React, { useId, useMemo, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { DrawnRule, useRealisticDrawChoreography } from './DrawnStrokePrimitives';

export interface SvgSketchData {
  title?: string;
  description?: string;
  svg?: string;
  markup?: string;
  viewBox?: string;
  width?: number;
  height?: number;
  paths?: Array<Record<string, any>>;
  elements?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface SvgSketchWidgetProps {
  title?: string;
  data: SvgSketchData | string;
  onAction?: (action: string, payload: any) => void;
  onClose?: () => void;
}

const ALLOWED_TAGS = new Set([
  'g',
  'defs',
  'lineargradient',
  'radialgradient',
  'clippath',
  'stop',
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
]);

const TAG_TO_REACT: Record<string, string> = {
  lineargradient: 'linearGradient',
  radialgradient: 'radialGradient',
  clippath: 'clipPath',
};

const GEOMETRY_TAGS = new Set([
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polyline',
  'polygon',
]);

const ALLOWED_ATTRS = new Set([
  'id',
  'd',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'width',
  'height',
  'points',
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'opacity',
  'transform',
  'text-anchor',
  'dominant-baseline',
  'font-size',
  'font-weight',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientunits',
  'gradienttransform',
  'clip-path',
  'dx',
  'dy',
]);

const ATTR_TO_REACT: Record<string, string> = {
  'fill-opacity': 'fillOpacity',
  'stroke-width': 'strokeWidth',
  'stroke-opacity': 'strokeOpacity',
  'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin',
  'stroke-dasharray': 'strokeDasharray',
  'text-anchor': 'textAnchor',
  'dominant-baseline': 'dominantBaseline',
  'font-size': 'fontSize',
  'font-weight': 'fontWeight',
  'stop-color': 'stopColor',
  'stop-opacity': 'stopOpacity',
  'clip-path': 'clipPath',
  gradientunits: 'gradientUnits',
  gradienttransform: 'gradientTransform',
};

function isDarkColor(val: string | null | undefined): boolean {
  if (!val) return false;
  const v = val.trim().toLowerCase();
  return v === 'black' || v === '#000' || v === '#000000' || v === 'rgb(0,0,0)' || v === 'rgb(0, 0, 0)';
}

function buildSvgMarkupFromPaths(items: Array<Record<string, any>>, viewBox: string): string {
  const parts = items
    .map((item) => {
      const tag = String(item.type || item.tag || (item.d ? 'path' : 'circle')).toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) return '';
      const attrs: string[] = [];
      for (const [k, v] of Object.entries(item)) {
        if (k === 'type' || k === 'tag' || k === 'text' || k === 'label' || v == null) continue;
        const kebab = k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
        if (ALLOWED_ATTRS.has(kebab)) {
          attrs.push(`${kebab}="${String(v).replace(/"/g, '&quot;')}"`);
        }
      }
      if (!attrs.some((a) => a.startsWith('stroke='))) attrs.push('stroke="#78ffe2"');
      if (!attrs.some((a) => a.startsWith('fill='))) attrs.push('fill="none"');
      if (!attrs.some((a) => a.startsWith('stroke-width='))) attrs.push('stroke-width="1.8"');

      if (tag === 'text') {
        const txt = String(item.text || item.label || '');
        return `<text ${attrs.join(' ')}>${txt.replace(/[<>&]/g, '')}</text>`;
      }
      return `<${tag} ${attrs.join(' ')} />`;
    })
    .filter(Boolean);

  return `<svg viewBox="${viewBox}">${parts.join('')}</svg>`;
}

export function extractSvgSketchViewBox(data: any): { w: number; h: number; viewBox: string } {
  const rawObj = typeof data === 'string' ? { svg: data } : data && typeof data === 'object' ? data : {};
  const rawSvg = String(rawObj.svg || rawObj.markup || rawObj.raw || '');
  const vbAttrMatch = rawSvg.match(/viewBox\s*=\s*["']([^"']+)["']/i);
  const vbStr = String(rawObj.viewBox || vbAttrMatch?.[1] || '0 0 400 300').trim();
  const nums = vbStr.split(/[\s,]+/).map(Number);
  if (nums.length === 4 && nums.every((n) => Number.isFinite(n)) && nums[2] > 0 && nums[3] > 0) {
    return { w: nums[2], h: nums[3], viewBox: `${nums[0]} ${nums[1]} ${nums[2]} ${nums[3]}` };
  }
  const w = Number(rawObj.width) > 0 ? Number(rawObj.width) : 400;
  const h = Number(rawObj.height) > 0 ? Number(rawObj.height) : 300;
  return { w, h, viewBox: `0 0 ${w} ${h}` };
}

export function SvgSketchWidget({
  title = 'Vector Sketch',
  data,
  onClose,
}: SvgSketchWidgetProps) {
  const sketchUid = useId().replace(/:/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [replayNonce, setReplayNonce] = useState(0);

  const normalized = useMemo(() => {
    let raw = data as any;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed.startsWith('{')) {
        try {
          raw = JSON.parse(trimmed);
        } catch {
          raw = { svg: trimmed };
        }
      } else {
        raw = { svg: trimmed };
      }
    }
    if (raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)) {
      raw = { ...raw, ...raw.data };
    }
    if (!raw || typeof raw !== 'object') raw = {};

    const resolvedTitle = raw.title || raw.name || title;
    const resolvedDesc = raw.description || raw.summary;
    const vbInfo = extractSvgSketchViewBox(raw);

    let svgMarkup = String(raw.svg || raw.markup || raw.code || raw.raw || '').trim();
    if (!svgMarkup && Array.isArray(raw.paths || raw.elements || raw.shapes)) {
      svgMarkup = buildSvgMarkupFromPaths(raw.paths || raw.elements || raw.shapes, vbInfo.viewBox);
    }

    if (svgMarkup && !/<svg[\s>]/i.test(svgMarkup)) {
      svgMarkup = `<svg viewBox="${vbInfo.viewBox}">${svgMarkup}</svg>`;
    }

    return {
      title: resolvedTitle,
      description: resolvedDesc,
      viewBox: vbInfo.viewBox,
      svgMarkup,
    };
  }, [data, title]);

  // Parse and sanitize SVG tree safely into React elements with sequential draw-order attributes
  const { elements, strokeCount } = useMemo(() => {
    if (!normalized.svgMarkup || typeof DOMParser === 'undefined') {
      return { elements: null, strokeCount: 0 };
    }

    let doc: Document | null = null;
    try {
      const parser = new DOMParser();
      const parsed = parser.parseFromString(normalized.svgMarkup, 'image/svg+xml');
      if (!parsed.querySelector('parsererror')) {
        doc = parsed;
      } else {
        // Lenient HTML SVG fallback for self-closing or minor XML quirks
        const htmlDoc = parser.parseFromString(normalized.svgMarkup, 'text/html');
        if (htmlDoc.querySelector('svg')) doc = htmlDoc;
      }
    } catch {
      return { elements: null, strokeCount: 0 };
    }

    const svgRoot = doc?.querySelector('svg');
    if (!svgRoot) return { elements: null, strokeCount: 0 };

    let orderCounter = 3;
    const totalDrawableNodes = Math.max(
      1,
      svgRoot.querySelectorAll('path, circle, ellipse, rect, line, polyline, polygon, text').length
    );
    const perStrokeMs = totalDrawableNodes > 18 ? 130 : totalDrawableNodes > 10 ? 175 : 220;

    const convertNode = (node: ChildNode, keyIdx: number): React.ReactNode => {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return null;

      const el = node as Element;
      const tag = el.tagName.toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) return null;

      const props: Record<string, any> = { key: `${tag}-${keyIdx}` };
      for (const attr of Array.from(el.attributes)) {
        const attrName = attr.name.toLowerCase();
        if (attrName.startsWith('on')) continue;
        if (!ALLOWED_ATTRS.has(attrName)) continue;
        if (/javascript:/i.test(attr.value)) continue;
        const reactKey = ATTR_TO_REACT[attrName] || attrName;
        let attrVal = attr.value;
        // Namespace local gradient / clipPath IDs so multiple sketches on canvas never collide
        if (reactKey === 'id') {
          attrVal = `${sketchUid}-${attrVal}`;
        } else if (typeof attrVal === 'string' && attrVal.includes('url(#')) {
          attrVal = attrVal.replace(/url\(#([^)]+)\)/g, `url(#${sketchUid}-$1)`);
        }
        props[reactKey] = attrVal;
      }

      if (GEOMETRY_TAGS.has(tag)) {
        const rawStroke = props.stroke;
        const rawFill = props.fill;

        // Normalize dark or missing strokes so sketches always glow visibly on the dark canvas
        if (isDarkColor(rawStroke) || (!rawStroke && (!rawFill || rawFill === 'none'))) {
          props.stroke = '#78ffe2';
        }
        if (isDarkColor(rawFill)) {
          props.fill = '#78ffe2';
          if (!props.fillOpacity) props.fillOpacity = '0.12';
        }
        if (!props.strokeWidth && props.stroke && props.stroke !== 'none') {
          props.strokeWidth = '1.8';
        }
        if (!props.strokeLinecap) props.strokeLinecap = 'round';
        if (!props.strokeLinejoin) props.strokeLinejoin = 'round';

        props['data-draw-order'] = orderCounter++;
        props['data-draw-ms'] = perStrokeMs;
        if (props.stroke === 'none' || !props.stroke) {
          props['data-draw-fade'] = true;
        }
      } else if (tag === 'text') {
        if (!props.fill || isDarkColor(props.fill)) {
          props.fill = '#9ffbe6';
        }
        props.className = 'font-handwriting';
        props['data-draw-order'] = orderCounter++;
        props['data-draw-ms'] = 170;
        props['data-draw-fade'] = true;
      }

      const children = Array.from(el.childNodes)
        .map((child, idx) => convertNode(child, idx))
        .filter((c) => c !== null && c !== undefined);

      const reactTag = TAG_TO_REACT[tag] || tag;
      return React.createElement(reactTag, props, children.length > 0 ? children : undefined);
    };

    const rendered = Array.from(svgRoot.childNodes)
      .map((child, idx) => convertNode(child, idx))
      .filter((c) => c !== null);

    return { elements: rendered, strokeCount: orderCounter - 3 };
  }, [normalized.svgMarkup, sketchUid]);

  useRealisticDrawChoreography(
    containerRef,
    `${normalized.title}:${normalized.svgMarkup.length}:${replayNonce}`
  );

  return (
    <div ref={containerRef} className="w-full py-1 text-[#eef9fb]">
      {/* Open Unboxed Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1">
        <div className="flex items-baseline gap-2.5 flex-wrap min-w-0">
          <h3
            data-draw-order={1}
            data-draw-ms={200}
            className="font-handwriting text-[22px] leading-none font-semibold text-[#78ffe2]"
          >
            {normalized.title}
          </h3>
          {normalized.description && (
            <span
              data-draw-order={2}
              data-draw-fade
              data-draw-ms={180}
              className="font-handwriting text-[15px] text-[#8ab0c2]"
            >
              — {normalized.description}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 opacity-0 group-hover/card:opacity-100 transition-opacity duration-150">
          {strokeCount > 0 && (
            <button
              type="button"
              onClick={() => setReplayNonce((n) => n + 1)}
              title="Replay drawing animation"
              className="flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] text-[#7ea1ad] hover:text-[#78ffe2] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>replay</span>
            </button>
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

      <DrawnRule order={2} durationMs={220} opacity={0.38} wobble={1.2} />

      {/* Live Choreographed SVG Drawing */}
      <div className="mt-2 w-full">
        {elements ? (
          <svg
            key={replayNonce}
            viewBox={normalized.viewBox}
            className="w-full h-auto max-h-[380px] overflow-visible select-none"
          >
            {elements}
          </svg>
        ) : (
          <div className="py-4 font-handwriting text-[17px] text-[#7ea1ad]">
            Unable to parse vector sketch strokes.
          </div>
        )}
      </div>
    </div>
  );
}
