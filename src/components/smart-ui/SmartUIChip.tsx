import {
  Scale,
  Table,
  Calculator,
  BarChart3,
  Sliders,
  Compass,
  FileSpreadsheet,
  Layers,
  ArrowUpRight,
} from 'lucide-react';
import type { SmartUIWidget } from '../../types/jarvis';

export interface SmartUIChipProps {
  widget: SmartUIWidget;
  isActive?: boolean;
  onClick: () => void;
}

function getWidgetIcon(type: string) {
  switch (type) {
    case 'comparison':
      return <Scale className="h-4 w-4" />;
    case 'datatable':
      return <Table className="h-4 w-4" />;
    case 'calculator':
      return <Calculator className="h-4 w-4" />;
    case 'chart':
      return <BarChart3 className="h-4 w-4" />;
    case 'kpi':
    case 'metrics':
      return <Sliders className="h-4 w-4" />;
    case 'simulation':
    case 'canvas':
      return <Compass className="h-4 w-4" />;
    default:
      return <FileSpreadsheet className="h-4 w-4" />;
  }
}

export function SmartUIChip({ widget, isActive = false, onClick }: SmartUIChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group my-2 flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2 text-left transition-all cursor-pointer w-full max-w-sm ${
        isActive
          ? 'border-[#46e8f6]/60 bg-[#081a2b]/90 shadow-[0_0_18px_rgba(56,212,224,0.22)]'
          : 'border-[#38d4e0]/25 bg-[#071320]/75 hover:border-[#46e8f6]/50 hover:bg-[#0a1c2e]/90 shadow-sm'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${
            isActive
              ? 'border-[#46e8f6]/50 bg-[#46e8f6]/20 text-[#46e8f6]'
              : 'border-[#38d4e0]/30 bg-[#38d4e0]/10 text-[#38d4e0] group-hover:text-[#46e8f6]'
          }`}
        >
          {getWidgetIcon(widget.type)}
        </div>
        <div className="min-w-0">
          <div className="truncate text-xs font-medium text-[#eef9fb]">
            {widget.title}
          </div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#46e8f6]">
              {widget.type}
            </span>
            {isActive && (
              <span className="rounded bg-[#46e8f6]/15 px-1 py-0.2 font-mono text-[8px] font-medium text-[#46e8f6]">
                ACTIVE IN CANVAS
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0 text-[#6f8da3] group-hover:text-[#46e8f6] font-mono text-[11px] transition-colors">
        <span>{isActive ? 'Viewing' : 'Open'}</span>
        <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </div>
    </button>
  );
}
