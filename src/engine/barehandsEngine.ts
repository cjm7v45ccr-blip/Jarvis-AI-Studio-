// Barehands Spatial Gesture Engine for J.A.R.V.I.S.
// Ported and adapted from jaredrhod/barehands (AGPL-3.0-or-later) for React + TypeScript.
// Tracks up to 2 hands via Google MediaPipe HandLandmarker and recognizes:
// - OK-sign / profile pinch (with probation & birth-speed ghost armor)
// - Quick tap (<350ms, <24px)
// - Pinch-drag move / scroll + hold-still (~1s) 3D rotate latch
// - Two-hand stretch/scale
// - Peak-velocity follow-through flick-to-throw
// - The Clap (palms together, fingers up, from apart) -> clear & center ring
// - The Claw (open -> hooked claw -> 2s strain -> snap) -> force pull
// - Explode Scrub (empty pinch dragged sideways -> 0..1 explode factor)

import { soundFx } from './soundFx';
import type { SmartUIWidget } from '../types/jarvis';

export interface HandLandmark {
  x: number;
  y: number;
  z?: number;
}

export type SpatialItemType =
  | 'ring'
  | 'orb'
  | 'card'
  | 'note'
  | 'browser'
  | 'model'
  | 'media'
  | 'widget'
  | 'screen';

export interface SpatialItem {
  id: string;
  type: SpatialItemType;
  title: string;
  subtitle?: string;
  content?: string;
  imageUrl?: string;
  smartWidget?: SmartUIWidget;
  modelKind?: 'arc_reactor' | 'turbine' | 'rover' | 'geodesic';
  hologram?: boolean;
  orbKind?: 'notes' | 'holograms' | 'tasks' | 'media' | 'actions';
  vaultItemId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  rx: number;
  ry: number;
  rz: number;
  rvy: number;
  vx: number;
  vy: number;
  flying: boolean;
  scrollY: number;
  maxScroll: number;
  explode: number; // 0..1 for 3D models
  explodeCapable?: boolean;
  // Interaction state
  grabbedBy: number[];
  mode: 'move' | 'scroll' | 'rotate' | 'stretch' | 'pinned';
  ox: number;
  oy: number;
  tapX: number;
  tapY: number;
  holdX: number;
  holdY: number;
  holdT: number;
  scroll0: number;
  grabY0: number;
  grabX0: number;
  rot0x: number;
  rot0y: number;
  stretch?: { d0: number; s0: number } | null;
  stretchT: number;
  barGrab: boolean;
  pullT: number;
  hch: number; // hover/hold charge glow 0..1
  hs: number;  // hover scale pulse
  inS: number; // materialize/exit scale
  opacity: number;
  jx: number;  // shake offset x
  jy: number;  // shake offset y
  exiting?: boolean;
  anim?:
    | { k: 'in'; t: number; d?: number }
    | { k: 'out'; t: number }
    | { k: 'present'; t: number; x0: number; y0: number; s0: number; s1: number }
    | { k: 'pull'; t: number; x0: number; y0: number; ci: number }
    | null;
  // For orbital satellites
  orbSide?: number;
  orbAng?: number;
  // For browser panes
  browserEntries?: Array<{
    id: string;
    label: string;
    sublabel?: string;
    kind: 'note' | 'model' | 'task' | 'action' | 'image';
    vaultItemId?: string;
    modelKind?: 'arc_reactor' | 'turbine' | 'rover' | 'geodesic';
    hologram?: boolean;
    content?: string;
    imageUrl?: string;
    actionPrompt?: string;
  }>;
}

export interface HandCursor {
  id: number;
  x: number;
  y: number;
  pinched: boolean;
  palmOpen: boolean;
  softOpen: boolean;
  handUp: number;
  wristX: number;
  wristY: number;
  mcpX: number;
  mcpY: number;
  history: Array<{ x: number; y: number; t: number }>;
  okEma: number;
  okPrev: boolean;
  openPrev: boolean;
  badRun: number;
  probKill: boolean;
  ghost: boolean;
  pinchT: number;
  grabT: number;
  lastPinchT: number;
  lastOpenT: number;
  lastSoftT: number;
  rh: Array<[number, number]>;
  fp: {
    ph: number;
    pose: number;
    lost: number;
    tId: string | null;
    litT: number;
    readyToasted: boolean;
  };
  fpSplay: boolean;
  fpDbg: string;
  fpDbgT: number;
  scrub: { id: string | null; sx: number; base: number; live: boolean } | null;
  clawAimDx: number;
  clawAimDy: number;
  clawStrainProgress: number;
  pinchRatio: number;
  landmarks: HandLandmark[];
}

export interface BarehandsCallbacks {
  onTapItem: (item: SpatialItem, cursor: HandCursor) => void;
  onCloseItem: (item: SpatialItem) => void;
  onClap: () => void;
  onToast: (msg: string, durationMs?: number) => void;
  onGrabStart?: (item: SpatialItem) => void;
}

// =========================================================================
// WEBAUDIO FOLEY (lightweight procedural synth matching barehands feel)
// =========================================================================
class BarehandsFoley {
  private ac: AudioContext | null = null;

  private ctx(): AudioContext | null {
    if (!soundFx.isEnabled()) return null;
    if (!this.ac) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) this.ac = new Ctx();
    }
    if (this.ac && this.ac.state === 'suspended') {
      void this.ac.resume().catch(() => {});
    }
    return this.ac && this.ac.state === 'running' ? this.ac : null;
  }

  private tone(freq: number, dur: number, gain = 0.08, type: OscillatorType = 'sine', sweepTo = 0, delay = 0) {
    const ac = this.ctx();
    if (!ac) return;
    const vol = soundFx.getVolume();
    const t0 = ac.currentTime + delay;
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (sweepTo > 0) o.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain * vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ac.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, fLo: number, fHi: number, gain: number, sweepTo = 0) {
    const ac = this.ctx();
    if (!ac) return;
    const vol = soundFx.getVolume();
    const n = Math.max(1, Math.floor(ac.sampleRate * dur));
    const buf = ac.createBuffer(1, n, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(fLo, ac.currentTime);
    if (sweepTo > 0) bp.frequency.exponentialRampToValueAtTime(sweepTo, ac.currentTime + dur);
    bp.Q.value = 1.6;
    const g = ac.createGain();
    g.gain.setValueAtTime(gain * vol, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    src.connect(bp).connect(g).connect(ac.destination);
    src.start();
    void fHi;
  }

  grab() {
    this.tone(420, 0.06, 0.07, 'sine', 680);
  }
  place() {
    this.tone(320, 0.07, 0.06, 'sine', 190);
  }
  throw_() {
    this.noise(0.18, 600, 2200, 0.09, 2400);
  }
  void_() {
    this.tone(240, 0.22, 0.06, 'triangle', 75);
  }
  bloom() {
    this.tone(520, 0.14, 0.07, 'sine', 960);
    this.tone(780, 0.16, 0.05, 'triangle', 1240, 0.04);
  }
  clap() {
    this.noise(0.14, 900, 2600, 0.14, 400);
    this.tone(220, 0.18, 0.09, 'sine', 540, 0.02);
  }
  clawSnap() {
    this.tone(680, 0.09, 0.11, 'sawtooth', 180);
    this.noise(0.12, 1200, 3200, 0.1, 600);
  }
  present() {
    this.tone(360, 0.22, 0.08, 'sine', 720);
    this.tone(540, 0.24, 0.06, 'sine', 1080, 0.05);
  }
  pluckString(freq: number, velocity = 1) {
    const ac = this.ctx();
    if (!ac) return;
    const vol = soundFx.getVolume() * Math.min(1.2, Math.max(0.25, velocity));
    const t0 = ac.currentTime;

    const osc1 = ac.createOscillator();
    const osc2 = ac.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, t0);
    osc2.frequency.setValueAtTime(freq * 2.005, t0);

    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 4.5;
    filter.frequency.setValueAtTime(freq * 8, t0);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.4, t0 + 0.55);

    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.11 * vol, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.85);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(ac.destination);

    osc1.start(t0);
    osc2.start(t0);
    osc1.stop(t0 + 0.9);
    osc2.stop(t0 + 0.9);
  }
}

export const barehandsFoley = new BarehandsFoley();

// =========================================================================
// MEDIAPIPE LOADER (zero-npm CDN ESM import with cached singleton)
// =========================================================================
export interface HandLandmarkerInstance {
  detectForVideo: (
    video: HTMLVideoElement,
    timestampMs: number
  ) => { landmarks?: HandLandmark[][] };
  close?: () => void;
}

let cachedLandmarkerPromise: Promise<HandLandmarkerInstance> | null = null;

export async function loadHandLandmarker(): Promise<HandLandmarkerInstance> {
  if (cachedLandmarkerPromise) return cachedLandmarkerPromise;
  cachedLandmarkerPromise = (async () => {
    const cdnUrl =
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
    const mod = await import(/* @vite-ignore */ cdnUrl);
    const { HandLandmarker, FilesetResolver } = mod;
    const vision = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
    );
    const createLandmarker = async (delegate: 'GPU' | 'CPU') =>
      HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
          delegate,
        },
        numHands: 2,
        runningMode: 'VIDEO',
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.4,
      });

    let landmarker: HandLandmarkerInstance;
    try {
      landmarker = await createLandmarker('GPU');
    } catch {
      landmarker = await createLandmarker('CPU');
    }
    return landmarker;
  })();

  try {
    return await cachedLandmarkerPromise;
  } catch (err) {
    cachedLandmarkerPromise = null;
    throw err;
  }
}

// =========================================================================
// CURSOR FACTORY & HIT TESTING
// =========================================================================
export function createCursor(id: number, x = 0, y = 0): HandCursor {
  return {
    id,
    x,
    y,
    pinched: false,
    palmOpen: false,
    softOpen: false,
    handUp: 0,
    wristX: x,
    wristY: y,
    mcpX: x,
    mcpY: y,
    history: [],
    okEma: 0,
    okPrev: false,
    openPrev: false,
    badRun: 0,
    probKill: false,
    ghost: false,
    pinchT: 0,
    grabT: 0,
    lastPinchT: 0,
    lastOpenT: 0,
    lastSoftT: 0,
    rh: [],
    fp: { ph: 0, pose: 0, lost: 0, tId: null, litT: 0, readyToasted: false },
    fpSplay: false,
    fpDbg: '',
    fpDbgT: 0,
    scrub: null,
    clawAimDx: 0,
    clawAimDy: -1,
    clawStrainProgress: 0,
    pinchRatio: 1,
    landmarks: [],
  };
}

export function hitTestSpatialItems(
  items: SpatialItem[],
  x: number,
  y: number
): SpatialItem | null {
  // Search top-most first (end of array)
  for (let idx = items.length - 1; idx >= 0; idx--) {
    const it = items[idx];
    if (it.exiting || it.flying) continue;
    const hw = (it.width * it.scale) / 2 + 16;
    const hh = (it.height * it.scale) / 2 + 16;
    if (Math.abs(x - it.x) <= hw && Math.abs(y - it.y) <= hh) {
      return it;
    }
  }
  return null;
}

export function beginItemGrab(
  c: SpatialItem,
  cursorIdx: number,
  cur: HandCursor,
  items: SpatialItem[],
  now: number
) {
  if (!c.grabbedBy.includes(cursorIdx)) {
    c.grabbedBy.push(cursorIdx);
  }
  cur.grabT = now;
  c.flying = false;
  c.anim = null;
  if (c.type !== 'note') barehandsFoley.grab();

  // Bring to front
  const idx = items.indexOf(c);
  if (idx >= 0 && idx < items.length - 1) {
    items.splice(idx, 1);
    items.push(c);
  }

  if (c.grabbedBy.length === 1) {
    c.ox = c.x - cur.x;
    c.oy = c.y - cur.y;
    if (c.type === 'orb') {
      c.mode = 'pinned';
      c.tapX = cur.x;
      c.tapY = cur.y;
    } else if (c.type === 'note' || c.type === 'browser') {
      const topBarLimit = c.y - (c.height * c.scale) / 2 + 48 * c.scale;
      if (cur.y <= topBarLimit) {
        c.mode = 'move';
        c.barGrab = true;
        c.holdX = cur.x;
        c.holdY = cur.y;
        c.holdT = now;
      } else {
        c.mode = 'scroll';
        c.barGrab = false;
        c.scroll0 = c.scrollY || 0;
        c.grabY0 = cur.y;
        c.holdX = cur.x;
        c.holdY = cur.y;
        c.holdT = now;
      }
      c.tapX = cur.x;
      c.tapY = cur.y;
    } else {
      c.mode = 'move';
      c.holdX = cur.x;
      c.holdY = cur.y;
      c.holdT = now;
      c.tapX = cur.x;
      c.tapY = cur.y;
    }
  } else if (c.grabbedBy.length === 2 && c.mode !== 'pinned') {
    // Two hands = scale
    c.mode = 'stretch';
  }
}

export function endItemGrab(
  c: SpatialItem,
  cursorIdx: number,
  cur: HandCursor,
  cursors: Map<number, HandCursor>,
  callbacks: BarehandsCallbacks,
  now: number
) {
  c.grabbedBy = c.grabbedBy.filter((k) => k !== cursorIdx);
  if (c.grabbedBy.length === 1) {
    c.stretch = null;
    const rem = cursors.get(c.grabbedBy[0]);
    if (rem) {
      c.ox = c.x - rem.x;
      c.oy = c.y - rem.y;
      c.mode = 'move';
      c.holdX = rem.x;
      c.holdY = rem.y;
      c.holdT = now;
    }
    return;
  }

  if (c.grabbedBy.length === 0) {
    c.stretch = null;
    c.hch = 0;
    const gripMs = now - (cur.grabT || 0);
    const trav = Math.hypot(cur.x - (c.tapX ?? cur.x), cur.y - (c.tapY ?? cur.y));
    const pullFresh = now - (c.pullT || 0) < 800 || cur.probKill;

    // 1. Tap on browser body -> select row
    if (c.type === 'browser' && c.mode === 'scroll' && gripMs < 350 && trav < 24) {
      callbacks.onTapItem(c, cur);
    }

    // 2. Tap on grip bar of note or browser -> close
    if ((c.type === 'browser' || c.type === 'note') && c.barGrab && !cur.probKill) {
      if (gripMs < 350 && trav < 24) {
        callbacks.onCloseItem(c);
      }
      c.barGrab = false;
    }

    // 3. Tap on card -> open; tap on media/model -> close; tap on ring/orb -> toggle
    if (!pullFresh && gripMs < 350 && trav < 24) {
      if (c.type === 'card' || c.type === 'ring' || c.type === 'orb') {
        callbacks.onTapItem(c, cur);
      } else if ((c.type === 'media' || c.type === 'model') && !c.flying) {
        callbacks.onCloseItem(c);
      }
    }

    // 4. Peak-velocity follow-through flick-to-throw
    let flung = false;
    const h = cur.history;
    if (h.length >= 2 && gripMs >= 120 && now - (c.stretchT || 0) > 700) {
      const tEnd = h[h.length - 1].t;
      let vx = 0;
      let vy = 0;
      let pk = 0;
      for (let k = 0; k + 1 < h.length; k++) {
        const a2 = h[k];
        const b2 = h[Math.min(k + 2, h.length - 1)];
        if (a2.t < tEnd - 220 || b2.t <= a2.t) continue;
        const d2 = (b2.t - a2.t) / 1000;
        const x2 = (b2.x - a2.x) / d2;
        const y2 = (b2.y - a2.y) / d2;
        const s2 = Math.hypot(x2, y2);
        if (s2 > pk) {
          pk = s2;
          vx = x2;
          vy = y2;
        }
      }
      const la = h[Math.max(0, h.length - 3)];
      const lb = h[h.length - 1];
      const ldt = (lb.t - la.t) / 1000;
      const lastS = ldt > 0 ? Math.hypot(lb.x - la.x, lb.y - la.y) / ldt : 0;

      if (pk > 1300 && lastS > pk * 0.4) {
        if (
          (c.type === 'model' && c.mode === 'rotate') ||
          (c.type === 'ring' && c.mode !== 'move') ||
          c.mode === 'pinned'
        ) {
          // spin, not toss; pinned furniture never flings
        } else if (
          (c.type !== 'note' && c.type !== 'browser') ||
          c.mode !== 'scroll' ||
          Math.abs(vx) > Math.abs(vy) * 1.2
        ) {
          c.vx = vx;
          c.vy = vy;
          c.flying = true;
          flung = true;
        }
      }
    }

    if (c.type !== 'note') {
      if (flung) barehandsFoley.throw_();
      else if (gripMs > 250) barehandsFoley.place();
    }
  }
}

// =========================================================================
// MAIN FRAME STEPPER: PROCESS LANDMARKS + GESTURES + PHYSICS
// =========================================================================
export interface ClapState {
  hist: Array<{ t: number; w: number; q: number }>;
  lastResetT: number;
}

export function processBarehandsFrame(params: {
  landmarksList: HandLandmark[][];
  now: number;
  dt: number;
  viewportW: number;
  viewportH: number;
  cursors: Map<number, HandCursor>;
  items: SpatialItem[];
  clapState: ClapState;
  callbacks: BarehandsCallbacks;
}) {
  const { landmarksList, now, dt, viewportW, viewportH, cursors, items, clapState, callbacks } =
    params;

  const toScreen = (lm: HandLandmark) => ({
    x: (1 - lm.x) * viewportW, // mirrored webcam
    y: lm.y * viewportH,
  });

  const seen = new Set<number>();

  landmarksList.forEach((lms, i) => {
    seen.add(i);
    let cur = cursors.get(i);
    if (!cur) {
      const tip0 = toScreen(lms[8]);
      cur = createCursor(i, tip0.x, tip0.y);
      cursors.set(i, cur);
    }
    cur.landmarks = lms;

    const tip = toScreen(lms[8]);
    const thumb = toScreen(lms[4]);
    const span = Math.hypot(lms[0].x - lms[9].x, lms[0].y - lms[9].y);
    cur.handUp = span > 0 ? (lms[0].y - lms[9].y) / span : 0;
    const wPos = toScreen(lms[0]);
    const mPos = toScreen(lms[9]);
    cur.wristX = wPos.x;
    cur.wristY = wPos.y;
    cur.mcpX = mPos.x;
    cur.mcpY = mPos.y;

    const gap = Math.hypot(lms[4].x - lms[8].x, lms[4].y - lms[8].y);
    const ratio = span > 0 ? gap / span : 1;
    cur.pinchRatio = ratio;

    const px = (tip.x + thumb.x) / 2;
    const py = (tip.y + thumb.y) / 2;
    cur.x += (px - cur.x) * 0.45;
    cur.y += (py - cur.y) * 0.45;
    cur.history.push({ x: cur.x, y: cur.y, t: now });
    if (cur.history.length > 10) cur.history.shift();

    const wasPinched = cur.pinched;
    const W0 = lms[0];
    const extArr = [
      [8, 5],
      [12, 9],
      [16, 13],
      [20, 17],
    ].map(
      ([t, m]) =>
        Math.hypot(lms[t].x - W0.x, lms[t].y - W0.y) >
        1.45 * Math.hypot(lms[m].x - W0.x, lms[m].y - W0.y)
    );
    const extFingers = extArr.filter(Boolean).length;
    const holdingI = items.some((k) => k.grabbedBy.includes(i));

    const fR = (t: number, m: number) => {
      const td = Math.hypot(lms[t].x - W0.x, lms[t].y - W0.y);
      const md = Math.hypot(lms[m].x - W0.x, lms[m].y - W0.y);
      return md > 0 ? td / md : 9;
    };
    const f8v = fR(8, 5);
    const backMean = (fR(12, 9) + fR(16, 13) + fR(20, 17)) / 3;
    const palmW = Math.hypot(lms[5].x - lms[17].x, lms[5].y - lms[17].y);
    const aspect = palmW > 0 ? span / palmW : 9;
    const tRel =
      span > 0 ? Math.hypot(lms[4].x - lms[13].x, lms[4].y - lms[13].y) / span : 0;

    // Contrast law (frontal) OR far-thumb (profile)
    const okBack =
      (backMean - f8v > 0.18 && backMean > 1.3) || (aspect < 2.0 && tRel > 0.95);
    cur.okEma = 0.7 * (cur.okEma || 0) + 0.3 * (okBack ? 1 : 0);
    const okNow = okBack && cur.okPrev;
    cur.okPrev = okBack;

    let hspd = 0;
    const hh0 = cur.history;
    if (hh0.length >= 2) {
      const p0 = hh0[0];
      const p1 = hh0[hh0.length - 1];
      const pdt = (p1.t - p0.t) / 1000;
      if (pdt > 0) hspd = Math.hypot(p1.x - p0.x, p1.y - p0.y) / pdt;
    }

    const relBar = hspd > 800 ? 0.7 : 0.55;
    const openRead = ratio >= relBar;
    const relOk = hspd > 800 ? openRead && cur.openPrev : openRead;
    cur.openPrev = openRead;

    const handGarbage = aspect > 6;
    if (handGarbage) cur.probKill = true;

    cur.pinched = handGarbage
      ? false
      : wasPinched
        ? !relOk
        : ratio < (aspect < 2.0 ? 0.38 : 0.32) &&
          (okNow || cur.okEma > 0.55 || holdingI);

    if (cur.pinched && !wasPinched) {
      cur.badRun = 0;
      cur.probKill = false;
    } else if (
      cur.pinched &&
      wasPinched &&
      now - (cur.pinchT || 0) < 400 &&
      hspd < 600 &&
      !holdingI
    ) {
      cur.badRun = okBack ? 0 : (cur.badRun || 0) + 1;
      if (cur.badRun >= 4) {
        cur.pinched = false;
        cur.probKill = true;
      }
    } else {
      cur.badRun = 0;
    }

    if (cur.pinched) cur.lastPinchT = now;
    cur.palmOpen = extFingers >= 4 && ratio > 0.8;
    cur.softOpen = extFingers >= 3 && ratio > 0.7;

    // Pinch transitions
    if (cur.pinched && !wasPinched) {
      cur.pinchT = now;
      const bh = cur.history;
      let born = 0;
      if (bh.length >= 2) {
        const a = bh[0];
        const b = bh[bh.length - 1];
        const bdt = (b.t - a.t) / 1000;
        if (bdt > 0) born = Math.hypot(b.x - a.x, b.y - a.y) / bdt;
      }
      cur.ghost = born > 900;
      if (!cur.ghost) {
        const hit = hitTestSpatialItems(items, cur.x, cur.y);
        if (hit && hit.grabbedBy.length < 2 && !hit.grabbedBy.includes(i)) {
          beginItemGrab(hit, i, cur, items, now);
          callbacks.onGrabStart?.(hit);
        }
      }
    } else if (cur.pinched && cur.ghost) {
      if (hspd < 500 && !items.some((k) => k.grabbedBy.includes(i))) {
        cur.ghost = false;
        const hit = hitTestSpatialItems(items, cur.x, cur.y);
        if (hit && hit.grabbedBy.length < 2 && !hit.grabbedBy.includes(i)) {
          beginItemGrab(hit, i, cur, items, now);
          callbacks.onGrabStart?.(hit);
        }
      }
    } else if (!cur.pinched && wasPinched) {
      const heldItem = items.find((k) => k.grabbedBy.includes(i));
      if (heldItem) {
        endItemGrab(heldItem, i, cur, cursors, callbacks, now);
      }
      cur.scrub = null;
    }

    // THE EXPLODE SCRUB (empty pinch dragged sideways)
    if (cur.pinched && !items.some((k) => k.grabbedBy.includes(i))) {
      if (!cur.scrub) {
        const m = [...items]
          .reverse()
          .find((k) => k.type === 'model' && k.explodeCapable && !k.exiting);
        cur.scrub = m ? { id: m.id, sx: cur.x, base: m.explode || 0, live: false } : { id: null, sx: cur.x, base: 0, live: false };
      } else if (cur.scrub.id != null) {
        const m = items.find((k) => k.id === cur.scrub?.id);
        if (m && !m.exiting) {
          const dx = cur.x - cur.scrub.sx;
          if (!cur.scrub.live && Math.abs(dx) > 30) {
            cur.scrub.live = true;
            cur.scrub.sx = cur.x;
            callbacks.onToast(
              m.explode > 0.5 ? 'Scrubbing — drag left to rebuild' : 'Scrubbing — drag right to explode',
              1100
            );
          }
          if (cur.scrub.live) {
            m.explode = Math.max(0, Math.min(1, cur.scrub.base + (cur.x - cur.scrub.sx) / 340));
          }
        }
      }
    } else if (!cur.pinched) {
      cur.scrub = null;
    }

    if (!cur.pinched) {
      if (cur.palmOpen || cur.softOpen) cur.lastOpenT = now;
      if (cur.softOpen) cur.lastSoftT = now;
    }

    // =========================================================================
    // THE CLAW (Force Pull): open -> claw -> aim -> 2s strain -> snap
    // =========================================================================
    const heldAny = items.some((k) => k.grabbedBy.includes(i));
    const fp = cur.fp;
    const hookR = (tipIdx: number, pipIdx: number) => {
      const td = Math.hypot(
        lms[tipIdx].x - W0.x,
        lms[tipIdx].y - W0.y,
        (lms[tipIdx].z || 0) - (W0.z || 0)
      );
      const pd = Math.hypot(
        lms[pipIdx].x - W0.x,
        lms[pipIdx].y - W0.y,
        (lms[pipIdx].z || 0) - (W0.z || 0)
      );
      return pd > 0 ? td / pd : 9;
    };
    const seg = (a: number, b: number) => {
      const dx = lms[b].x - lms[a].x;
      const dy = lms[b].y - lms[a].y;
      const dz = (lms[b].z || 0) - (lms[a].z || 0);
      const l = Math.hypot(dx, dy, dz) || 1;
      return [dx / l, dy / l, dz / l];
    };
    const curl = (mcp: number, pip: number, dip: number, tipIdx: number) => {
      const p = seg(mcp, pip);
      const d = seg(dip, tipIdx);
      return p[0] * d[0] + p[1] * d[1] + p[2] * d[2];
    };
    const c8 = curl(5, 6, 7, 8);
    const c12 = curl(9, 10, 11, 12);
    const c16 = curl(13, 14, 15, 16);
    const c20 = curl(17, 18, 19, 20);
    const cMean = (c8 + c12 + c16) / 3;
    const h8 = hookR(8, 6);
    const h12 = hookR(12, 10);
    const h16 = hookR(16, 14);
    const inClaw = fp.ph > 0 || cur.fpSplay;

    const claw =
      ratio > (inClaw ? 0.68 : 0.8) &&
      ratio < (inClaw ? 1.8 : 1.45) &&
      c8 < (inClaw ? 0.8 : 0.6) &&
      c12 < (inClaw ? 0.6 : 0.35) &&
      c16 < (inClaw ? 0.75 : 0.55) &&
      cMean < (inClaw ? 0.55 : 0.3) &&
      c20 > (inClaw ? -0.35 : 0.1) &&
      aspect > (inClaw ? 0.85 : 1.05) &&
      h8 < (inClaw ? 1.6 : 1.5) &&
      h12 < (inClaw ? 1.6 : 1.5) &&
      h16 < (inClaw ? 1.6 : 1.5);

    cur.rh.push([now, ratio]);
    while (cur.rh.length && now - cur.rh[0][0] > 400) cur.rh.shift();
    let rPeak = 0;
    for (const rr of cur.rh) {
      if (now - rr[0] <= 280 && rr[1] > rPeak) rPeak = rr[1];
    }
    const snap = ratio < 0.34 || (ratio < 0.48 && rPeak - ratio > 0.22);
    cur.fpSplay = claw;

    if (now - cur.fpDbgT > 350) {
      cur.fpDbgT = now;
      cur.fpDbg = `r:${ratio.toFixed(2)} c:${c8.toFixed(2)}/${c12.toFixed(2)}/${c16.toFixed(2)}/${c20.toFixed(2)} a:${aspect.toFixed(2)}`;
    }

    const unlight = () => {
      const t = items.find((k) => k.id === fp.tId);
      if (t && !t.grabbedBy.length) {
        t.jx = 0;
        t.jy = 0;
        t.hch = 0;
      }
      fp.tId = null;
      cur!.clawStrainProgress = 0;
    };

    fp.pose = claw ? (fp.pose || 0) + 1 : Math.max(0, (fp.pose || 0) - 5);
    if (fp.ph === 0) {
      if (
        !heldAny &&
        fp.pose >= 14 &&
        !hitTestSpatialItems(items, cur.x, cur.y) &&
        now - (cur.lastOpenT || 0) < 900
      ) {
        fp.ph = 1;
        fp.lost = 0;
        fp.tId = null;
      }
    } else {
      if (claw) fp.lost = 0;
      else if (!fp.lost) fp.lost = now;

      if (heldAny || (fp.lost && !snap && now - fp.lost > 300)) {
        unlight();
        fp.ph = 0;
      } else if (snap && fp.tId != null) {
        if (now - (fp.litT || 0) >= 2000) {
          const t = items.find((k) => k.id === fp.tId);
          unlight();
          fp.ph = 0;
          if (t && !t.grabbedBy.length && !t.exiting) {
            t.hch = 0.6;
            t.anim = { k: 'pull', t: 0, x0: t.x, y0: t.y, ci: i };
            barehandsFoley.clawSnap();
          }
        } else {
          unlight();
          fp.ph = 0;
          callbacks.onToast('Too soon — hold claw strain 2s', 900);
        }
      } else if (claw) {
        const t4 = toScreen(lms[4]);
        const t8 = toScreen(lms[8]);
        const p5 = toScreen(lms[5]);
        const p17 = toScreen(lms[17]);
        const pcx = (p5.x + p17.x) / 2;
        const pcy = (p5.y + p17.y) / 2;
        let dx = -(t8.y - t4.y);
        let dy = t8.x - t4.x;
        if (dx * (cur.x - pcx) + dy * (cur.y - pcy) < 0) {
          dx = -dx;
          dy = -dy;
        }
        const dl = Math.hypot(dx, dy) || 1;
        dx /= dl;
        dy /= dl;
        cur.clawAimDx = dx;
        cur.clawAimDy = dy;

        let best: SpatialItem | null = null;
        let bestScore = 1e9;
        items.forEach((t) => {
          if (t.exiting || t.grabbedBy.length) return;
          if (t.type === 'orb' || t.type === 'note') return;
          const vx = t.x - cur!.x;
          const vy = t.y - cur!.y;
          if (Math.hypot(vx, vy) < 160) return;
          const proj = vx * dx + vy * dy;
          if (proj <= 0) return;
          const perp = Math.abs(vx * dy - vy * dx);
          if (perp > proj * 0.25) return;
          if (perp < bestScore) {
            bestScore = perp;
            best = t;
          }
        });

        if (best && (best as SpatialItem).id !== fp.tId) {
          unlight();
          const b = best as SpatialItem;
          fp.tId = b.id;
          fp.litT = now;
          fp.readyToasted = false;
          b.flying = false;
          b.anim = null;
          callbacks.onToast(`Claw locked: ${b.title} — hold strain`, 1000);
        } else if (!best && fp.tId != null) {
          unlight();
        }

        const lit = items.find((k) => k.id === fp.tId);
        if (lit) {
          const hold = Math.min(1, (now - fp.litT) / 4000);
          cur.clawStrainProgress = Math.min(1, (now - fp.litT) / 2000);
          const amp = 4 + hold * 36;
          lit.jx = (Math.random() - 0.5) * amp;
          lit.jy = (Math.random() - 0.5) * amp;
          lit.hch = 0.35 + hold * 0.65;
          if (!fp.readyToasted && now - fp.litT >= 2000) {
            fp.readyToasted = true;
            callbacks.onToast('Straining — SNAP claw shut to pull!', 1100);
          }
        }
      }
    }

    // =========================================================================
    // DRAG / SCROLL / STRETCH / HOLD-TO-3D-ROTATE
    // =========================================================================
    const held = items.find((k) => k.grabbedBy.includes(i));
    if (held) {
      if (held.mode === 'stretch' && held.grabbedBy.length === 2) {
        const a = cursors.get(held.grabbedBy[0]);
        const b = cursors.get(held.grabbedBy[1]);
        if (a && b) {
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (!held.stretch) {
            held.stretch = { d0: Math.max(20, d), s0: held.scale };
          }
          held.scale = Math.min(4.5, Math.max(0.25, held.stretch.s0 * (d / held.stretch.d0)));
          held.stretchT = now;
          held.x = (a.x + b.x) / 2;
          held.y = (a.y + b.y) / 2;
        }
      } else if (held.mode === 'scroll' && held.grabbedBy[0] === i) {
        held.scrollY = Math.min(
          held.maxScroll,
          Math.max(0, held.scroll0 - (cur.y - held.grabY0) * 1.4)
        );
        const drift = Math.hypot(cur.x - held.holdX, cur.y - held.holdY);
        if (drift > 80) {
          held.holdX = cur.x;
          held.holdY = cur.y;
          held.holdT = now;
          held.hch = 0;
          held.scroll0 = held.scrollY;
          held.grabY0 = cur.y;
        } else {
          const p = Math.min((now - held.holdT) / 1000, 1);
          held.hch = p;
          if (p >= 1) {
            held.mode = 'move';
            held.ox = held.x - cur.x;
            held.oy = held.y - cur.y;
            held.holdX = cur.x;
            held.holdY = cur.y;
            held.holdT = now;
            held.hch = 0.6;
          }
        }
      } else if (held.mode === 'rotate' && held.grabbedBy[0] === i) {
        const ROT = 0.012;
        let ny = held.rot0y + (cur.x - held.grabX0) * ROT;
        if (held.type !== 'model') ny = Math.max(-1.2, Math.min(1.2, ny));
        held.ry = ny;
        held.rx = Math.max(-1.2, Math.min(1.2, held.rot0x + (cur.y - held.grabY0) * ROT));
        if (held.type === 'model') {
          const rh = cur.history;
          if (rh.length >= 2) {
            const ra = rh[0];
            const rb = rh[rh.length - 1];
            const rdt = (rb.t - ra.t) / 1000;
            held.rvy = rdt > 0 ? ((rb.x - ra.x) / rdt) * ROT : 0;
          }
        }
      } else if (held.mode === 'move' && held.grabbedBy[0] === i) {
        held.x = cur.x + held.ox;
        held.y = cur.y + held.oy;
        const mdrift = Math.hypot(cur.x - held.holdX, cur.y - held.holdY);
        if (mdrift > 45) {
          held.holdX = cur.x;
          held.holdY = cur.y;
          held.holdT = now;
          held.hch = 0;
        } else {
          const mp = Math.min((now - held.holdT) / 1000, 1);
          held.hch = mp;
          if (mp >= 1) {
            held.mode = 'rotate';
            held.rot0x = held.rx || 0;
            held.rot0y = held.ry || 0;
            held.grabX0 = cur.x;
            held.grabY0 = cur.y;
            held.rvy = 0;
            held.hch = 0.6;
            callbacks.onToast(
              held.type === 'model'
                ? 'Spin mode — move hand to rotate 3D model'
                : '3D rotate — move hand to tilt card',
              1200
            );
          }
        }
      }
    }
  });

  // Drop disappeared cursors
  for (const id of Array.from(cursors.keys())) {
    if (!seen.has(id)) {
      const lostCur = cursors.get(id)!;
      const heldItem = items.find((k) => k.grabbedBy.includes(id));
      if (heldItem) {
        endItemGrab(heldItem, id, lostCur, cursors, callbacks, now);
      }
      cursors.delete(id);
    }
  }

  // =========================================================================
  // THE CLAP (palms together, fingers up, from apart)
  // =========================================================================
  const clapCool = now - clapState.lastResetT > 1800;
  const activeCursors = Array.from(cursors.values());
  const fireClap = () => {
    clapState.lastResetT = now;
    clapState.hist.length = 0;
    barehandsFoley.clap();
    callbacks.onClap();
  };

  if (activeCursors.length === 2) {
    const [A, B] = activeCursors;
    const recentPinch =
      A.pinched ||
      B.pinched ||
      now - Math.max(A.lastPinchT || 0, B.lastPinchT || 0) < 800;
    if (!items.some((k) => k.grabbedBy.length) && !recentPinch) {
      const wristD = Math.hypot(A.wristX - B.wristX, A.wristY - B.wristY);
      const mcpD = Math.hypot(A.mcpX - B.mcpX, A.mcpY - B.mcpY);
      const bothOpen =
        (A.softOpen || now - (A.lastSoftT || 0) < 250) &&
        (B.softOpen || now - (B.lastSoftT || 0) < 250);
      const bothUp = A.handUp > 0.85 && B.handUp > 0.85;
      clapState.hist.push({ t: now, w: wristD, q: bothOpen && bothUp ? 1 : 0 });
      while (clapState.hist.length && now - clapState.hist[0].t > 900) {
        clapState.hist.shift();
      }
      const wasApart = clapState.hist.some(
        (s) => now - s.t <= 800 && s.w > viewportW * 0.18
      );
      if (
        wristD < viewportW * 0.11 &&
        mcpD < viewportW * 0.09 &&
        bothUp &&
        bothOpen &&
        wasApart &&
        clapCool
      ) {
        fireClap();
      }
    } else {
      clapState.hist.length = 0;
    }
  } else if (clapState.hist.length) {
    const last = clapState.hist[clapState.hist.length - 1];
    if (
      now - last.t < 200 &&
      last.q &&
      last.w < viewportW * 0.16 &&
      clapState.hist.some((s) => last.t - s.t <= 800 && s.w > viewportW * 0.18) &&
      clapCool
    ) {
      fireClap();
    } else {
      clapState.hist.length = 0;
    }
  }

  // =========================================================================
  // PHYSICS STEP (orbital constraint, animations, flying, 3D idle spin)
  // =========================================================================
  const sun = items.find((i) => i.type === 'ring' && !i.exiting);
  items.forEach((o) => {
    if (o.type !== 'orb' || o.exiting) return;
    if (!sun) {
      o.exiting = true;
      o.anim = { k: 'out', t: 0 };
      return;
    }
    const R = 135 * (sun.scale || 1) + 125;
    const tx = Math.min(
      viewportW - 90,
      Math.max(90, sun.x + (o.orbSide ?? 1) * Math.cos(o.orbAng ?? 0) * R)
    );
    const ty = Math.min(
      viewportH - 90,
      Math.max(90, sun.y + Math.sin(o.orbAng ?? 0) * R)
    );
    const k = Math.min(1, dt * 10);
    o.x += (tx - o.x) * k;
    o.y += (ty - o.y) * k;
  });

  for (let idx = items.length - 1; idx >= 0; idx--) {
    const c = items[idx];
    if (c.anim) {
      const a = c.anim;
      a.t += dt;
      if (a.k === 'in') {
        const p = Math.min(Math.max((a.t - (a.d || 0)) / 0.45, 0), 1);
        const c1 = 1.30158;
        const c3 = c1 + 1;
        const e = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
        c.inS = 0.5 + 0.5 * e;
        if (c.type !== 'model') c.ry = -0.35 * (1 - e);
        c.opacity = 0.05 + 0.95 * p;
        if (p >= 1) {
          c.anim = null;
          c.inS = 1;
          c.opacity = 1;
          if (c.type !== 'model') c.ry = 0;
        }
      } else if (a.k === 'out') {
        const p = Math.min(a.t / 0.32, 1);
        c.inS = 1 - 0.7 * p * p;
        c.opacity = 1 - p;
        if (p >= 1) {
          items.splice(idx, 1);
          continue;
        }
      } else if (a.k === 'present') {
        const p = Math.min(a.t / 0.45, 1);
        const e = 1 - Math.pow(1 - p, 3);
        c.x = a.x0 + (viewportW * 0.5 - a.x0) * e;
        c.y = a.y0 + (viewportH * 0.44 - a.y0) * e;
        c.scale = a.s0 + (a.s1 - a.s0) * e;
        c.opacity = 1;
        if (p >= 1) c.anim = null;
      } else if (a.k === 'pull') {
        const p = Math.min(a.t / 0.32, 1);
        const e = p * p;
        const cc = cursors.get(a.ci);
        const tx = cc ? cc.x : a.x0;
        const ty = cc ? cc.y : a.y0;
        const ddx = tx - a.x0;
        const ddy = ty - a.y0;
        const dd = Math.hypot(ddx, ddy) || 1;
        const bow = Math.sin(Math.PI * p) * Math.min(90, dd * 0.12);
        c.x = a.x0 + ddx * e - (ddy / dd) * bow;
        c.y = a.y0 + ddy * e + (ddx / dd) * bow;
        if (p >= 1) {
          c.anim = null;
          const cc2 = cursors.get(a.ci);
          if (cc2) {
            c.grabbedBy = [a.ci];
            c.pullT = now;
            c.mode = 'move';
            c.ox = 0;
            c.oy = 0;
            c.holdX = cc2.x;
            c.holdY = cc2.y;
            c.holdT = now;
            cc2.grabT = now;
          }
          c.hch = 0;
        }
      }
    }

    if (c.flying) {
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vx *= 0.98;
      c.vy *= 0.98;
      if (
        c.x < -600 ||
        c.x > viewportW + 600 ||
        c.y < -600 ||
        c.y > viewportH + 600
      ) {
        c.flying = false;
        if (c.type !== 'note') barehandsFoley.void_();
        items.splice(idx, 1);
        continue;
      }
    }

    if (
      c.type === 'model' &&
      !(c.grabbedBy.length && (c.mode === 'rotate' || c.mode === 'stretch'))
    ) {
      c.rvy = (c.rvy || 0) * Math.pow(0.15, dt);
      c.ry = (c.ry || 0) + ((c.rvy || 0) + 0.25) * dt;
    }
  }
}
