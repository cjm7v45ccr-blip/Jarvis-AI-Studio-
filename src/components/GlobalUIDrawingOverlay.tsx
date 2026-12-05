import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { drawJarvisCoreOrb } from './JarvisRing';
import {
  clearUiDraw,
  resolveUiTargetRect,
  setTopOrbDetached,
  subscribeInlinePenPosition,
  subscribeUiDraw,
  type InlinePenState,
  type UiDrawAction,
} from '../engine/uiDrawBus';

interface AnimItem {
  action: UiDrawAction;
  progress: number;
  textProgress: number;
  done: boolean;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

const HAND_FONT = '"Caveat", "Architects Daughter", "Kalam", "Patrick Hand", cursive';

export function GlobalUIDrawingOverlay() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const itemsRef = useRef<AnimItem[]>([]);
  const activeIdxRef = useRef<number>(0);
  const [hasInk, setHasInk] = useState(false);

  // Unified orb state: serves both UI-wide draw_on_ui AND inline OrbMathScribe writing!
  const inlinePenRef = useRef<InlinePenState | null>(null);
  const orbModeRef = useRef<'docked' | 'active' | 'returning'>('docked');
  const orbPosRef = useRef({ x: 360, y: 44 });
  const orbVelRef = useRef({ vx: 0, vy: 0 });
  const orbRadiusRef = useRef(21.6);
  const idleAfterDoneMsRef = useRef(0);
  const sparksRef = useRef<Spark[]>([]);

  // Subscribe to global UI draw commands AND inline chat pen telemetry
  useEffect(() => {
    const getDockCenter = () => {
      const r = resolveUiTargetRect('jarvis-orb');
      if (r && r.width > 0) {
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      return { x: window.innerWidth * 0.5 + 106, y: 44 };
    };

    const launchOrbIfDocked = () => {
      if (orbModeRef.current === 'docked') {
        const dock = getDockCenter();
        orbPosRef.current = { ...dock };
        orbVelRef.current = { vx: 0, vy: 0 };
        orbRadiusRef.current = 21.6;
      }
      orbModeRef.current = 'active';
      setTopOrbDetached(true);
    };

    const unsubDraw = subscribeUiDraw(
      (actions, append) => {
        if (actions.some((a) => a.type === 'clear')) {
          itemsRef.current = [];
          activeIdxRef.current = 0;
          setHasInk(false);
          const filtered = actions.filter((a) => a.type !== 'clear');
          if (filtered.length === 0) {
            if (!inlinePenRef.current && orbModeRef.current === 'active') {
              orbModeRef.current = 'returning';
            }
            return;
          }
          actions = filtered;
        }

        const mapped: AnimItem[] = actions.map((action) => ({
          action,
          progress: 0,
          textProgress: 0,
          done: false,
        }));

        if (append && itemsRef.current.length > 0) {
          itemsRef.current = [...itemsRef.current, ...mapped];
        } else {
          itemsRef.current = mapped;
          activeIdxRef.current = 0;
        }

        idleAfterDoneMsRef.current = 0;
        launchOrbIfDocked();
        setHasInk(itemsRef.current.length > 0);
      },
      () => {
        itemsRef.current = [];
        activeIdxRef.current = 0;
        sparksRef.current = [];
        setHasInk(false);
        if (!inlinePenRef.current && orbModeRef.current === 'active') {
          orbModeRef.current = 'returning';
        }
      }
    );

    const unsubPen = subscribeInlinePenPosition((state) => {
      const prev = inlinePenRef.current;
      inlinePenRef.current = state;

      if (state) {
        if (!prev) {
          launchOrbIfDocked();
        } else {
          orbModeRef.current = 'active';
          setTopOrbDetached(true);
        }
        if (state.sparkBurst && (!prev || !prev.sparkBurst)) {
          for (let i = 0; i < 14; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 1.0 + Math.random() * 2.2;
            sparksRef.current.push({
              x: state.x,
              y: state.y,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              life: 0,
              maxLife: 18 + Math.random() * 12,
              color: Math.random() > 0.4 ? '#78ffe2' : '#e6fffa',
              size: 1.0 + Math.random() * 1.4,
            });
          }
        }
      } else if (prev && itemsRef.current.length === 0) {
        orbModeRef.current = 'returning';
      }
    });

    return () => {
      unsubDraw();
      unsubPen();
      setTopOrbDetached(false);
    };
  }, []);

  // Allow Escape key to clear UI ink cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && itemsRef.current.length > 0) {
        clearUiDraw();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Resize backing store cleanly at Retina DPR
  useEffect(() => {
    const updateSize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  useEffect(() => {
    let animId = 0;
    let lastTime = performance.now();

    const drawDoubleStrokePath = (
      ctx: CanvasRenderingContext2D,
      color: string,
      drawFn: () => void
    ) => {
      ctx.save();
      for (let pass = 0; pass < 2; pass++) {
        ctx.beginPath();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (pass === 0) {
          ctx.lineWidth = 4.5;
          ctx.strokeStyle = 'rgba(3, 28, 32, 0.72)';
        } else {
          ctx.lineWidth = 2.1;
          ctx.strokeStyle = color;
          ctx.shadowColor = color;
          ctx.shadowBlur = 9;
        }
        drawFn();
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawLoop = (
      ctx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      rx: number,
      ry: number,
      progress: number,
      color: string
    ) => {
      const segments = 52;
      const totalSteps = Math.max(1, Math.floor(segments * 1.13 * progress));
      let tipX = cx;
      let tipY = cy - ry;

      drawDoubleStrokePath(ctx, color, () => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        for (let i = 0; i <= totalSteps; i++) {
          const u = i / segments;
          const angle = u * Math.PI * 2 - Math.PI / 2;
          const wobble = Math.sin(angle * 2) * 1.4 + Math.cos(angle * 3) * 0.75;
          const drift = u > 1 ? (u - 1) * 7 : 0;
          const rawPx = cx + (rx + wobble + drift) * Math.cos(angle);
          const rawPy = cy + (ry + wobble * 0.65 + drift * 0.45) * Math.sin(angle);
          const px = Math.max(6, Math.min(vw - 6, rawPx));
          const py = Math.max(6, Math.min(vh - 6, rawPy));
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
          tipX = px;
          tipY = py;
        }
      });

      return { tipX, tipY };
    };

    const drawClampedLabel = (
      ctx: CanvasRenderingContext2D,
      text: string,
      anchorX: number,
      anchorY: number,
      w: number,
      h: number,
      color: string,
      charCount?: number
    ) => {
      const visible = charCount !== undefined ? text.slice(0, charCount) : text;
      if (!visible) return { endX: anchorX, endY: anchorY };

      ctx.save();
      ctx.font = `600 23px ${HAND_FONT}`;
      ctx.textBaseline = 'middle';
      const fullW = ctx.measureText(text).width;
      const pad = 16;
      const x = Math.max(pad, Math.min(w - fullW - pad - 18, anchorX));
      const y = Math.max(24, Math.min(h - 24, anchorY));

      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(3, 12, 20, 0.85)';
      ctx.strokeText(visible, x, y);

      ctx.fillStyle = color;
      ctx.shadowColor = 'rgba(120, 255, 226, 0.35)';
      ctx.shadowBlur = 6;
      ctx.fillText(visible, x, y);

      const visW = ctx.measureText(visible).width;
      ctx.restore();
      return { endX: x + visW, endY: y };
    };

    const render = (time: number) => {
      const dtMs = Math.min(40, Math.max(4, time - lastTime));
      const dtFactor = dtMs / 16.667;
      lastTime = time;

      const canvas = canvasRef.current;
      if (!canvas) {
        animId = requestAnimationFrame(render);
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        animId = requestAnimationFrame(render);
        return;
      }

      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const items = itemsRef.current;
      const inlinePen = inlinePenRef.current;

      // Skip all work if completely docked and idle with zero ink
      if (items.length === 0 && !inlinePen && orbModeRef.current === 'docked' && sparksRef.current.length === 0) {
        animId = requestAnimationFrame(render);
        return;
      }

      let activePenPos: { x: number; y: number; writing: boolean } | null = null;
      let uiItemsDone = true;

      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const isCurrent = idx === activeIdxRef.current;
        if (idx > activeIdxRef.current) break;

        const a = item.action;
        const color = a.color || '#78ffe2';
        const targetRect = resolveUiTargetRect(a.target);

        if (isCurrent && !item.done) {
          uiItemsDone = false;
          if (item.progress < 1) {
            item.progress = Math.min(1, item.progress + (dtMs / 1000) * 1.85);
          } else if (a.text && item.textProgress < a.text.length) {
            item.textProgress = Math.min(a.text.length, item.textProgress + (dtMs / 1000) * 38);
          } else {
            item.done = true;
            if (activeIdxRef.current < items.length - 1) {
              activeIdxRef.current += 1;
            }
          }
        } else if (!item.done) {
          uiItemsDone = false;
        }

        if (a.type === 'circle') {
          const cx = targetRect
            ? targetRect.left + targetRect.width / 2
            : ((a.xPct ?? 50) / 100) * w;
          const cy = targetRect
            ? targetRect.top + targetRect.height / 2
            : ((a.yPct ?? 50) / 100) * h;
          const isCompactControl = Boolean(targetRect && targetRect.height < 52);
          const rx = targetRect ? targetRect.width / 2 + (isCompactControl ? 8 : 12) : 48;
          const ry = targetRect ? targetRect.height / 2 + (isCompactControl ? 5 : 9) : 26;

          const { tipX, tipY } = drawLoop(ctx, cx, cy, rx, ry, item.progress, color);
          if (isCurrent && item.progress < 1) {
            activePenPos = { x: tipX, y: tipY, writing: true };
          }

          if (a.text && item.progress >= 1) {
            const preferRight = cx + rx + 180 < w;
            const lx = preferRight ? cx + rx + 14 : Math.max(16, cx - rx);
            const ly = preferRight ? cy : cy + ry + 22;
            const { endX, endY } = drawClampedLabel(
              ctx,
              a.text,
              lx,
              ly,
              w,
              h,
              color,
              Math.floor(item.textProgress)
            );
            if (isCurrent && item.textProgress < a.text.length) {
              activePenPos = { x: endX, y: endY, writing: true };
            }
          }
        } else if (a.type === 'underline') {
          const left = targetRect ? targetRect.left - 4 : ((a.xPct ?? 40) / 100) * w;
          const right = targetRect ? targetRect.right + 4 : left + 140;
          const y = targetRect ? targetRect.bottom + 4 : ((a.yPct ?? 50) / 100) * h;

          const segs = 20;
          let tipX = left;
          let tipY = y;
          drawDoubleStrokePath(ctx, color, () => {
            for (let i = 0; i <= segs; i++) {
              const u = (i / segs) * item.progress;
              const px = left + (right - left) * u;
              const py = y + Math.sin(u * Math.PI * 3) * 2.2;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
              tipX = px;
              tipY = py;
            }
          });
          if (isCurrent && item.progress < 1) {
            activePenPos = { x: tipX, y: tipY, writing: true };
          }

          if (a.text && item.progress >= 1) {
            const { endX, endY } = drawClampedLabel(
              ctx,
              a.text,
              left,
              y + 20,
              w,
              h,
              color,
              Math.floor(item.textProgress)
            );
            if (isCurrent && item.textProgress < a.text.length) {
              activePenPos = { x: endX, y: endY, writing: true };
            }
          }
        } else if (a.type === 'arrow') {
          const toX = targetRect
            ? targetRect.left + targetRect.width / 2
            : ((a.xPct ?? 60) / 100) * w;
          const toY = targetRect
            ? targetRect.top + targetRect.height / 2
            : ((a.yPct ?? 50) / 100) * h;

          const fromRect = resolveUiTargetRect(a.fromTarget);
          const fromX = fromRect
            ? fromRect.left + fromRect.width / 2
            : a.fromXPct !== undefined
              ? (a.fromXPct / 100) * w
              : Math.min(w - 60, toX + 120);
          const fromY = fromRect
            ? fromRect.top + fromRect.height / 2
            : a.fromYPct !== undefined
              ? (a.fromYPct / 100) * h
              : Math.max(40, toY - 70);

          const angle = Math.atan2(toY - fromY, toX - fromX);
          const endOffset = targetRect ? Math.min(targetRect.width, targetRect.height) * 0.55 + 8 : 8;
          const tipEndX = toX - Math.cos(angle) * endOffset;
          const tipEndY = toY - Math.sin(angle) * endOffset;
          const ctrlX = (fromX + tipEndX) / 2 + (tipEndY - fromY) * 0.18;
          const ctrlY = (fromY + tipEndY) / 2 - (tipEndX - fromX) * 0.18;

          const tMax = item.progress;
          let tipX = fromX;
          let tipY = fromY;

          drawDoubleStrokePath(ctx, color, () => {
            const steps = 28;
            const maxStep = Math.max(1, Math.floor(steps * tMax));
            for (let i = 0; i <= maxStep; i++) {
              const t = i / steps;
              const px = (1 - t) * (1 - t) * fromX + 2 * (1 - t) * t * ctrlX + t * t * tipEndX;
              const py = (1 - t) * (1 - t) * fromY + 2 * (1 - t) * t * ctrlY + t * t * tipEndY;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
              tipX = px;
              tipY = py;
            }
            if (tMax > 0.92) {
              const headAngle = Math.atan2(tipEndY - ctrlY, tipEndX - ctrlX);
              const headLen = 11;
              ctx.moveTo(tipEndX, tipEndY);
              ctx.lineTo(
                tipEndX - headLen * Math.cos(headAngle - Math.PI / 6),
                tipEndY - headLen * Math.sin(headAngle - Math.PI / 6)
              );
              ctx.moveTo(tipEndX, tipEndY);
              ctx.lineTo(
                tipEndX - headLen * Math.cos(headAngle + Math.PI / 6),
                tipEndY - headLen * Math.sin(headAngle + Math.PI / 6)
              );
            }
          });

          if (isCurrent && item.progress < 1) {
            activePenPos = { x: tipX, y: tipY, writing: true };
          }
          if (a.text && item.progress >= 1) {
            const { endX, endY } = drawClampedLabel(
              ctx,
              a.text,
              fromX - 10,
              fromY - 18,
              w,
              h,
              color,
              Math.floor(item.textProgress)
            );
            if (isCurrent && item.textProgress < a.text.length) {
              activePenPos = { x: endX, y: endY, writing: true };
            }
          }
        } else if (a.type === 'write') {
          const textLines = (a.text || '').split('\n').filter(Boolean);
          const baseX = targetRect ? targetRect.right + 18 : ((a.xPct ?? 35) / 100) * w;
          const baseY = targetRect ? targetRect.top + targetRect.height / 2 : ((a.yPct ?? 35) / 100) * h;

          item.progress = 1;
          let charsLeft = Math.floor(item.textProgress);
          let lastLineX = baseX;
          let lastLineY = baseY;
          let maxW = 60;

          textLines.forEach((line, lIdx) => {
            const take = Math.max(0, Math.min(line.length, charsLeft));
            charsLeft -= line.length;
            if (take > 0) {
              const ly = baseY + lIdx * 32;
              const { endX, endY } = drawClampedLabel(ctx, line, baseX, ly, w, h, color, take);
              lastLineX = endX;
              lastLineY = endY;
              maxW = Math.max(maxW, endX - baseX);
            }
          });

          if (isCurrent && item.textProgress < (a.text || '').length) {
            activePenPos = { x: lastLineX, y: lastLineY, writing: true };
          } else if (a.circle && item.done) {
            drawLoop(
              ctx,
              Math.min(w - maxW / 2 - 20, Math.max(maxW / 2 + 20, baseX + maxW / 2)),
              baseY + ((textLines.length - 1) * 32) / 2,
              maxW / 2 + 16,
              textLines.length * 16 + 6,
              1,
              color
            );
          }
        }
      }

      // Priority: UI-wide active pen, else inline chat OrbMathScribe pen
      const desiredPen = activePenPos || inlinePen;

      if (desiredPen) {
        orbModeRef.current = 'active';
        setTopOrbDetached(true);

        const offsetX = desiredPen.writing ? 14 : 4;
        const offsetY = desiredPen.writing ? -14 : 0;
        const targetX = desiredPen.x + offsetX;
        const targetY = desiredPen.y + offsetY;

        const k = 0.25 * dtFactor;
        const damp = Math.pow(0.7, dtFactor);
        orbVelRef.current.vx = (orbVelRef.current.vx + (targetX - orbPosRef.current.x) * k) * damp;
        orbVelRef.current.vy = (orbVelRef.current.vy + (targetY - orbPosRef.current.y) * k) * damp;
        orbPosRef.current.x += orbVelRef.current.vx * dtFactor;
        orbPosRef.current.y += orbVelRef.current.vy * dtFactor;

        const targetRadius = desiredPen.writing ? 16.5 : 19.0;
        orbRadiusRef.current += (targetRadius - orbRadiusRef.current) * 0.14 * dtFactor;

        if (desiredPen.writing) {
          if (Math.random() > 0.45) {
            const angle = Math.random() * Math.PI * 2;
            sparksRef.current.push({
              x: desiredPen.x,
              y: desiredPen.y,
              vx: Math.cos(angle) * 1.1,
              vy: Math.sin(angle) * 1.1 - 0.25,
              life: 0,
              maxLife: 14,
              color: '#78ffe2',
              size: 0.95,
            });
          }

          // Subtle laser beam connecting geodesic orb to active pen stroke
          ctx.save();
          ctx.strokeStyle = 'rgba(120, 255, 226, 0.35)';
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(orbPosRef.current.x, orbPosRef.current.y);
          ctx.lineTo(desiredPen.x, desiredPen.y);
          ctx.stroke();
          ctx.restore();
        }
      } else if (items.length > 0 && uiItemsDone) {
        idleAfterDoneMsRef.current += dtMs;
        if (idleAfterDoneMsRef.current > 700) {
          orbModeRef.current = 'returning';
        }
      } else if (!inlinePen && items.length === 0 && orbModeRef.current === 'active') {
        orbModeRef.current = 'returning';
      }

      // Smooth fly-back to top dock & redock
      if (orbModeRef.current === 'returning') {
        const dockRect = resolveUiTargetRect('jarvis-orb');
        const dockX = dockRect && dockRect.width > 0 ? dockRect.left + dockRect.width / 2 : w * 0.5 + 106;
        const dockY = dockRect && dockRect.height > 0 ? dockRect.top + dockRect.height / 2 : 44;

        const dx = dockX - orbPosRef.current.x;
        const dy = dockY - orbPosRef.current.y;
        const dist = Math.hypot(dx, dy);

        orbPosRef.current.x += dx * 0.16 * dtFactor;
        orbPosRef.current.y += dy * 0.16 * dtFactor;
        orbRadiusRef.current += (21.6 - orbRadiusRef.current) * 0.15 * dtFactor;

        if (dist < 4.5) {
          orbModeRef.current = 'docked';
          setTopOrbDetached(false);
        }
      }

      // Draw fading sparks
      for (let i = sparksRef.current.length - 1; i >= 0; i--) {
        const sp = sparksRef.current[i];
        sp.x += sp.vx * dtFactor;
        sp.y += sp.vy * dtFactor;
        sp.life += dtFactor;
        const alpha = Math.max(0, 1 - sp.life / sp.maxLife);
        if (alpha <= 0) {
          sparksRef.current.splice(i, 1);
          continue;
        }
        ctx.fillStyle = sp.color;
        ctx.globalAlpha = alpha * 0.78;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.size * alpha, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Draw the EXACT Jarvis Geodesic Core Orb when flying / writing / returning
      if (orbModeRef.current !== 'docked') {
        drawJarvisCoreOrb(
          ctx,
          orbPosRef.current.x,
          orbPosRef.current.y,
          orbRadiusRef.current,
          time * 0.001,
          1
        );
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="fixed inset-0 pointer-events-none z-50"
      />
      {hasInk && (
        <button
          type="button"
          onClick={() => clearUiDraw()}
          title="Clear Jarvis UI ink (Esc)"
          className="fixed top-4 right-5 z-50 flex items-center gap-1.5 rounded-full border border-[#78ffe2]/35 bg-[#05101b]/85 backdrop-blur-md px-3 py-1 font-mono text-[11px] text-[#78ffe2] shadow-[0_0_16px_rgba(120,255,226,0.2)] hover:bg-[#0b1f33] transition-all cursor-pointer animate-in fade-in duration-150"
        >
          <X className="h-3 w-3" />
          <span>Clear ink</span>
        </button>
      )}
    </>
  );
}
