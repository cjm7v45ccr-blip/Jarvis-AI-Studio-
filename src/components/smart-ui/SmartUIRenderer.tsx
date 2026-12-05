import React, { useState, useMemo, useRef } from 'react';
import {
  Table,
  BarChart3,
  Calculator,
  Activity,
  Scale,
  FormInput,
  Terminal,
  ArrowUpRight,
  Code2,
  FileText,
  CheckSquare,
  Copy,
  Check,
  X,
} from 'lucide-react';
import type { SmartUIWidget } from '../../types/jarvis';
import { CalculatorWidget } from './CalculatorWidget';
import { MathEquationWidget } from './MathEquationWidget';
import { DataTableWidget } from './DataTableWidget';
import { ChartWidget } from './ChartWidget';
import { MetricCardsWidget } from './MetricCardsWidget';
import { ComparisonMatrixWidget } from './ComparisonMatrixWidget';
import { InteractiveFormWidget } from './InteractiveFormWidget';
import { SandboxCanvasWidget } from './SandboxCanvasWidget';
import { SvgSketchWidget } from './SvgSketchWidget';
import { ImageGalleryWidget } from './ImageGalleryWidget';
import { DrawnRule, useRealisticDrawChoreography } from './DrawnStrokePrimitives';
import { renderTimestampTokens } from './MarkdownMessage';

export interface SmartUIRendererProps {
  widget?: SmartUIWidget;
  onAction?: (action: string, payload: any) => void;
  onClose?: () => void;
}

export function extractSmartUIWidgets(text: string): {
  cleanText: string;
  extractedWidgets: SmartUIWidget[];
} {
  const extractedWidgets: SmartUIWidget[] = [];
  const regex = /```(?:smart-ui|json:smart-ui)\s*([\s\S]*?)```/g;

  let cleanText = text.replace(regex, (_match, jsonContent) => {
    try {
      const parsed = JSON.parse(jsonContent.trim());
      if (parsed && (parsed.type || parsed.widgetType)) {
        extractedWidgets.push({
          id: parsed.id || `widget-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: parsed.type || parsed.widgetType,
          title: parsed.title || 'Interactive Widget',
          description: parsed.description,
          data: parsed.data || parsed,
        });
        return '';
      }
    } catch (err) {
      console.warn('Failed to parse smart-ui block:', err);
    }
    return _match;
  });

  // Also capture fenced ```svg blocks directly onto the drawing canvas so any vector artwork renders live
  cleanText = cleanText.replace(/```svg\s*([\s\S]*?)```/gi, (_match, svgMarkup) => {
    const trimmed = String(svgMarkup || '').trim();
    if (trimmed) {
      extractedWidgets.push({
        id: `sketch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'sketch',
        title: 'Vector Sketch',
        data: { svg: trimmed },
      });
      return '';
    }
    return _match;
  }).trim();

  return { cleanText, extractedWidgets };
}

export function FormattedMessageText({ text }: { text: string }) {
  const content = useMemo(() => {
    if (!text) return null;

    const parts = text.split(/(\$\$[\s\S]*?\$\$|\$(?!\s)[^\$\n]+?(?<!\s)\$(?!\d))/g);
    return parts.map((part, idx) => {
      if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
        const tex = part.slice(2, -2).trim();
        let renderedHtml = null;
        if (typeof window !== 'undefined' && (window as any).katex) {
          try {
            renderedHtml = (window as any).katex.renderToString(tex, { displayMode: true, throwOnError: false });
          } catch {}
        }
        if (renderedHtml) {
          return (
            <div
              key={idx}
              className="my-2 overflow-x-auto rounded-lg border border-[#38d4e0]/20 bg-[#040814] p-3 text-center text-[#dffaff]"
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
          );
        }
        return (
          <div
            key={idx}
            className="my-2 overflow-x-auto rounded-lg border border-[#38d4e0]/20 bg-[#040814] p-3 text-center font-mono text-sm text-[#46e8f6]"
          >
            {tex}
          </div>
        );
      }

      if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
        const tex = part.slice(1, -1).trim();
        let renderedHtml = null;
        if (typeof window !== 'undefined' && (window as any).katex) {
          try {
            renderedHtml = (window as any).katex.renderToString(tex, { displayMode: false, throwOnError: false });
          } catch {}
        }
        if (renderedHtml) {
          return (
            <span
              key={idx}
              className="inline-block px-1 text-[#dffaff] font-serif"
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
          );
        }
        return (
          <code key={idx} className="rounded bg-[#38d4e0]/10 px-1 py-0.5 font-mono text-[#46e8f6]">
            {tex}
          </code>
        );
      }

      return <span key={idx}>{renderTimestampTokens(part, `fmt-${idx}`)}</span>;
    });
  }, [text]);

  return <>{content}</>;
}

function CodeSnippetWidget({ title, data, onClose }: { title?: string; data: any; onClose?: () => void }) {
  const code = data.code || data.content || (typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  const language = data.language || data.lang || 'typescript';
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const containerRef = useRef<HTMLDivElement | null>(null);
  useRealisticDrawChoreography(containerRef, `${title || 'Snippet'}:${code.length}`);

  return (
    <div ref={containerRef} className="w-full py-1 text-[#eef9fb]">
      <div className="flex items-baseline justify-between pb-1">
        <div className="flex items-baseline gap-2.5">
          <h4 data-draw-order={1} data-draw-ms={200} className="font-handwriting text-[21px] font-semibold text-[#78ffe2]">{title || 'Snippet'}</h4>
          <span className="font-handwriting text-[15px] text-[#7ea1ad]">{language}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 text-[11px] font-mono text-[#7ea1ad] hover:text-[#78ffe2] transition-colors cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'copied' : 'copy'}</span>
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
      <DrawnRule order={2} durationMs={260} opacity={0.35} wobble={1.1} />
      <pre data-draw-order={3} data-draw-fade data-draw-ms={220} className="mt-2 overflow-x-auto border-l-2 border-[#78ffe2]/35 pl-3.5 py-1 font-mono text-xs text-[#cde6ec] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function QuickNotesWidget({ title, data, onAction, onClose }: { title?: string; data: any; onAction?: (action: string, payload: any) => void; onClose?: () => void }) {
  const [note, setNote] = useState(data.note || data.text || data.content || '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  useRealisticDrawChoreography(containerRef, `${title || 'Notes'}:${String(data.note || data.text || '').length}`);

  return (
    <div ref={containerRef} className="w-full py-1 text-[#eef9fb]">
      <div className="flex items-baseline justify-between pb-1">
        <h4 data-draw-order={1} data-draw-ms={200} className="font-handwriting text-[21px] font-semibold text-[#78ffe2]">{title || 'Notes'}</h4>
        <div className="flex items-center gap-2">
          <span className="font-handwriting text-[14px] text-[#7ea1ad]">{note.length} chars</span>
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
      <DrawnRule order={2} durationMs={260} opacity={0.35} wobble={1.1} />
      <textarea
        data-draw-order={3}
        data-draw-fade
        data-draw-ms={220}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
          if (onAction) onAction('update_note', { text: e.target.value });
        }}
        rows={5}
        placeholder="Write notes..."
        className="mt-2 w-full border-l-2 border-[#78ffe2]/30 bg-transparent pl-3.5 py-1 font-handwriting text-[19px] text-[#eef9fb] placeholder-[#5f8691] outline-none focus:border-[#78ffe2]/70 transition-colors resize-y leading-relaxed"
      />
    </div>
  );
}

function TasksListWidget({ title, data, onAction, onClose }: { title?: string; data: any; onAction?: (action: string, payload: any) => void; onClose?: () => void }) {
  const rawTasks = Array.isArray(data.tasks) ? data.tasks : Array.isArray(data.items) ? data.items : [];
  const [tasks, setTasks] = useState<Array<{ id: string; text: string; completed: boolean }>>(() => {
    if (rawTasks.length > 0) {
      return rawTasks.map((t: any, idx: number) => ({
        id: t.id || `t_${idx}`,
        text: typeof t === 'string' ? t : t.text || t.title || `Task ${idx + 1}`,
        completed: Boolean(t.completed || t.done),
      }));
    }
    return [
      { id: '1', text: 'Initialize quantum neural emitter', completed: true },
      { id: '2', text: 'Calibrate holographic scan beam optics', completed: true },
      { id: '3', text: 'Synchronize IndexedDB Knowledge Galaxy', completed: false },
      { id: '4', text: 'Execute multimodal vision diagnostics', completed: false },
    ];
  });

  const containerRef = useRef<HTMLDivElement | null>(null);
  useRealisticDrawChoreography(containerRef, `${title || 'Tasks'}:${tasks.length}`);

  const toggleTask = (id: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
    );
    if (onAction) onAction('toggle_task', { id });
  };

  const completedCount = tasks.filter((t) => t.completed).length;

  return (
    <div ref={containerRef} className="w-full py-1 text-[#eef9fb]">
      <div className="flex items-baseline justify-between pb-1">
        <h4 data-draw-order={1} data-draw-ms={200} className="font-handwriting text-[22px] font-semibold text-[#78ffe2]">{title || 'Tasks'}</h4>
        <div className="flex items-center gap-2">
          <span className="font-handwriting text-[16px] text-[#7ea1ad]">
            {completedCount}/{tasks.length} done
          </span>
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
      <DrawnRule order={2} durationMs={260} opacity={0.4} wobble={1.2} />
      <div className="mt-2 space-y-2">
        {tasks.map((task, idx) => (
          <div
            key={task.id}
            onClick={() => toggleTask(task.id)}
            className="flex items-center gap-3 py-1 cursor-pointer group"
          >
            {/* Hand-drawn check circle/box */}
            <svg viewBox="0 0 22 22" className="h-5 w-5 shrink-0 overflow-visible">
              <path
                data-draw-order={3 + idx * 2}
                data-draw-ms={140}
                d="M 4 4 C 10 3, 18 4, 18 5 C 19 11, 18 18, 17 18 C 11 19, 4 18, 4 17 C 3 11, 4 5, 5 4"
                fill="none"
                stroke={task.completed ? '#34d399' : '#78ffe2'}
                strokeOpacity={task.completed ? '0.85' : '0.45'}
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              {task.completed && (
                <path
                  d="M 6 11 L 10 15 L 17 6"
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="jarvis-draw-path"
                  style={{ '--draw-len': '30', '--draw-dur': '260ms' } as React.CSSProperties}
                />
              )}
            </svg>
            <span
              data-draw-order={4 + idx * 2}
              data-draw-ms={180}
              className={`font-handwriting text-[20px] transition-colors ${
                task.completed ? 'line-through text-[#6f8e9b]' : 'text-[#eef9fb] group-hover:text-[#78ffe2]'
              }`}
            >
              {task.text}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function getWidgetIcon(type: string) {
  switch (type) {
    case 'table':
      return Table;
    case 'chart':
      return BarChart3;
    case 'math':
    case 'calculator':
      return Calculator;
    case 'metrics':
      return Activity;
    case 'comparison':
      return Scale;
    case 'form':
      return FormInput;
    case 'sandbox':
      return Terminal;
    case 'code':
      return Code2;
    case 'note':
    case 'notes':
      return FileText;
    case 'task':
    case 'tasks':
      return CheckSquare;
    default:
      return Terminal;
  }
}

export function HolographicLauncherCard({
  widget,
  onOpen,
}: {
  widget: SmartUIWidget;
  onOpen: () => void;
}) {
  const Icon = getWidgetIcon(widget.type);

  return (
    <div
      onClick={onOpen}
      className="group my-2.5 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#38d4e0]/30 bg-gradient-to-r from-[#051020]/95 via-[#07172E]/95 to-[#040C1A]/95 p-3.5 shadow-[0_4px_24px_rgba(56,212,224,0.14)] ring-1 ring-[#38d4e0]/20 backdrop-blur-md transition-all duration-200 hover:border-[#46e8f6]/80 hover:shadow-[0_4px_32px_rgba(56,212,224,0.32)] hover:scale-[1.01]"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#38d4e0]/40 bg-[#38d4e0]/15 text-[#46e8f6] shadow-[0_0_14px_rgba(56,212,224,0.35)] transition-transform duration-200 group-hover:scale-105">
          <Icon className="h-4.5 w-4.5" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[9px] font-bold tracking-[0.2em] text-[#46e8f6] uppercase">
              // HOLOGRAM PROJECTION
            </span>
            <span className="rounded border border-[#38d4e0]/30 bg-[#38d4e0]/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider text-[#dffaff] uppercase">
              {widget.type}
            </span>
          </div>
          <h4 className="mt-0.5 truncate font-display text-xs font-semibold text-slate-100 group-hover:text-[#46e8f6]">
            {widget.title}
          </h4>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0 rounded-lg border border-[#38d4e0]/30 bg-[#38d4e0]/10 px-3 py-1.5 text-xs font-medium text-[#46e8f6] shadow-sm transition-colors group-hover:border-[#46e8f6] group-hover:bg-[#38d4e0]/25 group-hover:text-white">
        <span className="hidden sm:inline">Project Hologram</span>
        <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </div>
    </div>
  );
}

export function SmartUIRenderer({ widget, onAction, onClose }: SmartUIRendererProps) {
  if (!widget) return null;

  const resolvedData = useMemo(() => {
    let d = widget.data;
    if (typeof d === 'string') {
      try {
        d = JSON.parse(d);
      } catch {
        d = { raw: d };
      }
    }
    return d || {};
  }, [widget.data]);

  switch (widget.type) {
    case 'math':
      return <MathEquationWidget title={widget.title} data={resolvedData as any} onAction={onAction} onClose={onClose} />;

    case 'table':
      return <DataTableWidget title={widget.title} data={resolvedData as any} onAction={onAction} onClose={onClose} />;

    case 'chart':
      return <ChartWidget title={widget.title} data={resolvedData as any} onAction={onAction} onClose={onClose} />;

    case 'calculator':
      return <CalculatorWidget title={widget.title} data={resolvedData as any} onAction={onAction} onClose={onClose} />;

    case 'metrics':
      return <MetricCardsWidget title={widget.title} data={resolvedData as any} onAction={onAction} onClose={onClose} />;

    case 'comparison':
      return <ComparisonMatrixWidget title={widget.title} data={resolvedData as any} onAction={onAction} onClose={onClose} />;

    case 'form':
      return <InteractiveFormWidget title={widget.title} data={resolvedData as any} onAction={onAction} onClose={onClose} />;

    case 'sandbox':
      return <SandboxCanvasWidget title={widget.title} data={resolvedData as any} onAction={onAction} onClose={onClose} />;

    case 'sketch':
      return <SvgSketchWidget title={widget.title} data={resolvedData as any} onAction={onAction} onClose={onClose} />;

    case 'code':
      return <CodeSnippetWidget title={widget.title} data={resolvedData} onClose={onClose} />;

    case 'note':
    case 'notes':
      return <QuickNotesWidget title={widget.title} data={resolvedData} onAction={onAction} onClose={onClose} />;

    case 'task':
    case 'tasks':
      return <TasksListWidget title={widget.title} data={resolvedData} onAction={onAction} onClose={onClose} />;

    case 'gallery':
      return <ImageGalleryWidget title={widget.title} data={resolvedData as any} onAction={onAction} onClose={onClose} />;

    default:
      return null;
  }
}
