import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  Bug,
  Camera,
  CheckSquare,
  Eye,
  EyeOff,
  FileText,
  Hand,
  HelpCircle,
  Mic,
  MicOff,
  Monitor,
  Music,
  Orbit,
  RotateCcw,
  Send,
  Sparkles,
  SwitchCamera,
  X,
} from 'lucide-react';
import type { ChatMessage, LiveConnectionState, SmartUIWidget, TaskItem, VaultItem } from '../types/jarvis';
import { extractSmartUIWidgets, SmartUIRenderer } from './smart-ui/SmartUIRenderer';
import {
  barehandsFoley,
  beginItemGrab,
  createCursor,
  endItemGrab,
  hitTestSpatialItems,
  loadHandLandmarker,
  processBarehandsFrame,
  type ClapState,
  type HandCursor,
  type HandLandmarkerInstance,
  type SpatialItem,
} from '../engine/barehandsEngine';
import { JarvisRing } from './JarvisRing';
import { SpatialHologramModel } from './SpatialHologramModel';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';

export interface BarehandsOverlayProps {
  active: boolean;
  onClose: () => void;
  vaultItems: VaultItem[];
  tasks: TaskItem[];
  liveState: LiveConnectionState;
  micMuted?: boolean;
  isJarvisSpeaking: boolean;
  isThinking: boolean;
  liveInputTranscript?: string;
  liveOutputTranscript?: string;
  getOutputLevel: () => number;
  getInputLevel: () => number;
  onToggleVoiceOrMic: () => void;
  onSubmitTypedMessage: (text: string) => void;
  presentRequest?: { title: string; body: string; id: string } | null;
  canvasWidgets?: SmartUIWidget[];
  messages?: ChatMessage[];
  activityStatus?: string | null;
  onWidgetAction?: (action: string, payload: any) => void;
  persona?: HudPersona;
}

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const GESTURE_GUIDE_MD = `Every gesture is a movement, not a pose:

• TAP (quick pinch): Open orbs, cards, or notes. Tap a note's grip bar (or a 3D hologram) to close.
• PINCH + DRAG: Move cards, ring, or 3D models. On an open note/list, pinch below the bar to scroll.
• HOLD STILL (~1s) while carrying: Latches into 3D ROTATE. Move your hand to tilt cards or spin 3D models.
• TWO HANDS PINCH: Scale anything bigger or smaller.
• FLICK: Throw a card off any edge to dismiss it.
• THE CLAP: Palms together, fingers up (from apart) — sweeps the board clean & centers the Ring.
• THE CLAW (Force Pull): Flash OPEN, form a hooked claw, aim at a distant card, hold strain 2s, SNAP shut to rip it into your hand!
• EXPLODE SCRUB: Make an empty pinch (grab nothing) and drag sideways to explode/rebuild 3D models.`;

export function BarehandsOverlay({
  active,
  onClose,
  vaultItems,
  tasks,
  liveState,
  micMuted = false,
  isJarvisSpeaking,
  isThinking,
  liveInputTranscript = '',
  liveOutputTranscript = '',
  getOutputLevel,
  getInputLevel,
  onToggleVoiceOrMic,
  onSubmitTypedMessage,
  presentRequest,
  canvasWidgets = [],
  messages = [],
  activityStatus = null,
  onWidgetAction,
  persona = 'jarvis',
}: BarehandsOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const skeletonCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<HandLandmarkerInstance | null>(null);

  const itemsRef = useRef<SpatialItem[]>([]);
  const cursorsRef = useRef<Map<number, HandCursor>>(new Map());
  const clapRef = useRef<ClapState>({ hist: [], lastResetT: 0 });
  const uidRef = useRef(1);
  const lastVideoTsRef = useRef(-1);
  const lastFrameRef = useRef(performance.now());
  const lastHandledPresentRef = useRef<string | null>(null);
  const seenWidgetKeysRef = useRef<Set<string>>(new Set());
  const seenMessageIdsRef = useRef<Set<string>>(new Set());
  const [arInput, setArInput] = useState('');

  // Direct DOM refs for zero-React-re-render 60fps GPU-composited transforms
  const itemElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const itemScrollElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const cursorElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const cursorRingElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const cursorBarWrapElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const cursorBarFillElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const debugPreRef = useRef<HTMLPreElement | null>(null);
  const lastStructureSigRef = useRef('');

  const [, setRenderTick] = useState(0);
  const [showCameraBg, setShowCameraBg] = useState(true);
  const [showDebug, setShowDebug] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [trackingStatus, setTrackingStatus] = useState<'booting' | 'ready' | 'no-cam' | 'error'>('booting');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [fps, setFps] = useState(0);
  const [presentedId, setPresentedId] = useState<string | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [camIndex, setCamIndex] = useState(0);
  const [laserSynthActive, setLaserSynthActive] = useState(false);
  const laserSynthRef = useRef(false);
  laserSynthRef.current = laserSynthActive;
  const synthStringsRef = useRef<Array<{ freq: number; label: string; amp: number; phase: number; color: string }>>([
    { freq: 164.81, label: 'E3', amp: 0, phase: 0, color: '#38d4e0' },
    { freq: 196.0, label: 'G3', amp: 0, phase: 0, color: '#52f2ff' },
    { freq: 220.0, label: 'A3', amp: 0, phase: 0, color: '#78ffe2' },
    { freq: 246.94, label: 'B3', amp: 0, phase: 0, color: '#38d4e0' },
    { freq: 293.66, label: 'D4', amp: 0, phase: 0, color: '#52f2ff' },
    { freq: 329.63, label: 'E4', amp: 0, phase: 0, color: '#78ffe2' },
  ]);
  const prevTipYRef = useRef<Map<number, number>>(new Map());
  const screenStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const screenVideoElsRef = useRef<Map<string, HTMLVideoElement>>(new Map());

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string, durationMs = 1500) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), durationMs);
  }, []);

  const nextId = (prefix: string) => `${prefix}-${uidRef.current++}`;

  const getViewport = () => {
    const el = containerRef.current;
    return {
      w: el ? el.clientWidth : window.innerWidth,
      h: el ? el.clientHeight : window.innerHeight,
    };
  };

  const closeItem = useCallback((c: SpatialItem) => {
    if (c.exiting) return;
    c.exiting = true;
    c.grabbedBy = [];
    c.flying = false;
    c.anim = { k: 'out', t: 0 };
    const stream = screenStreamsRef.current.get(c.id);
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      screenStreamsRef.current.delete(c.id);
    }
    setPresentedId((prev) => (prev === c.id ? null : prev));
  }, []);

  const spawnRing = useCallback((nx = 0.5, ny = 0.43) => {
    const { w, h } = getViewport();
    const existing = itemsRef.current.find((i) => i.type === 'ring' && !i.exiting);
    if (existing) {
      existing.x = w * nx;
      existing.y = h * ny;
      existing.scale = 1;
      existing.rx = 0;
      existing.ry = 0;
      return existing;
    }
    const ring: SpatialItem = {
      id: nextId('ring'),
      type: 'ring',
      title: 'J.A.R.V.I.S.',
      x: w * nx,
      y: h * ny,
      width: 240,
      height: 240,
      scale: 1,
      rx: 0,
      ry: 0,
      rz: 0,
      rvy: 0,
      vx: 0,
      vy: 0,
      flying: false,
      scrollY: 0,
      maxScroll: 0,
      explode: 0,
      grabbedBy: [],
      mode: 'move',
      ox: 0,
      oy: 0,
      tapX: 0,
      tapY: 0,
      holdX: 0,
      holdY: 0,
      holdT: 0,
      scroll0: 0,
      grabY0: 0,
      grabX0: 0,
      rot0x: 0,
      rot0y: 0,
      stretchT: 0,
      barGrab: false,
      pullT: 0,
      hch: 0,
      hs: 1,
      inS: 0.5,
      opacity: 0.05,
      jx: 0,
      jy: 0,
      anim: { k: 'in', t: 0 },
    };
    itemsRef.current.push(ring);
    return ring;
  }, []);

  const toggleOrbs = useCallback(
    (ring: SpatialItem) => {
      const openOrbs = itemsRef.current.filter((i) => i.type === 'orb' && !i.exiting);
      if (openOrbs.length > 0) {
        openOrbs.forEach(closeItem);
        barehandsFoley.place();
        return;
      }

      const { w } = getViewport();
      const side = ring.x < w / 2 ? 1 : -1;
      const defs: Array<{
        title: string;
        subtitle: string;
        orbKind: SpatialItem['orbKind'];
      }> = [
        { title: 'Vault Notes', subtitle: `${vaultItems.length} nodes`, orbKind: 'notes' },
        { title: '3D Holograms', subtitle: '4 models', orbKind: 'holograms' },
        {
          title: 'Directives',
          subtitle: `${tasks.filter((t) => !t.completed).length} active`,
          orbKind: 'tasks',
        },
        { title: 'Actions', subtitle: 'Quick launch', orbKind: 'actions' },
      ];

      const R = 135 * (ring.scale || 1) + 125;
      defs.forEach((def, idx) => {
        const ang = -0.68 + (idx / Math.max(1, defs.length - 1)) * 1.36;
        const orb: SpatialItem = {
          id: nextId('orb'),
          type: 'orb',
          title: def.title,
          subtitle: def.subtitle,
          orbKind: def.orbKind,
          orbSide: side,
          orbAng: ang,
          x: ring.x + side * Math.cos(ang) * R,
          y: ring.y + Math.sin(ang) * R,
          width: 136,
          height: 136,
          scale: 1,
          rx: 0,
          ry: 0,
          rz: 0,
          rvy: 0,
          vx: 0,
          vy: 0,
          flying: false,
          scrollY: 0,
          maxScroll: 0,
          explode: 0,
          grabbedBy: [],
          mode: 'pinned',
          ox: 0,
          oy: 0,
          tapX: 0,
          tapY: 0,
          holdX: 0,
          holdY: 0,
          holdT: 0,
          scroll0: 0,
          grabY0: 0,
          grabX0: 0,
          rot0x: 0,
          rot0y: 0,
          stretchT: 0,
          barGrab: false,
          pullT: 0,
          hch: 0,
          hs: 1,
          inS: 0.5,
          opacity: 0.05,
          jx: 0,
          jy: 0,
          anim: { k: 'in', t: 0, d: idx * 0.06 },
        };
        itemsRef.current.push(orb);
      });
      barehandsFoley.bloom();
    },
    [closeItem, tasks, vaultItems.length]
  );

  const openBrowserForOrb = useCallback(
    (orb: SpatialItem) => {
      const existing = itemsRef.current.find(
        (i) => i.type === 'browser' && i.orbKind === orb.orbKind && !i.exiting
      );
      if (existing) {
        closeItem(existing);
        return;
      }

      const { w, h } = getViewport();
      const side = orb.orbSide ?? (orb.x < w / 2 ? 1 : -1);
      const bx = Math.max(240, Math.min(w - 240, orb.x + side * 220));
      const by = Math.max(220, Math.min(h - 220, orb.y));

      let entries: SpatialItem['browserEntries'] = [];
      if (orb.orbKind === 'notes') {
        entries = vaultItems.slice(0, 20).map((v) => ({
          id: v.id,
          label: v.title,
          sublabel: v.folder,
          kind: v.previewDataUrl ? 'image' : 'note',
          vaultItemId: v.id,
          content: v.content,
          imageUrl: v.previewDataUrl,
        }));
      } else if (orb.orbKind === 'holograms') {
        entries = [
          {
            id: 'holo-arc',
            label: 'Arc Reactor Core',
            sublabel: 'Explodable 3D Hologram',
            kind: 'model',
            modelKind: 'arc_reactor',
            hologram: true,
          },
          {
            id: 'holo-turbine',
            label: 'Turbine Jet Engine',
            sublabel: 'Explodable 3D Assembly',
            kind: 'model',
            modelKind: 'turbine',
            hologram: true,
          },
          {
            id: 'holo-rover',
            label: 'Orbital Lab Rover',
            sublabel: 'Explodable 3D Chassis',
            kind: 'model',
            modelKind: 'rover',
            hologram: true,
          },
          {
            id: 'holo-geo',
            label: 'Geodesic Neural Matrix',
            sublabel: 'Explodable 3D Core',
            kind: 'model',
            modelKind: 'geodesic',
            hologram: true,
          },
        ];
      } else if (orb.orbKind === 'tasks') {
        entries = tasks.map((t) => ({
          id: t.id,
          label: t.title,
          sublabel: t.completed ? 'Completed' : 'Active directive',
          kind: 'task',
          content: `Status: ${t.completed ? 'Completed' : 'Active'}\n\nDirective: ${t.title}`,
        }));
      } else {
        entries = [
          {
            id: 'act-guide',
            label: 'The Gestures Cheat Sheet',
            sublabel: 'Open spatial guide',
            kind: 'note',
            content: GESTURE_GUIDE_MD,
          },
          {
            id: 'act-sitrep',
            label: 'Request Verbal SITREP',
            sublabel: 'Ask Jarvis for lab status',
            kind: 'action',
            actionPrompt:
              'Jarvis, give me an ambient lab SITREP on my active projects, hardware blockers, and system readiness.',
          },
          {
            id: 'act-research',
            label: 'Deep Research Briefing',
            sublabel: 'Launch AI & hardware scan',
            kind: 'action',
            actionPrompt: 'Deep research the biggest AI and hardware breakthroughs right now',
          },
        ];
      }

      const pane: SpatialItem = {
        id: nextId('browser'),
        type: 'browser',
        title: orb.title.toUpperCase(),
        orbKind: orb.orbKind,
        browserEntries: entries,
        x: bx,
        y: by,
        width: 340,
        height: 360,
        scale: 1,
        rx: 0,
        ry: 0,
        rz: 0,
        rvy: 0,
        vx: 0,
        vy: 0,
        flying: false,
        scrollY: 0,
        maxScroll: Math.max(0, entries.length * 52 - 260),
        explode: 0,
        grabbedBy: [],
        mode: 'move',
        ox: 0,
        oy: 0,
        tapX: 0,
        tapY: 0,
        holdX: 0,
        holdY: 0,
        holdT: 0,
        scroll0: 0,
        grabY0: 0,
        grabX0: 0,
        rot0x: 0,
        rot0y: 0,
        stretchT: 0,
        barGrab: false,
        pullT: 0,
        hch: 0,
        hs: 1,
        inS: 0.5,
        opacity: 0.05,
        jx: 0,
        jy: 0,
        anim: { k: 'in', t: 0 },
      };
      itemsRef.current.push(pane);
      barehandsFoley.bloom();
    },
    [closeItem, tasks, vaultItems]
  );

  const spawnNoteCard = useCallback(
    (title: string, content: string, x?: number, y?: number, present = false) => {
      const { w, h } = getViewport();
      const cx = x ?? w * 0.5 + (Math.random() - 0.5) * 180;
      const cy = y ?? h * 0.45 + (Math.random() - 0.5) * 100;
      const card: SpatialItem = {
        id: nextId('note'),
        type: 'note',
        title,
        content,
        x: cx,
        y: cy,
        width: 390,
        height: 410,
        scale: 1,
        rx: 0,
        ry: 0,
        rz: 0,
        rvy: 0,
        vx: 0,
        vy: 0,
        flying: false,
        scrollY: 0,
        maxScroll: Math.max(0, content.length * 0.45),
        explode: 0,
        grabbedBy: [],
        mode: 'move',
        ox: 0,
        oy: 0,
        tapX: 0,
        tapY: 0,
        holdX: 0,
        holdY: 0,
        holdT: 0,
        scroll0: 0,
        grabY0: 0,
        grabX0: 0,
        rot0x: 0,
        rot0y: 0,
        stretchT: 0,
        barGrab: false,
        pullT: 0,
        hch: 0,
        hs: 1,
        inS: 0.5,
        opacity: 0.05,
        jx: 0,
        jy: 0,
        anim: present
          ? { k: 'present', t: 0, x0: cx, y0: cy, s0: 0.65, s1: 1.12 }
          : { k: 'in', t: 0 },
      };
      itemsRef.current.push(card);
      if (present) {
        setPresentedId(card.id);
        barehandsFoley.present();
      } else {
        barehandsFoley.bloom();
      }
      return card;
    },
    []
  );

  const spawnModelCard = useCallback(
    (
      title: string,
      modelKind: SpatialItem['modelKind'],
      hologram = true,
      x?: number,
      y?: number
    ) => {
      const { w, h } = getViewport();
      const card: SpatialItem = {
        id: nextId('model'),
        type: 'model',
        title,
        modelKind: modelKind ?? 'arc_reactor',
        hologram,
        x: x ?? w * 0.5 + (Math.random() - 0.5) * 140,
        y: y ?? h * 0.44 + (Math.random() - 0.5) * 80,
        width: 280,
        height: 290,
        scale: 1,
        rx: 0.15,
        ry: 0.4,
        rz: 0,
        rvy: 0,
        vx: 0,
        vy: 0,
        flying: false,
        scrollY: 0,
        maxScroll: 0,
        explode: 0,
        explodeCapable: true,
        grabbedBy: [],
        mode: 'move',
        ox: 0,
        oy: 0,
        tapX: 0,
        tapY: 0,
        holdX: 0,
        holdY: 0,
        holdT: 0,
        scroll0: 0,
        grabY0: 0,
        grabX0: 0,
        rot0x: 0,
        rot0y: 0,
        stretchT: 0,
        barGrab: false,
        pullT: 0,
        hch: 0,
        hs: 1,
        inS: 0.5,
        opacity: 0.05,
        jx: 0,
        jy: 0,
        anim: { k: 'in', t: 0 },
      };
      itemsRef.current.push(card);
      barehandsFoley.bloom();
      showToast('Empty-pinch drag sideways to explode/rebuild!', 2200);
      return card;
    },
    [showToast]
  );

  const spawnMediaCard = useCallback((title: string, imageUrl: string, x?: number, y?: number) => {
    const { w, h } = getViewport();
    const card: SpatialItem = {
      id: nextId('media'),
      type: 'media',
      title,
      imageUrl,
      x: x ?? w * 0.5,
      y: y ?? h * 0.45,
      width: 320,
      height: 260,
      scale: 1,
      rx: 0,
      ry: 0,
      rz: 0,
      rvy: 0,
      vx: 0,
      vy: 0,
      flying: false,
      scrollY: 0,
      maxScroll: 0,
      explode: 0,
      grabbedBy: [],
      mode: 'move',
      ox: 0,
      oy: 0,
      tapX: 0,
      tapY: 0,
      holdX: 0,
      holdY: 0,
      holdT: 0,
      scroll0: 0,
      grabY0: 0,
      grabX0: 0,
      rot0x: 0,
      rot0y: 0,
      stretchT: 0,
      barGrab: false,
      pullT: 0,
      hch: 0,
      hs: 1,
      inS: 0.5,
      opacity: 0.05,
      jx: 0,
      jy: 0,
      anim: { k: 'in', t: 0 },
    };
    itemsRef.current.push(card);
    barehandsFoley.bloom();
    return card;
  }, []);

  const handleBrowserEntryTap = useCallback(
    (browser: SpatialItem, entryIdx: number) => {
      const entries = browser.browserEntries || [];
      const entry = entries[entryIdx];
      if (!entry) return;
      const offsetX = browser.x + (browser.x < getViewport().w / 2 ? 220 : -220);
      if (entry.kind === 'model') {
        spawnModelCard(entry.label, entry.modelKind, entry.hologram ?? true, offsetX, browser.y);
      } else if (entry.kind === 'image' && entry.imageUrl) {
        spawnMediaCard(entry.label, entry.imageUrl, offsetX, browser.y);
      } else if (entry.kind === 'action' && entry.actionPrompt) {
        onSubmitTypedMessage(entry.actionPrompt);
        showToast(`Sent to J.A.R.V.I.S.: ${entry.label}`, 1600);
      } else {
        spawnNoteCard(entry.label, entry.content || '', offsetX, browser.y);
      }
    },
    [onSubmitTypedMessage, showToast, spawnMediaCard, spawnModelCard, spawnNoteCard]
  );

  const resetBoard = useCallback(() => {
    screenStreamsRef.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    screenStreamsRef.current.clear();
    itemsRef.current = [];
    setPresentedId(null);
    const ring = spawnRing(0.5, 0.43);
    toggleOrbs(ring);
    showToast('Board reset — Ring center stage', 1200);
  }, [showToast, spawnRing, toggleOrbs]);

  const spawnLiveScreenCard = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      showToast('Screen capture not supported in this browser', 1800);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const { w, h } = getViewport();
      const id = nextId('screen');
      screenStreamsRef.current.set(id, stream);
      const card: SpatialItem = {
        id,
        type: 'screen',
        title: 'LIVE SCREEN // 3D AR',
        x: w * 0.5,
        y: h * 0.42,
        width: 480,
        height: 300,
        scale: 1,
        rx: 0,
        ry: 0,
        rz: 0,
        rvy: 0,
        vx: 0,
        vy: 0,
        flying: false,
        scrollY: 0,
        maxScroll: 0,
        explode: 0,
        grabbedBy: [],
        mode: 'move',
        ox: 0,
        oy: 0,
        tapX: 0,
        tapY: 0,
        holdX: 0,
        holdY: 0,
        holdT: 0,
        scroll0: 0,
        grabY0: 0,
        grabX0: 0,
        rot0x: 0,
        rot0y: 0,
        stretchT: 0,
        barGrab: false,
        pullT: 0,
        hch: 0,
        hs: 1,
        inS: 0.5,
        opacity: 0.05,
        jx: 0,
        jy: 0,
        anim: { k: 'in', t: 0 },
      };
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        closeItem(card);
      });
      itemsRef.current.push(card);
      barehandsFoley.present();
      showToast('Live Screen pulled into 3D AR!', 1800);
    } catch {
      showToast('Screen share cancelled', 1200);
    }
  }, [closeItem, showToast]);

  const arrangeOrbit = useCallback(() => {
    const { w, h } = getViewport();
    const ring = itemsRef.current.find((i) => i.type === 'ring' && !i.exiting);
    const cx = ring ? ring.x : w * 0.5;
    const cy = ring ? ring.y : h * 0.45;
    const floaters = itemsRef.current.filter(
      (i) => !i.exiting && i.type !== 'ring' && i.type !== 'orb'
    );
    if (floaters.length === 0) {
      showToast('No open cards to arrange', 1100);
      return;
    }
    const radiusX = Math.min(w * 0.36, 440);
    const radiusY = Math.min(h * 0.3, 250);
    floaters.forEach((it, idx) => {
      const ang =
        floaters.length === 1
          ? 0
          : -Math.PI * 0.78 + (idx / (floaters.length - 1)) * Math.PI * 1.56;
      it.x = Math.max(180, Math.min(w - 180, cx + Math.sin(ang) * radiusX));
      it.y = Math.max(150, Math.min(h - 150, cy - Math.cos(ang) * radiusY * 0.75));
      it.rx = 0;
      it.ry = -Math.sin(ang) * 0.16;
      it.scale = Math.min(1, Math.max(0.72, it.scale));
    });
    barehandsFoley.bloom();
    showToast(`Arranged ${floaters.length} cards in orbital arc`, 1400);
  }, [showToast]);

  // Initialize board when overlay opens
  useEffect(() => {
    if (!active) {
      screenStreamsRef.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
      screenStreamsRef.current.clear();
      itemsRef.current = [];
      cursorsRef.current.clear();
      setPresentedId(null);
      return;
    }
    const ring = spawnRing(0.5, 0.43);
    toggleOrbs(ring);
    showToast('Barehands Spatial AR active — tap Ring or Orbs!', 2200);
  }, [active, showToast, spawnRing, toggleOrbs]);

  // Handle external "present" requests from Jarvis AI
  useEffect(() => {
    if (!active || !presentRequest) return;
    if (lastHandledPresentRef.current === presentRequest.id) return;
    lastHandledPresentRef.current = presentRequest.id;
    spawnNoteCard(presentRequest.title, presentRequest.body, undefined, undefined, true);
  }, [active, presentRequest, spawnNoteCard]);

  // Project any SmartUIWidgets / Image Galleries onto the Barehands spatial board
  useEffect(() => {
    if (!active) {
      seenWidgetKeysRef.current.clear();
      return;
    }
    const { w, h } = getViewport();
    canvasWidgets.forEach((widget) => {
      const sig = `${widget.id}:${widget.title}:${JSON.stringify(widget.data || {}).length}`;
      if (seenWidgetKeysRef.current.has(sig)) return;
      seenWidgetKeysRef.current.add(sig);

      if (widget.type === 'gallery' && Array.isArray(widget.data?.images)) {
        const imgs = (widget.data.images as Array<{ title?: string; imageUrl?: string; thumbnailUrl?: string }>)
          .filter((img) => img.imageUrl || img.thumbnailUrl)
          .slice(0, 6);
        const positions: Array<[number, number]> = [
          [w * 0.22, h * 0.28],
          [w * 0.78, h * 0.28],
          [w * 0.2, h * 0.64],
          [w * 0.8, h * 0.64],
          [w * 0.36, h * 0.24],
          [w * 0.64, h * 0.24],
        ];
        imgs.forEach((img, idx) => {
          const [px, py] = positions[idx % positions.length];
          const url = img.thumbnailUrl || img.imageUrl || '';
          spawnMediaCard(img.title || widget.title || 'Image', url, px, py);
        });
        if (imgs.length > 0) {
          showToast(`Projected ${imgs.length} images into Barehands AR`, 1800);
        }
        return;
      }

      const card: SpatialItem = {
        id: nextId('widget'),
        type: 'widget',
        title: widget.title || 'J.A.R.V.I.S. // PROJECTION',
        smartWidget: widget,
        x: w * 0.5,
        y: h * 0.44,
        width: 460,
        height: 390,
        scale: 1,
        rx: 0,
        ry: 0,
        rz: 0,
        rvy: 0,
        vx: 0,
        vy: 0,
        flying: false,
        scrollY: 0,
        maxScroll: 220,
        explode: 0,
        grabbedBy: [],
        mode: 'move',
        ox: 0,
        oy: 0,
        tapX: 0,
        tapY: 0,
        holdX: 0,
        holdY: 0,
        holdT: 0,
        scroll0: 0,
        grabY0: 0,
        grabX0: 0,
        rot0x: 0,
        rot0y: 0,
        stretchT: 0,
        barGrab: false,
        pullT: 0,
        hch: 0,
        hs: 1,
        inS: 0.5,
        opacity: 0.05,
        jx: 0,
        jy: 0,
        anim: { k: 'in', t: 0 },
      };
      itemsRef.current.push(card);
      barehandsFoley.present();
      showToast(`Projected ${widget.title} into Barehands AR`, 1800);
    });
  }, [active, canvasWidgets, showToast, spawnMediaCard]);

  // Project every new Jarvis message (text or voice) into AR when AR is active
  useEffect(() => {
    if (!active) {
      seenMessageIdsRef.current = new Set(messages.map((m) => m.id));
      return;
    }
    const { w, h } = getViewport();
    messages.forEach((m) => {
      if (m.role !== 'jarvis' || m.id === 'welcome') return;
      const { cleanText, extractedWidgets } = extractSmartUIWidgets(m.text || '');
      const textBody = cleanText.trim();
      const cardId = `ar-msg-${m.id}`;
      const existing = itemsRef.current.find((it) => it.id === cardId && !it.exiting);

      if (existing) {
        if (textBody && existing.content !== textBody) {
          existing.content = textBody;
          existing.maxScroll = Math.max(0, textBody.length * 0.45);
        }
        return;
      }

      if (seenMessageIdsRef.current.has(m.id)) return;
      seenMessageIdsRef.current.add(m.id);

      // Spawn any inline widgets not already projected
      const inlineWidgets = [...(m.uiWidget ? [m.uiWidget] : []), ...extractedWidgets];
      inlineWidgets.forEach((iw) => {
        const sig = `${iw.id}:${iw.title}:${JSON.stringify(iw.data || {}).length}`;
        if (seenWidgetKeysRef.current.has(sig)) return;
        seenWidgetKeysRef.current.add(sig);
        const wCard: SpatialItem = {
          id: nextId('widget'),
          type: 'widget',
          title: iw.title || 'J.A.R.V.I.S. // PROJECTION',
          smartWidget: iw,
          x: w * 0.68,
          y: h * 0.46,
          width: 440,
          height: 360,
          scale: 1,
          rx: 0,
          ry: 0,
          rz: 0,
          rvy: 0,
          vx: 0,
          vy: 0,
          flying: false,
          scrollY: 0,
          maxScroll: 200,
          explode: 0,
          grabbedBy: [],
          mode: 'move',
          ox: 0,
          oy: 0,
          tapX: 0,
          tapY: 0,
          holdX: 0,
          holdY: 0,
          holdT: 0,
          scroll0: 0,
          grabY0: 0,
          grabX0: 0,
          rot0x: 0,
          rot0y: 0,
          stretchT: 0,
          barGrab: false,
          pullT: 0,
          hch: 0,
          hs: 1,
          inS: 0.5,
          opacity: 0.05,
          jx: 0,
          jy: 0,
          anim: { k: 'in', t: 0 },
        };
        itemsRef.current.push(wCard);
      });

      if (textBody) {
        const noteCard: SpatialItem = {
          id: cardId,
          type: 'note',
          title: 'J.A.R.V.I.S.',
          content: textBody,
          x: w * 0.72,
          y: h * 0.44,
          width: 390,
          height: 360,
          scale: 1,
          rx: 0,
          ry: 0,
          rz: 0,
          rvy: 0,
          vx: 0,
          vy: 0,
          flying: false,
          scrollY: 0,
          maxScroll: Math.max(0, textBody.length * 0.45),
          explode: 0,
          grabbedBy: [],
          mode: 'move',
          ox: 0,
          oy: 0,
          tapX: 0,
          tapY: 0,
          holdX: 0,
          holdY: 0,
          holdT: 0,
          scroll0: 0,
          grabY0: 0,
          grabX0: 0,
          rot0x: 0,
          rot0y: 0,
          stretchT: 0,
          barGrab: false,
          pullT: 0,
          hch: 0,
          hs: 1,
          inS: 0.5,
          opacity: 0.05,
          jx: 0,
          jy: 0,
          anim: { k: 'in', t: 0 },
        };
        itemsRef.current.push(noteCard);
        barehandsFoley.bloom();
      }
    });
  }, [active, messages]);

  // Boot Webcam + MediaPipe HandLandmarker
  useEffect(() => {
    if (!active) return;
    let cancelled = false;

    const startCameraAndTracker = async () => {
      setTrackingStatus('booting');
      setStatusError(null);
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setTrackingStatus('no-cam');
          setStatusError('Camera API unavailable — mouse/touch spatial mode active');
          return;
        }
        const devs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        const vids = devs.filter((d) => d.kind === 'videoinput');
        setCameras(vids);

        const chosen = vids[camIndex % Math.max(1, vids.length)];
        const stream = await navigator.mediaDevices.getUserMedia({
          video: chosen?.deviceId
            ? { deviceId: { exact: chosen.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const landmarker = await loadHandLandmarker();
        if (cancelled) return;
        landmarkerRef.current = landmarker;
        setTrackingStatus('ready');
        showToast('MediaPipe Hand Tracking Ready', 1400);
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        setTrackingStatus('error');
        setStatusError(
          msg.includes('Permission') || msg.includes('NotAllowed')
            ? 'Camera permission denied — mouse/touch spatial mode active'
            : `Hand tracker fallback (${msg.slice(0, 60)})`
        );
      }
    };

    void startCameraAndTracker();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [active, camIndex, showToast]);

  // Main 60fps loop (MediaPipe + barehands physics + skeleton draw)
  useEffect(() => {
    if (!active) return;
    let rafId = 0;
    let frameCount = 0;
    let fpsT0 = performance.now();

    const loop = (now: number) => {
      const dt = Math.min((now - lastFrameRef.current) / 1000, 0.05);
      lastFrameRef.current = now;

      frameCount++;
      if (now - fpsT0 >= 500) {
        setFps(Math.round((frameCount * 1000) / (now - fpsT0)));
        frameCount = 0;
        fpsT0 = now;
      }

      const { w, h } = getViewport();
      const video = videoRef.current;
      const landmarker = landmarkerRef.current;

      let landmarksList: ReturnType<HandLandmarkerInstance['detectForVideo']>['landmarks'] = [];
      if (
        landmarker &&
        video &&
        video.readyState >= 2 &&
        video.currentTime !== lastVideoTsRef.current
      ) {
        lastVideoTsRef.current = video.currentTime;
        try {
          const res = landmarker.detectForVideo(video, now);
          landmarksList = res.landmarks || [];
        } catch {
          // ignore transient video frame errors
        }
      }

      processBarehandsFrame({
        landmarksList: landmarksList || [],
        now,
        dt,
        viewportW: w,
        viewportH: h,
        cursors: cursorsRef.current,
        items: itemsRef.current,
        clapState: clapRef.current,
        callbacks: {
          onTapItem: (item, cur) => {
            if (item.type === 'ring') {
              toggleOrbs(item);
            } else if (item.type === 'orb') {
              openBrowserForOrb(item);
            } else if (item.type === 'browser') {
              const entries = item.browserEntries || [];
              const topY = item.y - (item.height * item.scale) / 2 + 52 * item.scale;
              const relY = (cur.y - topY) / item.scale + item.scrollY;
              const idx = Math.floor(relY / 52);
              if (idx >= 0 && idx < entries.length) {
                handleBrowserEntryTap(item, idx);
              }
            }
          },
          onCloseItem: closeItem,
          onClap: () => {
            resetBoard();
            showToast('Clap — Ring center stage', 1100);
          },
          onToast: showToast,
          onGrabStart: (item) => {
            if (presentedId && item.id === presentedId) {
              setPresentedId(null);
            }
          },
        },
      });

      // Draw hand skeleton overlay onto canvas
      const skelCanvas = skeletonCanvasRef.current;
      if (skelCanvas) {
        if (skelCanvas.width !== w || skelCanvas.height !== h) {
          skelCanvas.width = w;
          skelCanvas.height = h;
        }
        const ctx = skelCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);
          cursorsRef.current.forEach((cur) => {
            if (!cur.landmarks || cur.landmarks.length < 21) return;
            const pts = cur.landmarks.map((lm) => ({
              x: (1 - lm.x) * w,
              y: lm.y * h,
            }));

            ctx.strokeStyle = cur.pinched
              ? 'rgba(120, 255, 226, 0.72)'
              : cur.fp.ph > 0
                ? 'rgba(251, 191, 36, 0.78)'
                : 'rgba(56, 212, 224, 0.42)';
            ctx.lineWidth = 1.6;
            for (const [a, b] of HAND_CONNECTIONS) {
              ctx.beginPath();
              ctx.moveTo(pts[a].x, pts[a].y);
              ctx.lineTo(pts[b].x, pts[b].y);
              ctx.stroke();
            }

            // Draw claw aiming ray
            if (cur.fp.ph > 0 && cur.fpSplay) {
              ctx.save();
              ctx.strokeStyle =
                cur.clawStrainProgress >= 1
                  ? 'rgba(251, 191, 36, 0.9)'
                  : 'rgba(56, 212, 224, 0.65)';
              ctx.setLineDash([6, 6]);
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.moveTo(cur.x, cur.y);
              ctx.lineTo(cur.x + cur.clawAimDx * 620, cur.y + cur.clawAimDy * 620);
              ctx.stroke();
              ctx.restore();
            }
          });

          // Laser Synth Guitar Strings (6 virtual neon strings across the AR stage)
          if (laserSynthRef.current) {
            const strings = synthStringsRef.current;
            const startY = h * 0.24;
            const gapY = (h * 0.52) / Math.max(1, strings.length - 1);
            const x0 = w * 0.1;
            const x1 = w * 0.9;

            // Detect hand index-tip crossings across strings
            cursorsRef.current.forEach((cur, cid) => {
              if (cid === pointerCursorId || !cur.landmarks || cur.landmarks.length < 9) return;
              const tipY = cur.landmarks[8].y * h;
              const tipX = (1 - cur.landmarks[8].x) * w;
              const prevY = prevTipYRef.current.get(cid);
              prevTipYRef.current.set(cid, tipY);
              if (prevY !== undefined && tipX >= x0 && tipX <= x1) {
                strings.forEach((st, sIdx) => {
                  const sy = startY + sIdx * gapY;
                  if ((prevY < sy && tipY >= sy) || (prevY > sy && tipY <= sy)) {
                    const vel = Math.min(1.2, Math.max(0.35, Math.abs(tipY - prevY) / 18));
                    st.amp = 22 * vel;
                    st.phase = 0;
                    barehandsFoley.pluckString(st.freq, vel);
                  }
                });
              }
            });

            // Draw vibrating laser strings
            strings.forEach((st, sIdx) => {
              const sy = startY + sIdx * gapY;
              st.amp *= Math.pow(0.06, dt);
              st.phase += dt * 46;

              ctx.save();
              ctx.strokeStyle = st.color;
              ctx.lineWidth = st.amp > 1 ? 2.8 : 1.5;
              ctx.shadowColor = st.color;
              ctx.shadowBlur = st.amp > 1 ? 18 : 8;
              ctx.beginPath();
              const segs = 32;
              for (let s = 0; s <= segs; s++) {
                const t = s / segs;
                const px = x0 + (x1 - x0) * t;
                const env = Math.sin(t * Math.PI);
                const py = sy + Math.sin(st.phase + t * Math.PI * 2) * st.amp * env;
                if (s === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.stroke();

              ctx.fillStyle = st.color;
              ctx.font = '600 10px monospace';
              ctx.fillText(st.label, x0 - 24, sy + 3);
              ctx.restore();
            });
          }
        }
      }

      // Direct 60fps GPU-composited DOM updates (zero React re-renders per frame)
      itemsRef.current.forEach((it) => {
        const el = itemElsRef.current.get(it.id);
        if (el) {
          const tx = it.x - it.width / 2 + it.jx;
          const ty = it.y - it.height / 2 + it.jy;
          const rot =
            it.type !== 'model' && (it.rx || it.ry || it.rz)
              ? ` rotateX(${it.rx}rad) rotateY(${it.ry}rad) rotateZ(${it.rz}rad)`
              : '';
          el.style.transform = `translate3d(${tx}px, ${ty}px, 0)${rot} scale(${it.scale * it.hs * it.inS})`;
          el.style.opacity = String(it.opacity);
          if (it.hch > 0.05) {
            el.style.boxShadow = `0 0 ${26 + it.hch * 26}px rgba(120, 255, 226, ${0.3 + it.hch * 0.4})`;
          } else {
            el.style.boxShadow = '';
          }
        }
        const scrollEl = itemScrollElsRef.current.get(it.id);
        if (scrollEl) {
          scrollEl.style.transform = `translate3d(0, ${-it.scrollY}px, 0)`;
        }
      });

      cursorsRef.current.forEach((c) => {
        if (c.id === pointerCursorId) return;
        const cel = cursorElsRef.current.get(c.id);
        if (cel) {
          cel.style.transform = `translate3d(${c.x}px, ${c.y}px, 0)`;
        }
        const ringEl = cursorRingElsRef.current.get(c.id);
        if (ringEl) {
          ringEl.className = `h-8 w-8 rounded-full border-2 transition-transform duration-75 flex items-center justify-center ${
            c.pinched
              ? 'scale-75 border-[#78ffe2] bg-[#78ffe2]/25 shadow-[0_0_20px_rgba(120,255,226,0.75)]'
              : c.fp.ph > 0
                ? 'scale-110 border-amber-400 bg-amber-400/15 shadow-[0_0_22px_rgba(251,191,36,0.7)]'
                : 'border-[#38d4e0]/80 bg-[#38d4e0]/10 shadow-[0_0_12px_rgba(56,212,224,0.45)]'
          }`;
        }
        const barWrap = cursorBarWrapElsRef.current.get(c.id);
        const barFill = cursorBarFillElsRef.current.get(c.id);
        if (barWrap && barFill) {
          if (c.fp.ph > 0 && c.clawStrainProgress > 0) {
            barWrap.style.display = 'block';
            barFill.style.width = `${Math.round(c.clawStrainProgress * 100)}%`;
          } else {
            barWrap.style.display = 'none';
          }
        }
      });

      if (debugPreRef.current) {
        const activeCursors = Array.from(cursorsRef.current.values()).filter(
          (c) => c.id !== pointerCursorId
        );
        debugPreRef.current.textContent =
          `fps: ${fps} | hands: ${activeCursors.length} | items: ${itemsRef.current.length}\n` +
          activeCursors
            .map(
              (c, idx) =>
                `H${idx}: ${c.pinched ? 'PINCH' : c.fpSplay ? 'CLAW' : c.palmOpen ? 'OPEN' : 'idle'} | ${c.fpDbg}`
            )
            .join('\n');
      }

      // Only trigger React reconciliation when items or hands are added/removed
      const sig =
        itemsRef.current.map((i) => i.id).join('|') +
        '::' +
        Array.from(cursorsRef.current.keys())
          .filter((k) => k !== pointerCursorId)
          .join(',');
      if (sig !== lastStructureSigRef.current) {
        lastStructureSigRef.current = sig;
        setRenderTick((t) => (t + 1) % 100000);
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [
    active,
    closeItem,
    handleBrowserEntryTap,
    openBrowserForOrb,
    presentedId,
    resetBoard,
    showToast,
    toggleOrbs,
  ]);

  // Keyboard shortcuts: R (respawn), C (cycle camera), D (debug), Esc (exit)
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const k = e.key.toLowerCase();
      if (k === 'r') {
        resetBoard();
      } else if (k === 'c' && cameras.length > 1) {
        setCamIndex((i) => (i + 1) % cameras.length);
        showToast('Switching camera…', 1000);
      } else if (k === 'd') {
        setShowDebug((v) => !v);
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, cameras.length, onClose, resetBoard, showToast]);

  // Mouse / touch pointer fallback so every spatial card is also interactive without a webcam
  const pointerCursorId = 99;
  const handlePointerDownItem = (e: React.PointerEvent, item: SpatialItem) => {
    if ((e.target as HTMLElement).closest('button, input')) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const rect = containerRef.current?.getBoundingClientRect();
    const px = e.clientX - (rect?.left ?? 0);
    const py = e.clientY - (rect?.top ?? 0);
    const cur = createCursor(pointerCursorId, px, py);
    cur.pinched = true;
    cur.pinchT = performance.now();
    cursorsRef.current.set(pointerCursorId, cur);
    beginItemGrab(item, pointerCursorId, cur, itemsRef.current, performance.now());
  };

  const handlePointerMoveStage = (e: React.PointerEvent) => {
    const cur = cursorsRef.current.get(pointerCursorId);
    if (!cur) return;
    const rect = containerRef.current?.getBoundingClientRect();
    const px = e.clientX - (rect?.left ?? 0);
    const py = e.clientY - (rect?.top ?? 0);
    cur.x = px;
    cur.y = py;
    cur.history.push({ x: px, y: py, t: performance.now() });
    if (cur.history.length > 10) cur.history.shift();

    const held = itemsRef.current.find((k) => k.grabbedBy.includes(pointerCursorId));
    if (held) {
      if (held.mode === 'scroll') {
        held.scrollY = Math.min(
          held.maxScroll,
          Math.max(0, held.scroll0 - (py - held.grabY0) * 1.2)
        );
        const scrollEl = itemScrollElsRef.current.get(held.id);
        if (scrollEl) {
          scrollEl.style.transform = `translate3d(0, ${-held.scrollY}px, 0)`;
        }
      } else if (held.mode === 'move') {
        held.x = px + held.ox;
        held.y = py + held.oy;
        const el = itemElsRef.current.get(held.id);
        if (el) {
          const tx = held.x - held.width / 2 + held.jx;
          const ty = held.y - held.height / 2 + held.jy;
          el.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${held.scale * held.hs * held.inS})`;
        }
      }
    }
  };

  const handlePointerUpStage = () => {
    const cur = cursorsRef.current.get(pointerCursorId);
    if (!cur) return;
    const held = itemsRef.current.find((k) => k.grabbedBy.includes(pointerCursorId));
    if (held) {
      endItemGrab(
        held,
        pointerCursorId,
        cur,
        cursorsRef.current,
        {
          onTapItem: (item, c) => {
            if (item.type === 'ring') toggleOrbs(item);
            else if (item.type === 'orb') openBrowserForOrb(item);
            else if (item.type === 'browser') {
              const entries = item.browserEntries || [];
              const topY = item.y - (item.height * item.scale) / 2 + 52 * item.scale;
              const relY = (c.y - topY) / item.scale + item.scrollY;
              const idx = Math.floor(relY / 52);
              if (idx >= 0 && idx < entries.length) handleBrowserEntryTap(item, idx);
            }
          },
          onCloseItem: closeItem,
          onClap: resetBoard,
          onToast: showToast,
        },
        performance.now()
      );
    }
    cursorsRef.current.delete(pointerCursorId);
  };

  if (!active) return null;

  const items = itemsRef.current;
  const cursors = Array.from(cursorsRef.current.values()).filter((c) => c.id !== pointerCursorId);

  const bindItemEl = (id: string) => (el: HTMLDivElement | null) => {
    if (el) itemElsRef.current.set(id, el);
    else itemElsRef.current.delete(id);
  };
  const bindScrollEl = (id: string) => (el: HTMLDivElement | null) => {
    if (el) itemScrollElsRef.current.set(id, el);
    else itemScrollElsRef.current.delete(id);
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMoveStage}
      onPointerUp={handlePointerUpStage}
      className="fixed inset-0 z-[70] overflow-hidden bg-[#03060B]/35 backdrop-blur-[2px] select-none"
      style={{ perspective: '1100px' }}
    >
      {/* Mirrored Webcam AR Feed */}
      <video
        ref={videoRef}
        playsInline
        muted
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover -scale-x-100 transition-opacity duration-300 ${
          showCameraBg && trackingStatus === 'ready' ? 'opacity-45' : 'opacity-0'
        }`}
      />

      {/* Subtle Spatial Grid Vignette */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 50% 45%, ${getHudTheme(persona).soft} 0%, rgba(3,6,11,0.45) 75%)`,
        }}
      />

      {/* Spotlight Dimmer when an item is Presented */}
      {presentedId && (
        <div className="pointer-events-none absolute inset-0 z-[5] bg-black/55 backdrop-blur-[2px] transition-opacity duration-300" />
      )}

      {/* Hand Skeleton & Claw Aiming Canvas */}
      <canvas
        ref={skeletonCanvasRef}
        className="pointer-events-none absolute inset-0 z-[45] h-full w-full"
      />

      {/* Top Barehands Control Bar */}
      <div className="absolute top-3 inset-x-4 z-[60] flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-[#38d4e0]/30 bg-[#070D18]/85 px-3.5 py-1.5 backdrop-blur-xl shadow-lg">
          <Hand className="h-3.5 w-3.5 text-[#38d4e0]" />
          <span className="font-mono text-[11px] font-semibold tracking-wider text-[#dffaff]">
            BAREHANDS SPATIAL AR
          </span>
          <span
            className={`h-2 w-2 rounded-full ${
              trackingStatus === 'ready'
                ? 'bg-emerald-400 animate-pulse'
                : trackingStatus === 'booting'
                  ? 'bg-amber-400 animate-ping'
                  : 'bg-rose-400'
            }`}
          />
          <span className="font-mono text-[10px] text-[#8fb8d1]">
            {trackingStatus === 'ready'
              ? `${cursors.length} hand${cursors.length === 1 ? '' : 's'} · ${fps}fps`
              : trackingStatus === 'booting'
                ? 'Loading MediaPipe…'
                : statusError || 'Mouse/Touch mode'}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleVoiceOrMic}
            title={
              liveState === 'connected'
                ? micMuted
                  ? 'Unmute microphone'
                  : 'Mute microphone'
                : 'Start live voice with J.A.R.V.I.S.'
            }
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium backdrop-blur-xl cursor-pointer transition-all ${
              liveState === 'connected' && !micMuted
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200 shadow-[0_0_14px_rgba(52,211,153,0.3)]'
                : liveState === 'connected' && micMuted
                  ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                  : 'border-[#38d4e0]/35 bg-[#070D18]/85 text-[#78ffe2] hover:border-[#78ffe2]/60'
            }`}
          >
            {liveState === 'connected' && micMuted ? (
              <MicOff className="h-3.5 w-3.5" />
            ) : (
              <Mic className="h-3.5 w-3.5" />
            )}
            <span>
              {liveState === 'connected'
                ? micMuted
                  ? 'Mic Muted'
                  : isJarvisSpeaking
                    ? 'Speaking…'
                    : 'Voice Live'
                : liveState === 'connecting'
                  ? 'Connecting…'
                  : 'Start Voice'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void spawnLiveScreenCard()}
            title="Pull a live computer screen/window into 3D AR"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#070D18]/85 px-3 py-1.5 text-[11px] font-medium text-[#b5d4e8] hover:border-[#38d4e0]/45 hover:text-white backdrop-blur-xl cursor-pointer"
          >
            <Monitor className="h-3.5 w-3.5 text-[#38d4e0]" />
            <span>Live Screen</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLaserSynthActive((v) => {
                const next = !v;
                showToast(
                  next ? 'Laser Synth ON — wave hand across strings!' : 'Laser Synth OFF',
                  1600
                );
                return next;
              });
            }}
            title="Toggle air-gesture Laser Synth strings"
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium backdrop-blur-xl cursor-pointer transition-all ${
              laserSynthActive
                ? 'border-[#78ffe2]/60 bg-[#38d4e0]/20 text-[#78ffe2] shadow-[0_0_14px_rgba(120,255,226,0.3)]'
                : 'border-white/[0.1] bg-[#070D18]/85 text-[#b5d4e8] hover:border-[#38d4e0]/45 hover:text-white'
            }`}
          >
            <Music className="h-3.5 w-3.5 text-[#38d4e0]" />
            <span>Synth</span>
          </button>

          <button
            type="button"
            onClick={arrangeOrbit}
            title="Arrange open spatial cards in an orbital arc"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#070D18]/85 px-2.5 py-1.5 text-[11px] font-medium text-[#b5d4e8] hover:border-[#38d4e0]/45 hover:text-white backdrop-blur-xl cursor-pointer"
          >
            <Orbit className="h-3.5 w-3.5 text-[#38d4e0]" />
            <span>Orbit</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCameraBg((v) => !v)}
            title="Toggle AR camera backdrop"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#070D18]/85 px-3 py-1.5 text-[11px] font-medium text-[#b5d4e8] hover:border-[#38d4e0]/45 hover:text-white backdrop-blur-xl cursor-pointer"
          >
            {showCameraBg ? <Eye className="h-3.5 w-3.5 text-[#38d4e0]" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>{showCameraBg ? 'AR Cam' : 'Dark HUD'}</span>
          </button>

          {cameras.length > 1 && (
            <button
              type="button"
              onClick={() => setCamIndex((i) => (i + 1) % cameras.length)}
              title="Cycle cameras (C)"
              className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-[#070D18]/85 px-2.5 py-1.5 text-[11px] text-[#b5d4e8] hover:border-[#38d4e0]/45 hover:text-white backdrop-blur-xl cursor-pointer"
            >
              <SwitchCamera className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={resetBoard}
            title="Respawn board (R)"
            className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-[#070D18]/85 px-3 py-1.5 text-[11px] font-medium text-[#b5d4e8] hover:border-[#38d4e0]/45 hover:text-white backdrop-blur-xl cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDebug((v) => !v)}
            title="Gesture Telemetry Debug (D)"
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] backdrop-blur-xl cursor-pointer ${
              showDebug
                ? 'border-[#38d4e0]/60 bg-[#38d4e0]/20 text-[#78ffe2]'
                : 'border-white/[0.1] bg-[#070D18]/85 text-[#b5d4e8] hover:border-[#38d4e0]/45'
            }`}
          >
            <Bug className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            title="Gesture Guide"
            className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-[#070D18]/85 px-2.5 py-1.5 text-[11px] text-[#b5d4e8] hover:border-[#38d4e0]/45 hover:text-white backdrop-blur-xl cursor-pointer"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Exit Barehands AR (Esc)"
            className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/35 bg-rose-500/15 px-3 py-1.5 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25 backdrop-blur-xl cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            <span>Exit AR</span>
          </button>
        </div>
      </div>

      {/* Spatial Glass Items */}
      {items.map((item) => {
        const isPresented = presentedId === item.id;
        const isGrabbed = item.grabbedBy.length > 0;
        const zIdx = isPresented ? 40 : item.type === 'ring' ? 15 : 20;
        const transform = `translate(${item.x - item.width / 2 + item.jx}px, ${
          item.y - item.height / 2 + item.jy
        }px) ${
          item.type !== 'model' && (item.rx || item.ry || item.rz)
            ? `rotateX(${item.rx}rad) rotateY(${item.ry}rad) rotateZ(${item.rz}rad) `
            : ''
        }scale(${item.scale * item.hs * item.inS})`;

        if (item.type === 'ring') {
          return (
            <div
              key={item.id}
              ref={bindItemEl(item.id)}
              onPointerDown={(e) => handlePointerDownItem(e, item)}
              style={{
                width: item.width,
                height: item.height,
                transform,
                opacity: item.opacity,
                zIndex: zIdx,
                willChange: 'transform, opacity',
              }}
              className="absolute top-0 left-0 flex flex-col items-center justify-center cursor-grab active:cursor-grabbing"
            >
              <JarvisRing
                size="lg"
                liveState={liveState}
                isSpeaking={isJarvisSpeaking}
                isThinking={isThinking}
                persona={persona}
                getOutputLevel={getOutputLevel}
                getInputLevel={getInputLevel}
                title="Tap/Pinch Ring to bloom Orbs"
              />
              <button
                type="button"
                onClick={() => onToggleVoiceOrMic()}
                className="mt-1 rounded-full border border-[var(--hud-accent)]/35 bg-[#070D18]/80 px-2.5 py-0.5 font-mono text-[10px] text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/20 cursor-pointer"
              >
                {liveState === 'connected'
                  ? micMuted
                    ? 'MIC MUTED'
                    : isJarvisSpeaking
                      ? 'JARVIS SPEAKING'
                      : 'VOICE LIVE'
                  : 'START VOICE'}
              </button>
            </div>
          );
        }

        if (item.type === 'orb') {
          const Icon =
            item.orbKind === 'notes'
              ? FileText
              : item.orbKind === 'holograms'
                ? Box
                : item.orbKind === 'tasks'
                  ? CheckSquare
                  : Sparkles;
          return (
            <div
              key={item.id}
              ref={bindItemEl(item.id)}
              onPointerDown={(e) => handlePointerDownItem(e, item)}
              style={{
                width: item.width,
                height: item.height,
                transform,
                opacity: item.opacity,
                zIndex: zIdx,
                willChange: 'transform, opacity',
              }}
              className="absolute top-0 left-0 flex flex-col items-center justify-center rounded-full border border-[#38d4e0]/45 bg-[#071526]/75 backdrop-blur-xl shadow-[0_0_28px_rgba(56,212,224,0.22)] hover:border-[#78ffe2] cursor-pointer text-center p-3"
            >
              <Icon className="h-5 w-5 text-[#38d4e0] mb-1" />
              <div className="font-display text-xs font-semibold text-[#eef8ff]">
                {item.title}
              </div>
              <div className="font-mono text-[10px] text-[#8cd8e6] mt-0.5">
                {item.subtitle}
              </div>
            </div>
          );
        }

        if (item.type === 'browser') {
          const entries = item.browserEntries || [];
          return (
            <div
              key={item.id}
              ref={bindItemEl(item.id)}
              onPointerDown={(e) => handlePointerDownItem(e, item)}
              style={{
                width: item.width,
                height: item.height,
                transform,
                opacity: item.opacity,
                zIndex: zIdx,
                willChange: 'transform, opacity',
                boxShadow:
                  item.hch > 0.05
                    ? `0 0 ${24 + item.hch * 24}px rgba(120, 255, 226, ${0.25 + item.hch * 0.45})`
                    : undefined,
              }}
              className={`absolute top-0 left-0 flex flex-col rounded-2xl border backdrop-blur-xl overflow-hidden shadow-2xl ${
                isGrabbed
                  ? 'border-[#78ffe2]/80 bg-[#081b2e]/85'
                  : 'border-[#38d4e0]/35 bg-[#071322]/78'
              }`}
            >
              {/* Grip Bar */}
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.08] bg-white/[0.03] cursor-grab">
                <span className="font-mono text-[11px] font-semibold tracking-wider text-[#38d4e0]">
                  {item.title}
                </span>
                <button
                  type="button"
                  onClick={() => closeItem(item)}
                  className="rounded-full p-1 text-[#8aa4bc] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {/* Scrollable Rows */}
              <div className="flex-1 overflow-hidden relative p-2">
                <div
                  ref={bindScrollEl(item.id)}
                  style={{ transform: `translate3d(0, ${-item.scrollY}px, 0)`, willChange: 'transform' }}
                  className="space-y-1.5"
                >
                  {entries.map((entry, idx) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => handleBrowserEntryTap(item, idx)}
                      className="w-full h-[46px] flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 text-left hover:border-[#38d4e0]/45 hover:bg-[#38d4e0]/10 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[#e6f4ff]">
                          {entry.label}
                        </div>
                        {entry.sublabel && (
                          <div className="truncate font-mono text-[9.5px] text-[#7c9eb8]">
                            {entry.sublabel}
                          </div>
                        )}
                      </div>
                      <span className="font-mono text-[9px] uppercase text-[#38d4e0] ml-2">
                        {entry.kind}
                      </span>
                    </button>
                  ))}
                  {entries.length === 0 && (
                    <div className="py-10 text-center font-mono text-xs text-[#6d88a0]">
                      Empty folder
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        }

        if (item.type === 'note') {
          return (
            <div
              key={item.id}
              ref={bindItemEl(item.id)}
              onPointerDown={(e) => handlePointerDownItem(e, item)}
              style={{
                width: item.width,
                height: item.height,
                transform,
                opacity: item.opacity,
                zIndex: zIdx,
                willChange: 'transform, opacity',
                boxShadow:
                  item.hch > 0.05 || isPresented
                    ? `0 0 ${28 + item.hch * 28}px rgba(120, 255, 226, ${0.3 + item.hch * 0.45})`
                    : undefined,
              }}
              className={`absolute top-0 left-0 flex flex-col rounded-2xl border backdrop-blur-xl overflow-hidden shadow-2xl ${
                isGrabbed || isPresented
                  ? 'border-[#78ffe2]/80 bg-[#081b2e]/88'
                  : 'border-[#38d4e0]/35 bg-[#071322]/80'
              }`}
            >
              {/* Grip Bar */}
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.08] bg-white/[0.04] cursor-grab">
                <span className="truncate font-display text-xs font-semibold text-[#dffaff]">
                  {item.title}
                </span>
                <button
                  type="button"
                  onClick={() => closeItem(item)}
                  className="rounded-full p-1 text-[#8aa4bc] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex-1 overflow-hidden p-4">
                <div
                  ref={bindScrollEl(item.id)}
                  style={{ transform: `translate3d(0, ${-item.scrollY}px, 0)`, willChange: 'transform' }}
                  className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-[#cce4f5] font-sans"
                >
                  {item.content}
                </div>
              </div>
            </div>
          );
        }

        if (item.type === 'model') {
          return (
            <div
              key={item.id}
              ref={bindItemEl(item.id)}
              onPointerDown={(e) => handlePointerDownItem(e, item)}
              style={{
                width: item.width,
                height: item.height,
                transform,
                opacity: item.opacity,
                zIndex: zIdx,
                willChange: 'transform, opacity',
                boxShadow:
                  item.hch > 0.05
                    ? `0 0 ${24 + item.hch * 26}px rgba(120, 255, 226, ${0.3 + item.hch * 0.4})`
                    : undefined,
              }}
              className={`absolute top-0 left-0 flex flex-col items-center justify-between rounded-2xl border backdrop-blur-md p-3 shadow-2xl cursor-grab ${
                isGrabbed
                  ? 'border-[#78ffe2]/80 bg-[#071a2b]/65'
                  : 'border-[#38d4e0]/30 bg-[#071322]/45'
              }`}
            >
              <div className="w-full flex items-center justify-between px-1">
                <span className="font-mono text-[10.5px] font-semibold text-[#78ffe2] truncate">
                  {item.title}
                </span>
                <button
                  type="button"
                  onClick={() => closeItem(item)}
                  className="rounded-full p-1 text-[#8aa4bc] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <SpatialHologramModel
                kind={item.modelKind || 'arc_reactor'}
                hologram={item.hologram ?? true}
                explode={item.explode}
                rx={item.rx}
                ry={item.ry}
                size={220}
                getLiveState={() => ({ explode: item.explode, rx: item.rx, ry: item.ry })}
              />
              <div className="w-full flex items-center gap-2 px-1">
                <span className="font-mono text-[9px] text-[#7fa4bd]">EXPLODE</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={item.explode}
                  onChange={(e) => {
                    item.explode = parseFloat(e.target.value);
                    setRenderTick((t) => t + 1);
                  }}
                  className="flex-1 accent-[#38d4e0] h-1 cursor-pointer"
                />
                <span className="font-mono text-[9px] text-[#38d4e0] w-7 text-right">
                  {Math.round(item.explode * 100)}%
                </span>
              </div>
            </div>
          );
        }

        if (item.type === 'widget' && item.smartWidget) {
          return (
            <div
              key={item.id}
              ref={bindItemEl(item.id)}
              onPointerDown={(e) => handlePointerDownItem(e, item)}
              style={{
                width: item.width,
                height: item.height,
                transform,
                opacity: item.opacity,
                zIndex: zIdx,
                willChange: 'transform, opacity',
                boxShadow:
                  item.hch > 0.05
                    ? `0 0 ${26 + item.hch * 26}px rgba(120, 255, 226, ${0.3 + item.hch * 0.4})`
                    : undefined,
              }}
              className={`absolute top-0 left-0 flex flex-col rounded-2xl border backdrop-blur-xl overflow-hidden shadow-2xl ${
                isGrabbed
                  ? 'border-[#78ffe2]/80 bg-[#081b2e]/88'
                  : 'border-[#38d4e0]/35 bg-[#071322]/82'
              }`}
            >
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.08] bg-white/[0.04] cursor-grab">
                <span className="truncate font-mono text-[11px] font-semibold text-[#78ffe2]">
                  {item.title}
                </span>
                <button
                  type="button"
                  onClick={() => closeItem(item)}
                  className="rounded-full p-1 text-[#8aa4bc] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3">
                <SmartUIRenderer widget={item.smartWidget} onAction={onWidgetAction} />
              </div>
            </div>
          );
        }

        if (item.type === 'screen') {
          const stream = screenStreamsRef.current.get(item.id) || null;
          return (
            <div
              key={item.id}
              ref={bindItemEl(item.id)}
              onPointerDown={(e) => handlePointerDownItem(e, item)}
              style={{
                width: item.width,
                height: item.height,
                transform,
                opacity: item.opacity,
                zIndex: zIdx,
                willChange: 'transform, opacity',
              }}
              className={`absolute top-0 left-0 flex flex-col rounded-2xl border backdrop-blur-xl overflow-hidden shadow-2xl cursor-grab ${
                isGrabbed
                  ? 'border-[#78ffe2]/80 bg-[#081b2e]/85'
                  : 'border-[#38d4e0]/45 bg-[#071322]/80'
              }`}
            >
              <div className="flex items-center justify-between px-3 py-2 border-b border-white/[0.08] bg-white/[0.04]">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="font-mono text-[10.5px] font-semibold text-[#78ffe2] truncate">
                    {item.title}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => closeItem(item)}
                  className="rounded-full p-1 text-[#8aa4bc] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <video
                ref={(vid) => {
                  if (vid) {
                    screenVideoElsRef.current.set(item.id, vid);
                    if (stream && vid.srcObject !== stream) {
                      vid.srcObject = stream;
                      void vid.play().catch(() => {});
                    }
                  } else {
                    screenVideoElsRef.current.delete(item.id);
                  }
                }}
                playsInline
                muted
                className="flex-1 w-full h-full object-contain bg-black pointer-events-none"
              />
            </div>
          );
        }

        if (item.type === 'media') {
          return (
            <div
              key={item.id}
              ref={bindItemEl(item.id)}
              onPointerDown={(e) => handlePointerDownItem(e, item)}
              style={{
                width: item.width,
                height: item.height,
                transform,
                opacity: item.opacity,
                zIndex: zIdx,
                willChange: 'transform, opacity',
              }}
              className="absolute top-0 left-0 flex flex-col rounded-2xl border border-[#38d4e0]/40 bg-[#071322]/75 backdrop-blur-xl overflow-hidden shadow-2xl cursor-grab"
            >
              <div className="flex items-center justify-between px-3 py-2 border-b border-white/[0.08]">
                <span className="font-mono text-[10.5px] text-[#dffaff] truncate">
                  {item.title}
                </span>
                <button
                  type="button"
                  onClick={() => closeItem(item)}
                  className="rounded-full p-1 text-[#8aa4bc] hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              {item.imageUrl && (
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  className="flex-1 w-full object-contain bg-black/30 pointer-events-none"
                />
              )}
            </div>
          );
        }

        return null;
      })}

      {/* Hand Cursor Reticles */}
      {cursors.map((c) => (
        <div
          key={c.id}
          ref={(el) => {
            if (el) cursorElsRef.current.set(c.id, el);
            else cursorElsRef.current.delete(c.id);
          }}
          style={{
            transform: `translate3d(${c.x}px, ${c.y}px, 0)`,
            willChange: 'transform',
          }}
          className="pointer-events-none absolute top-0 left-0 z-[55] -translate-x-1/2 -translate-y-1/2"
        >
          <div
            ref={(el) => {
              if (el) cursorRingElsRef.current.set(c.id, el);
              else cursorRingElsRef.current.delete(c.id);
            }}
            className={`h-8 w-8 rounded-full border-2 transition-transform duration-75 flex items-center justify-center ${
              c.pinched
                ? 'scale-75 border-[#78ffe2] bg-[#78ffe2]/25 shadow-[0_0_20px_rgba(120,255,226,0.75)]'
                : c.fp.ph > 0
                  ? 'scale-110 border-amber-400 bg-amber-400/15 shadow-[0_0_22px_rgba(251,191,36,0.7)]'
                  : 'border-[#38d4e0]/80 bg-[#38d4e0]/10 shadow-[0_0_12px_rgba(56,212,224,0.45)]'
            }`}
          >
            <div className="h-1.5 w-1.5 rounded-full bg-white" />
          </div>
          <div
            ref={(el) => {
              if (el) cursorBarWrapElsRef.current.set(c.id, el);
              else cursorBarWrapElsRef.current.delete(c.id);
            }}
            style={{ display: c.fp.ph > 0 && c.clawStrainProgress > 0 ? 'block' : 'none' }}
            className="mt-1.5 h-1 w-10 rounded-full bg-black/60 overflow-hidden mx-auto"
          >
            <div
              ref={(el) => {
                if (el) cursorBarFillElsRef.current.set(c.id, el);
                else cursorBarFillElsRef.current.delete(c.id);
              }}
              className="h-full bg-amber-400"
              style={{ width: `${Math.round(c.clawStrainProgress * 100)}%` }}
            />
          </div>
        </div>
      ))}

      {/* Toast Notification */}
      {toastMsg && (
        <div className="pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 z-[65] rounded-full border border-[#38d4e0]/40 bg-[#070D18]/90 px-4 py-1.5 font-mono text-xs text-[#dffaff] shadow-xl backdrop-blur-xl">
          {toastMsg}
        </div>
      )}

      {/* Debug Telemetry Overlay (D) */}
      {showDebug && (
        <pre
          ref={debugPreRef}
          className="pointer-events-none absolute bottom-14 left-4 z-[65] rounded-xl border border-[#38d4e0]/35 bg-black/80 p-3 font-mono text-[10.5px] text-[#78ffe2] whitespace-pre shadow-xl"
        >
          {`fps: ${fps} | hands: ${cursors.length} | items: ${items.length}`}
        </pre>
      )}

      {/* Gesture Guide Modal */}
      {showGuide && (
        <div className="absolute bottom-14 right-4 z-[65] w-[360px] rounded-2xl border border-[#38d4e0]/35 bg-[#070D18]/92 p-4 backdrop-blur-xl shadow-2xl">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/[0.08]">
            <span className="font-mono text-xs font-semibold text-[#38d4e0]">
              BAREHANDS GESTURE GUIDE
            </span>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="text-[#8aa4bc] hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="whitespace-pre-wrap text-[11.5px] leading-relaxed text-[#cce4f5]">
            {GESTURE_GUIDE_MD}
          </div>
        </div>
      )}

      {/* Live Voice Captions */}
      {(liveInputTranscript || liveOutputTranscript) && (
        <div className="pointer-events-none absolute bottom-24 left-1/2 -translate-x-1/2 z-[64] max-w-xl w-[90%] flex flex-col items-center gap-1.5">
          {liveInputTranscript && (
            <div className="rounded-xl border border-white/[0.08] bg-[#070D18]/85 px-3.5 py-1.5 text-xs italic text-[#a8d8e6] backdrop-blur-xl">
              You: {liveInputTranscript}
            </div>
          )}
          {liveOutputTranscript && (
            <div className="rounded-xl border border-[#38d4e0]/35 bg-[#071525]/90 px-4 py-2 text-xs text-[#e6fbff] backdrop-blur-xl shadow-lg text-center">
              {liveOutputTranscript}
            </div>
          )}
        </div>
      )}

      {/* AR Command Input + Bottom Hint Bar */}
      <div className="pointer-events-none absolute bottom-2.5 inset-x-4 z-[60] flex flex-col items-center gap-1.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const txt = arInput.trim();
            if (!txt) return;
            setArInput('');
            onSubmitTypedMessage(txt);
          }}
          className="pointer-events-auto flex items-center gap-2 w-full max-w-lg rounded-full border border-[#38d4e0]/35 bg-[#070D18]/88 px-3 py-1.5 backdrop-blur-xl shadow-2xl"
        >
          <button
            type="button"
            onClick={onToggleVoiceOrMic}
            className={`rounded-full p-1.5 transition-colors cursor-pointer ${
              liveState === 'connected' && !micMuted
                ? 'bg-emerald-500/25 text-emerald-300'
                : 'bg-white/[0.06] text-[#78ffe2] hover:bg-[#38d4e0]/20'
            }`}
            title="Toggle Live Voice"
          >
            {liveState === 'connected' && micMuted ? (
              <MicOff className="h-3.5 w-3.5" />
            ) : (
              <Mic className="h-3.5 w-3.5" />
            )}
          </button>
          <input
            type="text"
            value={arInput}
            onChange={(e) => setArInput(e.target.value)}
            placeholder={
              activityStatus
                ? activityStatus
                : 'Ask J.A.R.V.I.S. in AR (e.g. "Show me an arc reactor" or any question)…'
            }
            className="flex-1 bg-transparent text-xs text-[#e8f8ff] placeholder-[#6e8ca6] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!arInput.trim()}
            className="rounded-full bg-[#38d4e0] p-1.5 text-[#03121a] disabled:opacity-35 hover:bg-[#78ffe2] transition-colors cursor-pointer"
            title="Send"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
        <div className="rounded-full border border-white/[0.08] bg-[#070D18]/75 px-4 py-0.5 font-mono text-[9.5px] text-[#83a1ba] backdrop-blur-md">
          Tap Ring = Orbs · Pinch-Drag = Move/Scroll · Hold 1s = 3D Rotate · 2 Hands = Scale · Flick = Throw · Clap = Reset · Claw + Snap = Force Pull · Empty Pinch = Explode Scrub
        </div>
      </div>
    </div>
  );
}
