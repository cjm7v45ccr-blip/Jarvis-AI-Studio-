import React, { useEffect, useRef, useMemo } from 'react';
import { reportInlinePenPosition } from '../../engine/uiDrawBus';

export interface ScribeLine {
  text: string;
  annotation?: string;
  isAnswer?: boolean;
}

export interface OrbMathScribeProps {
  equation?: string;
  lines?: ScribeLine[];
  fontFamily?: string;
  onComplete?: () => void;
}

export function OrbMathScribe({
  equation = '3b² − 79 = b² + 4b − 9',
  lines: customLines,
  fontFamily = '"Caveat", "Architects Daughter", "Kalam", "Patrick Hand", cursive',
  onComplete,
}: OrbMathScribeProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 660, height: 200 });

  const lines: ScribeLine[] = useMemo(() => {
    if (customLines && customLines.length > 0) return customLines;
    return [
      { text: equation },
      { text: '2b² − 4b − 70 = 0', annotation: 'group terms' },
      { text: 'b² − 2b − 35 = 0', annotation: '÷ 2' },
      { text: '(b − 7)(b + 5) = 0', annotation: 'factor' },
      { text: 'b = 7,   b = −5', isAnswer: true },
    ];
  }, [customLines, equation]);

  const linesKey = useMemo(() => lines.map((l) => `${l.text}|${l.annotation || ''}`).join('||'), [lines]);
  const canvasHeight = Math.max(120, lines.length * 38 + 26);

  // Refs so 60/120Hz rAF runs smoothly without React re-render interruptions
  const currentLineIdxRef = useRef(0);
  const charProgressRef = useRef(0);
  const linePauseMsRef = useRef(0);
  const isDoneRef = useRef(false);
  const loopProgressRef = useRef(0);
  const postDoneHoldMsRef = useRef(0);
  const redockedRef = useRef(false);
  const summonPulseRef = useRef<{ localX: number; localY: number; remainingMs: number } | null>(null);
  const hasCalledCompleteRef = useRef(false);
  const animFrameRef = useRef<number>(0);

  // Reset animation if lines change
  useEffect(() => {
    currentLineIdxRef.current = 0;
    charProgressRef.current = 0;
    linePauseMsRef.current = 0;
    isDoneRef.current = false;
    loopProgressRef.current = 0;
    postDoneHoldMsRef.current = 0;
    redockedRef.current = false;
    hasCalledCompleteRef.current = false;
  }, [linesKey]);

  // Ensure unmounting re-docks the top Jarvis orb cleanly
  useEffect(() => {
    return () => {
      reportInlinePenPosition(null);
    };
  }, []);

  // Keep canvas crisp at native Retina DPR and matched to container width
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const updateSize = () => {
      const w = Math.max(300, Math.floor(container.clientWidth));
      const h = canvasHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      sizeRef.current = { width: w, height: h };
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);
    return () => ro.disconnect();
  }, [canvasHeight]);

  // Click anywhere on writing to briefly summon the unified Jarvis orb there
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    summonPulseRef.current = {
      localX: e.clientX - rect.left,
      localY: e.clientY - rect.top,
      remainingMs: 1100,
    };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let lastTime = performance.now();

    const render = (time: number) => {
      const dtMs = Math.min(40, Math.max(4, time - lastTime));
      lastTime = time;

      const { width, height } = sizeRef.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const startX = 10;
      const startY = 26;
      const lineSpacing = 38;
      ctx.textBaseline = 'middle';

      // Smooth character advancement (~40 chars/sec)
      if (!isDoneRef.current) {
        if (linePauseMsRef.current > 0) {
          linePauseMsRef.current = Math.max(0, linePauseMsRef.current - dtMs);
        } else {
          const curLine = lines[currentLineIdxRef.current];
          if (curLine) {
            charProgressRef.current += (dtMs / 1000) * 40;
            if (charProgressRef.current >= curLine.text.length) {
              charProgressRef.current = curLine.text.length;
              if (currentLineIdxRef.current < lines.length - 1) {
                linePauseMsRef.current = 180;
                currentLineIdxRef.current += 1;
                charProgressRef.current = 0;
              } else {
                isDoneRef.current = true;
                if (!hasCalledCompleteRef.current) {
                  hasCalledCompleteRef.current = true;
                  onComplete?.();
                }
              }
            }
          }
        }
      }

      if (isDoneRef.current && loopProgressRef.current < 1) {
        loopProgressRef.current = Math.min(1, loopProgressRef.current + (dtMs / 1000) * 2.2);
      } else if (isDoneRef.current && loopProgressRef.current >= 1 && !redockedRef.current) {
        postDoneHoldMsRef.current += dtMs;
        if (postDoneHoldMsRef.current > 650) {
          redockedRef.current = true;
          reportInlinePenPosition(null);
        }
      }

      const activeIdx = currentLineIdxRef.current;
      const activeCharCount = Math.floor(charProgressRef.current);

      let activePenX: number | null = null;
      let activePenY = 0;
      let activePenWriting = false;
      let finalAnswerRightX = startX + 160;
      let finalAnswerY = startY + (lines.length - 1) * lineSpacing;

      lines.forEach((line, idx) => {
        const lineY = startY + idx * lineSpacing;
        const baseSize = line.isAnswer ? 27 : 25;
        ctx.font = `${line.isAnswer ? 600 : 500} ${baseSize}px ${fontFamily}`;

        const textOnlyW = ctx.measureText(line.text).width;
        let hintW = 0;
        if (line.annotation) {
          ctx.font = `400 ${Math.max(14, baseSize - 8)}px ${fontFamily}`;
          hintW = ctx.measureText(`— ${line.annotation}`).width + 14;
        }
        const totalLineW = textOnlyW + hintW;
        const maxAllowed = width - startX - 54;
        const scale = totalLineW > maxAllowed && maxAllowed > 140 ? maxAllowed / totalLineW : 1;
        const fontSize = Math.max(16, Math.round(baseSize * scale));
        ctx.font = `${line.isAnswer ? 600 : 500} ${fontSize}px ${fontFamily}`;

        if (idx < activeIdx || isDoneRef.current) {
          ctx.fillStyle = line.isAnswer ? '#78ffe2' : '#e6f4f8';
          ctx.fillText(line.text, startX, lineY);

          const textW = ctx.measureText(line.text).width;
          let lineEndX = startX + textW;

          if (line.annotation) {
            ctx.fillStyle = 'rgba(148, 179, 198, 0.48)';
            ctx.font = `400 ${Math.max(13, fontSize - 8)}px ${fontFamily}`;
            const hint = `— ${line.annotation}`;
            ctx.fillText(hint, lineEndX + 14, lineY + 1);
            lineEndX += 14 + ctx.measureText(hint).width;
          }

          if (line.isAnswer) {
            finalAnswerY = lineY;
            finalAnswerRightX = Math.min(width - 28, lineEndX + 18);

            if (loopProgressRef.current > 0) {
              const cx = startX + textW / 2;
              const cy = lineY + 1;
              const rx = textW / 2 + 14;
              const ry = Math.round(fontSize * 0.65);
              const progress = loopProgressRef.current;

              const segments = 48;
              const totalSteps = Math.floor(segments * 1.12 * progress);
              let loopTipX = cx;
              let loopTipY = cy - ry;

              ctx.save();
              for (let pass = 0; pass < 2; pass++) {
                ctx.beginPath();
                ctx.lineWidth = pass === 0 ? 4 : 1.8;
                ctx.strokeStyle = pass === 0 ? 'rgba(3, 30, 34, 0.55)' : '#78ffe2';
                if (pass === 1) {
                  ctx.shadowColor = '#78ffe2';
                  ctx.shadowBlur = 8;
                }
                for (let i = 0; i <= totalSteps; i++) {
                  const u = i / segments;
                  const angle = u * Math.PI * 2 - Math.PI / 2;
                  const wobble = Math.sin(angle * 2) * 1.1 + Math.cos(angle * 3) * 0.55;
                  const drift = u > 1 ? (u - 1) * 5.5 : 0;
                  const px = cx + (rx + wobble + drift) * Math.cos(angle);
                  const py = cy + (ry + wobble * 0.6 + drift * 0.35) * Math.sin(angle);
                  if (i === 0) ctx.moveTo(px, py);
                  else ctx.lineTo(px, py);
                  loopTipX = px;
                  loopTipY = py;
                }
                ctx.stroke();
              }
              ctx.restore();

              if (progress < 1) {
                activePenX = loopTipX;
                activePenY = loopTipY;
                activePenWriting = true;
              }
            }
          }
        } else if (idx === activeIdx) {
          const visibleText = line.text.slice(0, activeCharCount);
          ctx.fillStyle = line.isAnswer ? '#78ffe2' : '#e6f4f8';
          ctx.fillText(visibleText, startX, lineY);

          const curWidth = ctx.measureText(visibleText).width;
          activePenX = startX + curWidth + 2;
          activePenY = lineY;
          activePenWriting = linePauseMsRef.current === 0;
        }
      });

      // Report live viewport coordinates to the unified Jarvis Orb in GlobalUIDrawingOverlay
      const rect = canvas.getBoundingClientRect();
      if (summonPulseRef.current) {
        summonPulseRef.current.remainingMs -= dtMs;
        if (summonPulseRef.current.remainingMs > 0) {
          reportInlinePenPosition({
            x: rect.left + summonPulseRef.current.localX,
            y: rect.top + summonPulseRef.current.localY,
            writing: false,
            sparkBurst: true,
          });
        } else {
          summonPulseRef.current = null;
          if (redockedRef.current) reportInlinePenPosition(null);
        }
      } else if (!redockedRef.current) {
        if (activePenX !== null) {
          reportInlinePenPosition({
            x: rect.left + activePenX,
            y: rect.top + activePenY,
            writing: activePenWriting,
          });
        } else if (isDoneRef.current) {
          reportInlinePenPosition({
            x: rect.left + finalAnswerRightX + 18,
            y: rect.top + finalAnswerY - 4,
            writing: false,
          });
        }
      }

      animFrameRef.current = requestAnimationFrame(render);
    };

    animFrameRef.current = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animFrameRef.current);
  }, [linesKey, lines, onComplete, fontFamily]);

  return (
    <div ref={containerRef} className="relative w-full py-0.5 select-none">
      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        title="Click anywhere to summon the J.A.R.V.I.S. orb"
        className="w-full cursor-crosshair block"
      />
    </div>
  );
}
