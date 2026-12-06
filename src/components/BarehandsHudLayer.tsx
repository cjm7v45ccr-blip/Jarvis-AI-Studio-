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

type MapSurfaceKind = 'leaflet' | 'holomap' | null;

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
  mapSurface: MapSurfaceKind;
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

function detectMapSurface(el: Element | null): MapSurfaceKind {
  if (!el) return null;
  // Let buttons, inputs, sidebar overlays, popups, and interactive controls receive normal clicks
  if (el.closest('button, a, input, textarea, select, aside, [role="button"], .leaflet-popup, .jarvis-glass')) {
    // Special case: HolographicWorldMap root itself has jarvis-glass, so allow SVG stage inside it
    const holoSvg = el.closest('[data-jarvis-holo-map] svg');
    if (holoSvg && !el.closest('button')) return 'holomap';
    return null;
  }
  if (el.closest('.leaflet-container')) return 'leaflet';
  if (el.closest('[data-jarvis-holo-map] svg')) return 'holomap';
  return null;
}

function dispatchMapEvent(
  surface: MapSurfaceKind,
  detail: {
    type: 'pan' | 'zoom' | 'tap';
    dx?: number;
    dy?: number;
    delta?: number;
    clientX?: number;
    clientY?: number;
  }
) {
  if (!surface) return;
  const eventName = surface === 'leaflet' ? 'jarvis-barehands-map' : 'jarvis-barehands-holomap';
  window.dispatchEvent(new CustomEvent(eventName, { detail }));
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
  const twoHandZoomRef = useRef<{
    active: boolean;
    surface: MapSurfaceKind;
    lastDist: number;
    midX: number;
    midY: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }>({
    active: false,
    surface: null,
    lastDist: 0,
    midX: 0,
    midY: 0,
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 0,
  });
  const lastMpTsRef = useRef<number>(0);
  const lastDetectWallRef = useRef<number>(0);

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [gestureLabel, setGestureLabel] = useState<string>('SHOW HAND');
  const [overMap, setOverMap] = useState<boolean>(false);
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
                  if (old?.pinched && old.dragTarget && !old.mapSurface) {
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
              let anyHandOverMap = false;

              // First pass: update tracked hand positions & pose states
              const prevPinchedStates: boolean[] = [];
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
                    mapSurface: null,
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
                prevPinchedStates[idx] = wasPinched;
                const nextPinched = wasPinched ? pinchRatio < 0.62 : pinchRatio < 0.48;
                hand.pinched = nextPinched;
                hand.scrollMode = isScrollPose && !nextPinched;

                const elUnder = document.elementFromPoint(hand.x, hand.y);
                const surfaceNow = detectMapSurface(elUnder);
                if (surfaceNow) anyHandOverMap = true;
                if (nextPinched && !wasPinched) {
                  hand.mapSurface = surfaceNow;
                }
              });

              // Check for Two-Hand Pinch-to-Zoom over a map (Iron Man spread / squeeze gesture)
              const h0 = handsRef.current.get(0);
              const h1 = handsRef.current.get(1);
              const bothPinchedOnMap = Boolean(
                h0 &&
                  h1 &&
                  h0.pinched &&
                  h1.pinched &&
                  (h0.mapSurface || h1.mapSurface || detectMapSurface(document.elementFromPoint((h0.x + h1.x) * 0.5, (h0.y + h1.y) * 0.5)))
              );

              if (bothPinchedOnMap && h0 && h1) {
                const surface =
                  h0.mapSurface ||
                  h1.mapSurface ||
                  detectMapSurface(document.elementFromPoint((h0.x + h1.x) * 0.5, (h0.y + h1.y) * 0.5));
                const dist = Math.hypot(h1.x - h0.x, h1.y - h0.y);
                const midX = (h0.x + h1.x) * 0.5;
                const midY = (h0.y + h1.y) * 0.5;
                const tz = twoHandZoomRef.current;

                if (!tz.active) {
                  tz.active = true;
                  tz.surface = surface;
                  tz.lastDist = dist;
                  soundFx.play('hud_click');
                } else {
                  const deltaPx = dist - tz.lastDist;
                  if (Math.abs(deltaPx) > 1.5) {
                    dispatchMapEvent(surface, {
                      type: 'zoom',
                      delta: deltaPx * 0.011,
                      clientX: midX,
                      clientY: midY,
                    });
                    tz.lastDist = dist;
                  }
                  // Simultaneous gentle midpoint pan while two-hand zooming
                  const mdx = midX - tz.midX;
                  const mdy = midY - tz.midY;
                  if (Math.abs(mdx) > 1 || Math.abs(mdy) > 1) {
                    dispatchMapEvent(surface, {
                      type: 'pan',
                      dx: mdx * 0.8,
                      dy: mdy * 0.8,
                      clientX: midX,
                      clientY: midY,
                    });
                  }
                }
                tz.midX = midX;
                tz.midY = midY;
                tz.x1 = h0.x;
                tz.y1 = h0.y;
                tz.x2 = h1.x;
                tz.y2 = h1.y;

                h0.lastX = h0.x;
                h0.lastY = h0.y;
                h1.lastX = h1.x;
                h1.lastY = h1.y;
                // Mark down positions far apart so releasing from two-hand zoom never fires an accidental tap
                h0.downX = -9999;
                h1.downX = -9999;
                activeLabel = 'ZOOMING MAP';
                anyHandOverMap = true;
              } else {
                twoHandZoomRef.current.active = false;

                // Single-hand interaction pass
                landmarksList.forEach((_, idx) => {
                  const hand = handsRef.current.get(idx);
                  if (!hand) return;
                  const wasPinched = prevPinchedStates[idx] ?? false;
                  const nextPinched = hand.pinched;
                  const dx = hand.x - hand.lastX;
                  const dy = hand.y - hand.lastY;

                  if (hand.scrollMode) {
                    const elUnder = document.elementFromPoint(hand.x, hand.y);
                    const surface = detectMapSurface(elUnder);
                    if (surface) {
                      activeLabel = 'ZOOMING MAP';
                      anyHandOverMap = true;
                      if (Math.abs(dy) > 0.8) {
                        dispatchMapEvent(surface, {
                          type: 'zoom',
                          delta: -dy * 0.02,
                          clientX: hand.x,
                          clientY: hand.y,
                        });
                      }
                    } else {
                      activeLabel = 'SCROLLING';
                      const scroller = findScrollableAncestor(elUnder);
                      if (scroller) {
                        scroller.scrollTop -= dy * 2.2;
                        scroller.scrollLeft -= dx * 1.6;
                      }
                    }
                  } else if (nextPinched && !wasPinched) {
                    hand.downX = hand.x;
                    hand.downY = hand.y;
                    hand.downAt = now;
                    const el = document.elementFromPoint(hand.x, hand.y);
                    hand.dragTarget = el;
                    hand.mapSurface = detectMapSurface(el);
                    if (hand.mapSurface) {
                      activeLabel = 'GRABBED MAP';
                      anyHandOverMap = true;
                      hand.scrollTarget = null;
                    } else {
                      activeLabel = 'PINCH';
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
                    }
                  } else if (nextPinched && wasPinched) {
                    if (hand.mapSurface) {
                      activeLabel = 'PANNING MAP';
                      anyHandOverMap = true;
                      dispatchMapEvent(hand.mapSurface, {
                        type: 'pan',
                        dx: dx * 1.45,
                        dy: dy * 1.45,
                        clientX: hand.x,
                        clientY: hand.y,
                      });
                    } else {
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
                    }
                  } else if (!nextPinched && wasPinched) {
                    const moved = Math.hypot(hand.x - hand.downX, hand.y - hand.downY);
                    if (hand.mapSurface) {
                      if (moved < 24 && now - hand.downAt < 650) {
                        soundFx.play('target_lock');
                        dispatchMapEvent(hand.mapSurface, {
                          type: 'tap',
                          clientX: hand.x,
                          clientY: hand.y,
                        });
                      }
                    } else {
                      hand.dragTarget?.dispatchEvent(
                        new PointerEvent('pointerup', {
                          bubbles: true,
                          clientX: hand.x,
                          clientY: hand.y,
                          pointerId: idx + 10,
                        })
                      );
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
                    }
                    hand.dragTarget = null;
                    hand.scrollTarget = null;
                    hand.mapSurface = null;
                  }

                  hand.lastX = hand.x;
                  hand.lastY = hand.y;
                });
              }

              setGestureLabel(activeLabel);
              const mapDomPresent = Boolean(document.querySelector('.leaflet-container'));
              setOverMap(anyHandOverMap || mapDomPresent);
            }
          }

          if (canvas) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
              const curAccent = accentRef.current;
              ctx.clearRect(0, 0, vw, vh);

              // Draw two-hand holographic zoom caliper when zooming map
              const tz = twoHandZoomRef.current;
              if (tz.active) {
                ctx.save();
                ctx.strokeStyle = curAccent;
                ctx.globalAlpha = 0.85;
                ctx.lineWidth = 2;
                ctx.setLineDash([6, 6]);
                ctx.beginPath();
                ctx.moveTo(tz.x1, tz.y1);
                ctx.lineTo(tz.x2, tz.y2);
                ctx.stroke();
                ctx.setLineDash([]);

                ctx.beginPath();
                ctx.arc(tz.midX, tz.midY, 16, 0, Math.PI * 2);
                ctx.strokeStyle = '#34d399';
                ctx.lineWidth = 2;
                ctx.stroke();

                ctx.beginPath();
                ctx.arc(tz.midX, tz.midY, 3.5, 0, Math.PI * 2);
                ctx.fillStyle = '#ffffff';
                ctx.fill();
                ctx.restore();
              }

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
      twoHandZoomRef.current.active = false;
      lastMpTsRef.current = 0;
      lastDetectWallRef.current = 0;
    };
  }, [active]);

  if (!active) return null;

  return (
    <>
      {/* Live PiP Camera Preview above the status pill (always above Leaflet map panes) */}
      <div
        style={{ borderColor: `${accent}55` }}
        className={`fixed bottom-14 z-[9910] overflow-hidden rounded-xl border bg-black/80 shadow-2xl transition-all duration-200 ${
          overMap ? 'right-20' : 'right-5'
        } ${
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

      {/* Transparent Hand Skeleton + Cursor Canvas over every tab including Maps */}
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-[9900]" />

      {/* Compact Floating Status Pill */}
      <div
        style={{ borderColor: `${accent}55` }}
        className={`fixed bottom-4 z-[9915] flex items-center gap-2 rounded-full border bg-[#060d18]/92 px-3 py-1.5 font-mono text-[10px] text-slate-200 backdrop-blur-xl shadow-lg transition-all duration-200 ${
          overMap ? 'right-20' : 'right-5'
        }`}
      >
        <Hand className="h-3.5 w-3.5" style={{ color: accent }} />
        <span>
          {status === 'loading'
            ? 'LOADING HANDS...'
            : status === 'error'
              ? errorMsg || 'CAMERA UNAVAILABLE'
              : overMap
                ? `HANDS · ${gestureLabel} · PINCH PAN · 2-FINGER / 2-HAND ZOOM`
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
