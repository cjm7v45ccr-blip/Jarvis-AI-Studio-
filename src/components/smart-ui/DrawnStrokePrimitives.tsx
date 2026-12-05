import React, { useEffect, useRef } from 'react';
import { reportInlinePenPosition } from '../../engine/uiDrawBus';

export interface DrawnRuleProps {
  order?: number;
  durationMs?: number;
  color?: string;
  opacity?: number;
  className?: string;
  wobble?: number;
}

/**
 * Minimal organic hand-drawn SVG hairline divider driven by the realistic draw choreographer.
 */
export function DrawnRule({
  order = 1,
  durationMs = 300,
  color = '#78ffe2',
  opacity = 0.28,
  className = '',
  wobble = 1.4,
}: DrawnRuleProps) {
  const d = `M 0 4 Q 250 ${4 - wobble} 500 4 T 1000 4`;
  return (
    <svg
      viewBox="0 0 1000 8"
      preserveAspectRatio="none"
      className={`w-full h-[6px] overflow-visible pointer-events-none block ${className}`}
    >
      <path
        data-draw-order={order}
        data-draw-ms={durationMs}
        d={d}
        fill="none"
        stroke={color}
        strokeOpacity={opacity}
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Minimal organic freehand loop badge around recommended options or highlighted stats.
 */
export function DrawnHighlightLoop({
  order = 2,
  durationMs = 360,
  color = '#78ffe2',
}: {
  order?: number;
  durationMs?: number;
  color?: string;
}) {
  return (
    <svg
      viewBox="0 0 120 40"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
    >
      <path
        data-draw-order={order}
        data-draw-ms={durationMs}
        d="M 60 3 C 96 2, 117 9, 117 20 C 117 31, 93 38, 59 38 C 23 38, 3 31, 4 20 C 5 8, 30 3, 72 4"
        fill="none"
        stroke={color}
        strokeOpacity="0.65"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Realistic frame-accurate pen choreography for tables, comparisons, charts, and metrics.
 * Drives SVG `strokeDashoffset` paths via `getPointAtLength()` + `getScreenCTM()` and text clip sweeps
 * in sync with the unified detached Jarvis Geodesic Orb.
 */
export function useRealisticDrawChoreography(
  containerRef: React.RefObject<HTMLElement | null>,
  keyDep: string
) {
  const ranKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (ranKeyRef.current === keyDep) return;
    ranKeyRef.current = keyDep;

    const nodes = Array.from(container.querySelectorAll<HTMLElement | SVGElement>('[data-draw-order]'))
      .map((el) => {
        const isGeom = el instanceof SVGGeometryElement;
        const strokeAttr = isGeom ? (el.getAttribute('stroke') || '').trim().toLowerCase() : '';
        const hasFadeAttr = el.hasAttribute('data-draw-fade');
        const usePathStroke = isGeom && !hasFadeAttr && strokeAttr !== 'none';
        let totalLen = 0;
        if (usePathStroke) {
          try {
            totalLen = (el as SVGGeometryElement).getTotalLength();
          } catch {
            totalLen = 0;
          }
        }
        return {
          el,
          order: Number(el.getAttribute('data-draw-order') || '0'),
          durationMs: Math.max(80, Number(el.getAttribute('data-draw-ms') || '260')),
          kind: usePathStroke
            ? ('path' as const)
            : hasFadeAttr || isGeom
              ? ('fade' as const)
              : ('text' as const),
          totalLen,
        };
      })
      .sort((a, b) => a.order - b.order);

    if (nodes.length === 0) return;

    // Initialize all elements to un-drawn state
    for (const item of nodes) {
      if (item.kind === 'path') {
        const svgEl = item.el as SVGGeometryElement;
        const len = Math.max(1, item.totalLen);
        svgEl.style.strokeDasharray = `${len}`;
        svgEl.style.strokeDashoffset = `${len}`;
      } else if (item.kind === 'fade') {
        item.el.style.opacity = '0';
      } else {
        item.el.style.clipPath = 'inset(0 100% 0 0)';
      }
    }

    let stepIdx = 0;
    let stepStart = performance.now();
    let rafId = 0;

    const getElementPenCoords = (item: (typeof nodes)[number], t: number) => {
      if (item.kind === 'path') {
        const svgEl = item.el as SVGGeometryElement;
        const dist = item.totalLen * t;
        try {
          const pt = svgEl.getPointAtLength(dist);
          const ctm = svgEl.getScreenCTM();
          if (ctm) {
            const screenPt = new DOMPoint(pt.x, pt.y).matrixTransform(ctm);
            return { x: screenPt.x, y: screenPt.y };
          }
        } catch {
          // fallback below
        }
      }
      const rect = item.el.getBoundingClientRect();
      return {
        x: rect.left + rect.width * t,
        y: rect.top + Math.min(rect.height * 0.5, 16),
      };
    };

    const tick = (now: number) => {
      if (stepIdx >= nodes.length) {
        reportInlinePenPosition(null);
        return;
      }

      // Group elements sharing the exact same integer order so parallel items (like cells or sparklines) can draw smoothly
      const current = nodes[stepIdx];
      const elapsed = now - stepStart;
      const rawT = Math.min(1, elapsed / current.durationMs);
      // Slight ease-out cadence like natural pen sweep
      const t = 1 - Math.pow(1 - rawT, 1.8);

      if (current.kind === 'path') {
        const svgEl = current.el as SVGGeometryElement;
        svgEl.style.strokeDashoffset = `${Math.max(0, current.totalLen * (1 - t))}`;
      } else if (current.kind === 'fade') {
        current.el.style.opacity = `${t}`;
      } else {
        current.el.style.clipPath = rawT >= 1 ? 'none' : `inset(0 ${((1 - t) * 100).toFixed(1)}% 0 0)`;
      }

      if (current.kind !== 'fade') {
        const pen = getElementPenCoords(current, t);
        if (pen.x > 0 && pen.y > 0) {
          reportInlinePenPosition({ x: pen.x, y: pen.y, writing: true });
        }
      }

      if (rawT >= 1) {
        if (current.kind === 'path') {
          (current.el as SVGGeometryElement).style.strokeDashoffset = '0';
        } else if (current.kind === 'fade') {
          current.el.style.opacity = '1';
        } else {
          current.el.style.clipPath = 'none';
        }
        stepIdx += 1;
        stepStart = now;
      }

      if (stepIdx < nodes.length) {
        rafId = requestAnimationFrame(tick);
      } else {
        reportInlinePenPosition(null);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      // Ensure clean visible state if interrupted/unmounted
      for (const item of nodes) {
        if (item.kind === 'path') {
          (item.el as SVGGeometryElement).style.strokeDashoffset = '0';
        } else if (item.kind === 'fade') {
          item.el.style.opacity = '1';
        } else {
          item.el.style.clipPath = 'none';
        }
      }
      reportInlinePenPosition(null);
    };
  }, [containerRef, keyDep]);
}
