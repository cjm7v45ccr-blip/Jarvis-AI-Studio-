import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  Calculator,
  Copy,
  Check,
  ChevronDown,
  Sparkles,
  X,
  Play,
  Pause,
  RotateCcw,
  Maximize2,
  Minimize2,
  TrendingUp,
  Compass,
  Layers,
} from 'lucide-react';
import { OrbMathScribe, type ScribeLine } from './OrbMathScribe';
import { parseQuadraticEquation, extractScribeLines } from './mathParser';

export interface MathStep {
  step: number;
  explanation: string;
  latex?: string;
}

export interface MathVariable {
  name: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
  unit?: string;
}

export type MathGraphType =
  | 'parabola'
  | 'trig'
  | 'linear'
  | 'calculus'
  | 'geometry'
  | 'custom';

export interface MathEquationData {
  title?: string;
  formulaName?: string;
  description?: string;
  latex?: string;
  graphType?: MathGraphType;
  variables?: MathVariable[];
  steps?: MathStep[];
  scribeLines?: ScribeLine[];
  functionExpr?: string;
  [key: string]: unknown;
}

export interface MathEquationWidgetProps {
  title?: string;
  data: MathEquationData;
  onAction?: (action: string, payload: unknown) => void;
  onClose?: () => void;
}

function renderLatexHtml(latex: string, displayMode = true): string | null {
  if (typeof window !== 'undefined' && (window as unknown as { katex?: { renderToString: (tex: string, opts: unknown) => string } }).katex) {
    try {
      return (window as unknown as { katex: { renderToString: (tex: string, opts: unknown) => string } }).katex.renderToString(latex, {
        displayMode,
        throwOnError: false,
      });
    } catch {
      return null;
    }
  }
  return null;
}

export function MathEquationWidget({
  title = 'Interactive Math & Visual Calculus Lab',
  data,
  onAction,
  onClose,
}: MathEquationWidgetProps) {
  const formulaName = data.formulaName || data.title || title;

  // Auto-detect graph type if not explicitly supplied
  const detectedGraphType: MathGraphType = useMemo(() => {
    if (data.graphType) return data.graphType;
    const lower = `${formulaName} ${data.description || ''} ${data.latex || ''}`.toLowerCase();
    if (lower.includes('sin') || lower.includes('cos') || lower.includes('wave') || lower.includes('harmonic') || lower.includes('trig')) {
      return 'trig';
    }
    if (lower.includes('slope') || lower.includes('mx + b') || lower.includes('linear')) {
      return 'linear';
    }
    if (lower.includes('pythagor') || lower.includes('triangle') || lower.includes('a^2 + b^2') || lower.includes('geometry')) {
      return 'geometry';
    }
    if (lower.includes('tangent') || lower.includes('derivative') || lower.includes('calculus') || lower.includes('d/dx')) {
      return 'calculus';
    }
    return 'parabola';
  }, [data.graphType, formulaName, data.description, data.latex]);

  const [activeGraphType, setActiveGraphType] = useState<MathGraphType>(detectedGraphType);

  // Initialize variables based on graph type
  const initialVars = useMemo<MathVariable[]>(() => {
    if (Array.isArray(data.variables) && data.variables.length > 0) {
      return data.variables;
    }
    if (activeGraphType === 'trig') {
      return [
        { name: 'A', value: 2.5, min: 0.5, max: 5, step: 0.25, label: 'Amplitude (A)' },
        { name: 'omega', value: 1.5, min: 0.2, max: 4, step: 0.1, label: 'Angular Freq (ω)' },
        { name: 'phi', value: 0, min: -Math.PI, max: Math.PI, step: 0.2, label: 'Phase Shift (φ)' },
      ];
    }
    if (activeGraphType === 'linear') {
      return [
        { name: 'm', value: 1.5, min: -5, max: 5, step: 0.25, label: 'Slope (m = Δy/Δx)' },
        { name: 'b', value: 1.0, min: -6, max: 6, step: 0.5, label: 'Y-Intercept (b)' },
      ];
    }
    if (activeGraphType === 'geometry') {
      return [
        { name: 'a', value: 4, min: 1, max: 8, step: 0.5, label: 'Leg a' },
        { name: 'b', value: 3, min: 1, max: 8, step: 0.5, label: 'Leg b' },
      ];
    }
    if (activeGraphType === 'calculus') {
      return [
        { name: 'x0', value: 1.0, min: -3, max: 3, step: 0.1, label: 'Tangent Point (x₀)' },
        { name: 'k', value: 1.0, min: 0.2, max: 2.5, step: 0.1, label: 'Scale Factor (k)' },
      ];
    }
    return [
      { name: 'a', value: 1, min: -6, max: 6, step: 0.5, label: 'Leading Coeff (a ≠ 0)' },
      { name: 'b', value: -4, min: -12, max: 12, step: 1, label: 'Linear Coeff (b)' },
      { name: 'c', value: 3, min: -12, max: 12, step: 1, label: 'Constant (c)' },
    ];
  }, [data.variables, activeGraphType]);

  const [varValues, setVarValues] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    initialVars.forEach((v) => {
      map[v.name] = v.value ?? 0;
    });
    return map;
  });

  // Keep variables in sync when graph type changes
  useEffect(() => {
    const map: Record<string, number> = {};
    initialVars.forEach((v) => {
      map[v.name] = v.value ?? 0;
    });
    setVarValues(map);
  }, [initialVars]);

  const [viewMode, setViewMode] = useState<'orb_scribe' | 'graph'>('orb_scribe');
  const [activeStep, setActiveStep] = useState<number>(1);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [animProgress, setAnimProgress] = useState<number>(1.0);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [showDrawer, setShowDrawer] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);
  const [probePos, setProbePos] = useState<{ x: number; y: number; wx: number; wy: number } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Active parameter values
  const a = varValues['a'] !== undefined ? varValues['a'] : 1;
  const b = varValues['b'] !== undefined ? varValues['b'] : -4;
  const c = varValues['c'] !== undefined ? varValues['c'] : 3;
  const m = varValues['m'] !== undefined ? varValues['m'] : 1.5;
  const bLin = varValues['b'] !== undefined ? varValues['b'] : 1.0;
  const amp = varValues['A'] !== undefined ? varValues['A'] : 2.5;
  const freq = varValues['omega'] !== undefined ? varValues['omega'] : 1.5;
  const phase = varValues['phi'] !== undefined ? varValues['phi'] : 0;
  const x0 = varValues['x0'] !== undefined ? varValues['x0'] : 1.0;
  const legA = varValues['a'] !== undefined ? varValues['a'] : 4;
  const legB = varValues['b'] !== undefined ? varValues['b'] : 3;

  // Parabola / Polynomial calculations
  const discriminant = b * b - 4 * a * c;
  const vertexX = a !== 0 ? -b / (2 * a) : 0;
  const vertexY = a !== 0 ? a * vertexX * vertexX + b * vertexX + c : c;

  const solutions = useMemo(() => {
    if (activeGraphType === 'geometry') {
      const hyp = Math.sqrt(legA * legA + legB * legB);
      return {
        type: 'geometry',
        label: 'Pythagorean Hypotenuse',
        roots: [`c = √(a² + b²) = ${hyp.toFixed(3)}`, `Area = ${(0.5 * legA * legB).toFixed(2)}`],
      };
    }
    if (activeGraphType === 'linear') {
      const xInt = m !== 0 ? -bLin / m : 0;
      return {
        type: 'linear',
        label: 'Linear Intercepts',
        roots: [`Y-intercept: (0, ${bLin.toFixed(2)})`, `X-intercept: (${xInt.toFixed(2)}, 0)`],
      };
    }
    if (activeGraphType === 'trig') {
      const period = freq !== 0 ? (2 * Math.PI) / freq : 0;
      return {
        type: 'trig',
        label: 'Harmonic Characteristics',
        roots: [`Amplitude: ${amp.toFixed(2)}`, `Period T: ${period.toFixed(2)} rad`],
      };
    }
    if (activeGraphType === 'calculus') {
      // f(x) = x^3 - 3x -> f'(x) = 3x^2 - 3
      const f_x0 = x0 * x0 * x0 - 3 * x0;
      const slope = 3 * x0 * x0 - 3;
      return {
        type: 'calculus',
        label: 'Instantaneous Derivative',
        roots: [`f(x₀) = ${f_x0.toFixed(2)}`, `Slope dy/dx = ${slope.toFixed(2)}`],
      };
    }

    // Default: Parabola
    if (a === 0) {
      if (b === 0) return { type: 'degenerate', label: 'Degenerate Equation', roots: [] };
      return { type: 'linear', label: 'Linear Root', roots: [`x = ${(-c / b).toFixed(3)}`] };
    }
    if (discriminant > 0) {
      const r1 = (-b + Math.sqrt(discriminant)) / (2 * a);
      const r2 = (-b - Math.sqrt(discriminant)) / (2 * a);
      return {
        type: 'two_real',
        label: 'Two Distinct Real Roots',
        roots: [`x₁ = ${r1.toFixed(3)}`, `x₂ = ${r2.toFixed(3)}`],
      };
    } else if (discriminant === 0) {
      const r = -b / (2 * a);
      return {
        type: 'one_real',
        label: 'One Double Real Root (Tangent to X-axis)',
        roots: [`x = ${r.toFixed(3)}`],
      };
    } else {
      const real = (-b / (2 * a)).toFixed(3);
      const imag = (Math.sqrt(-discriminant) / (2 * Math.abs(a))).toFixed(3);
      return {
        type: 'complex',
        label: 'Two Complex Conjugate Roots',
        roots: [`x₁ = ${real} + ${imag}i`, `x₂ = ${real} - ${imag}i`],
      };
    }
  }, [activeGraphType, a, b, c, discriminant, m, bLin, amp, freq, legA, legB, x0]);

  // Handle parameter slider change
  const handleSliderChange = (name: string, val: number) => {
    setVarValues((prev) => ({ ...prev, [name]: val }));
    if (onAction) onAction('math_param_change', { param: name, value: val });
  };

  // Re-animate the plot trace
  const handleReplayTrace = () => {
    setAnimProgress(0.02);
    setIsPlaying(true);
  };

  // Animation frame loop for animated drawing trace
  useEffect(() => {
    if (!isPlaying) return;
    if (animProgress >= 1.0) return;
    let raf = 0;
    const step = () => {
      setAnimProgress((p) => {
        const next = p + 0.045;
        if (next >= 1.0) {
          return 1.0;
        }
        raf = requestAnimationFrame(step);
        return next;
      });
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, animProgress]);

  // Main 2D Blackboard Rendering Function
  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;

    // Clear with dark holographic slate
    ctx.fillStyle = '#030812';
    ctx.fillRect(0, 0, width, height);

    // World coordinate space: x in [-8, 8], y in [-6, 6]
    const xMin = -8;
    const xMax = 8;
    const yMin = -6;
    const yMax = 6;

    const toScreenX = (wx: number) => ((wx - xMin) / (xMax - xMin)) * width;
    const toScreenY = (wy: number) => height - ((wy - yMin) / (yMax - yMin)) * height;
    const toWorldX = (sx: number) => xMin + (sx / width) * (xMax - xMin);
    const toWorldY = (sy: number) => yMax - (sy / height) * (yMax - yMin);

    // 1. Draw Holographic Cartesian Grid
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(56, 212, 224, 0.08)';

    for (let gx = Math.ceil(xMin); gx <= Math.floor(xMax); gx++) {
      const sx = toScreenX(gx);
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
      ctx.stroke();
    }
    for (let gy = Math.ceil(yMin); gy <= Math.floor(yMax); gy++) {
      const sy = toScreenY(gy);
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
      ctx.stroke();
    }

    // 2. Draw Main Axes (X & Y)
    const origX = toScreenX(0);
    const origY = toScreenY(0);

    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(148, 197, 255, 0.35)';

    // X Axis
    ctx.beginPath();
    ctx.moveTo(0, origY);
    ctx.lineTo(width, origY);
    ctx.stroke();

    // Y Axis
    ctx.beginPath();
    ctx.moveTo(origX, 0);
    ctx.lineTo(origX, height);
    ctx.stroke();

    // Tick labels
    ctx.fillStyle = 'rgba(110, 140, 175, 0.75)';
    ctx.font = '10px "Space Grotesk", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    for (let gx = -6; gx <= 6; gx += 2) {
      if (gx === 0) continue;
      const sx = toScreenX(gx);
      ctx.fillText(String(gx), sx, origY + 4);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let gy = -4; gy <= 4; gy += 2) {
      if (gy === 0) continue;
      const sy = toScreenY(gy);
      ctx.fillText(String(gy), origX - 5, sy);
    }

    // 3. Render Graph Based on Active Type
    if (activeGraphType === 'geometry') {
      // Pythagorean Right Triangle Visualizer
      const scale = 22;
      const startX = width / 2 - 40;
      const startY = height / 2 + 50;

      const pA = { x: startX, y: startY };
      const pB = { x: startX + legA * scale, y: startY };
      const pC = { x: startX, y: startY - legB * scale };

      // Leg A Square projection
      ctx.fillStyle = 'rgba(56, 212, 224, 0.12)';
      ctx.strokeStyle = 'rgba(56, 212, 224, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.fillRect(pA.x, pA.y, legA * scale, legA * scale);
      ctx.strokeRect(pA.x, pA.y, legA * scale, legA * scale);

      // Leg B Square projection
      ctx.fillStyle = 'rgba(167, 139, 250, 0.12)';
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.5)';
      ctx.fillRect(pA.x - legB * scale, pC.y, legB * scale, legB * scale);
      ctx.strokeRect(pA.x - legB * scale, pC.y, legB * scale, legB * scale);

      // Triangle fill
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.lineTo(pC.x, pC.y);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fill();
      ctx.strokeStyle = '#46e8f6';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Right angle square indicator
      const rSz = 12;
      ctx.strokeStyle = '#38d4e0';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(pA.x, pA.y - rSz, rSz, rSz);

      // Labels on legs
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`a = ${legA} (a² = ${legA * legA})`, (pA.x + pB.x) / 2, pA.y + 16);
      ctx.fillText(`b = ${legB} (b² = ${legB * legB})`, pA.x - 45, (pA.y + pC.y) / 2);

      const hyp = Math.sqrt(legA * legA + legB * legB);
      ctx.fillStyle = '#f59e0b';
      ctx.fillText(`c = ${hyp.toFixed(2)} (c² = ${(hyp * hyp).toFixed(1)})`, (pB.x + pC.x) / 2 + 35, (pB.y + pC.y) / 2 - 10);

    } else {
      // Continuous Function Plotting
      const f = (xVal: number): number => {
        if (activeGraphType === 'trig') {
          return amp * Math.sin(freq * xVal + phase);
        }
        if (activeGraphType === 'linear') {
          return m * xVal + bLin;
        }
        if (activeGraphType === 'calculus') {
          return 0.3 * (xVal * xVal * xVal - 3 * xVal);
        }
        // Parabola / Quadratic
        return a * xVal * xVal + b * xVal + c;
      };

      // Shaded Area Under Parabola or between roots
      if (activeGraphType === 'parabola' && discriminant > 0 && a !== 0) {
        const r1 = (-b - Math.sqrt(discriminant)) / (2 * a);
        const r2 = (-b + Math.sqrt(discriminant)) / (2 * a);
        const startR = Math.min(r1, r2);
        const endR = Math.max(r1, r2);

        ctx.beginPath();
        const startSX = toScreenX(startR);
        ctx.moveTo(startSX, origY);

        for (let sx = startSX; sx <= toScreenX(endR); sx += 2) {
          const wx = toWorldX(sx);
          const sy = toScreenY(f(wx));
          ctx.lineTo(sx, sy);
        }
        ctx.lineTo(toScreenX(endR), origY);
        ctx.closePath();
        ctx.fillStyle = 'rgba(56, 212, 224, 0.08)';
        ctx.fill();
      }

      // Draw Main Plotted Curve with Laser Drawing Animation
      ctx.beginPath();
      const numPoints = Math.round(width * animProgress);
      let started = false;

      for (let sx = 0; sx <= numPoints; sx += 2) {
        const wx = toWorldX(sx);
        const wy = f(wx);
        const sy = toScreenY(wy);

        if (sy >= -100 && sy <= height + 100) {
          if (!started) {
            ctx.moveTo(sx, sy);
            started = true;
          } else {
            ctx.lineTo(sx, sy);
          }
        } else {
          started = false;
        }
      }

      ctx.strokeStyle = '#38d4e0';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = 'rgba(56, 212, 224, 0.6)';
      ctx.shadowBlur = 8;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Axis of Symmetry for Parabola
      if (activeGraphType === 'parabola' && a !== 0) {
        const symX = toScreenX(vertexX);
        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.moveTo(symX, 0);
        ctx.lineTo(symX, height);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.4)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);

        // Mark Vertex Point (h, k)
        const vSY = toScreenY(vertexY);
        ctx.beginPath();
        ctx.arc(symX, vSY, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#f59e0b';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = '#f59e0b';
        ctx.font = '10px "Space Grotesk", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`Vertex (${vertexX.toFixed(2)}, ${vertexY.toFixed(2)})`, symX + 8, vSY - 6);
      }

      // Mark Real Roots for Parabola
      if (activeGraphType === 'parabola' && discriminant >= 0 && a !== 0) {
        const r1 = (-b + Math.sqrt(discriminant)) / (2 * a);
        const r2 = (-b - Math.sqrt(discriminant)) / (2 * a);
        [r1, r2].forEach((root, idx) => {
          const rootSX = toScreenX(root);
          ctx.beginPath();
          ctx.arc(rootSX, origY, 5, 0, Math.PI * 2);
          ctx.fillStyle = '#10b981';
          ctx.fill();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.fillStyle = '#34d399';
          ctx.font = '10px "Space Grotesk", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`x${idx + 1}=${root.toFixed(2)}`, rootSX, origY + 16);
        });
      }

      // Calculus Tangent Line Overlay
      if (activeGraphType === 'calculus') {
        const tX = x0;
        const tY = 0.3 * (tX * tX * tX - 3 * tX);
        const slope = 0.3 * (3 * tX * tX - 3);

        const sX = toScreenX(tX);
        const sY = toScreenY(tY);

        // Tangent segment
        const deltaX = 3.5;
        const x1 = tX - deltaX;
        const y1 = tY - slope * deltaX;
        const x2 = tX + deltaX;
        const y2 = tY + slope * deltaX;

        ctx.beginPath();
        ctx.moveTo(toScreenX(x1), toScreenY(y1));
        ctx.lineTo(toScreenX(x2), toScreenY(y2));
        ctx.strokeStyle = '#ec4899';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Tangent contact dot
        ctx.beginPath();
        ctx.arc(sX, sY, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#ec4899';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = '#f472b6';
        ctx.font = '10px "Space Grotesk", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`dy/dx = ${slope.toFixed(2)}`, sX + 8, sY - 8);
      }

      // Interactive Mouse Crosshair Probe
      if (probePos) {
        const pWX = toWorldX(probePos.x);
        const pWY = f(pWX);
        const pSY = toScreenY(pWY);

        ctx.beginPath();
        ctx.arc(probePos.x, pSY, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#38d4e0';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Crosshair dashed lines
        ctx.beginPath();
        ctx.setLineDash([2, 3]);
        ctx.moveTo(probePos.x, 0);
        ctx.lineTo(probePos.x, height);
        ctx.moveTo(0, pSY);
        ctx.lineTo(width, pSY);
        ctx.strokeStyle = 'rgba(56, 212, 224, 0.4)';
        ctx.stroke();
        ctx.setLineDash([]);

        // Value tooltip badge
        ctx.fillStyle = '#071524';
        ctx.strokeStyle = '#38d4e0';
        ctx.lineWidth = 1;
        const badgeText = `(${pWX.toFixed(2)}, ${pWY.toFixed(2)})`;
        const bx = Math.min(width - 90, Math.max(10, probePos.x + 8));
        const by = Math.max(16, pSY - 12);
        ctx.fillRect(bx, by - 12, 80, 20);
        ctx.strokeRect(bx, by - 12, 80, 20);

        ctx.fillStyle = '#c8f5fa';
        ctx.font = '10px "Space Grotesk", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(badgeText, bx + 40, by + 2);
      }
    }
  }, [
    activeGraphType,
    a,
    b,
    c,
    discriminant,
    vertexX,
    vertexY,
    m,
    bLin,
    amp,
    freq,
    phase,
    legA,
    legB,
    x0,
    animProgress,
    probePos,
  ]);

  // Redraw canvas on parameter / state change
  useEffect(() => {
    renderCanvas();
  }, [renderCanvas]);

  // Handle canvas mouse move for interactive probe
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setProbePos({ x, y, wx: 0, wy: 0 });
  };

  const handleMouseLeave = () => {
    setProbePos(null);
  };

  const latexFormula = data.latex || (
    activeGraphType === 'geometry'
      ? 'a^2 + b^2 = c^2'
      : activeGraphType === 'linear'
      ? 'y = mx + b'
      : activeGraphType === 'trig'
      ? 'f(t) = A \\sin(\\omega t + \\varphi)'
      : activeGraphType === 'calculus'
      ? '\\frac{df}{dx} = \\lim_{\\Delta x \\to 0} \\frac{f(x + \\Delta x) - f(x)}{\\Delta x}'
      : 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}'
  );

  const renderedLatexHtml = useMemo(() => renderLatexHtml(latexFormula), [latexFormula]);

  const handleCopyLatex = () => {
    navigator.clipboard.writeText(latexFormula);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const mathSteps: MathStep[] = useMemo(() => {
    if (Array.isArray(data.steps) && data.steps.length > 0) {
      return data.steps;
    }
    if (activeGraphType === 'geometry') {
      const hyp = Math.sqrt(legA * legA + legB * legB);
      return [
        { step: 1, explanation: `Right triangle with orthogonal legs a = ${legA} and b = ${legB}.`, latex: 'c^2 = a^2 + b^2' },
        { step: 2, explanation: `Sum squares of legs: ${legA}² + ${legB}² = ${legA * legA} + ${legB * legB} = ${legA * legA + legB * legB}.`, latex: `c^2 = ${legA * legA + legB * legB}` },
        { step: 3, explanation: `Take positive principal root: c = √(${legA * legA + legB * legB}) = ${hyp.toFixed(3)}.`, latex: `c = ${hyp.toFixed(3)}` },
      ];
    }
    if (activeGraphType === 'linear') {
      const xInt = m !== 0 ? -bLin / m : 0;
      return [
        { step: 1, explanation: `Standard linear form y = mx + b with slope m = ${m} and offset b = ${bLin}.`, latex: `y = (${m})x + (${bLin})` },
        { step: 2, explanation: `Rate of change: For every 1 unit advance along X, Y shifts by ${m} units.`, latex: `m = \\frac{\\Delta y}{\\Delta x} = ${m}` },
        { step: 3, explanation: `Roots: Setting y = 0 yields x-intercept at (${xInt.toFixed(2)}, 0).`, latex: `x = -\\frac{b}{m} = ${xInt.toFixed(2)}` },
      ];
    }
    if (activeGraphType === 'trig') {
      const period = freq !== 0 ? (2 * Math.PI) / freq : 0;
      return [
        { step: 1, explanation: `Harmonic sinusoidal function with amplitude A = ${amp} and frequency ω = ${freq} rad/s.`, latex: `f(t) = (${amp})\\sin((${freq})t)` },
        { step: 2, explanation: `Oscillation period T = 2π / ω = 2π / ${freq} ≈ ${period.toFixed(2)} radians.`, latex: `T = \\frac{2\\pi}{\\omega} = ${period.toFixed(2)}` },
        { step: 3, explanation: `Peak extremes oscillate between -${amp} and +${amp}.`, latex: `y \\in [ -${amp}, +${amp} ]` },
      ];
    }
    // Parabola / Polynomial
    return [
      { step: 1, explanation: `Formulate standard quadratic polynomial ax² + bx + c = 0 with a = ${a}, b = ${b}, c = ${c}.`, latex: `(${a})x^2 + (${b})x + (${c}) = 0` },
      { step: 2, explanation: `Compute discriminant Δ = b² − 4ac = (${b})² − 4(${a})(${c}) = ${discriminant}.`, latex: `\\Delta = ${discriminant}` },
      { step: 3, explanation: `Apply quadratic formula x = (−b ± √Δ)/(2a) yielding ${solutions.roots.join(' and ')}.`, latex: solutions.roots[0] || 'x = \\text{roots}' },
    ];
  }, [activeGraphType, data.steps, legA, legB, m, bLin, amp, freq, a, b, c, discriminant, solutions.roots]);

  // Derive clean scribe lines even if widget was produced by LLM render_widget without explicit scribeLines
  const derivedScribeLines = useMemo<ScribeLine[] | null>(() => {
    if (Array.isArray(data.scribeLines) && data.scribeLines.length > 0) {
      return data.scribeLines;
    }

    const candidateSources = [
      data.latex,
      data.formulaName,
      title,
      ...(Array.isArray(data.steps) ? data.steps.map((s) => s.latex || s.explanation) : []),
    ].filter((s): s is string => typeof s === 'string' && s.trim().length > 0);

    for (const candidate of candidateSources) {
      const parsed = parseQuadraticEquation(candidate);
      if (parsed && parsed.a !== 0) {
        return extractScribeLines(parsed);
      }
    }

    if (Array.isArray(data.steps) && data.steps.length > 0) {
      const cleanStep = (s: string) =>
        s
          .replace(/\\implies/g, '⇒')
          .replace(/\\quad/g, '  ')
          .replace(/\^2/g, '²')
          .replace(/[\\{}]/g, '')
          .trim();

      return data.steps.map((s, idx) => ({
        text: cleanStep(s.latex || s.explanation),
        isAnswer: idx === data.steps!.length - 1,
      }));
    }

    return null;
  }, [data.scribeLines, data.latex, data.formulaName, data.steps, title]);

  // Pure unboxed handwriting when solving math: no boxes, no headers, no sliders, no steppers
  if (derivedScribeLines && derivedScribeLines.length > 0) {
    return <OrbMathScribe equation={formulaName} lines={derivedScribeLines} />;
  }

  return (
    <div className="w-full text-[#eef9fb]">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[#38d4e0]/15">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#38d4e0]/30 bg-[#38d4e0]/10 text-[#46e8f6] shadow-[0_0_12px_rgba(56,212,224,0.25)]">
            <Calculator className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-semibold text-sm tracking-tight text-[#eef9fb]">
              {formulaName}
            </h3>
            <p className="text-[11px] text-[#a8c7d0]">
              {data.description || 'Interactive visual mathematical blackboard with real-time curve drawing'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Toggle: Kinetic Orb Scribe vs 2D Plotter */}
          <div className="flex items-center rounded-lg border border-[#38d4e0]/30 bg-[#071420]/90 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('orb_scribe')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-mono transition-all cursor-pointer ${
                viewMode === 'orb_scribe'
                  ? 'bg-[#38d4e0] text-slate-950 font-bold shadow-[0_0_12px_#38d4e0]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span>Orb Scribe</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('graph')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-mono transition-all cursor-pointer ${
                viewMode === 'graph'
                  ? 'bg-[#38d4e0] text-slate-950 font-bold shadow-[0_0_12px_#38d4e0]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <TrendingUp className="h-3 w-3" />
              <span>2D Plot</span>
            </button>
          </div>

          {/* Graph Type Switcher Pills (shown when in graph mode) */}
          {viewMode === 'graph' && (
            <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#070D18]/80 p-0.5">
              {(['parabola', 'trig', 'linear', 'geometry', 'calculus'] as MathGraphType[]).map((gt) => (
                <button
                  key={gt}
                  type="button"
                  onClick={() => setActiveGraphType(gt)}
                  className={`rounded-md px-2 py-1 text-[10px] font-mono capitalize transition-all cursor-pointer ${
                    activeGraphType === gt
                      ? 'bg-[#38d4e0]/20 text-[#38d4e0] font-semibold border border-[#38d4e0]/30'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {gt}
                </button>
              ))}
            </div>
          )}

          {/* Copy LaTeX */}
          <button
            type="button"
            onClick={handleCopyLatex}
            className="flex items-center gap-1.5 rounded-full border border-[#38d4e0]/20 bg-[#0a1820]/60 px-3 py-1 text-xs text-[#a8c7d0] hover:border-[#46e8f6]/50 hover:bg-[#38d4e0]/10 hover:text-white transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span className="text-emerald-400">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>LaTeX</span>
              </>
            )}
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

      {/* Main Interactive Stage: Kinetic Orb Scribe (Default) OR 2D Blackboard Plotter */}
      {viewMode === 'orb_scribe' ? (
        <div className="mt-3.5 animate-in fade-in duration-200">
          <OrbMathScribe equation={formulaName} lines={data.scribeLines} />
        </div>
      ) : (
        <div className="relative mt-3.5 overflow-hidden rounded-xl border border-[#38d4e0]/25 bg-[#030812] shadow-[0_0_24px_rgba(56,212,224,0.12)] animate-in fade-in duration-200">
          {/* Canvas Toolbar Overlays */}
          <div className="absolute top-2.5 left-3 z-10 flex items-center gap-2">
            <span className="flex items-center gap-1 rounded border border-[#38d4e0]/30 bg-[#071420]/80 px-2 py-0.5 font-mono text-[10px] text-[#46e8f6]">
              <Sparkles className="h-3 w-3" />
              <span>HOLOGRAPHIC CHALKBOARD</span>
            </span>
            {probePos && (
              <span className="font-mono text-[10px] text-slate-300 bg-black/60 px-2 py-0.5 rounded border border-white/[0.1]">
                Hovering Probe Active
              </span>
            )}
          </div>

          <div className="absolute top-2.5 right-3 z-10 flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleReplayTrace}
              title="Replay drawing stroke"
              className="flex items-center gap-1 rounded border border-white/[0.1] bg-[#071322]/85 px-2 py-1 text-[11px] font-mono text-[#c9eff8] hover:border-[#38d4e0] hover:bg-[#38d4e0]/15 transition-all cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Trace</span>
            </button>
            <button
              type="button"
              onClick={() => setIsExpanded(!isExpanded)}
              title="Expand chalkboard"
              className="rounded border border-white/[0.1] bg-[#071322]/85 p-1 text-[#c9eff8] hover:border-[#38d4e0] cursor-pointer"
            >
              {isExpanded ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
            </button>
          </div>

          {/* 2D Interactive Canvas */}
          <canvas
            ref={canvasRef}
            width={640}
            height={isExpanded ? 340 : 210}
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
            className="w-full cursor-crosshair block"
          />

          {/* Bottom Blackboard Stats Pill */}
          <div className="flex items-center justify-between border-t border-[#38d4e0]/15 bg-[#050c18]/90 px-3.5 py-1.5 text-[11px] font-mono text-[#789]">
            <div className="flex items-center gap-3">
              <span className="text-[#38d4e0] font-semibold">{solutions.label}</span>
              <span>·</span>
              <span className="text-slate-300">{solutions.roots.join('  |  ')}</span>
            </div>
            <span className="text-[10px] text-slate-500">Drag sliders below to morph live</span>
          </div>
        </div>
      )}

      {/* KaTeX Canonical Formula Display */}
      <div className="mt-3 rounded-xl border border-white/[0.08] bg-[#050c18]/80 p-3 text-center">
        {renderedLatexHtml ? (
          <div
            className="text-lg text-[#dffaff] overflow-x-auto py-1"
            dangerouslySetInnerHTML={{ __html: renderedLatexHtml }}
          />
        ) : (
          <div className="font-serif italic text-lg text-[#dffaff] tracking-wide">
            {latexFormula}
          </div>
        )}
      </div>

      {/* Interactive Parameter Sliders */}
      <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {initialVars.map((v) => {
          const curVal = varValues[v.name] ?? v.value ?? 0;
          const min = v.min ?? -10;
          const max = v.max ?? 10;
          return (
            <div
              key={v.name}
              className="flex items-center justify-between gap-3 rounded-xl border border-[#38d4e0]/12 bg-[#08131e]/60 px-3.5 py-2"
            >
              <div className="flex items-center gap-1.5 min-w-[100px]">
                <span className="font-serif italic font-bold text-sm text-[#46e8f6]">
                  {v.name}
                </span>
                <span className="text-[11px] text-[#a8c7d0] truncate">{v.label || v.name}</span>
              </div>
              <div className="flex items-center gap-2 flex-1">
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={v.step ?? 0.5}
                  value={curVal}
                  onChange={(e) => handleSliderChange(v.name, parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-[#0e2230] rounded-lg appearance-none cursor-pointer accent-[#46e8f6]"
                />
                <span className="w-10 text-right font-mono text-xs font-semibold text-[#eef9fb]">
                  {curVal}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Interactive Step-by-Step Mathematical Derivation Stepper */}
      <div className="mt-3">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-mono uppercase tracking-wider text-[#38d4e0] flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5" />
            <span>Interactive Derivation Stepper</span>
          </span>
          <div className="flex items-center gap-1">
            {mathSteps.map((s) => (
              <button
                key={s.step}
                type="button"
                onClick={() => setActiveStep(s.step)}
                className={`h-6 w-6 rounded-md font-mono text-xs font-bold transition-all cursor-pointer ${
                  activeStep === s.step
                    ? 'bg-[#38d4e0] text-slate-950 shadow-[0_0_10px_#38d4e0]'
                    : 'bg-[#08131e] border border-white/[0.1] text-slate-400 hover:text-white'
                }`}
              >
                {s.step}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[#38d4e0]/20 bg-[#040912]/90 p-3.5 animate-in fade-in duration-150">
          {(() => {
            const currentStepData = mathSteps.find((s) => s.step === activeStep) || mathSteps[0];
            if (!currentStepData) return null;
            const stepLatexHtml = currentStepData.latex ? renderLatexHtml(currentStepData.latex, false) : null;
            return (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-[#38d4e0]/20 border border-[#38d4e0]/40 px-2 py-0.5 font-mono text-xs font-bold text-[#38d4e0]">
                    STAGE 0{currentStepData.step}
                  </span>
                  <span className="text-xs font-medium text-slate-200">
                    {currentStepData.explanation}
                  </span>
                </div>
                {currentStepData.latex && (
                  <div className="rounded-lg border border-white/[0.06] bg-[#071322]/80 px-3 py-2 text-center">
                    {stepLatexHtml ? (
                      <span dangerouslySetInnerHTML={{ __html: stepLatexHtml }} />
                    ) : (
                      <code className="font-mono text-xs text-[#38d4e0]">{currentStepData.latex}</code>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}

