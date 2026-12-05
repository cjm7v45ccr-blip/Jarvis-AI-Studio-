import { useState, useEffect, useRef } from 'react';
import { Terminal, Play, Pause, Code, Maximize2, Minimize2, RotateCcw, Check, X } from 'lucide-react';

export interface SandboxCanvasData {
  title?: string;
  description?: string;
  initialCode?: string;
  frequency?: number;
  amplitude?: number;
  [key: string]: any;
}

export interface SandboxCanvasWidgetProps {
  title?: string;
  data: SandboxCanvasData;
  onAction?: (action: string, payload: any) => void;
  onClose?: () => void;
}

export function SandboxCanvasWidget({
  title = 'Sandbox Canvas Simulation',
  data,
  onAction,
  onClose,
}: SandboxCanvasWidgetProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [frequency, setFrequency] = useState(Number(data.frequency || 2.4));
  const [amplitude, setAmplitude] = useState(Number(data.amplitude || 40));
  const [showCode, setShowCode] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [codeSnippet, setCodeSnippet] = useState(
    data.initialCode ||
      `// Harmonic Wave Simulation Engine\nfunction renderFrame(ctx, width, height, t, freq, amp) {\n  ctx.clearRect(0, 0, width, height);\n  ctx.beginPath();\n  for (let x = 0; x < width; x++) {\n    const y = height / 2 + Math.sin(x * 0.02 * freq + t) * amp;\n    if (x === 0) ctx.moveTo(x, y);\n    else ctx.lineTo(x, y);\n  }\n  ctx.strokeStyle = '#38d4e0';\n  ctx.lineWidth = 2.5;\n  ctx.stroke();\n}`
  );
  const [appliedNotification, setAppliedNotification] = useState(false);

  // Canvas animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId: number;
    let t = 0;

    const render = () => {
      const width = canvas.width;
      const height = canvas.height;

      ctx.fillStyle = '#030810';
      ctx.fillRect(0, 0, width, height);

      // Draw subtle gridlines
      ctx.strokeStyle = 'rgba(56, 212, 224, 0.08)';
      ctx.lineWidth = 1;
      for (let x = 0; x < width; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let y = 0; y < height; y += 30) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Center harmonic wave
      ctx.beginPath();
      for (let x = 0; x < width; x++) {
        const y =
          height / 2 +
          Math.sin(x * 0.015 * frequency + t) * amplitude * Math.cos(x * 0.005 + t * 0.5);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#38d4e0';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = '#46e8f6';
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Secondary harmonic ripple
      ctx.beginPath();
      for (let x = 0; x < width; x += 3) {
        const y =
          height / 2 +
          Math.sin(x * 0.03 * frequency - t * 1.5) * (amplitude * 0.45);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(120, 244, 255, 0.4)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      if (isPlaying) {
        t += 0.04;
      }
      animId = requestAnimationFrame(render);
    };

    render();

    return () => cancelAnimationFrame(animId);
  }, [isPlaying, frequency, amplitude]);

  const handleApplyCode = () => {
    setAppliedNotification(true);
    setTimeout(() => setAppliedNotification(false), 2000);
    if (onAction) onAction('apply_sandbox_code', { code: codeSnippet });
  };

  return (
    <div className={`w-full text-[#eef9fb] transition-all duration-300 ${isExpanded ? 'max-w-4xl' : ''}`}>
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[#38d4e0]/15">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#38d4e0]/30 bg-[#38d4e0]/10 text-[#46e8f6] shadow-[0_0_12px_rgba(56,212,224,0.25)]">
            <Terminal className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-semibold text-sm tracking-tight text-[#eef9fb]">
              {data.title || title}
            </h3>
            <p className="text-[11px] text-[#a8c7d0]">
              {data.description || 'Interactive HTML5 harmonic wave oscilloscope & dynamic canvas sandbox'}
            </p>
          </div>
        </div>

        {/* View Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowCode(!showCode)}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
              showCode
                ? 'border-[#46e8f6] bg-[#38d4e0]/20 text-[#46e8f6]'
                : 'border-[#38d4e0]/20 bg-[#08131e]/70 text-[#a8c7d0] hover:text-white'
            }`}
          >
            <Code className="h-3 w-3" />
            <span>Code</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="flex items-center gap-1.5 rounded-lg border border-[#38d4e0]/20 bg-[#08131e]/70 px-2.5 py-1 text-xs text-[#a8c7d0] hover:text-white transition-colors cursor-pointer"
          >
            {isExpanded ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close panel"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700/60 bg-slate-900/60 text-slate-400 hover:border-rose-400/80 hover:bg-rose-500/20 hover:text-rose-200 transition-colors cursor-pointer ml-1"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Canvas Viewport */}
      <div className="relative mt-3.5 rounded-xl border border-[#38d4e0]/20 bg-[#030810] overflow-hidden">
        <canvas
          ref={canvasRef}
          width={640}
          height={240}
          className="w-full h-[220px] sm:h-[250px] block"
        />

        {/* Canvas HUD Controls Overlay */}
        <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 rounded-lg border border-[#38d4e0]/25 bg-[#07131f]/90 px-2.5 py-1 backdrop-blur-md">
          <button
            type="button"
            onClick={() => setIsPlaying(!isPlaying)}
            className="text-[#46e8f6] hover:text-white transition-colors p-1 cursor-pointer"
            title={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setFrequency(2.4);
              setAmplitude(40);
            }}
            className="text-[#a8c7d0] hover:text-white transition-colors p-1 cursor-pointer"
            title="Reset"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Simulation Parameter Sliders */}
      <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-[#38d4e0]/12 bg-[#08131e]/60 p-3">
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-[#a8c7d0]">Oscillation Frequency</span>
            <span className="font-mono font-bold text-[#46e8f6]">{frequency.toFixed(1)} Hz</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={6}
            step={0.1}
            value={frequency}
            onChange={(e) => setFrequency(Number(e.target.value))}
            className="w-full h-1.5 bg-[#0e2230] rounded-lg appearance-none cursor-pointer accent-[#46e8f6]"
          />
        </div>

        <div className="rounded-xl border border-[#38d4e0]/12 bg-[#08131e]/60 p-3">
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-[#a8c7d0]">Wave Amplitude</span>
            <span className="font-mono font-bold text-[#46e8f6]">{amplitude} px</span>
          </div>
          <input
            type="range"
            min={10}
            max={80}
            step={1}
            value={amplitude}
            onChange={(e) => setAmplitude(Number(e.target.value))}
            className="w-full h-1.5 bg-[#0e2230] rounded-lg appearance-none cursor-pointer accent-[#46e8f6]"
          />
        </div>
      </div>

      {/* Code Editor Mode */}
      {showCode && (
        <div className="mt-3.5 rounded-xl border border-[#38d4e0]/20 bg-[#040810]/95 p-3.5 animate-in fade-in duration-200">
          <div className="flex items-center justify-between pb-2 border-b border-[#38d4e0]/15 mb-2">
            <span className="font-mono text-xs text-[#46e8f6]">// Canvas Script Source</span>
            <button
              type="button"
              onClick={handleApplyCode}
              className="flex items-center gap-1.5 rounded-md bg-[#38d4e0] px-3 py-1 font-medium text-xs text-slate-950 hover:bg-[#5ff3ff] transition-all cursor-pointer"
            >
              {appliedNotification ? <Check className="h-3 w-3" /> : null}
              <span>{appliedNotification ? 'Applied' : 'Apply & Run'}</span>
            </button>
          </div>
          <textarea
            value={codeSnippet}
            onChange={(e) => setCodeSnippet(e.target.value)}
            rows={5}
            className="w-full rounded-lg border border-[#38d4e0]/15 bg-[#020509] p-2.5 font-mono text-xs text-[#dffaff] outline-none focus:border-[#46e8f6]/50 resize-y"
          />
        </div>
      )}
    </div>
  );
}
