import { X, Sparkles, Maximize2 } from 'lucide-react';
import type { SmartUIWidget } from '../../types/jarvis';
import { SmartUIRenderer } from './SmartUIRenderer';

export interface SmartUICanvasPanelProps {
  widget: SmartUIWidget;
  onClose: () => void;
  onAction?: (action: string, payload: any) => void;
}

export function SmartUICanvasPanel({
  widget,
  onClose,
  onAction,
}: SmartUICanvasPanelProps) {
  return (
    <div className="relative flex flex-col h-full w-full min-h-0 rounded-2xl border border-[#38d4e0]/20 bg-[#060b15]/95 shadow-[0_16px_48px_rgba(0,0,0,0.8),0_0_32px_rgba(56,212,224,0.06)] backdrop-blur-2xl overflow-hidden animate-in fade-in slide-in-from-right-4 duration-300">
      {/* Top Holographic Projection Ray Lines Emanating Downward From Top-Center */}
      <div className="pointer-events-none absolute -top-1 inset-x-0 z-20 flex justify-center h-6 overflow-visible opacity-75">
        <svg
          viewBox="0 0 480 24"
          className="w-full max-w-[480px] h-6 overflow-visible jarvis-holo-beam"
          fill="none"
        >
          <defs>
            <linearGradient id="canvasRayGradTop" x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="#38d4e0" stopOpacity="0.85" />
              <stop offset="60%" stopColor="#06b6d4" stopOpacity="0.4" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.05" />
            </linearGradient>
            <linearGradient id="canvasBeamCenterGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#eefcff" stopOpacity="0.95" />
              <stop offset="30%" stopColor="#46e8f6" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#38d4e0" stopOpacity="0.5" />
            </linearGradient>
            <filter id="canvasApexGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feDropShadow dx="0" dy="0" stdDeviation="2" floodColor="#46e8f6" floodOpacity="0.8" />
            </filter>
          </defs>
          <line
            x1="240"
            y1="0"
            x2="50"
            y2="24"
            stroke="url(#canvasRayGradTop)"
            strokeWidth="1.2"
            strokeDasharray="4 2"
          />
          <line
            x1="240"
            y1="0"
            x2="240"
            y2="24"
            stroke="url(#canvasBeamCenterGrad)"
            strokeWidth="1.6"
            filter="url(#canvasApexGlow)"
          />
          <line
            x1="240"
            y1="0"
            x2="430"
            y2="24"
            stroke="url(#canvasRayGradTop)"
            strokeWidth="1.2"
            strokeDasharray="4 2"
          />
          <circle cx="240" cy="0" r="2.5" fill="#eefcff" filter="url(#canvasApexGlow)" />
        </svg>
      </div>

      {/* Full-Height Interactive Widget Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 chat-scroll-area">
        <SmartUIRenderer widget={widget} onAction={onAction} onClose={onClose} />
      </div>
    </div>
  );
}
