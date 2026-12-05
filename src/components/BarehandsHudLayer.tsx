import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Hand, X } from 'lucide-react';
import {
  loadHandLandmarker,
  type HandLandmark,
  type HandLandmarkerInstance,
} from '../engine/barehandsEngine';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';
import { soundFx } from '../engine/soundFx';

interface BarehandsHudLayerProps {
  active: boolean;
  persona: HudPersona;
  onClose: () => void;
}

interface TrackedHand {
  x: number;
  y: number;
  pinched: boolean;
  scrollMode: boolean;
  landmarks: HandLandmark[];
  downX: number;
  downY: number;
  lastX: number;
  lastY: number;
  downAt: number;
  dragTarget: Element | null;
  scrollTarget: HTMLElement | null;
}

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

function findScrollableAncestor(el: Element | null): HTMLElement | null {
  let cur: HTMLElement | null = el instanceof HTMLElement ? el : el?.parentElement ?? null;
  while (cur && cur !== document.body) {
    const style = window.getComputedStyle(cur);
    const canScrollY =
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      cur.scrollHeight > cur.clientHeight + 2;
    const canScrollX =
      (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
      cur.scrollWidth > cur.clientWidth + 2;
    if (canScrollY || canScrollX) return cur;
    cur = cur.parentElement;
  }
  return document.scrollingElement as HTMLElement | null;
}

function isFingerExtended(lms: HandLandmark[], tipIdx: number, mcpIdx: number): boolean {
  const wrist = lms[0];
  const tipDist = Math.hypot(lms[tipIdx].x - wrist.x, lms[tipIdx].y - wrist.y);
  const mcpDist = Math.hypot(lms[mcpIdx].x - wrist.x, lms[mcpIdx].y - wrist.y);
  return mcpDist > 0 && tipDist / mcpDist > 1.35;
}

export function BarehandsHudLayer({ active, persona, onClose }: BarehandsHudLayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const handsRef = useRef<Map<number, TrackedHand>>(new Map());
  const lastMpTsRef = useRef<number>(0);
  const lastDetectWallRef = useRef<number>(0);

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [gestureLabel, setGestureLabel] = useState<string>('SHOW HAND');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [showCameraFeed, setShowCameraFeed] = useState(true);

  const theme = getHudTheme(persona);
  const accent = theme.accent;
  const accentRef = useRef(accent);
  accentRef.current = accent;

  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    let rafId = 0;
    let stream: MediaStream | null = null;
    let landmarker: HandLandmarkerInstance | null = null;

    async function start() {
      try {
        setStatus('loading');
        setErrorMsg('');

        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera API unavailable');
        }

        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 60, min: 30 },
            facingMode: 'user',
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          video.muted = true;
          video.playsInline = true;
          await new Promise<void>((resolve) => {
            if (video.readyState >= 2) {
              resolve();
              return;
            }
            const onReady = () => {
              video.removeEventListener('loadeddata', onReady);
              resolve();
            };
            video.addEventListener('loadeddata', onReady);
            window.setTimeout(resolve, 1500);
          });
          await video.play().catch(() => {});
        }

        landmarker = await loadHandLandmarker();
        if (cancelled) return;
        setStatus('ready');

        const loop = (now: number) => {
          if (cancelled) return;
          const v = videoRef.current;
          const canvas = canvasRef.current;
          const vw = window.innerWidth;
          const vh = window.innerHeight;

          if (canvas && (canvas.width !== vw || canvas.height !== vh)) {
            canvas.width = vw;
            canvas.height = vh;
          }

          if (v && v.readyState >= 2 && v.videoWidth > 0 && landmarker) {
            if (now - lastDetectWallRef.current >= 16) {
              lastDetectWallRef.current = now;
              const mpTs = Math.max(lastMpTsRef.current + 1, Math.floor(now));
              lastMpTsRef.current = mpTs;
              let landmarksList: HandLandmark[][] = [];
              try {
                const res = landmarker.detectForVideo(v, mpTs);
                landmarksList = res?.landmarks ?? [];
              } catch (detErr) {
                console.warn('[Barehands] detectForVideo error:', detErr);
                landmarksList = [];
              }

              for (const key of Array.from(handsRef.current.keys())) {
                if (key >= landmarksList.length) {
                  const old = handsRef.current.get(key);
                  if (old?.pinched && old.dragTarget) {
                    old.dragTarget.dispatchEvent(
                      new PointerEvent('pointerup', {
                        bubbles: true,
                        clientX: old.x,
                        clientY: old.y,
                        pointerId: key + 10,
                      })
                    );
                  }
                  handsRef.current.delete(key);
                }
              }

              let activeLabel = landmarksList.length > 0 ? 'TRACKING' : 'SHOW HAND';

              landmarksList.forEach((lms, idx) => {
                if (!lms || lms.length < 21) return;
                const tip = { x: (1 - lms[8].x) * vw, y: lms[8].y * vh };
                const thumb = { x: (1 - lms[4].x) * vw, y: lms[4].y * vh };
                const span = Math.hypot(lms[0].x - lms[9].x, lms[0].y - lms[9].y) || 0.1;
                const gap = Math.hypot(lms[4].x - lms[8].x, lms[4].y - lms[8].y);
                const pinchRatio = gap / span;

                const targetX = (tip.x + thumb.x) * 0.5;
                const targetY = (tip.y + thumb.y) * 0.5;

                let hand = handsRef.current.get(idx);
                if (!hand) {
                  hand = {
                    x: targetX,
                    y: targetY,
                    pinched: false,
                    scrollMode: false,
                    landmarks: lms,
                    downX: targetX,
                    downY: targetY,
                    lastX: targetX,
                    lastY: targetY,
                    downAt: now,
                    dragTarget: null,
                    scrollTarget: null,
                  };
                  handsRef.current.set(idx, hand);
                }

                hand.x += (targetX - hand.x) * 0.45;
                hand.y += (targetY - hand.y) * 0.45;
                hand.landmarks = lms;

                const indexUp = isFingerExtended(lms, 8, 5);
                const middleUp = isFingerExtended(lms, 12, 9);
                const ringUp = isFingerExtended(lms, 16, 13);
                const pinkyUp = isFingerExtended(lms, 20, 17);
                const isScrollPose = indexUp && middleUp && !ringUp && !pinkyUp && pinchRatio > 0.55;

                const wasPinched = hand.pinched;
                const nextPinched = wasPinched ? pinchRatio < 0.62 : pinchRatio < 0.48;
                hand.pinched = nextPinched;
                hand.scrollMode = isScrollPose && !nextPinched;

                const dx = hand.x - hand.lastX;
                const dy = hand.y - hand.lastY;

                if (hand.scrollMode) {
                  activeLabel = 'SCROLLING';
                  const scroller = findScrollableAncestor(document.elementFromPoint(hand.x, hand.y));
                  if (scroller) {
                    scroller.scrollTop -= dy * 2.2;
                    scroller.scrollLeft -= dx * 1.6;
                  }
                } else if (nextPinched && !wasPinched) {
                  activeLabel = 'PINCH';
                  hand.downX = hand.x;
                  hand.downY = hand.y;
                  hand.downAt = now;
                  const el = document.elementFromPoint(hand.x, hand.y);
                  hand.dragTarget = el;
                  const isInteractiveControl = Boolean(el?.closest('button, a, input, textarea, select'));
                  hand.scrollTarget = isInteractiveControl ? null : findScrollableAncestor(el);
                  el?.dispatchEvent(
                    new PointerEvent('pointerdown', {
                      bubbles: true,
                      clientX: hand.x,
                      clientY: hand.y,
                      pointerId: idx + 10,
                    })
                  );
                } else if (nextPinched && wasPinched) {
                  activeLabel = 'DRAGGING';
                  if (hand.scrollTarget && Math.hypot(hand.x - hand.downX, hand.y - hand.downY) > 10) {
                    hand.scrollTarget.scrollTop -= dy * 1.6;
                    hand.scrollTarget.scrollLeft -= dx * 1.2;
                  } else {
                    hand.dragTarget?.dispatchEvent(
                      new PointerEvent('pointermove', {
                        bubbles: true,
                        clientX: hand.x,
                        clientY: hand.y,
                        pointerId: idx + 10,
                      })
                    );
                  }
                } else if (!nextPinched && wasPinched) {
                  hand.dragTarget?.dispatchEvent(
                    new PointerEvent('pointerup', {
                      bubbles: true,
                      clientX: hand.x,
                      clientY: hand.y,
                      pointerId: idx + 10,
                    })
                  );
                  const moved = Math.hypot(hand.x - hand.downX, hand.y - hand.downY);
                  if (moved < 24 && now - hand.downAt < 650) {
                    const el = document.elementFromPoint(hand.x, hand.y);
                    const clickable = el?.closest(
                      'button, a, input, textarea, [role="button"], path'
                    ) as HTMLElement | null;
                    if (clickable) {
                      soundFx.play('target_lock');
                      if (clickable instanceof HTMLInputElement || clickable instanceof HTMLTextAreaElement) {
                        clickable.focus();
                      }
                      clickable.click();
                    }
                  }
                  hand.dragTarget = null;
                  hand.scrollTarget = null;
                }

                hand.lastX = hand.x;
                hand.lastY = hand.y;
              });

              setGestureLabel(activeLabel);
            }
          }

          if (canvas) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
              const curAccent = accentRef.current;
              ctx.clearRect(0, 0, vw, vh);
              handsRef.current.forEach((hand) => {
                const lms = hand.landmarks;
                if (lms && lms.length >= 21) {
                  ctx.strokeStyle = hand.pinched ? '#34d399' : hand.scrollMode ? '#fbbf24' : curAccent;
                  ctx.globalAlpha = 0.75;
                  ctx.lineWidth = 1.8;
                  for (const [a, b] of HAND_CONNECTIONS) {
                    const p1 = lms[a];
                    const p2 = lms[b];
                    ctx.beginPath();
                    ctx.moveTo((1 - p1.x) * vw, p1.y * vh);
                    ctx.lineTo((1 - p2.x) * vw, p2.y * vh);
                    ctx.stroke();
                  }
                  ctx.fillStyle = curAccent;
                  ctx.globalAlpha = 0.95;
                  for (const lm of lms) {
                    ctx.beginPath();
                    ctx.arc((1 - lm.x) * vw, lm.y * vh, 3.2, 0, Math.PI * 2);
                    ctx.fill();
                  }
                }

                const ringColor = hand.pinched ? '#34d399' : hand.scrollMode ? '#fbbf24' : curAccent;
                ctx.globalAlpha = 1;
                ctx.beginPath();
                ctx.arc(hand.x, hand.y, hand.pinched ? 10 : 18, 0, Math.PI * 2);
                ctx.strokeStyle = ringColor;
                ctx.lineWidth = hand.pinched ? 2.8 : 2;
                ctx.stroke();

                ctx.beginPath();
                ctx.arc(hand.x, hand.y, 4, 0, Math.PI * 2);
                ctx.fillStyle = hand.pinched ? '#34d399' : '#ffffff';
                ctx.fill();
              });
            }
          }

          rafId = requestAnimationFrame(loop);
        };

        rafId = requestAnimationFrame(loop);
      } catch (err) {
        console.error('[Barehands] Init error:', err);
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Camera/MediaPipe error');
          setStatus('error');
        }
      }
    }

    void start();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
      handsRef.current.clear();
      lastMpTsRef.current = 0;
      lastDetectWallRef.current = 0;
    };
  }, [active]);

  if (!active) return null;

  return (
    <>
      {/* Live PiP Camera Preview in bottom-right above the pill so camera frames are always decoded & visible */}
      <div
        style={{ borderColor: `${accent}55` }}
        className={`fixed bottom-14 right-5 z-[94] overflow-hidden rounded-xl border bg-black/80 shadow-2xl transition-opacity duration-200 ${
          showCameraFeed ? 'h-24 w-36 opacity-90' : 'h-px w-px opacity-0 pointer-events-none'
        }`}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="h-full w-full object-cover -scale-x-100"
        />
      </div>

      {/* Transparent Hand Skeleton + Cursor Canvas over every tab */}
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-[90]" />

      {/* Compact Floating Status Pill */}
      <div
        style={{ borderColor: `${accent}55` }}
        className="fixed bottom-4 right-5 z-[95] flex items-center gap-2 rounded-full border bg-[#060d18]/92 px-3 py-1.5 font-mono text-[10px] text-slate-200 backdrop-blur-xl shadow-lg"
      >
        <Hand className="h-3.5 w-3.5" style={{ color: accent }} />
        <span>
          {status === 'loading'
            ? 'LOADING HANDS...'
            : status === 'error'
              ? errorMsg || 'CAMERA UNAVAILABLE'
              : `HANDS · ${gestureLabel} · PINCH CLICK · 2-FINGER SCROLL`}
        </span>
        <button
          type="button"
          onClick={() => setShowCameraFeed((v) => !v)}
          className="rounded p-0.5 text-slate-400 hover:text-white cursor-pointer"
          title={showCameraFeed ? 'Hide camera preview' : 'Show camera preview'}
        >
          {showCameraFeed ? <CameraOff className="h-3 w-3" /> : <Camera className="h-3 w-3" />}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-0.5 text-slate-400 hover:text-rose-300 cursor-pointer"
          title="Disable Barehands"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    </>
  );
}
