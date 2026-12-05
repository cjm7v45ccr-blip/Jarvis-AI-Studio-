import React, { useRef, useState } from 'react';
import { Maximize2, Minimize2, Move, RotateCcw, X } from 'lucide-react';
import type { SmartUIWidget } from '../../types/jarvis';
import { SmartUIRenderer } from './SmartUIRenderer';
import { extractSvgSketchViewBox } from './SvgSketchWidget';

export interface AdaptiveDrawingCanvasProps {
  widgets: SmartUIWidget[];
  onAction?: (action: string, payload: any) => void;
  onDismissWidget: (id: string) => void;
  onClearAll: () => void;
}

type CardSizeMode = 'compact' | 'fit' | 'wide';

function getNaturalWidthStyle(widget: SmartUIWidget, mode: CardSizeMode): React.CSSProperties {
  if (mode === 'wide') {
    return { width: 'min(100%, 720px)', flex: '1 1 560px' };
  }
  if (mode === 'compact') {
    return { width: 'min(100%, 310px)', flex: '0 1 310px' };
  }

  const d = (widget.data && typeof widget.data === 'object' ? widget.data : {}) as Record<string, any>;
  const type = String(widget.type);

  if (type === 'metrics' || type === 'card') {
    const rawList = Array.isArray(d.metrics)
      ? d.metrics
      : Array.isArray(d.items)
        ? d.items
        : Array.isArray(d.cards)
          ? d.cards
          : Array.isArray(d.values)
            ? d.values
            : null;
    const dictCount = Object.keys(d).filter(
      (k) => !['title', 'description', 'name', 'summary', 'widgettitle', 'type', 'widgettype', 'id'].includes(k.toLowerCase())
    ).length;
    const count = rawList ? rawList.length : dictCount || 2;
    const targetW = count <= 1 ? 240 : count <= 2 ? 320 : count <= 4 ? 420 : 540;
    return { width: `min(100%, ${targetW}px)`, flex: `0 1 ${targetW}px` };
  }

  if (type === 'table') {
    const colCount = Array.isArray(d.columns)
      ? d.columns.length
      : Array.isArray(d.headers)
        ? d.headers.length
        : Array.isArray(d.options)
          ? d.options.length + 1
          : 3;
    const targetW = colCount <= 2 ? 320 : colCount === 3 ? 440 : Math.min(640, 200 + colCount * 110);
    return { width: `min(100%, ${targetW}px)`, flex: `0 1 ${targetW}px` };
  }

  if (type === 'comparison') {
    const optCount = Array.isArray(d.options)
      ? d.options.length
      : Array.isArray(d.columns)
        ? d.columns.length - 1
        : 2;
    const targetW = optCount <= 2 ? 420 : Math.min(660, 180 + optCount * 150);
    return { width: `min(100%, ${targetW}px)`, flex: `0 1 ${targetW}px` };
  }

  if (type === 'chart') {
    const labelsArr = Array.isArray(d.labels) ? d.labels : [];
    const seriesCount = Array.isArray(d.series) ? d.series.length : 1;
    const labelCount = labelsArr.length
      ? labelsArr.length
      : Array.isArray(d.series?.[0]?.data)
        ? d.series[0].data.length
        : 6;
    const maxLabelLen = labelsArr.reduce((m: number, l: any) => Math.max(m, String(l || '').length), 0);
    const targetW =
      seriesCount > 1 || maxLabelLen > 10
        ? Math.min(680, Math.max(420, labelCount * 108))
        : labelCount <= 4
          ? 360
          : labelCount <= 7
            ? 440
            : 540;
    return { width: `min(100%, ${targetW}px)`, flex: `0 1 ${targetW}px` };
  }

  if (type === 'notes' || type === 'tasks' || type === 'calculator' || type === 'code' || type === 'form') {
    return { width: 'min(100%, 350px)', flex: '0 1 350px' };
  }

  if (type === 'math') {
    return { width: 'min(100%, 440px)', flex: '0 1 440px' };
  }

  if (type === 'sandbox' || type === 'gallery') {
    return { width: 'min(100%, 540px)', flex: '0 1 540px' };
  }

  if (type === 'sketch') {
    const vb = extractSvgSketchViewBox(d);
    const ratio = vb.w / Math.max(1, vb.h);
    const targetW = ratio >= 1.45 ? 460 : ratio <= 0.85 ? 300 : 380;
    return { width: `min(100%, ${targetW}px)`, flex: `0 1 ${targetW}px` };
  }

  return { width: 'min(100%, 390px)', flex: '0 1 390px' };
}

export function AdaptiveDrawingCanvas({
  widgets,
  onAction,
  onDismissWidget,
  onClearAll,
}: AdaptiveDrawingCanvasProps) {
  const [sizeModes, setSizeModes] = useState<Record<string, CardSizeMode>>({});
  const [offsets, setOffsets] = useState<Record<string, { dx: number; dy: number }>>({});
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    originDx: number;
    originDy: number;
  } | null>(null);

  if (widgets.length === 0) return null;

  const cycleSizeMode = (id: string) => {
    setSizeModes((prev) => {
      const cur = prev[id] || 'fit';
      const next: CardSizeMode = cur === 'fit' ? 'wide' : cur === 'wide' ? 'compact' : 'fit';
      return { ...prev, [id]: next };
    });
  };

  return (
    <div
      data-jarvis-target="drawing-canvas"
      className="relative flex flex-col min-h-0 h-full w-full overflow-hidden"
    >
      {/* Whisper-quiet floating clear trigger in top-right (zero bar, zero boxes) */}
      {widgets.length > 0 && (
        <button
          type="button"
          onClick={onClearAll}
          title="Clear all canvas drawings"
          className="absolute top-2 right-5 z-20 flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[10px] text-[#5e7a8a] hover:bg-white/[0.04] hover:text-rose-300 transition-colors cursor-pointer"
        >
          <X className="h-3 w-3" />
          <span>clear {widgets.length > 1 ? `(${widgets.length})` : ''}</span>
        </button>
      )}

      {/* Unboxed free-flowing canvas drawings — zero card borders, only needed space */}
      <div className="flex-1 min-h-0 overflow-y-auto chat-scroll-area px-4 sm:px-6 pt-4 pb-8">
        <div className="flex flex-wrap items-start content-start gap-x-9 gap-y-8">
          {widgets.map((widget) => {
            const mode = sizeModes[widget.id] || 'fit';
            const offset = offsets[widget.id] || { dx: 0, dy: 0 };
            const hasOffset = offset.dx !== 0 || offset.dy !== 0;

            return (
              <div
                key={widget.id}
                style={{
                  ...getNaturalWidthStyle(widget, mode),
                  transform: `translate3d(${offset.dx}px, ${offset.dy}px, 0)`,
                }}
                className="group/card relative pt-3 animate-in fade-in duration-200"
              >
                {/* Invisible until hovered: drag, resize & dismiss controls */}
                <div className="absolute -top-1 right-0 z-20 flex items-center gap-1 opacity-0 group-hover/card:opacity-100 transition-opacity duration-150">
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      dragRef.current = {
                        id: widget.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        originDx: offset.dx,
                        originDy: offset.dy,
                      };
                    }}
                    onPointerMove={(e) => {
                      if (!dragRef.current || dragRef.current.id !== widget.id) return;
                      const dx = dragRef.current.originDx + (e.clientX - dragRef.current.startX);
                      const dy = dragRef.current.originDy + (e.clientY - dragRef.current.startY);
                      setOffsets((prev) => ({ ...prev, [widget.id]: { dx, dy } }));
                    }}
                    onPointerUp={(e) => {
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                      dragRef.current = null;
                    }}
                    onDoubleClick={() => {
                      setOffsets((prev) => ({ ...prev, [widget.id]: { dx: 0, dy: 0 } }));
                    }}
                    title="Drag anywhere · Double-click to reset"
                    className="flex h-5 w-5 items-center justify-center rounded-full text-[#7ea1ad] hover:bg-white/[0.06] hover:text-[#78ffe2] cursor-grab active:cursor-grabbing touch-none"
                  >
                    <Move className="h-3 w-3" />
                  </button>

                  {hasOffset && (
                    <button
                      type="button"
                      onClick={() => setOffsets((prev) => ({ ...prev, [widget.id]: { dx: 0, dy: 0 } }))}
                      title="Snap back"
                      className="flex h-5 w-5 items-center justify-center rounded-full text-[#7ea1ad] hover:bg-white/[0.06] hover:text-[#78ffe2] cursor-pointer"
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => cycleSizeMode(widget.id)}
                    title={`Size: ${mode}`}
                    className="flex h-5 items-center gap-0.5 rounded-full px-1.5 font-mono text-[9px] text-[#7ea1ad] hover:bg-white/[0.06] hover:text-[#78ffe2] cursor-pointer"
                  >
                    {mode === 'wide' ? (
                      <Minimize2 className="h-2.5 w-2.5" />
                    ) : (
                      <Maximize2 className="h-2.5 w-2.5" />
                    )}
                    <span>{mode}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDismissWidget(widget.id)}
                    title="Remove drawing"
                    className="flex h-5 w-5 items-center justify-center rounded-full text-[#7ea1ad] hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>

                {/* Open unboxed drawing directly on canvas */}
                <div className="w-full overflow-x-auto chat-scroll-area">
                  <SmartUIRenderer widget={widget} onAction={onAction} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
