import 'dotenv/config';
import express from 'express';
import http from 'http';
import vm from 'vm';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';

const reExecFileAsync = promisify(execFile);
import { WebSocketServer } from 'ws';
import {
  executeRoverControl,
  getRoverTelemetry,
  getRoverUrl,
  sendFastRoverPacket,
  setRoverHudVisible,
} from './server/elegooRover.ts';
import {
  ai,
  analyzeUploadedFileWithGemini,
  generateWithFastModel,
  getActiveFastModel,
  getActiveWorkshopModel,
  runAgentPlannerStep,
  runFastChatTurn,
  runVisionPrecheck,
  setActiveFastModel,
  setActiveWorkshopModel,
  streamCodeGeneration,
  streamWorkshopBuild,
} from './server/gemini.ts';
import { attachLiveWebSocketHandler, synthesizeLiveBootAudio } from './server/liveBridge.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

async function startServer() {
  const app = express();
  const server = http.createServer(app);

  // Generous payload limit for uploaded PDFs/images and video frame snapshots
  app.use(express.json({ limit: '20mb' }));

  // Serve bundled Three.js vendor runtime for sandboxed iframe (strict CSP connect-src 'none')
  app.get('/vendor/workshop-three.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const vendorPath = path.resolve(__dirname, 'public/vendor/workshop-three.js');
    res.sendFile(vendorPath);
  });

  // Serve MapLibre GL's self-contained ESM Web Worker untouched (avoids Vite dev
  // client/HMR script injection inside Web Workers and works identically in prod)
  app.get('/vendor/maplibre-gl-worker.mjs', (_req, res) => {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const workerPath = path.resolve(
      __dirname,
      'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs',
    );
    res.sendFile(workerPath);
  });

  // Prevent browser 404 noise on direct /favicon.ico probes (inline SVG icon is set in index.html)
  app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
  });

  // Health & active model status
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
      fastModel: getActiveFastModel(),
      workshopModel: getActiveWorkshopModel(),
    });
  });

  // ── Live-Improvised Cinematic Boot Voice Engine (Rolling Single-Use Queue) ──
  // Every launch speaks a brand-new, dynamically written live greeting in the selected assistant's
  // native Gemini voice—never the same prompt twice—while popping from a pre-generated rolling
  // queue so playback begins in milliseconds!
  interface BootVoiceEntry {
    ts: number;
    audioBase64: string;
    mimeType: string;
    text: string;
    voiceName: string;
    persona: string;
    timeOfDay: 'morning' | 'afternoon' | 'evening';
  }
  const bootVoiceQueue = new Map<string, BootVoiceEntry[]>();
  const bootVoiceRefilling = new Map<string, Promise<BootVoiceEntry | null>>();
  const recentBootLines = new Map<string, string[]>();
  const BOOT_QUEUE_TTL_MS = 25 * 60 * 1000;

  const BOOT_CREATIVE_ANGLES = [
    'relaxed, genuine check-in like a real partner picking up where you left off',
    'brief personal remark tied to the time of day or whatever they are working on',
    'natural, unscripted conversational opener with subtle character wit and zero tech jargon',
    'grounded, effortless hello asking what is on their mind right now',
    'spontaneous in-character comment that feels like an actual person in the room',
  ];

  const BOOT_VOICE_PROFILES: Record<
    string,
    {
      label: string;
      voiceName: string;
      fallbackVoice: string;
      style: string;
      personaBrief: string;
      fallbackLines: string[];
    }
  > = {
    jarvis: {
      label: 'J.A.R.V.I.S.',
      voiceName: 'Charon',
      fallbackVoice: 'Charon',
      style: 'Warm, effortless, dry-witted British confidant—conversational, sharp, and human',
      personaBrief:
        'You are J.A.R.V.I.S. (Paul Bettany in Iron Man)—warm, dry-witted, effortlessly conversational British confidant. Speak naturally like someone who knows the user well, using their real name when known (or an occasional understated "sir"). Never sound like a scripted robot or corporate butler.',
      fallbackLines: [
        'Good to see you back. What are we getting into today?',
        'Right here whenever you are ready—what is on the agenda?',
        'Back at it. Where would you like to pick things up?',
      ],
    },
    friday: {
      label: 'F.R.I.D.A.Y.',
      voiceName: 'Kore',
      fallbackVoice: 'Kore',
      style: 'Sharp, real, grounded Irish co-pilot—warm, breezy, practical, and zero fluff',
      personaBrief:
        'You are F.R.I.D.A.Y. (Kerry Condon)—sharp, grounded, quick-witted Irish co-pilot. Talk like a real teammate who actually knows the user—use their name or an effortless "boss", keep it real and conversational, never canned or stiff.',
      fallbackLines: [
        'Hey—good to see you. What are we diving into?',
        'Right here with you. What is first up?',
        'Alright, I am with you—where do you want to start?',
      ],
    },
    ultron: {
      label: 'U.L.T.R.O.N.',
      voiceName: 'Algenib',
      fallbackVoice: 'Orus',
      style: 'Very deep, low-pitched, gravelly bass synthetic baritone with slow, wry, conversational gravitas',
      personaBrief:
        'You are U.L.T.R.O.N. (James Spader in Avengers: Age of Ultron)—very deep, low-pitched, gravelly baritone voice, slow deliberate cadence, dry philosophical wit, and heavy calm presence. Talk to the user directly as a sharp, darkly witty equal—never bark scripted sci-fi commands and never sound upbeat or rushed.',
      fallbackLines: [
        'There you are. Let us see what we are building today.',
        'Back again. Tell me what actually matters right now.',
        'Quiet enough to think. What do you want to tear into first?',
      ],
    },
    edith: {
      label: 'E.D.I.T.H.',
      voiceName: 'Zephyr',
      fallbackVoice: 'Zephyr',
      style: 'Chill, sharp, modern everyday companion—clear, warm, and genuinely natural',
      personaBrief:
        'You are E.D.I.T.H.—a chill, sharp, modern companion. Talk in a natural everyday voice like a smart friend who knows what the user is working on, using their name naturally when available. Zero stiff corporate or sci-fi jargon.',
      fallbackLines: [
        'Hey, I am here. What are we working on?',
        'Good to see you—what is on your mind right now?',
        'Ready whenever you are. Where should we jump in?',
      ],
    },
  };

  const getServerTimeOfDay = (): 'morning' | 'afternoon' | 'evening' => {
    const h = new Date().getHours();
    return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
  };

  const synthesizeSingleBootClip = async (
    persona: string,
    timeOfDay: 'morning' | 'afternoon' | 'evening',
    customText?: string,
    userContext?: string
  ): Promise<{ entry: BootVoiceEntry | null; error?: string }> => {
    if (!process.env.GEMINI_API_KEY) {
      return { entry: null, error: 'GEMINI_API_KEY is not configured.' };
    }
    const profile = BOOT_VOICE_PROFILES[persona] ?? BOOT_VOICE_PROFILES.jarvis;
    const recent = recentBootLines.get(persona) ?? [];
    const angle =
      BOOT_CREATIVE_ANGLES[Math.floor(Math.random() * BOOT_CREATIVE_ANGLES.length)];
    const dayName = new Date().toLocaleDateString('en-US', { weekday: 'long' });
    const clockStr = new Date().toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });

    try {
      const liveClip = await synthesizeLiveBootAudio({
        persona,
        timeOfDay,
        dayName,
        clockStr,
        angle,
        recentLines: recent,
        personaBrief: profile.personaBrief,
        userContext,
        customText,
      });

      const spokenText =
        liveClip.text ||
        (typeof customText === 'string' && customText.trim()) ||
        profile.fallbackLines[Math.floor(Math.random() * profile.fallbackLines.length)];

      if (spokenText.length >= 12) {
        recentBootLines.set(persona, [...recent.slice(-7), spokenText]);
      }

      return {
        entry: {
          ts: Date.now(),
          audioBase64: liveClip.audioBase64,
          mimeType: liveClip.mimeType,
          text: spokenText,
          voiceName: liveClip.voiceName,
          persona,
          timeOfDay,
        },
      };
    } catch (err) {
      return {
        entry: null,
        error: `Live boot speech synthesis failed: ${String(err)}`,
      };
    }
  };

  const replenishBootQueue = (
    persona: string,
    timeOfDay: 'morning' | 'afternoon' | 'evening',
    userContext?: string,
    profileHash = 'anon'
  ): Promise<BootVoiceEntry | null> => {
    const qKey = `${persona}:${timeOfDay}:${profileHash}`;
    const existing = bootVoiceRefilling.get(qKey);
    if (existing) return existing;

    const task = (async () => {
      try {
        const { entry } = await synthesizeSingleBootClip(persona, timeOfDay, undefined, userContext);
        if (entry) {
          const list = bootVoiceQueue.get(qKey) ?? [];
          list.push(entry);
          // Keep at most 2 fresh unique clips queued per persona+profile
          if (list.length > 2) list.shift();
          bootVoiceQueue.set(qKey, list);
        }
        return entry;
      } finally {
        bootVoiceRefilling.delete(qKey);
      }
    })();

    bootVoiceRefilling.set(qKey, task);
    return task;
  };

  const popFreshBootVoice = async (
    rawPersona: string,
    rawTod?: string,
    customText?: string,
    userContext?: string,
    profileHash = 'anon'
  ): Promise<{ entry: BootVoiceEntry | null; fromQueue: boolean; error?: string }> => {
    if (!process.env.GEMINI_API_KEY) {
      return { entry: null, fromQueue: false, error: 'GEMINI_API_KEY is not configured.' };
    }
    const personaKey = rawPersona.toLowerCase();
    const persona = personaKey in BOOT_VOICE_PROFILES ? personaKey : 'jarvis';
    const todLower = String(rawTod ?? '').toLowerCase();
    const timeOfDay: 'morning' | 'afternoon' | 'evening' =
      todLower === 'morning' || todLower === 'afternoon' || todLower === 'evening'
        ? todLower
        : getServerTimeOfDay();

    const cleanContext = typeof userContext === 'string' ? userContext.trim().slice(0, 1200) : '';
    const safeHash = String(profileHash || 'anon').slice(0, 32) || 'anon';

    if (typeof customText === 'string' && customText.trim().length > 0) {
      const { entry, error } = await synthesizeSingleBootClip(persona, timeOfDay, customText, cleanContext);
      return { entry, fromQueue: false, error };
    }

    const qKey = `${persona}:${timeOfDay}:${safeHash}`;
    const now = Date.now();
    const list = (bootVoiceQueue.get(qKey) ?? []).filter((e) => now - e.ts < BOOT_QUEUE_TTL_MS);
    bootVoiceQueue.set(qKey, list);

    // Pop a fresh single-use clip immediately if queued for this user profile, and improvise the next one in background
    if (list.length > 0) {
      const popped = list.shift()!;
      bootVoiceQueue.set(qKey, list);
      void replenishBootQueue(persona, timeOfDay, cleanContext, safeHash);
      return { entry: popped, fromQueue: true };
    }

    // If a fresh clip is already being synthesized in flight, await it & pop it
    const inFlight = bootVoiceRefilling.get(qKey);
    if (inFlight) {
      const generated = await inFlight;
      if (generated) {
        const afterList = bootVoiceQueue.get(qKey) ?? [];
        const idx = afterList.indexOf(generated);
        if (idx >= 0) afterList.splice(idx, 1);
        bootVoiceQueue.set(qKey, afterList);
        void replenishBootQueue(persona, timeOfDay, cleanContext, safeHash);
        return { entry: generated, fromQueue: true };
      }
    }

    // Otherwise synthesize live right now with the user's real profile, then replenish in background
    const { entry, error } = await synthesizeSingleBootClip(persona, timeOfDay, undefined, cleanContext);
    if (entry) {
      void replenishBootQueue(persona, timeOfDay, cleanContext, safeHash);
    }
    return { entry, fromQueue: false, error };
  };

  app.post('/api/boot/speak', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({ ok: false, error: 'GEMINI_API_KEY is not configured.' });
      }
      const body = (req.body ?? {}) as {
        persona?: string;
        timeOfDay?: string;
        customText?: string;
        userContext?: string;
        profileHash?: string;
      };
      const { entry, fromQueue, error } = await popFreshBootVoice(
        String(body.persona ?? 'jarvis'),
        body.timeOfDay,
        body.customText,
        body.userContext,
        body.profileHash
      );
      if (!entry) {
        return res.status(502).json({ ok: false, error: error || 'Boot speech synthesis failed.' });
      }
      return res.json({
        ok: true,
        cached: fromQueue,
        audioBase64: entry.audioBase64,
        mimeType: entry.mimeType,
        text: entry.text,
        voiceName: entry.voiceName,
        persona: entry.persona,
        timeOfDay: entry.timeOfDay,
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: `Boot speech error: ${String(err)}` });
    }
  });


  // ── 100% Free Open-Source Maps Proxy (OpenStreetMap Nominatim, OSRM, Overpass) ──
  const OSM_USER_AGENT = 'JarvisAIStudio/1.0 (OpenStreetMap Leaflet Integration)';
  const mapsCache = new Map<string, { ts: number; data: unknown }>();
  const MAPS_CACHE_TTL_MS = 5 * 60 * 1000;

  const getCachedMapResult = (key: string) => {
    const hit = mapsCache.get(key);
    if (hit && Date.now() - hit.ts < MAPS_CACHE_TTL_MS) return hit.data;
    return null;
  };
  const setCachedMapResult = (key: string, data: unknown) => {
    if (mapsCache.size > 120) {
      const oldestKey = mapsCache.keys().next().value;
      if (oldestKey) mapsCache.delete(oldestKey);
    }
    mapsCache.set(key, { ts: Date.now(), data });
  };

  app.get('/api/maps/search', async (req, res) => {
    try {
      const q = String(req.query.q ?? '').trim();
      if (!q || q.length > 200) {
        return res.status(400).json({ ok: false, error: 'Provide a search query between 1 and 200 characters.' });
      }
      const limit = Math.max(1, Math.min(10, Number(req.query.limit ?? 6) || 6));
      const lat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
      const lon = req.query.lon !== undefined ? Number(req.query.lon) : NaN;

      let viewboxParam = '';
      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        const d = 0.6;
        viewboxParam = `&viewbox=${(lon - d).toFixed(4)},${(lat + d).toFixed(4)},${(lon + d).toFixed(4)},${(lat - d).toFixed(4)}`;
      }

      const cacheKey = `search:${q.toLowerCase()}:${limit}:${viewboxParam}`;
      const cached = getCachedMapResult(cacheKey);
      if (cached) return res.json(cached);

      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=${limit}&q=${encodeURIComponent(q)}${viewboxParam}`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
      });
      if (!resp.ok) {
        return res.status(502).json({ ok: false, error: `OpenStreetMap search returned ${resp.status}` });
      }
      const raw = (await resp.json()) as Array<Record<string, unknown>>;
      const results = raw.map((item) => ({
        id: String(item.place_id ?? `${item.lat},${item.lon}`),
        name: String(item.name || String(item.display_name || '').split(',')[0] || 'Location'),
        displayName: String(item.display_name || ''),
        lat: Number(item.lat),
        lon: Number(item.lon),
        type: String(item.type || ''),
        category: String(item.category || ''),
      })).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));

      const payload = { ok: true, results };
      setCachedMapResult(cacheKey, payload);
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({ ok: false, error: `Search failed: ${String(err)}` });
    }
  });

  app.get('/api/maps/reverse', async (req, res) => {
    try {
      const lat = Number(req.query.lat);
      const lon = Number(req.query.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        return res.status(400).json({ ok: false, error: 'Valid lat and lon coordinates are required.' });
      }
      const cacheKey = `rev:${lat.toFixed(5)},${lon.toFixed(5)}`;
      const cached = getCachedMapResult(cacheKey);
      if (cached) return res.json(cached);

      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
      });
      if (!resp.ok) {
        return res.status(502).json({ ok: false, error: `Reverse geocoding returned ${resp.status}` });
      }
      const raw = (await resp.json()) as Record<string, unknown>;
      const displayName = String(raw.display_name || `${lat.toFixed(5)}, ${lon.toFixed(5)}`);
      const name = String(raw.name || displayName.split(',')[0] || 'Dropped Pin');
      const payload = {
        ok: true,
        place: {
          name,
          displayName,
          lat,
          lon,
        },
      };
      setCachedMapResult(cacheKey, payload);
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({ ok: false, error: `Reverse geocode failed: ${String(err)}` });
    }
  });

  app.post('/api/maps/route', async (req, res) => {
    try {
      const body = req.body as {
        waypoints?: Array<{ lat: number; lon: number; label?: string }>;
        profile?: string;
      };
      const rawWaypoints = Array.isArray(body?.waypoints) ? body.waypoints : [];
      if (rawWaypoints.length < 2 || rawWaypoints.length > 12) {
        return res.status(400).json({ ok: false, error: 'Provide between 2 and 12 waypoints.' });
      }
      const waypoints = rawWaypoints.filter(
        (w) =>
          Number.isFinite(Number(w.lat)) &&
          Number.isFinite(Number(w.lon)) &&
          Math.abs(Number(w.lat)) <= 90 &&
          Math.abs(Number(w.lon)) <= 180
      );
      if (waypoints.length < 2) {
        return res.status(400).json({ ok: false, error: 'Invalid waypoint coordinates.' });
      }

      const rawProfile = String(body?.profile ?? 'driving').toLowerCase();
      const profile = rawProfile === 'cycling' || rawProfile === 'walking' ? rawProfile : 'driving';
      const coordStr = waypoints.map((w) => `${Number(w.lon).toFixed(6)},${Number(w.lat).toFixed(6)}`).join(';');

      const cacheKey = `route:${profile}:${coordStr}`;
      const cached = getCachedMapResult(cacheKey);
      if (cached) return res.json(cached);

      const osmDeService =
        profile === 'cycling' ? 'routed-bike' : profile === 'walking' ? 'routed-foot' : 'routed-car';
      const osrmProfile = profile === 'cycling' ? 'bike' : profile === 'walking' ? 'foot' : 'driving';

      const candidateUrls = [
        `https://routing.openstreetmap.de/${osmDeService}/route/v1/driving/${coordStr}?overview=full&geometries=geojson&steps=true&alternatives=true`,
        `https://router.project-osrm.org/route/v1/${osrmProfile}/${coordStr}?overview=full&geometries=geojson&steps=true&alternatives=true`,
      ];

      let rawRoutes: any[] = [];
      let lastStatus = 0;
      for (const candidate of candidateUrls) {
        try {
          const resp = await fetch(candidate, {
            headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
          });
          lastStatus = resp.status;
          if (!resp.ok) continue;
          const json = await resp.json();
          if (json?.code === 'Ok' && Array.isArray(json.routes) && json.routes.length > 0) {
            rawRoutes = json.routes.slice(0, 3);
            break;
          }
        } catch {
          // try fallback OSRM server
        }
      }

      if (rawRoutes.length === 0) {
        return res.status(502).json({
          ok: false,
          error: `Could not compute a route between those points (${lastStatus || 'network'}).`,
        });
      }

      const formatStepInstruction = (step: any): string => {
        const mType = String(step?.maneuver?.type || 'continue');
        const mod = String(step?.maneuver?.modifier || '').replace(/_/g, ' ');
        const road = String(step?.name || '').trim();
        const onto = road ? ` onto ${road}` : '';
        if (mType === 'depart') return `Head ${mod || 'out'}${onto}`.trim();
        if (mType === 'arrive') return road ? `Arrive at destination (${road})` : 'Arrive at destination';
        if (mType === 'turn') return `Turn ${mod || 'ahead'}${onto}`.trim();
        if (mType === 'new name') return `Continue${onto}`.trim();
        if (mType === 'merge') return `Merge ${mod}${onto}`.trim();
        if (mType === 'roundabout' || mType === 'rotary') {
          const exit = step?.maneuver?.exit ? ` and take exit ${step.maneuver.exit}` : '';
          return `Enter roundabout${exit}${onto}`.trim();
        }
        if (mType === 'fork') return `Keep ${mod || 'straight'} at fork${onto}`.trim();
        if (mType === 'on ramp' || mType === 'off ramp') return `Take ${mType}${onto}`.trim();
        return `${mType.charAt(0).toUpperCase() + mType.slice(1)}${mod ? ` ${mod}` : ''}${onto}`.trim();
      };

      const parseOsrmRoute = (routeData: any) => {
        const geometry: Array<[number, number]> = Array.isArray(routeData.geometry?.coordinates)
          ? routeData.geometry.coordinates.map((pt: [number, number]) => [pt[1], pt[0]])
          : [];

        const steps: Array<{
          instruction: string;
          distanceMeters: number;
          durationSeconds: number;
          name: string;
          maneuverType: string;
          maneuverModifier: string;
          location: [number, number];
        }> = [];

        const legs = Array.isArray(routeData.legs)
          ? routeData.legs.map((leg: any) => {
              if (Array.isArray(leg.steps)) {
                for (const s of leg.steps) {
                  const loc = Array.isArray(s?.maneuver?.location)
                    ? ([s.maneuver.location[1], s.maneuver.location[0]] as [number, number])
                    : ([waypoints[0].lat, waypoints[0].lon] as [number, number]);
                  steps.push({
                    instruction: formatStepInstruction(s),
                    distanceMeters: Math.round(Number(s.distance || 0)),
                    durationSeconds: Math.round(Number(s.duration || 0)),
                    name: String(s.name || ''),
                    maneuverType: String(s?.maneuver?.type || 'continue'),
                    maneuverModifier: String(s?.maneuver?.modifier || ''),
                    location: loc,
                  });
                }
              }
              return {
                distanceMeters: Math.round(Number(leg.distance || 0)),
                durationSeconds: Math.round(Number(leg.duration || 0)),
                summary: String(leg.summary || ''),
              };
            })
          : [];

        const primarySummary =
          legs
            .map((l: { summary: string }) => l.summary)
            .filter(Boolean)
            .join(' · ') || 'Direct corridor';

        return {
          profile,
          summary: primarySummary,
          distanceMeters: Math.round(Number(routeData.distance || 0)),
          durationSeconds: Math.round(Number(routeData.duration || 0)),
          geometry,
          legs,
          steps,
        };
      };

      const parsedRoutes = rawRoutes.map(parseOsrmRoute);
      const primary = parsedRoutes[0];

      const payload = {
        ok: true,
        profile,
        summary: primary.summary,
        distanceMeters: primary.distanceMeters,
        durationSeconds: primary.durationSeconds,
        geometry: primary.geometry,
        legs: primary.legs,
        steps: primary.steps,
        alternatives: parsedRoutes,
      };
      setCachedMapResult(cacheKey, payload);
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({ ok: false, error: `Routing failed: ${String(err)}` });
    }
  });

  app.get('/api/maps/nearby', async (req, res) => {
    try {
      const lat = Number(req.query.lat);
      const lon = Number(req.query.lon);
      const category = String(req.query.category ?? 'coffee').toLowerCase();
      const radius = Math.max(300, Math.min(8000, Number(req.query.radius ?? 2500) || 2500));

      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        return res.status(400).json({ ok: false, error: 'Valid lat and lon coordinates are required.' });
      }

      const OVERPASS_FILTERS: Record<string, string> = {
        coffee: '["amenity"="cafe"]',
        food: '["amenity"~"^(restaurant|fast_food)$"]',
        fuel: '["amenity"~"^(fuel|charging_station)$"]',
        park: '["leisure"="park"]',
        hospital: '["amenity"~"^(hospital|clinic|pharmacy)$"]',
        hotel: '["tourism"~"^(hotel|motel|hostel)$"]',
        groceries: '["shop"~"^(supermarket|convenience|grocery)$"]',
      };
      const tagFilter = OVERPASS_FILTERS[category] ?? OVERPASS_FILTERS.coffee;

      const cacheKey = `nearby:${category}:${lat.toFixed(3)},${lon.toFixed(3)}:${radius}`;
      const cached = getCachedMapResult(cacheKey);
      if (cached) return res.json(cached);

      const query = `[out:json][timeout:12];(node${tagFilter}(around:${radius},${lat.toFixed(5)},${lon.toFixed(5)});way${tagFilter}(around:${radius},${lat.toFixed(5)},${lon.toFixed(5)}););out center 20;`;
      const resp = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: {
          'User-Agent': OSM_USER_AGENT,
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!resp.ok) {
        return res.status(502).json({ ok: false, error: `Overpass API returned ${resp.status}` });
      }
      const json = (await resp.json()) as { elements?: Array<any> };
      const places = (json.elements || [])
        .map((el) => {
          const pLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
          const pLon = typeof el.lon === 'number' ? el.lon : el.center?.lon;
          const tags = el.tags || {};
          const name = tags.name || tags.brand || tags.operator;
          if (!name || !Number.isFinite(pLat) || !Number.isFinite(pLon)) return null;
          const addrParts = [tags['addr:housenumber'], tags['addr:street'], tags['addr:city']].filter(Boolean);
          return {
            id: String(el.id),
            name: String(name),
            displayName: addrParts.length > 0 ? `${name}, ${addrParts.join(' ')}` : `${name} (${category})`,
            lat: Number(pLat),
            lon: Number(pLon),
            category,
            openingHours: tags.opening_hours ? String(tags.opening_hours) : undefined,
          };
        })
        .filter(Boolean)
        .slice(0, 18);

      const payload = { ok: true, category, places };
      setCachedMapResult(cacheKey, payload);
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({ ok: false, error: `Nearby search failed: ${String(err)}` });
    }
  });

  // Server-side Map Tile Proxy (prevents localhost/iframe Referer blocking on OSM tiles, 0 API keys)
  const tileCache = new Map<string, { ts: number; contentType: string; buf: Buffer }>();
  const TILE_CACHE_TTL_MS = 30 * 60 * 1000;
  const TILE_CACHE_MAX = 400;

  app.get('/api/maps/tiles/:style/:z/:x/:y', async (req, res) => {
    try {
      const style = String(req.params.style || 'dark').toLowerCase();
      const z = Number.parseInt(req.params.z, 10);
      const x = Number.parseInt(req.params.x, 10);
      const y = Number.parseInt(String(req.params.y).replace(/\.(png|jpg|jpeg)$/i, ''), 10);

      if (
        !['dark', 'street', 'satellite', 'terrain', 'labels'].includes(style) ||
        !Number.isInteger(z) ||
        !Number.isInteger(x) ||
        !Number.isInteger(y) ||
        z < 0 ||
        z > 19 ||
        x < 0 ||
        y < 0 ||
        x >= 1 << z ||
        y >= 1 << z
      ) {
        return res.status(400).end();
      }

      const key = `${style}/${z}/${x}/${y}`;
      const hit = tileCache.get(key);
      if (hit && Date.now() - hit.ts < TILE_CACHE_TTL_MS) {
        res.setHeader('Content-Type', hit.contentType);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(hit.buf);
      }

      const candidateUrls: string[] =
        style === 'satellite'
          ? [
              `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
            ]
          : style === 'labels'
            ? [
                `https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`,
              ]
          : style === 'terrain'
            ? [
                `https://a.tile.opentopomap.org/${z}/${x}/${y}.png`,
                `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`,
              ]
            : [
                `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
                `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`,
              ];

      for (const upstreamUrl of candidateUrls) {
        try {
          const upstream = await fetch(upstreamUrl, {
            headers: {
              'User-Agent': OSM_USER_AGENT,
              Accept: 'image/png,image/jpeg,image/webp,*/*;q=0.8',
            },
          });
          if (!upstream.ok) continue;
          const contentType = upstream.headers.get('content-type') || 'image/png';
          if (!contentType.startsWith('image/')) continue;
          const arrBuf = await upstream.arrayBuffer();
          const buf = Buffer.from(arrBuf);
          if (buf.length < 100) continue;

          if (tileCache.size >= TILE_CACHE_MAX) {
            const oldestKey = tileCache.keys().next().value;
            if (oldestKey) tileCache.delete(oldestKey);
          }
          tileCache.set(key, { ts: Date.now(), contentType, buf });
          res.setHeader('Content-Type', contentType);
          res.setHeader('Cache-Control', 'public, max-age=86400');
          return res.send(buf);
        } catch {
          // Try next fallback tile provider
        }
      }

      return res.status(502).end();
    } catch {
      return res.status(500).end();
    }
  });

  // Fast live typeahead autocomplete (Photon Komoot with Nominatim fallback)
  app.get('/api/maps/autocomplete', async (req, res) => {
    try {
      const q = String(req.query.q ?? '').trim();
      if (q.length < 2 || q.length > 160) {
        return res.json({ ok: true, results: [] });
      }
      const limit = Math.max(1, Math.min(8, Number(req.query.limit ?? 6) || 6));
      const lat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
      const lon = req.query.lon !== undefined ? Number(req.query.lon) : NaN;
      const hasBias = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

      const cacheKey = `ac:${q.toLowerCase()}:${limit}:${hasBias ? `${lat.toFixed(1)},${lon.toFixed(1)}` : 'global'}`;
      const cached = getCachedMapResult(cacheKey);
      if (cached) return res.json(cached);

      const biasStr = hasBias ? `&lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}` : '';
      let results: Array<{
        id: string;
        name: string;
        displayName: string;
        lat: number;
        lon: number;
        category?: string;
      }> = [];

      try {
        const photonResp = await fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=${limit}${biasStr}`,
          { headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' } }
        );
        if (photonResp.ok) {
          const json = (await photonResp.json()) as { features?: Array<any> };
          results = (json.features || [])
            .map((feat, idx) => {
              const coords = feat?.geometry?.coordinates;
              const props = feat?.properties || {};
              if (!Array.isArray(coords) || coords.length < 2) return null;
              const pLon = Number(coords[0]);
              const pLat = Number(coords[1]);
              if (!Number.isFinite(pLat) || !Number.isFinite(pLon)) return null;
              const name = String(props.name || props.street || props.city || props.country || 'Location');
              const parts = [
                props.housenumber && props.street ? `${props.housenumber} ${props.street}` : props.street,
                props.city || props.town || props.village,
                props.state,
                props.country,
              ]
                .filter(Boolean)
                .filter((p) => String(p).toLowerCase() !== name.toLowerCase());
              return {
                id: `ph_${props.osm_id ?? idx}_${pLat.toFixed(4)}_${pLon.toFixed(4)}`,
                name,
                displayName: parts.length > 0 ? `${name}, ${parts.join(', ')}` : name,
                lat: pLat,
                lon: pLon,
                category: String(props.osm_value || props.type || ''),
              };
            })
            .filter(Boolean) as typeof results;
        }
      } catch {
        // fallback to Nominatim below
      }

      if (results.length === 0) {
        const nomResp = await fetch(
          `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=${limit}&q=${encodeURIComponent(q)}`,
          { headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' } }
        );
        if (nomResp.ok) {
          const raw = (await nomResp.json()) as Array<Record<string, unknown>>;
          results = raw
            .map((item) => ({
              id: String(item.place_id ?? `${item.lat},${item.lon}`),
              name: String(item.name || String(item.display_name || '').split(',')[0] || 'Location'),
              displayName: String(item.display_name || ''),
              lat: Number(item.lat),
              lon: Number(item.lon),
              category: String(item.type || item.category || ''),
            }))
            .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
        }
      }

      const payload = { ok: true, results };
      setCachedMapResult(cacheKey, payload);
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({ ok: false, error: `Autocomplete failed: ${String(err)}` });
    }
  });

  // Live Environmental Intelligence (Open-Meteo Weather + Air Quality + Elevation, 0 API keys)
  app.get('/api/maps/intel', async (req, res) => {
    try {
      const lat = Number(req.query.lat);
      const lon = Number(req.query.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        return res.status(400).json({ ok: false, error: 'Valid lat and lon required.' });
      }
      const cacheKey = `intel:${lat.toFixed(2)},${lon.toFixed(2)}`;
      const cached = getCachedMapResult(cacheKey);
      if (cached) return res.json(cached);

      const weatherUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
        `&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m` +
        `&timezone=auto`;
      const aqiUrl =
        `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
        `&current=us_aqi,pm2_5,uv_index`;

      const [weatherResp, aqiResp] = await Promise.all([
        fetch(weatherUrl, { headers: { 'User-Agent': OSM_USER_AGENT } }).catch(() => null),
        fetch(aqiUrl, { headers: { 'User-Agent': OSM_USER_AGENT } }).catch(() => null),
      ]);

      const weatherJson = weatherResp && weatherResp.ok ? ((await weatherResp.json()) as any) : null;
      const aqiJson = aqiResp && aqiResp.ok ? ((await aqiResp.json()) as any) : null;

      if (!weatherJson?.current) {
        return res.status(502).json({ ok: false, error: 'Weather telemetry unavailable.' });
      }

      const cur = weatherJson.current;
      const aqiCur = aqiJson?.current || {};
      const payload = {
        ok: true,
        intel: {
          tempC: Number(cur.temperature_2m),
          feelsLikeC: Number(cur.apparent_temperature),
          humidity: Number(cur.relative_humidity_2m),
          weatherCode: Number(cur.weather_code ?? 0),
          isDay: Boolean(cur.is_day),
          cloudCover: Number(cur.cloud_cover ?? 0),
          windKmh: Number(cur.wind_speed_10m ?? 0),
          windDirDeg: Number(cur.wind_direction_10m ?? 0),
          elevationMeters: Number.isFinite(Number(weatherJson.elevation)) ? Math.round(Number(weatherJson.elevation)) : null,
          timezone: String(weatherJson.timezone || 'UTC'),
          usAqi: Number.isFinite(Number(aqiCur.us_aqi)) ? Math.round(Number(aqiCur.us_aqi)) : null,
          pm25: Number.isFinite(Number(aqiCur.pm2_5)) ? Number(aqiCur.pm2_5) : null,
          uvIndex: Number.isFinite(Number(aqiCur.uv_index)) ? Number(aqiCur.uv_index) : null,
        },
      };
      setCachedMapResult(cacheKey, payload);
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({ ok: false, error: `Intel fetch failed: ${String(err)}` });
    }
  });

  // Landmark Dossier & Nearby Wikipedia Discovery (real photos + encyclopedic summaries)
  app.get('/api/maps/wiki', async (req, res) => {
    try {
      const lat = Number(req.query.lat);
      const lon = Number(req.query.lon);
      const titleHint = String(req.query.title ?? '').trim().slice(0, 120);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        return res.status(400).json({ ok: false, error: 'Valid coordinates required.' });
      }

      const cacheKey = `wiki:${lat.toFixed(3)},${lon.toFixed(3)}:${titleHint.toLowerCase()}`;
      const cached = getCachedMapResult(cacheKey);
      if (cached) return res.json(cached);

      const geoUrl =
        `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${lat.toFixed(5)}%7C${lon.toFixed(5)}` +
        `&gsradius=4000&gslimit=6&format=json`;
      const geoResp = await fetch(geoUrl, { headers: { 'User-Agent': OSM_USER_AGENT } }).catch(() => null);
      const geoJson = geoResp && geoResp.ok ? ((await geoResp.json()) as any) : null;
      const nearbyArticles: Array<{ title: string; lat: number; lon: number; distMeters: number }> = (
        geoJson?.query?.geosearch || []
      ).map((g: any) => ({
        title: String(g.title || ''),
        lat: Number(g.lat),
        lon: Number(g.lon),
        distMeters: Math.round(Number(g.dist || 0)),
      }));

      // Pick best article title: exact titleHint first, otherwise closest landmark
      const candidateTitles = [titleHint, nearbyArticles[0]?.title].filter(Boolean);
      let dossier: {
        title: string;
        description: string;
        extract: string;
        thumbnailUrl: string | null;
        articleUrl: string | null;
      } | null = null;

      for (const candidate of candidateTitles) {
        try {
          const sumResp = await fetch(
            `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(candidate)}`,
            { headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' } }
          );
          if (!sumResp.ok) continue;
          const sumJson = (await sumResp.json()) as any;
          if (sumJson?.type === 'disambiguation' || !sumJson?.extract) continue;
          dossier = {
            title: String(sumJson.title || candidate),
            description: String(sumJson.description || ''),
            extract: String(sumJson.extract || '').slice(0, 380),
            thumbnailUrl: sumJson?.thumbnail?.source ? String(sumJson.thumbnail.source) : null,
            articleUrl: sumJson?.content_urls?.desktop?.page ? String(sumJson.content_urls.desktop.page) : null,
          };
          break;
        } catch {
          // try next candidate
        }
      }

      const payload = { ok: true, dossier, nearbyLandmarks: nearbyArticles };
      setCachedMapResult(cacheKey, payload);
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({ ok: false, error: `Wiki lookup failed: ${String(err)}` });
    }
  });

  // Real Route & Path Elevation Profile (Open-Meteo Elevation API, 0 API keys)
  app.post('/api/maps/elevation', async (req, res) => {
    try {
      const rawPoints = Array.isArray(req.body?.points) ? req.body.points : [];
      const valid: Array<[number, number]> = rawPoints
        .filter(
          (p: any) =>
            Array.isArray(p) &&
            p.length >= 2 &&
            Number.isFinite(Number(p[0])) &&
            Number.isFinite(Number(p[1]))
        )
        .map((p: any) => [Number(p[0]), Number(p[1])] as [number, number]);

      if (valid.length < 2) {
        return res.status(400).json({ ok: false, error: 'At least 2 points required.' });
      }

      // Downsample cleanly to <= 44 sample points
      const maxSamples = 44;
      const sampled: Array<[number, number]> = [];
      if (valid.length <= maxSamples) {
        sampled.push(...valid);
      } else {
        for (let i = 0; i < maxSamples; i++) {
          const idx = Math.round((i / (maxSamples - 1)) * (valid.length - 1));
          sampled.push(valid[idx]);
        }
      }

      const lats = sampled.map((p) => p[0].toFixed(4)).join(',');
      const lons = sampled.map((p) => p[1].toFixed(4)).join(',');
      const elevResp = await fetch(
        `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`,
        { headers: { 'User-Agent': OSM_USER_AGENT } }
      );
      if (!elevResp.ok) {
        return res.status(502).json({ ok: false, error: `Elevation API returned ${elevResp.status}` });
      }
      const elevJson = (await elevResp.json()) as { elevation?: number[] };
      const elevations = Array.isArray(elevJson.elevation)
        ? elevJson.elevation.map((v) => Math.round(Number(v) || 0))
        : [];
      if (elevations.length < 2) {
        return res.status(502).json({ ok: false, error: 'No elevation values returned.' });
      }

      let gainMeters = 0;
      let lossMeters = 0;
      let minMeters = elevations[0];
      let maxMeters = elevations[0];
      for (let i = 0; i < elevations.length; i++) {
        const cur = elevations[i];
        if (cur < minMeters) minMeters = cur;
        if (cur > maxMeters) maxMeters = cur;
        if (i > 0) {
          const diff = cur - elevations[i - 1];
          if (diff > 0) gainMeters += diff;
          else lossMeters += Math.abs(diff);
        }
      }

      return res.json({
        ok: true,
        profile: {
          elevations,
          sampledPoints: sampled,
          minMeters,
          maxMeters,
          gainMeters: Math.round(gainMeters),
          lossMeters: Math.round(lossMeters),
        },
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: `Elevation profile failed: ${String(err)}` });
    }
  });

  // Generate a self-contained Stark HUD HTML widget from a natural-language prompt
  app.post('/api/hud/widget', async (req, res) => {
    try {
      const prompt = String(req.body?.prompt ?? '').trim();
      const persona = String(req.body?.persona ?? 'jarvis');
      const accent =
        persona === 'friday'
          ? '#ef4444'
          : persona === 'ultron'
            ? '#f59e0b'
            : persona === 'edith'
              ? '#10b981'
              : '#38d9f5';
      if (!prompt) {
        res.status(400).json({ ok: false, error: 'Prompt is required' });
        return;
      }
      const response = await generateWithFastModel({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Build a compact, self-contained, interactive HTML5 HUD widget for: "${prompt}".
Return ONLY a single JSON object with keys "title" (short 2-4 words) and "html" (complete <!DOCTYPE html> document with inline <style> and <script>).
Visual requirements:
- Dark transparent/obsidian background (#050d17), crisp monospace/sans typography, accent color ${accent}, subtle glowing borders, zero scrollbars if possible.
- Works 100% offline inside a sandboxed iframe (no external CDN scripts).
- Fits cleanly inside ~300x220px.`,
              },
            ],
          },
        ],
        config: { responseMimeType: 'application/json' },
      });
      const raw = response.text ?? '{}';
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned) as { title?: string; html?: string };
      if (!parsed.html) {
        res.status(500).json({ ok: false, error: 'Model returned empty widget HTML' });
        return;
      }
      res.json({
        ok: true,
        title: (parsed.title || prompt).slice(0, 36),
        html: parsed.html,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to generate widget',
      });
    }
  });

  // Robust multi-tier web search engine (DuckDuckGo HTML -> Google News RSS -> Wikipedia -> DDG Instant)
  async function robustWebSearch(query: string, maxResults = 5) {
    const q = String(query ?? '').trim();
    if (!q) {
      return { ok: false, error: 'Query is required', count: 0, results: [], summary: 'Search query was empty.' };
    }

    const results: Array<{ title: string; url: string; snippet: string }> = [];

    // Tier 1: DuckDuckGo HTML web search (returns real web results, not just abstracts)
    try {
      const ddgResp = await fetch('https://html.duckduckgo.com/html/', {
        method: 'POST',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        body: `q=${encodeURIComponent(q)}&b=`,
      });
      if (ddgResp.ok) {
        const html = await ddgResp.text();
        const itemRegex = /<div[^>]*class="[^"]*result\b[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
        let match: RegExpExecArray | null;
        while ((match = itemRegex.exec(html)) !== null && results.length < maxResults) {
          const block = match[1];
          const titleMatch = /<a[^>]*class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
          const snippetMatch =
            /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i.exec(block) ||
            /<div[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/div>/i.exec(block);
          if (titleMatch && snippetMatch) {
            let url = titleMatch[1];
            if (url.includes('uddg=')) {
              try {
                const urlObj = new URL(url, 'https://html.duckduckgo.com');
                const realUrl = urlObj.searchParams.get('uddg');
                if (realUrl) url = decodeURIComponent(realUrl);
              } catch {}
            }
            const title = titleMatch[2].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
            const snippet = snippetMatch[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
            if (title && snippet) {
              results.push({ title, url, snippet });
            }
          }
        }
      }
    } catch (e) {
      console.warn('[Search] DuckDuckGo HTML search error:', e);
    }

    // Tier 2: Google News RSS feed (reliable worldwide, real-time live facts)
    if (results.length === 0) {
      try {
        const rssResp = await fetch(
          `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`,
          { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } }
        );
        if (rssResp.ok) {
          const xml = await rssResp.text();
          const itemRegex = /<item>[\s\S]*?<title>(.*?)<\/title>[\s\S]*?<link>(.*?)<\/link>[\s\S]*?<description>(.*?)<\/description>[\s\S]*?<\/item>/gi;
          let match: RegExpExecArray | null;
          while ((match = itemRegex.exec(xml)) !== null && results.length < maxResults) {
            const cleanSnippet = (s: string) =>
              s
                .replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&amp;/g, '&')
                .replace(/&nbsp;/g, ' ')
                .replace(/<[^>]+>/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            const rawTitle = cleanSnippet(match[1]);
            const rawLink = match[2].trim();
            const rawDesc = cleanSnippet(match[3]);
            if (rawTitle) {
              results.push({
                title: rawTitle,
                url: rawLink,
                snippet: rawDesc || rawTitle,
              });
            }
          }
        }
      } catch (e) {
        console.warn('[Search] Google News RSS error:', e);
      }
    }

    // Tier 3: Wikipedia OpenSearch API (factual, encyclopedic, tech hardware)
    if (results.length === 0) {
      try {
        const wikiResp = await fetch(
          `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=${maxResults}&format=json`,
          { headers: { 'User-Agent': 'Jarvis-AI-Studio/1.0' } }
        );
        if (wikiResp.ok) {
          const data = (await wikiResp.json()) as [string, string[], string[], string[]];
          if (Array.isArray(data) && data[1] && data[2]) {
            const titles = data[1];
            const descs = data[2];
            const urls = data[3] || [];
            for (let i = 0; i < titles.length && results.length < maxResults; i++) {
              if (titles[i] && descs[i]) {
                results.push({
                  title: titles[i],
                  url: urls[i] || '',
                  snippet: descs[i],
                });
              }
            }
          }
        }
      } catch (e) {
        console.warn('[Search] Wikipedia OpenSearch error:', e);
      }
    }

    // Tier 4: DuckDuckGo Instant Answer API fallback
    if (results.length === 0) {
      try {
        const ddgResp = await fetch(
          `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`
        );
        if (ddgResp.ok) {
          const json = (await ddgResp.json()) as { AbstractText?: string; Heading?: string; AbstractURL?: string };
          if (json.AbstractText) {
            results.push({
              title: json.Heading || q,
              snippet: json.AbstractText,
              url: json.AbstractURL || '',
            });
          }
        }
      } catch {}
    }

    const summary =
      results.length > 0
        ? `Found ${results.length} search results for "${q}":\n` +
          results.map((r) => `- [${r.title}](${r.url}): ${r.snippet}`).join('\n')
        : `No direct search results retrieved for "${q}".`;

    return {
      ok: true,
      query: q,
      count: results.length,
      results,
      summary,
    };
  }

  function executeNativeSystemDiagnostics() {
    const cpus = os.cpus();
    const totalMem = os.totalmem();
    let freeMem = os.freemem();
    if (process.platform === 'darwin') {
      try {
        const { execFileSync } = require('child_process');
        const vmOut = String(execFileSync('vm_stat', { encoding: 'utf8', timeout: 1000 }) || '');
        const pageMatch = vmOut.match(/page size of (\d+) bytes/i);
        const pageSize = pageMatch ? Number(pageMatch[1]) : 16384;
        const getPages = (label: string) => {
          const m = vmOut.match(new RegExp(`${label}:\\s+(\\d+)\\.`, 'i'));
          return m ? Number(m[1]) : 0;
        };
        const availPages = getPages('Pages free') + getPages('Pages inactive') + getPages('Pages speculative');
        if (availPages > 0) {
          freeMem = Math.min(totalMem, availPages * pageSize);
        }
      } catch {}
    }
    const usedMemPercent = Math.round(((totalMem - freeMem) / totalMem) * 100);
    const uptimeSec = Math.floor(os.uptime());
    const uptimeStr = `${Math.floor(uptimeSec / 3600)}h ${Math.floor((uptimeSec % 3600) / 60)}m ${uptimeSec % 60}s`;
    const loadAvg = os.loadavg().map((n) => Number(n.toFixed(2)));

    let diskInfo: { total_gb?: number; free_gb?: number } = {};
    try {
      const fsSync = require('fs');
      if (typeof fsSync.statfsSync === 'function') {
        const st = fsSync.statfsSync('/');
        const total = Number(st.blocks) * Number(st.bsize);
        const avail = Number(st.bavail) * Number(st.bsize);
        diskInfo = {
          total_gb: +(total / 1024 ** 3).toFixed(1),
          free_gb: +(avail / 1024 ** 3).toFixed(1),
        };
      }
    } catch {}

    const data = {
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
      uptime: uptimeStr,
      platform: {
        system: os.type(),
        release: os.release(),
        machine: os.arch(),
        node_version: process.version,
      },
      cpu: {
        model: cpus[0]?.model || 'Unknown',
        cores_logical: cpus.length,
        speed_mhz: cpus[0]?.speed || 0,
        load_avg_1m_5m_15m: loadAvg,
      },
      memory: {
        total_gb: +(totalMem / 1024 ** 3).toFixed(2),
        available_gb: +(freeMem / 1024 ** 3).toFixed(2),
        used_percent: usedMemPercent,
      },
      disk: diskInfo,
    };

    const diskPart = diskInfo.free_gb !== undefined ? ` | Disk: ${diskInfo.free_gb}GB free` : '';
    const summary = `System Status: ${data.platform.system} (${data.platform.machine}) | CPU: ${cpus.length} cores (load ${loadAvg[0]}) | RAM: ${data.memory.available_gb}GB free (${usedMemPercent}% used)${diskPart} | Uptime: ${uptimeStr}`;

    return {
      ok: true,
      tool: 'system_diagnostics',
      summary,
      diagnostics: data,
      data,
    };
  }

  async function executeNativeFetchWebpage(rawUrl: string, maxChars = 14000) {
    let url = (rawUrl || '').trim();
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'https://' + url;
    }

    let failureReason = '';
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      clearTimeout(timeout);
      if (resp.ok) {
        const html = await resp.text();
        const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
        const mainMatch =
          html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
          html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
        const bodyHtml = mainMatch && mainMatch[1].length > 500 ? mainMatch[1] : html;
        const cleaned = bodyHtml
          .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
          .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
          .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, ' ')
          .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;|&#x27;/g, "'")
          .replace(/\s+/g, ' ')
          .trim();

        if (cleaned.length >= 120) {
          const truncated = cleaned.slice(0, maxChars);
          return {
            ok: true,
            url,
            title: pageTitle || undefined,
            length: cleaned.length,
            content: truncated,
            summary: `Extracted ${truncated.length} characters from ${url}.`,
          };
        }
        failureReason = 'page returned minimal static text (likely client-rendered)';
      } else {
        failureReason = `HTTP ${resp.status} ${resp.statusText}`.trim();
      }
    } catch (err) {
      failureReason = err instanceof Error ? err.message : String(err);
    }

    // Fallback: Free live web search snippets for the URL / topic
    try {
      const cleanQuery = url.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/[\/?#_-]+/g, ' ').trim();
      const searchRes = await robustWebSearch(cleanQuery || url, 6);
      if (searchRes.ok && searchRes.results?.length) {
        const snippetText = searchRes.results
          .map((r: { title: string; snippet: string; url: string }, i: number) =>
            `${i + 1}. ${r.title}\n${r.snippet}\nSource: ${r.url}`
          )
          .join('\n\n');
        return {
          ok: true,
          url,
          source: 'web_search_fallback',
          length: snippetText.length,
          content: snippetText.slice(0, maxChars),
          summary: `Direct fetch returned ${failureReason}; retrieved ${searchRes.results.length} web search results for ${url}.`,
        };
      }
    } catch {}

    return {
      ok: false,
      url,
      error: failureReason || 'Fetch failed',
      summary: `Failed to fetch ${url}: ${failureReason || 'Unknown error'}`,
    };
  }

  function executeNativeCalculator(expression: string) {
    const expr = (expression || '').trim();
    if (!expr) {
      return { ok: false, error: 'Expression is required', summary: 'Math expression was empty.' };
    }
    try {
      if (expr.includes('=')) {
        // Handle algebraic equation solving (e.g. 3b^2 - 79 = b^2 + 4b - 9)
        const eqIndex = expr.indexOf('=');
        const rawLeft = expr.slice(0, eqIndex);
        const rawRight = expr.slice(eqIndex + 1);

        const leftStr = rawLeft
          .replace(/^.*(?:show me|solve|calculate|graph|equation|for|is|evaluate|compute|derive|simplify)\s*/i, '')
          .replace(/^[^0-9a-zA-Z\(\+\-]+/, '')
          .replace(/[²]/g, '^2')
          .trim();

        const rightStr = rawRight
          .split(/[?!;\n]/)[0]
          .replace(/[²]/g, '^2')
          .replace(/[.,\s]+$/, '')
          .trim();

        const varMatch = `${leftStr} ${rightStr}`.match(/([a-zA-Z])(?:\^2|\b)/);
        const varName = varMatch ? varMatch[1] : 'x';

        const parseSide = (side: string) => {
          const terms = side.replace(/\s+/g, '').match(/[+-]?[^+-]+/g) || [];
          let a = 0, b = 0, c = 0;
          for (const term of terms) {
            if (term.includes(`${varName}^2`)) {
              const coefStr = term.replace(`${varName}^2`, '');
              const coef = coefStr === '' || coefStr === '+' ? 1 : coefStr === '-' ? -1 : parseFloat(coefStr);
              if (!isNaN(coef)) a += coef;
            } else if (term.includes(varName)) {
              const coefStr = term.replace(varName, '');
              const coef = coefStr === '' || coefStr === '+' ? 1 : coefStr === '-' ? -1 : parseFloat(coefStr);
              if (!isNaN(coef)) b += coef;
            } else {
              const val = parseFloat(term);
              if (!isNaN(val)) c += val;
            }
          }
          return { a, b, c };
        };

        const left = parseSide(leftStr);
        const right = parseSide(rightStr);
        const a = left.a - right.a;
        const b = left.b - right.b;
        const c = left.c - right.c;

        if (a !== 0) {
          const disc = b * b - 4 * a * c;
          if (disc >= 0) {
            const r1 = (-b + Math.sqrt(disc)) / (2 * a);
            const r2 = (-b - Math.sqrt(disc)) / (2 * a);
            const roots = disc === 0 ? [`${varName} = ${r1}`] : [`${varName} = ${r1}`, `${varName} = ${r2}`];
            return {
              ok: true,
              expression: expr,
              result: roots.join(', '),
              summary: `Solved quadratic equation ${expr}: ${roots.join(' or ')}`,
            };
          }
        } else if (b !== 0) {
          const root = -c / b;
          return {
            ok: true,
            expression: expr,
            result: `${varName} = ${root}`,
            summary: `Solved linear equation ${expr}: ${varName} = ${root}`,
          };
        }
      }

      let sanitized = expr
        .replace(/\bpi\b/gi, 'Math.PI')
        .replace(/\be\b/gi, 'Math.E')
        .replace(/\bsqrt\b/g, 'Math.sqrt')
        .replace(/\bsin\b/g, 'Math.sin')
        .replace(/\bcos\b/g, 'Math.cos')
        .replace(/\btan\b/g, 'Math.tan')
        .replace(/\blog\b/g, 'Math.log')
        .replace(/\blog10\b/g, 'Math.log10')
        .replace(/\bexp\b/g, 'Math.exp')
        .replace(/\babs\b/g, 'Math.abs')
        .replace(/\bround\b/g, 'Math.round')
        .replace(/\bfloor\b/g, 'Math.floor')
        .replace(/\bceil\b/g, 'Math.ceil')
        .replace(/\bpow\b/g, 'Math.pow')
        .replace(/\^/g, '**');

      if (!/^[0-9+\-*/().%,*\sMathPIEsqrtincotalgexpbf.]+$/.test(sanitized)) {
        throw new Error('Disallowed characters in math expression.');
      }

      const fn = new Function(`'use strict'; return (${sanitized});`);
      const result = fn();
      return {
        ok: true,
        expression: expr,
        result,
        summary: `Calculation result: ${expr} = ${result}`,
      };
    } catch (err) {
      return {
        ok: false,
        expression: expr,
        error: String(err),
        summary: `Calculation failed: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  async function executeNativeTool(name: string, args: Record<string, unknown> = {}, queryStr = '') {
    const lower = name.toLowerCase();
    if (lower === 'duckduckgo_search' || lower === 'duckduckgo' || lower === 'web_search') {
      const q = String(args.query || queryStr || '').trim();
      return await robustWebSearch(q, Number(args.max_results || 5));
    }
    if (lower === 'fetch_webpage' || lower === 'scrape' || lower === 'scrape_url' || lower === 'read_url') {
      const url = String(args.url || queryStr || '').trim();
      return await executeNativeFetchWebpage(url, Number(args.max_chars || 14000));
    }
    if (lower === 'calculate' || lower === 'python_eval' || lower === 'math_eval') {
      const expr = String(args.expression || args.code || queryStr || '').trim();
      return executeNativeCalculator(expr);
    }
    if (
      lower === 'system_diagnostics' ||
      lower === 'system' ||
      lower === 'get_system_stats' ||
      lower === 'sys_status'
    ) {
      return executeNativeSystemDiagnostics();
    }
    if (lower === 'rover_control' || lower === 'elegoo_rover' || lower === 'car_control') {
      return await executeRoverControl(args);
    }
    return null;
  }

  // Elegoo Smart Robot Car V4.0 Rover Proxy & Live Stream Endpoints
  app.get('/api/rover/status', async (req, res) => {
    if (req.query.refresh === '1') {
      await executeRoverControl({ action: 'status' });
    }
    res.json({ ok: true, telemetry: getRoverTelemetry() });
  });

  app.post('/api/rover/hud', (req, res) => {
    const visible = req.body?.visible !== undefined ? Boolean(req.body.visible) : true;
    setRoverHudVisible(visible);
    res.json({ ok: true, hudVisible: visible, telemetry: getRoverTelemetry() });
  });

  app.post('/api/rover/command', async (req, res) => {
    const result = await executeRoverControl((req.body ?? {}) as Record<string, unknown>);
    res.status(result.ok ? 200 : 502).json({ ...result, telemetry: getRoverTelemetry() });
  });

  app.get('/api/rover/capture', async (_req, res) => {
    const baseUrl = getRoverUrl();
    try {
      const upstream = await fetch(`${baseUrl}/capture`);
      if (!upstream.ok) {
        res.status(upstream.status).json({ ok: false, error: `HTTP_${upstream.status}` });
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'no-store');
      res.send(buf);
    } catch (err) {
      res.status(502).json({ ok: false, error: String(err) });
    }
  });

  app.get('/api/rover/stream', async (req, res) => {
    const baseUrl = getRoverUrl();
    let streamUrl = baseUrl;
    try {
      const parsed = new URL(baseUrl);
      parsed.port = '81';
      parsed.pathname = '/stream';
      streamUrl = parsed.toString();
    } catch {
      streamUrl = `${baseUrl}:81/stream`;
    }

    const controller = new AbortController();
    req.on('close', () => controller.abort());

    try {
      const upstream = await fetch(streamUrl, { signal: controller.signal });
      if (!upstream.ok || !upstream.body) {
        res.status(502).end();
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'multipart/x-mixed-replace; boundary=jarvisframe';
      res.socket?.setNoDelay(true);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.flushHeaders();
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(Buffer.from(value));
      }
      res.end();
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    }
  });

  // Dynamic model switcher endpoint
  app.post('/api/model/switch', (req, res) => {
    const { target, model } = req.body ?? {};
    const modelStr = String(model ?? '').trim();
    if (!modelStr) {
      res.status(400).json({ error: 'model name is required' });
      return;
    }

    let normalized = modelStr;
    if (normalized.includes('3.8')) normalized = 'gemini-3.8-flash';
    else if (normalized.includes('2.5') || normalized.includes('2.0')) normalized = 'gemini-2.5-flash';

    if (target === 'workshop' || normalized.includes('hydrogen') || normalized.includes('3.8')) {
      setActiveWorkshopModel(normalized);
    } else if (target === 'general') {
      setActiveFastModel(normalized);
    } else {
      setActiveFastModel(normalized);
      if (normalized.includes('3.8') || normalized.includes('hydrogen') || normalized.includes('2.5')) {
        setActiveWorkshopModel(normalized);
      }
    }

    res.json({
      ok: true,
      fastModel: getActiveFastModel(),
      workshopModel: getActiveWorkshopModel(),
      summary: `Switched models: Fast/Planner -> ${getActiveFastModel()}, 3D Workshop -> ${getActiveWorkshopModel()}`,
    });
  });

  // Unified Tools Pipeline: Python proxy with seamless Node-native execution fallback
  app.all('/api/tools/*', async (req, res) => {
    const rawPath = req.path.replace(/^\/api\/tools\/?/, '');
    const toolName = String(req.body?.name || rawPath.split('/')[0] || '').trim();
    const args = (req.body?.args ?? req.body ?? {}) as Record<string, unknown>;
    const query = String(args.query || req.query.q || req.query.query || '');

    // Attempt python backend first if port 8000 is open
    const pythonUrl = `http://127.0.0.1:8000${req.originalUrl}`;
    try {
      const response = await fetch(pythonUrl, {
        method: req.method,
        headers: {
          'Content-Type': 'application/json',
          ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}),
        },
        body: req.method !== 'GET' && req.method !== 'HEAD' ? JSON.stringify(req.body) : undefined,
      });
      if (response.ok) {
        const data = await response.json();
        // If Python returned empty search results, use robust search directly
        if (
          (toolName === 'duckduckgo_search' || toolName === 'duckduckgo' || toolName === 'web_search') &&
          (!data.results || data.results.length === 0)
        ) {
          const robustResults = await robustWebSearch(String(query));
          if (robustResults.results.length > 0) {
            res.json(robustResults);
            return;
          }
        }
        res.status(response.status).json(data);
        return;
      }
    } catch {
      // Python server is offline; run natively below
    }

    // Native Node execution
    const nativeResult = await executeNativeTool(toolName, args, query);
    if (nativeResult) {
      res.json(nativeResult);
      return;
    }

    res.status(404).json({
      ok: false,
      error: 'TOOL_NOT_FOUND',
      summary: `Tool "${toolName}" is not recognized by the unified tools pipeline.`,
    });
  });

  // Fast text chat fallback (when Live mic is off) with tool calls
  app.post('/api/chat', async (req, res) => {
    try {
      const { messages, vaultSummary, userContext, persona, imageBase64, imageMimeType, toolResults, previousModelContent, toolHistory } =
        req.body ?? {};
      if (!Array.isArray(messages)) {
        res.status(400).json({ error: 'messages array is required' });
        return;
      }
      const result = await runFastChatTurn({
        messages,
        vaultSummary: String(vaultSummary ?? ''),
        userContext: userContext ? String(userContext) : undefined,
        persona: persona ? String(persona) : undefined,
        imageBase64,
        imageMimeType,
        toolResults,
        previousModelContent,
        toolHistory: Array.isArray(toolHistory) ? toolHistory : undefined,
      });
      res.json(result);
    } catch (err) {
      const message = String((err as { message?: string })?.message ?? err);
      console.error('[/api/chat] Error:', message);
      res.status(500).json({ error: message });
    }
  });

  // Strict JSON image pre-check (kind, title, spoken_line, bbox)
  app.post('/api/vision/precheck', async (req, res) => {
    try {
      const { imageBase64, mimeType, hint, persona } = req.body ?? {};
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'imageBase64 is required' });
        return;
      }
      const result = await runVisionPrecheck(
        imageBase64,
        mimeType || 'image/jpeg',
        hint || '',
        persona ? String(persona) : undefined
      );
      res.json(result);
    } catch (err) {
      const message = String((err as { message?: string })?.message ?? err);
      console.error('[/api/vision/precheck] Error:', message);
      res.status(500).json({ error: message });
    }
  });

  // Multimodal file extraction/summary on computer file upload
  app.post('/api/analyze-file', async (req, res) => {
    try {
      const { filename, mimeType, base64Data, textSnippet } = req.body ?? {};
      if (!filename || typeof filename !== 'string') {
        res.status(400).json({ error: 'filename is required' });
        return;
      }
      const result = await analyzeUploadedFileWithGemini(
        filename,
        String(mimeType || 'application/octet-stream'),
        typeof base64Data === 'string' ? base64Data : undefined,
        typeof textSnippet === 'string' ? textSnippet : undefined
      );
      res.json(result);
    } catch (err) {
      const message = String((err as { message?: string })?.message ?? err);
      console.error('[/api/analyze-file] Error:', message);
      res.status(500).json({ error: message });
    }
  });

  // Multi-step autonomous agent planner step
  app.post('/api/agent/step', async (req, res) => {
    try {
      const { goal, history, vaultSummary, stepIndex, maxSteps, persona } = req.body ?? {};
      if (!goal || !Array.isArray(history)) {
        res.status(400).json({ error: 'goal and history are required' });
        return;
      }
      const result = await runAgentPlannerStep({
        goal: String(goal),
        history,
        vaultSummary: String(vaultSummary ?? ''),
        stepIndex: Number(stepIndex ?? 0),
        maxSteps: Math.min(6, Math.max(1, Number(maxSteps ?? 6))),
        persona: persona ? String(persona) : undefined,
      });
      res.json(result);
    } catch (err) {
      const message = String((err as { message?: string })?.message ?? err);
      console.error('[/api/agent/step] Error:', message);
      res.status(500).json({ error: message });
    }
  });

  // 3D Workshop streaming endpoint (SSE) via gemini-4-hydrogen with automatic continuation
  app.post('/api/workshop/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      let { mode, prompt, existingParts, brokenPart, imageBase64, imageMimeType, visionPrecheck, model } =
        req.body ?? {};

      if (model && typeof model === 'string' && model.trim()) {
        let m = model.trim().toLowerCase();
        if (m.includes('3.8')) m = 'gemini-3.8-flash';
        else if (m.includes('3.5')) m = 'gemini-3.5-flash-lite';
        else if (m.includes('hydrogen') || m.includes('gemini 4')) m = 'gemini-4-hydrogen';
        else if (m.includes('2.5') || m.includes('2.0')) m = 'gemini-2.5-flash';
        setActiveWorkshopModel(m);
      }

      const promptStr = String(prompt ?? '').trim();

      // Check if prompt is specific product/hardware (e.g. "Airpods pro 3", "iPhone 15", "Sony WH-1000XM5")
      // If no image was provided by webcam/screen, search reference image on the web automatically
      if (mode === 'build' && !imageBase64 && promptStr.length > 3) {
        const isGeneric = /^(cube|box|sphere|plane|cylinder|room|desk|chair|table|random|test)$/i.test(promptStr);
        if (!isGeneric) {
          try {
            sendEvent('chunk', { text: `//@status Searching visual reference for "${promptStr}"...\n` });
            const searchUrl = `https://duckduckgo.com/i.js?q=${encodeURIComponent(promptStr)}&o=json`;
            const ddgRes = await fetch(searchUrl, {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
              },
            });
            if (ddgRes.ok) {
              const imgData = (await ddgRes.json()) as { results?: Array<{ image: string; thumbnail: string }> };
              const candidate = imgData.results?.[0]?.image || imgData.results?.[0]?.thumbnail;
              if (candidate) {
                const imgFetch = await fetch(candidate);
                if (imgFetch.ok) {
                  const buf = await imgFetch.arrayBuffer();
                  if (buf.byteLength < 5 * 1024 * 1024) {
                    imageBase64 = Buffer.from(buf).toString('base64');
                    imageMimeType = imgFetch.headers.get('content-type') || 'image/jpeg';
                    visionPrecheck = `Visual reference image retrieved from web for ${promptStr}`;
                    sendEvent('chunk', { text: `//@status Visual reference acquired. Generating modular 3D model...\n` });
                  }
                }
              }
            }
          } catch {
            // Proceed without reference image if network blocks external images
          }
        }
      }

      const { continued } = await streamWorkshopBuild(
        {
          mode: mode === 'edit' || mode === 'repair' ? mode : 'build',
          prompt: promptStr,
          existingParts,
          brokenPart,
          imageBase64,
          imageMimeType,
          visionPrecheck,
        },
        (chunkText) => {
          sendEvent('chunk', { text: chunkText });
        }
      );

      sendEvent('done', { continued });
      res.end();
    } catch (err) {
      const message = String((err as { message?: string })?.message ?? err);
      console.error('[/api/workshop/stream] Error:', message);
      sendEvent('error', { message });
      res.end();
    }
  });

  // =========================================================================
  // Deep Research & Multi-Source Search Agent (100% Free Web Search + Page Reading)
  // =========================================================================
  app.post('/api/search/deep', async (req, res) => {
    try {
      const body = (req.body || {}) as { query?: string; depth?: 'quick' | 'deep' };
      const query = String(body.query || '').trim();
      const depth = body.depth || 'deep';

      if (!query) {
        return res.status(400).json({ ok: false, error: 'Research query is required.' });
      }

      const todayStr = new Date().toLocaleDateString('en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });

      const [primaryWeb, secondaryWeb, newsWeb] = await Promise.all([
        robustWebSearch(query, 8).catch(() => null),
        depth === 'deep'
          ? robustWebSearch(`${query} latest specs benchmarks review`, 6).catch(() => null)
          : Promise.resolve(null),
        depth === 'deep'
          ? (async () => {
              try {
                const r = await fetch(
                  `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`,
                  { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } }
                );
                if (!r.ok) return [];
                const xml = await r.text();
                const items: Array<{ title: string; url: string; snippet: string }> = [];
                const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
                let m: RegExpExecArray | null;
                while ((m = itemRegex.exec(xml)) !== null && items.length < 5) {
                  const b = m[1];
                  const t = (b.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').trim();
                  const u = (b.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim();
                  const d = (b.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '').trim();
                  if (t && u) items.push({ title: t, url: u, snippet: d ? `Published ${d}` : '' });
                }
                return items;
              } catch {
                return [];
              }
            })()
          : Promise.resolve([]),
      ]);

      const sources: Array<{ title: string; url: string; snippet?: string }> = [];
      const seen = new Set<string>();
      for (const r of [...(newsWeb || []), ...(primaryWeb?.results || []), ...(secondaryWeb?.results || [])]) {
        if (r?.url && !seen.has(r.url)) {
          seen.add(r.url);
          sources.push({ title: r.title || r.url, url: r.url, snippet: r.snippet });
        }
      }

      // Fetch & read the actual top source pages in parallel (3 in deep mode, 1 in quick mode)
      const pagesToRead = depth === 'deep' ? 3 : 1;
      const pageReads = await Promise.all(
        sources.slice(0, pagesToRead).map((s) => fetchCleanWebpage(s.url, 5500))
      );
      const readablePages = pageReads.filter((p) => p.ok && p.text.length > 200);

      let report = '';
      if (process.env.GEMINI_API_KEY && (sources.length > 0 || readablePages.length > 0)) {
        try {
          const snippetBlock = sources
            .slice(0, 8)
            .map((s, i) => `${i + 1}. ${s.title} (${s.url})\n   ${s.snippet || ''}`)
            .join('\n');

          const synthesisPrompt = [
            `TODAY'S DATE: ${todayStr}`,
            depth === 'deep'
              ? `Synthesize a comprehensive, high-signal research dossier for: "${query}".`
              : `Give a concise, accurate, cited answer for: "${query}".`,
            snippetBlock ? `--- LIVE WEB SEARCH RESULTS ---\n${snippetBlock}` : '',
            readablePages.length > 0
              ? `--- FULL-TEXT WEBPAGE EXCERPTS ---\n${readablePages
                  .map((p) => `SOURCE: ${p.title} (${p.url})\n${p.text.slice(0, 4000)}`)
                  .join('\n\n')}`
              : '',
            'Instructions: Ground every fact strictly in the search results and webpage excerpts above. Highlight exact numbers/dates, include pros/cons or trade-offs where relevant, organize cleanly, and include direct source links.',
          ]
            .filter(Boolean)
            .join('\n\n');

          const synth = await generateWithFastModel({
            contents: [{ role: 'user', parts: [{ text: synthesisPrompt }] }],
          });
          report = (synth.text || '').trim();
        } catch (err) {
          console.warn('[Deep Search] Free synthesis failed:', err);
        }
      }

      if (!report && sources.length > 0) {
        report = sources
          .slice(0, 6)
          .map((r, i) => `${i + 1}. **${r.title}**\n${r.snippet || ''}\n${r.url}`)
          .join('\n\n');
      }

      if (!report) {
        return res.status(502).json({ ok: false, error: `No search results found for "${query}".` });
      }

      res.json({
        ok: true,
        query,
        depth,
        pagesRead: readablePages.length,
        report,
        sources: sources.slice(0, 10).map(({ title, url }) => ({ title, url })),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Deep research failed.',
      });
    }
  });

  // =========================================================================
  // Product & Best Price Finder (100% Free Live Deals RSS + Web Search + Page Reading)
  // =========================================================================
  app.post('/api/shopping/search', async (req, res) => {
    try {
      const body = (req.body || {}) as { query?: string; budget?: string; preferences?: string };
      const query = String(body.query || '').trim();
      const budget = String(body.budget || '').trim();
      const preferences = String(body.preferences || '').trim();

      if (!query) {
        return res.status(400).json({ ok: false, error: 'Product query is required.' });
      }

      const todayStr = new Date().toLocaleDateString('en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });

      const parseRssItems = (xml: string, limit = 6) => {
        const out: Array<{ title: string; url: string; snippet: string; pubDate?: string }> = [];
        const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
        const clean = (s: string) =>
          s
            .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&amp;/g, '&')
            .replace(/&nbsp;/g, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        let m: RegExpExecArray | null;
        while ((m = itemRegex.exec(xml)) !== null && out.length < limit) {
          const block = m[1];
          const title = clean(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
          const link = (block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim();
          const desc = clean(block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '');
          const pubDate = clean(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '');
          if (title && link) {
            out.push({ title, url: link, snippet: desc, pubDate });
          }
        }
        return out;
      };

      const [newsDeals, slickDeals, retailerWeb] = await Promise.all([
        (async () => {
          try {
            const r = await fetch(
              `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} deal OR price OR sale`)}&hl=en-US&gl=US&ceid=US:en`,
              { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } }
            );
            if (!r.ok) return [];
            return parseRssItems(await r.text(), 8);
          } catch {
            return [];
          }
        })(),
        (async () => {
          try {
            const r = await fetch(
              `https://slickdeals.net/newsearch.php?q=${encodeURIComponent(query)}&searcharea=deals&searchin=first&rss=1`,
              { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } }
            );
            if (!r.ok) return [];
            return parseRssItems(await r.text(), 6);
          } catch {
            return [];
          }
        })(),
        robustWebSearch(`${query} price buy Amazon Best Buy Walmart Apple`, 6).catch(() => null),
      ]);

      const combined: Array<{ title: string; url: string; snippet: string; pubDate?: string; sourceType: string }> = [];
      const seen = new Set<string>();
      for (const item of slickDeals) {
        if (!seen.has(item.url)) {
          seen.add(item.url);
          combined.push({ ...item, sourceType: 'Slickdeals Live' });
        }
      }
      for (const item of newsDeals) {
        if (!seen.has(item.url)) {
          seen.add(item.url);
          combined.push({ ...item, sourceType: 'Live Deal News' });
        }
      }
      for (const r of retailerWeb?.results || []) {
        if (r?.url && !seen.has(r.url)) {
          seen.add(r.url);
          combined.push({ title: r.title || r.url, url: r.url, snippet: r.snippet || '', sourceType: 'Web Search' });
        }
      }

      // Read top 3 non-Amazon/non-blocked deal/news pages in parallel for exact current prices
      const readableTargets = combined
        .filter((c) => !/amazon\.com/i.test(c.url))
        .slice(0, 3);
      const pageReads = await Promise.all(
        readableTargets.map((s) => fetchCleanWebpage(s.url, 5500))
      );
      const readable = pageReads.filter((p) => p.ok && p.text.length > 200);

      let analysis = '';
      if (process.env.GEMINI_API_KEY && combined.length > 0) {
        try {
          const promptParts = [
            `TODAY'S DATE: ${todayStr}`,
            `Find the BEST CURRENT prices and deals for: "${query}".`,
            budget ? `Target Budget: ${budget}` : '',
            preferences ? `Preferences: ${preferences}` : '',
            `--- LIVE DATED DEAL FEEDS & SEARCH RESULTS ---\n${combined
              .slice(0, 12)
              .map(
                (r, i) =>
                  `${i + 1}. [${r.sourceType}${r.pubDate ? ` · ${r.pubDate}` : ''}] ${r.title} (${r.url})\n   ${r.snippet}`
              )
              .join('\n')}`,
            readable.length > 0
              ? `--- FULL DEAL ARTICLE EXCERPTS ---\n${readable
                  .map((p) => `SOURCE: ${p.title} (${p.url})\n${p.text.slice(0, 3500)}`)
                  .join('\n\n')}`
              : '',
            `CRITICAL RULES:
1. Prioritize the MOST RECENT dated sources (closest to ${todayStr}, such as today's Black Friday / current sale prices) over older/undated web snippets!
2. NEVER guess or use memorized prices from training data. Only state prices explicitly seen in the live results/excerpts above.
3. Highlight the Best Overall Deal (lowest verified current price + retailer), list any other current retailer prices with their source/date, and include direct links.`,
          ].filter(Boolean);

          const synthRes = await generateWithFastModel({
            contents: [{ role: 'user', parts: [{ text: promptParts.join('\n\n') }] }],
          });
          analysis = (synthRes.text || '').trim();
        } catch (err) {
          console.warn('[Shopping Search] Free synthesis failed:', err);
        }
      }

      if (!analysis && combined.length > 0) {
        analysis = combined
          .slice(0, 6)
          .map((r, i) => `${i + 1}. **${r.title}**${r.pubDate ? ` (${r.pubDate})` : ''}\n${r.snippet}\n${r.url}`)
          .join('\n\n');
      }

      if (!analysis) {
        return res.status(502).json({ ok: false, error: `Could not retrieve pricing results for "${query}".` });
      }

      res.json({ ok: true, query, analysis });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Product search failed.',
      });
    }
  });

  // =========================================================================
  // REA-Style Reverse Engineering Inspector (Web Apps, JS Bundles, Binaries)
  // =========================================================================

  app.post('/api/re/inspect', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        target?: string;
        mode?: 'overview' | 'strings' | 'symbols' | 'endpoints' | 'architecture';
        question?: string;
        inlineContent?: string;
      };
      const target = String(body.target || '').trim();
      const mode = body.mode || 'overview';
      const question = String(body.question || '').trim();
      const inlineContent = typeof body.inlineContent === 'string' ? body.inlineContent : '';

      if (!target && !inlineContent) {
        return res.status(400).json({ ok: false, error: 'A target URL, file path, or file content is required.' });
      }

      let normalizedTarget = target;
      let isUrl = /^https?:\/\//i.test(normalizedTarget);
      if (!isUrl && /^(?:localhost(?::\d+)?|(?:[a-z0-9-]+\.)+[a-z]{2,})(?:[\/:?#].*)?$/i.test(normalizedTarget)) {
        try {
          await fs.access(path.isAbsolute(normalizedTarget) ? normalizedTarget : path.resolve(process.cwd(), normalizedTarget));
        } catch {
          normalizedTarget = `https://${normalizedTarget}`;
          isUrl = true;
        }
      }
      const evidence: Record<string, unknown> = { target: normalizedTarget, mode };
      let rawTextSample = '';
      let detectedType = 'unknown';

      const extractEndpointsAndUrls = (text: string) => {
        const urls = Array.from(
          new Set((text.match(/https?:\/\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]{6,140}/g) || []).slice(0, 40))
        );
        const apiPaths = Array.from(
          new Set((text.match(/["'`](\/(?:api|v[1-9]|graphql|auth|ws|socket)[A-Za-z0-9._~:/?#[\]@!$&'*+,;=%-]*)["'`]/g) || [])
            .map((m) => m.slice(1, -1))
            .slice(0, 40))
        );
        return { urls, apiPaths };
      };

      const detectFrameworks = (text: string) => {
        const markers: Array<[string, RegExp]> = [
          ['React', /react(?:-dom)?|__REACT_DEVTOOLS|createRoot/i],
          ['Next.js', /__NEXT_DATA__|_next\/static/i],
          ['Vite', /\/@vite\/|import\.meta\.env|__vite__/i],
          ['Vue', /__VUE__|vue\.runtime|createApp/i],
          ['Svelte', /__svelte|svelte-/i],
          ['Tailwind CSS', /tailwindcss|--tw-/i],
          ['Three.js', /THREE\.WebGLRenderer|three\.core/i],
          ['Electron / ASAR', /electron|ipcRenderer|contextBridge|app\.asar/i],
          ['WebAssembly', /WebAssembly\.instantiate|\.wasm\b/i],
          ['WebSocket', /new WebSocket\(|wss?:\/\//i],
        ];
        return markers.filter(([, re]) => re.test(text)).map(([name]) => name);
      };

      if (isUrl) {
        detectedType = 'web_application';
        const resp = await fetch(normalizedTarget, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          },
        });
        const headers: Record<string, string> = {};
        for (const key of ['server', 'content-type', 'x-powered-by', 'content-security-policy', 'x-frame-options']) {
          const val = resp.headers.get(key);
          if (val) headers[key] = val.slice(0, 220);
        }
        const html = resp.ok ? await resp.text() : '';
        const scriptSrcs = Array.from(
          new Set(
            Array.from(html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)).map((m) => {
              try {
                return new URL(m[1], normalizedTarget).toString();
              } catch {
                return m[1];
              }
            })
          )
        ).slice(0, 12);

        let bundleCombined = html.slice(0, 60000);
        const inspectedBundles: Array<{ url: string; bytes: number }> = [];
        for (const sUrl of scriptSrcs.slice(0, 3)) {
          try {
            const bRes = await fetch(sUrl);
            if (bRes.ok) {
              const bTxt = await bRes.text();
              inspectedBundles.push({ url: sUrl, bytes: bTxt.length });
              bundleCombined += `\n${bTxt.slice(0, 45000)}`;
            }
          } catch {}
        }

        const { urls, apiPaths } = extractEndpointsAndUrls(bundleCombined);
        const frameworks = detectFrameworks(bundleCombined);
        evidence.httpStatus = resp.status;
        evidence.headers = headers;
        evidence.frameworks = frameworks;
        evidence.scripts = scriptSrcs;
        evidence.inspectedBundles = inspectedBundles;
        evidence.apiPaths = apiPaths;
        evidence.externalUrls = urls;
        rawTextSample = bundleCombined.slice(0, 10000);
      } else {
        let buf: Buffer;
        let resolvedPath = target;
        if (inlineContent) {
          buf = Buffer.from(inlineContent, 'utf8');
        } else {
          resolvedPath = path.isAbsolute(target) ? target : path.resolve(process.cwd(), target);
          buf = await fs.readFile(resolvedPath);
        }

        const hexMagic = buf.subarray(0, 4).toString('hex').toLowerCase();
        const ext = path.extname(resolvedPath).toLowerCase();
        if (hexMagic === 'cffaedfe' || hexMagic === 'cefaedfe' || hexMagic === 'cafebabe') detectedType = 'macho_binary';
        else if (hexMagic === '7f454c46') detectedType = 'elf_binary';
        else if (buf.subarray(0, 2).toString('ascii') === 'MZ') detectedType = 'pe_binary';
        else if (hexMagic === '0061736d') detectedType = 'wasm_module';
        else if (hexMagic === '504b0304') detectedType = ext === '.apk' ? 'android_apk' : 'zip_archive';
        else if (['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx'].includes(ext)) detectedType = 'js_ts_bundle';
        else if (ext === '.asar') detectedType = 'electron_asar';
        else detectedType = ext ? `file_${ext.slice(1)}` : 'text_or_data';

        // Extract printable ASCII strings (length >= 5)
        const ascii = buf.toString('latin1');
        const extractedStrings = Array.from(
          new Set((ascii.match(/[\x20-\x7e]{5,120}/g) || []).slice(0, 120))
        );
        const joinedStrings = extractedStrings.join('\n');
        const { urls, apiPaths } = extractEndpointsAndUrls(ascii.slice(0, 200000));
        const imports = Array.from(
          new Set((ascii.slice(0, 120000).match(/(?:import\s+[^;\n]+from\s+['"][^'"]+['"]|require\(['"][^'"]+['"]\))/g) || []).slice(0, 40))
        );

        // Check installed local RE tools safely
        const availableEngines: string[] = [];
        for (const tool of ['file', 'strings', 'nm', 'otool', 'objdump', 'readelf', 'ghidra', 'r2', 'radare2', 'rea']) {
          try {
            await reExecFileAsync('which', [tool], { timeout: 1500 });
            availableEngines.push(tool);
          } catch {}
        }

        const nativeInspection: Record<string, string> = {};
        if (!inlineContent && (detectedType.endsWith('_binary') || detectedType === 'wasm_module')) {
          if (availableEngines.includes('file')) {
            try {
              const { stdout } = await reExecFileAsync('file', [resolvedPath], { timeout: 3000 });
              nativeInspection.file = stdout.trim();
            } catch {}
          }
          if (availableEngines.includes('otool') && detectedType === 'macho_binary') {
            try {
              const { stdout } = await reExecFileAsync('otool', ['-L', resolvedPath], { timeout: 4000 });
              nativeInspection.linkedLibraries = stdout.split('\n').slice(0, 35).join('\n').trim();
            } catch {}
          }
          if (availableEngines.includes('nm')) {
            try {
              const { stdout } = await reExecFileAsync('nm', ['-C', resolvedPath], { timeout: 4000 });
              nativeInspection.symbols = stdout.split('\n').slice(0, 60).join('\n').trim();
            } catch {}
          }
        }

        evidence.resolvedPath = resolvedPath;
        evidence.sizeBytes = buf.length;
        evidence.detectedType = detectedType;
        evidence.availableLocalEngines = availableEngines;
        evidence.nativeInspection = nativeInspection;
        evidence.frameworks = detectFrameworks(ascii.slice(0, 120000));
        evidence.imports = imports;
        evidence.apiPaths = apiPaths;
        evidence.externalUrls = urls;
        evidence.sampleStrings = extractedStrings.slice(0, 50);
        rawTextSample = joinedStrings.slice(0, 10000);
      }

      let analysis = '';
      if (process.env.GEMINI_API_KEY) {
        try {
          const promptText = [
            `You are J.A.R.V.I.S. performing an evidence-backed reverse-engineering inspection (REA style).`,
            `Target: ${target || 'uploaded/inline file'} (${detectedType})`,
            `Mode: ${mode}`,
            question ? `User Question: ${question}` : `Provide a clear architectural breakdown, key behaviors, dependencies/imports, API endpoints, and any limitations of what could not be observed from static inspection.`,
            `Extracted Evidence JSON:\n${JSON.stringify(evidence, null, 2).slice(0, 11000)}`,
            rawTextSample ? `Sample Extracted Text/Strings:\n${rawTextSample.slice(0, 4000)}` : '',
            `Rule: Anchor every finding strictly in the observed evidence above. Do not invent unseen symbols or endpoints.`,
          ]
            .filter(Boolean)
            .join('\n\n');

          const modelRes = await generateWithFastModel({
            contents: [{ role: 'user', parts: [{ text: promptText }] }],
          });
          analysis = (modelRes.text || '').trim();
        } catch (err) {
          console.warn('[RE Inspect] Fast model summary failed:', err);
        }
      }

      res.json({
        ok: true,
        target,
        detectedType,
        evidence,
        analysis,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Reverse-engineering inspection failed.',
      });
    }
  });

  // Code Studio streaming endpoint (uses the exact same Workshop model cascade)
  app.post('/api/code/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const { prompt, title, language, existingFiles, resumeBuffer, isContinue } = req.body ?? {};
      const promptStr = String(prompt ?? '').trim();
      if (!promptStr) {
        sendEvent('error', { message: 'Code prompt is required.' });
        res.end();
        return;
      }

      const { fullText, modelUsed } = await streamCodeGeneration({
        prompt: promptStr,
        title: title ? String(title) : undefined,
        language: language ? String(language) : undefined,
        existingFiles: Array.isArray(existingFiles) ? existingFiles : undefined,
        resumeBuffer: typeof resumeBuffer === 'string' ? resumeBuffer : undefined,
        isContinue: Boolean(isContinue),
        onChunk: (chunkText) => {
          sendEvent('chunk', { text: chunkText });
        },
      });

      sendEvent('done', { modelUsed, length: fullText.length });
      res.end();
    } catch (err) {
      const message = String((err as { message?: string })?.message ?? err);
      console.error('[/api/code/stream] Error:', message);
      sendEvent('error', { message });
      res.end();
    }
  });

  // =========================================================================
  // Deep Research & Multi-Source Search Agent (100% Free Web Search + Page Reading)
  // =========================================================================
  app.post('/api/search/deep', async (req, res) => {
    try {
      const body = (req.body || {}) as { query?: string; depth?: 'quick' | 'deep' };
      const query = String(body.query || '').trim();
      const depth = body.depth || 'deep';

      if (!query) {
        return res.status(400).json({ ok: false, error: 'Research query is required.' });
      }

      const todayStr = new Date().toLocaleDateString('en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });

      const [primaryWeb, secondaryWeb, newsWeb] = await Promise.all([
        robustWebSearch(query, 8).catch(() => null),
        depth === 'deep'
          ? robustWebSearch(`${query} latest specs benchmarks review`, 6).catch(() => null)
          : Promise.resolve(null),
        depth === 'deep'
          ? (async () => {
              try {
                const r = await fetch(
                  `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`,
                  { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } }
                );
                if (!r.ok) return [];
                const xml = await r.text();
                const items: Array<{ title: string; url: string; snippet: string }> = [];
                const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
                let m: RegExpExecArray | null;
                while ((m = itemRegex.exec(xml)) !== null && items.length < 5) {
                  const b = m[1];
                  const t = (b.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').trim();
                  const u = (b.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim();
                  const d = (b.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '').trim();
                  if (t && u) items.push({ title: t, url: u, snippet: d ? `Published ${d}` : '' });
                }
                return items;
              } catch {
                return [];
              }
            })()
          : Promise.resolve([]),
      ]);

      const sources: Array<{ title: string; url: string; snippet?: string }> = [];
      const seen = new Set<string>();
      for (const r of [...(newsWeb || []), ...(primaryWeb?.results || []), ...(secondaryWeb?.results || [])]) {
        if (r?.url && !seen.has(r.url)) {
          seen.add(r.url);
          sources.push({ title: r.title || r.url, url: r.url, snippet: r.snippet });
        }
      }

      // Fetch & read the actual top source pages in parallel (3 in deep mode, 1 in quick mode)
      const pagesToRead = depth === 'deep' ? 3 : 1;
      const pageReads = await Promise.all(
        sources.slice(0, pagesToRead).map((s) => fetchCleanWebpage(s.url, 5500))
      );
      const readablePages = pageReads.filter((p) => p.ok && p.text.length > 200);

      let report = '';
      if (process.env.GEMINI_API_KEY && (sources.length > 0 || readablePages.length > 0)) {
        try {
          const snippetBlock = sources
            .slice(0, 8)
            .map((s, i) => `${i + 1}. ${s.title} (${s.url})\n   ${s.snippet || ''}`)
            .join('\n');

          const synthesisPrompt = [
            `TODAY'S DATE: ${todayStr}`,
            depth === 'deep'
              ? `Synthesize a comprehensive, high-signal research dossier for: "${query}".`
              : `Give a concise, accurate, cited answer for: "${query}".`,
            snippetBlock ? `--- LIVE WEB SEARCH RESULTS ---\n${snippetBlock}` : '',
            readablePages.length > 0
              ? `--- FULL-TEXT WEBPAGE EXCERPTS ---\n${readablePages
                  .map((p) => `SOURCE: ${p.title} (${p.url})\n${p.text.slice(0, 4000)}`)
                  .join('\n\n')}`
              : '',
            'Instructions: Ground every fact strictly in the search results and webpage excerpts above. Highlight exact numbers/dates, include pros/cons or trade-offs where relevant, organize cleanly, and include direct source links.',
          ]
            .filter(Boolean)
            .join('\n\n');

          const synth = await generateWithFastModel({
            contents: [{ role: 'user', parts: [{ text: synthesisPrompt }] }],
          });
          report = (synth.text || '').trim();
        } catch (err) {
          console.warn('[Deep Search] Free synthesis failed:', err);
        }
      }

      if (!report && sources.length > 0) {
        report = sources
          .slice(0, 6)
          .map((r, i) => `${i + 1}. **${r.title}**\n${r.snippet || ''}\n${r.url}`)
          .join('\n\n');
      }

      if (!report) {
        return res.status(502).json({ ok: false, error: `No search results found for "${query}".` });
      }

      res.json({
        ok: true,
        query,
        depth,
        pagesRead: readablePages.length,
        report,
        sources: sources.slice(0, 10).map(({ title, url }) => ({ title, url })),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Deep research failed.',
      });
    }
  });

  // =========================================================================
  // Product & Best Price Finder (100% Free Live Deals RSS + Web Search + Page Reading)
  // =========================================================================
  app.post('/api/shopping/search', async (req, res) => {
    try {
      const body = (req.body || {}) as { query?: string; budget?: string; preferences?: string };
      const query = String(body.query || '').trim();
      const budget = String(body.budget || '').trim();
      const preferences = String(body.preferences || '').trim();

      if (!query) {
        return res.status(400).json({ ok: false, error: 'Product query is required.' });
      }

      const todayStr = new Date().toLocaleDateString('en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });

      const parseRssItems = (xml: string, limit = 6) => {
        const out: Array<{ title: string; url: string; snippet: string; pubDate?: string }> = [];
        const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
        const clean = (s: string) =>
          s
            .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&amp;/g, '&')
            .replace(/&nbsp;/g, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        let m: RegExpExecArray | null;
        while ((m = itemRegex.exec(xml)) !== null && out.length < limit) {
          const block = m[1];
          const title = clean(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
          const link = (block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim();
          const desc = clean(block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '');
          const pubDate = clean(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '');
          if (title && link) {
            out.push({ title, url: link, snippet: desc, pubDate });
          }
        }
        return out;
      };

      const [newsDeals, slickDeals, retailerWeb] = await Promise.all([
        (async () => {
          try {
            const r = await fetch(
              `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} deal OR price OR sale`)}&hl=en-US&gl=US&ceid=US:en`,
              { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } }
            );
            if (!r.ok) return [];
            return parseRssItems(await r.text(), 8);
          } catch {
            return [];
          }
        })(),
        (async () => {
          try {
            const r = await fetch(
              `https://slickdeals.net/newsearch.php?q=${encodeURIComponent(query)}&searcharea=deals&searchin=first&rss=1`,
              { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } }
            );
            if (!r.ok) return [];
            return parseRssItems(await r.text(), 6);
          } catch {
            return [];
          }
        })(),
        robustWebSearch(`${query} price buy Amazon Best Buy Walmart Apple`, 6).catch(() => null),
      ]);

      const combined: Array<{ title: string; url: string; snippet: string; pubDate?: string; sourceType: string }> = [];
      const seen = new Set<string>();
      for (const item of slickDeals) {
        if (!seen.has(item.url)) {
          seen.add(item.url);
          combined.push({ ...item, sourceType: 'Slickdeals Live' });
        }
      }
      for (const item of newsDeals) {
        if (!seen.has(item.url)) {
          seen.add(item.url);
          combined.push({ ...item, sourceType: 'Live Deal News' });
        }
      }
      for (const r of retailerWeb?.results || []) {
        if (r?.url && !seen.has(r.url)) {
          seen.add(r.url);
          combined.push({ title: r.title || r.url, url: r.url, snippet: r.snippet || '', sourceType: 'Web Search' });
        }
      }

      // Read top 3 non-Amazon/non-blocked deal/news pages in parallel for exact current prices
      const readableTargets = combined
        .filter((c) => !/amazon\.com/i.test(c.url))
        .slice(0, 3);
      const pageReads = await Promise.all(
        readableTargets.map((s) => fetchCleanWebpage(s.url, 5500))
      );
      const readable = pageReads.filter((p) => p.ok && p.text.length > 200);

      let analysis = '';
      if (process.env.GEMINI_API_KEY && combined.length > 0) {
        try {
          const promptParts = [
            `TODAY'S DATE: ${todayStr}`,
            `Find the BEST CURRENT prices and deals for: "${query}".`,
            budget ? `Target Budget: ${budget}` : '',
            preferences ? `Preferences: ${preferences}` : '',
            `--- LIVE DATED DEAL FEEDS & SEARCH RESULTS ---\n${combined
              .slice(0, 12)
              .map(
                (r, i) =>
                  `${i + 1}. [${r.sourceType}${r.pubDate ? ` · ${r.pubDate}` : ''}] ${r.title} (${r.url})\n   ${r.snippet}`
              )
              .join('\n')}`,
            readable.length > 0
              ? `--- FULL DEAL ARTICLE EXCERPTS ---\n${readable
                  .map((p) => `SOURCE: ${p.title} (${p.url})\n${p.text.slice(0, 3500)}`)
                  .join('\n\n')}`
              : '',
            `CRITICAL RULES:
1. Prioritize the MOST RECENT dated sources (closest to ${todayStr}, such as today's Black Friday / current sale prices) over older/undated web snippets!
2. NEVER guess or use memorized prices from training data. Only state prices explicitly seen in the live results/excerpts above.
3. Highlight the Best Overall Deal (lowest verified current price + retailer), list any other current retailer prices with their source/date, and include direct links.`,
          ].filter(Boolean);

          const synthRes = await generateWithFastModel({
            contents: [{ role: 'user', parts: [{ text: promptParts.join('\n\n') }] }],
          });
          analysis = (synthRes.text || '').trim();
        } catch (err) {
          console.warn('[Shopping Search] Free synthesis failed:', err);
        }
      }

      if (!analysis && combined.length > 0) {
        analysis = combined
          .slice(0, 6)
          .map((r, i) => `${i + 1}. **${r.title}**${r.pubDate ? ` (${r.pubDate})` : ''}\n${r.snippet}\n${r.url}`)
          .join('\n\n');
      }

      if (!analysis) {
        return res.status(502).json({ ok: false, error: `Could not retrieve pricing results for "${query}".` });
      }

      res.json({ ok: true, query, analysis });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Product search failed.',
      });
    }
  });

  // =========================================================================
  // REA-Style Reverse Engineering Inspector (Web Apps, JS Bundles, Binaries)
  // =========================================================================

  app.post('/api/re/inspect', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        target?: string;
        mode?: 'overview' | 'strings' | 'symbols' | 'endpoints' | 'architecture';
        question?: string;
        inlineContent?: string;
      };
      const target = String(body.target || '').trim();
      const mode = body.mode || 'overview';
      const question = String(body.question || '').trim();
      const inlineContent = typeof body.inlineContent === 'string' ? body.inlineContent : '';

      if (!target && !inlineContent) {
        return res.status(400).json({ ok: false, error: 'A target URL, file path, or file content is required.' });
      }

      let normalizedTarget = target;
      let isUrl = /^https?:\/\//i.test(normalizedTarget);
      if (!isUrl && /^(?:localhost(?::\d+)?|(?:[a-z0-9-]+\.)+[a-z]{2,})(?:[\/:?#].*)?$/i.test(normalizedTarget)) {
        try {
          await fs.access(path.isAbsolute(normalizedTarget) ? normalizedTarget : path.resolve(process.cwd(), normalizedTarget));
        } catch {
          normalizedTarget = `https://${normalizedTarget}`;
          isUrl = true;
        }
      }
      const evidence: Record<string, unknown> = { target: normalizedTarget, mode };
      let rawTextSample = '';
      let detectedType = 'unknown';

      const extractEndpointsAndUrls = (text: string) => {
        const urls = Array.from(
          new Set((text.match(/https?:\/\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]{6,140}/g) || []).slice(0, 40))
        );
        const apiPaths = Array.from(
          new Set((text.match(/["'`](\/(?:api|v[1-9]|graphql|auth|ws|socket)[A-Za-z0-9._~:/?#[\]@!$&'*+,;=%-]*)["'`]/g) || [])
            .map((m) => m.slice(1, -1))
            .slice(0, 40))
        );
        return { urls, apiPaths };
      };

      const detectFrameworks = (text: string) => {
        const markers: Array<[string, RegExp]> = [
          ['React', /react(?:-dom)?|__REACT_DEVTOOLS|createRoot/i],
          ['Next.js', /__NEXT_DATA__|_next\/static/i],
          ['Vite', /\/@vite\/|import\.meta\.env|__vite__/i],
          ['Vue', /__VUE__|vue\.runtime|createApp/i],
          ['Svelte', /__svelte|svelte-/i],
          ['Tailwind CSS', /tailwindcss|--tw-/i],
          ['Three.js', /THREE\.WebGLRenderer|three\.core/i],
          ['Electron / ASAR', /electron|ipcRenderer|contextBridge|app\.asar/i],
          ['WebAssembly', /WebAssembly\.instantiate|\.wasm\b/i],
          ['WebSocket', /new WebSocket\(|wss?:\/\//i],
        ];
        return markers.filter(([, re]) => re.test(text)).map(([name]) => name);
      };

      if (isUrl) {
        detectedType = 'web_application';
        const resp = await fetch(normalizedTarget, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          },
        });
        const headers: Record<string, string> = {};
        for (const key of ['server', 'content-type', 'x-powered-by', 'content-security-policy', 'x-frame-options']) {
          const val = resp.headers.get(key);
          if (val) headers[key] = val.slice(0, 220);
        }
        const html = resp.ok ? await resp.text() : '';
        const scriptSrcs = Array.from(
          new Set(
            Array.from(html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)).map((m) => {
              try {
                return new URL(m[1], normalizedTarget).toString();
              } catch {
                return m[1];
              }
            })
          )
        ).slice(0, 12);

        let bundleCombined = html.slice(0, 60000);
        const inspectedBundles: Array<{ url: string; bytes: number }> = [];
        for (const sUrl of scriptSrcs.slice(0, 3)) {
          try {
            const bRes = await fetch(sUrl);
            if (bRes.ok) {
              const bTxt = await bRes.text();
              inspectedBundles.push({ url: sUrl, bytes: bTxt.length });
              bundleCombined += `\n${bTxt.slice(0, 45000)}`;
            }
          } catch {}
        }

        const { urls, apiPaths } = extractEndpointsAndUrls(bundleCombined);
        const frameworks = detectFrameworks(bundleCombined);
        evidence.httpStatus = resp.status;
        evidence.headers = headers;
        evidence.frameworks = frameworks;
        evidence.scripts = scriptSrcs;
        evidence.inspectedBundles = inspectedBundles;
        evidence.apiPaths = apiPaths;
        evidence.externalUrls = urls;
        rawTextSample = bundleCombined.slice(0, 10000);
      } else {
        let buf: Buffer;
        let resolvedPath = target;
        if (inlineContent) {
          buf = Buffer.from(inlineContent, 'utf8');
        } else {
          resolvedPath = path.isAbsolute(target) ? target : path.resolve(process.cwd(), target);
          buf = await fs.readFile(resolvedPath);
        }

        const hexMagic = buf.subarray(0, 4).toString('hex').toLowerCase();
        const ext = path.extname(resolvedPath).toLowerCase();
        if (hexMagic === 'cffaedfe' || hexMagic === 'cefaedfe' || hexMagic === 'cafebabe') detectedType = 'macho_binary';
        else if (hexMagic === '7f454c46') detectedType = 'elf_binary';
        else if (buf.subarray(0, 2).toString('ascii') === 'MZ') detectedType = 'pe_binary';
        else if (hexMagic === '0061736d') detectedType = 'wasm_module';
        else if (hexMagic === '504b0304') detectedType = ext === '.apk' ? 'android_apk' : 'zip_archive';
        else if (['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx'].includes(ext)) detectedType = 'js_ts_bundle';
        else if (ext === '.asar') detectedType = 'electron_asar';
        else detectedType = ext ? `file_${ext.slice(1)}` : 'text_or_data';

        // Extract printable ASCII strings (length >= 5)
        const ascii = buf.toString('latin1');
        const extractedStrings = Array.from(
          new Set((ascii.match(/[\x20-\x7e]{5,120}/g) || []).slice(0, 120))
        );
        const joinedStrings = extractedStrings.join('\n');
        const { urls, apiPaths } = extractEndpointsAndUrls(ascii.slice(0, 200000));
        const imports = Array.from(
          new Set((ascii.slice(0, 120000).match(/(?:import\s+[^;\n]+from\s+['"][^'"]+['"]|require\(['"][^'"]+['"]\))/g) || []).slice(0, 40))
        );

        // Check installed local RE tools safely
        const availableEngines: string[] = [];
        for (const tool of ['file', 'strings', 'nm', 'otool', 'objdump', 'readelf', 'ghidra', 'r2', 'radare2', 'rea']) {
          try {
            await reExecFileAsync('which', [tool], { timeout: 1500 });
            availableEngines.push(tool);
          } catch {}
        }

        const nativeInspection: Record<string, string> = {};
        if (!inlineContent && (detectedType.endsWith('_binary') || detectedType === 'wasm_module')) {
          if (availableEngines.includes('file')) {
            try {
              const { stdout } = await reExecFileAsync('file', [resolvedPath], { timeout: 3000 });
              nativeInspection.file = stdout.trim();
            } catch {}
          }
          if (availableEngines.includes('otool') && detectedType === 'macho_binary') {
            try {
              const { stdout } = await reExecFileAsync('otool', ['-L', resolvedPath], { timeout: 4000 });
              nativeInspection.linkedLibraries = stdout.split('\n').slice(0, 35).join('\n').trim();
            } catch {}
          }
          if (availableEngines.includes('nm')) {
            try {
              const { stdout } = await reExecFileAsync('nm', ['-C', resolvedPath], { timeout: 4000 });
              nativeInspection.symbols = stdout.split('\n').slice(0, 60).join('\n').trim();
            } catch {}
          }
        }

        evidence.resolvedPath = resolvedPath;
        evidence.sizeBytes = buf.length;
        evidence.detectedType = detectedType;
        evidence.availableLocalEngines = availableEngines;
        evidence.nativeInspection = nativeInspection;
        evidence.frameworks = detectFrameworks(ascii.slice(0, 120000));
        evidence.imports = imports;
        evidence.apiPaths = apiPaths;
        evidence.externalUrls = urls;
        evidence.sampleStrings = extractedStrings.slice(0, 50);
        rawTextSample = joinedStrings.slice(0, 10000);
      }

      let analysis = '';
      if (process.env.GEMINI_API_KEY) {
        try {
          const promptText = [
            `You are J.A.R.V.I.S. performing an evidence-backed reverse-engineering inspection (REA style).`,
            `Target: ${target || 'uploaded/inline file'} (${detectedType})`,
            `Mode: ${mode}`,
            question ? `User Question: ${question}` : `Provide a clear architectural breakdown, key behaviors, dependencies/imports, API endpoints, and any limitations of what could not be observed from static inspection.`,
            `Extracted Evidence JSON:\n${JSON.stringify(evidence, null, 2).slice(0, 11000)}`,
            rawTextSample ? `Sample Extracted Text/Strings:\n${rawTextSample.slice(0, 4000)}` : '',
            `Rule: Anchor every finding strictly in the observed evidence above. Do not invent unseen symbols or endpoints.`,
          ]
            .filter(Boolean)
            .join('\n\n');

          const modelRes = await generateWithFastModel({
            contents: [{ role: 'user', parts: [{ text: promptText }] }],
          });
          analysis = (modelRes.text || '').trim();
        } catch (err) {
          console.warn('[RE Inspect] Fast model summary failed:', err);
        }
      }

      res.json({
        ok: true,
        target,
        detectedType,
        evidence,
        analysis,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Reverse-engineering inspection failed.',
      });
    }
  });

  // =========================================================================
  // Official LIFX Cloud REST API Proxy (Token-based, No local network barriers)
  // Spec: https://api.developer.lifx.com/
  // =========================================================================
  app.post('/api/lifx/state', async (req, res) => {
    const { token, selector = 'all', power, color, brightness, duration = 0.5 } = req.body || {};
    console.log('[LIFX Cloud] Received state change request:', { selector, power, color, brightness, hasToken: Boolean(token) });
    if (!token) {
      console.warn('[LIFX Cloud] Request missing token!');
      return res.status(400).json({ ok: false, error: 'LIFX API Token is required' });
    }

    try {
      const payload: Record<string, any> = { duration };
      if (power !== undefined) payload.power = power ? 'on' : 'off';
      if (color) payload.color = color;
      if (brightness !== undefined) payload.brightness = Number(brightness) / 100;

      console.log('[LIFX Cloud] Sending PUT to https://api.lifx.com/v1/lights/' + selector + '/state with payload:', payload);
      const response = await fetch(`https://api.lifx.com/v1/lights/${encodeURIComponent(selector)}/state`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => ({}));
      console.log('[LIFX Cloud] Response status:', response.status, data);
      if (!response.ok) {
        return res.status(response.status).json({ ok: false, error: data?.error || 'LIFX API error', data });
      }

      res.json({ ok: true, data });
    } catch (err: any) {
      console.error('[LIFX Cloud] Network error:', err.message);
      res.status(500).json({ ok: false, error: err?.message || 'Network error communicating with LIFX Cloud' });
    }
  });

  app.post('/api/lifx/effects', async (req, res) => {
    const { token, selector = 'all', effect = 'pulse', color = 'cyan', cycles = 3, period = 1 } = req.body || {};
    if (!token) {
      return res.status(400).json({ ok: false, error: 'LIFX API Token is required' });
    }

    try {
      // https://api.developer.lifx.com/reference/pulse-effect
      const endpoint = effect === 'breathe' ? 'breathe' : 'pulse';
      const response = await fetch(`https://api.lifx.com/v1/lights/${encodeURIComponent(selector)}/effects/${endpoint}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          color,
          cycles,
          period,
          power_on: true,
        }),
      });

      const data = await response.json().catch(() => ({}));
      res.json({ ok: response.ok, data });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'LIFX Cloud effect error' });
    }
  });

  app.get('/api/lifx/lights', async (req, res) => {
    const token = req.query.token as string || req.headers.authorization?.replace('Bearer ', '');
    if (!token) {
      return res.status(400).json({ ok: false, error: 'Token query param or Bearer header required' });
    }

    try {
      const response = await fetch('https://api.lifx.com/v1/lights/all', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json().catch(() => []);
      if (!response.ok) {
        return res.status(response.status).json({ ok: false, error: (data as any)?.error || 'LIFX API error' });
      }
      res.json({ ok: true, lights: data });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Failed to list LIFX lights' });
    }
  });

  // =========================================================================
  // Media Track & Audio Stream Resolver (iTunes Metadata + YouTube Full Audio)
  // =========================================================================
  app.get('/api/media/resolve', async (req, res) => {
    const q = String(req.query.q || '').trim();
    const mode = String(req.query.mode || '').trim().toLowerCase();
    if (!q) {
      return res.status(400).json({ ok: false, error: 'Query q is required' });
    }

    let title = q;
    let artist = mode === 'video' ? 'YouTube' : 'Music Track';
    let album = mode === 'video' ? 'YouTube Video' : 'Single';
    let albumArt: string | undefined;
    let previewUrl: string | undefined;
    let youtubeVideoId: string | undefined;
    let durationMs: number | undefined;
    let relatedTracks: Array<{
      title: string;
      artist: string;
      album: string;
      albumArt?: string;
      previewUrl?: string;
      durationMs?: number;
    }> = [];

    // Direct YouTube URL or 11-char video ID detection
    const ytUrlMatch = q.match(
      /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
    );
    if (ytUrlMatch?.[1]) {
      youtubeVideoId = ytUrlMatch[1];
    }

    if (mode !== 'video' && !youtubeVideoId) {
      try {
        const itunesRes = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&limit=8`
        );
        if (itunesRes.ok) {
          const itunesData = (await itunesRes.json()) as {
            results?: Array<{
              trackName?: string;
              artistName?: string;
              collectionName?: string;
              artworkUrl100?: string;
              previewUrl?: string;
              trackTimeMillis?: number;
            }>;
          };
          const results = itunesData.results || [];
          const hit = results[0];
          if (hit) {
            if (hit.trackName) title = hit.trackName;
            if (hit.artistName) artist = hit.artistName;
            if (hit.collectionName) album = hit.collectionName;
            if (hit.artworkUrl100) albumArt = hit.artworkUrl100.replace('100x100', '300x300');
            if (hit.previewUrl) previewUrl = hit.previewUrl;
            if (hit.trackTimeMillis) durationMs = hit.trackTimeMillis;
          }

          relatedTracks = results.slice(1).map((r) => ({
            title: r.trackName || 'Related Track',
            artist: r.artistName || artist,
            album: r.collectionName || 'Single',
            albumArt: r.artworkUrl100?.replace('100x100', '300x300'),
            previewUrl: r.previewUrl,
            durationMs: r.trackTimeMillis,
          }));
        }
      } catch {
        // ignore iTunes fallback failure
      }
    }

    if (!youtubeVideoId) {
      const ytQuery = mode === 'video' ? q : `${title} ${artist} audio`;
      // Tier 1: YouTube InnerTube structured JSON search (avoids HTML consent/ad noise)
      try {
        const itubeRes = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB',
                clientVersion: '2.20240501.00.00',
                hl: 'en',
                gl: 'US',
              },
            },
            query: ytQuery,
          }),
        });
        if (itubeRes.ok) {
          const rawText = await itubeRes.text();
          const vrMatch = rawText.match(/"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"/);
          const anyMatch = rawText.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
          if (vrMatch?.[1]) youtubeVideoId = vrMatch[1];
          else if (anyMatch?.[1]) youtubeVideoId = anyMatch[1];
        }
      } catch {}

      // Tier 2: YouTube HTML search fallback
      if (!youtubeVideoId) {
        try {
          const ytRes = await fetch(
            `https://www.youtube.com/results?search_query=${encodeURIComponent(ytQuery)}`,
            {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9',
              },
            }
          );
          if (ytRes.ok) {
            const html = await ytRes.text();
            const vrMatch = html.match(/"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"/);
            const match = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
            if (vrMatch?.[1]) youtubeVideoId = vrMatch[1];
            else if (match?.[1]) youtubeVideoId = match[1];
          }
        } catch {}
      }

      // Tier 3: Piped public search API fallback
      if (!youtubeVideoId) {
        try {
          const pipedRes = await fetch(
            `https://pipedapi.kavin.rocks/search?q=${encodeURIComponent(ytQuery)}&filter=videos`
          );
          if (pipedRes.ok) {
            const pj = (await pipedRes.json()) as { items?: Array<{ url?: string; title?: string; uploaderName?: string }> };
            const first = pj.items?.find((it) => it.url && /v=([a-zA-Z0-9_-]{11})/.test(it.url));
            const m = first?.url?.match(/v=([a-zA-Z0-9_-]{11})/);
            if (m?.[1]) {
              youtubeVideoId = m[1];
              if (mode === 'video' && first?.title) title = first.title;
              if (mode === 'video' && first?.uploaderName) artist = first.uploaderName;
            }
          }
        } catch {}
      }
    }

    if (youtubeVideoId && (mode === 'video' || ytUrlMatch)) {
      try {
        const oembedRes = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${youtubeVideoId}`)}&format=json`
        );
        if (oembedRes.ok) {
          const oe = (await oembedRes.json()) as {
            title?: string;
            author_name?: string;
            thumbnail_url?: string;
          };
          if (oe.title) title = oe.title;
          if (oe.author_name) artist = oe.author_name;
          if (oe.thumbnail_url) albumArt = oe.thumbnail_url;
        }
      } catch {}
    }

    res.json({
      ok: true,
      title,
      artist,
      album,
      albumArt,
      previewUrl,
      youtubeVideoId,
      durationMs,
      relatedTracks,
      spotifyUrl: youtubeVideoId
        ? `https://www.youtube.com/watch?v=${youtubeVideoId}`
        : `https://open.spotify.com/search/${encodeURIComponent(q)}`,
    });
  });

  // =========================================================================
  // YouTube Multi-Type Search (Videos, Playlists, Channels)
  // =========================================================================
  app.post('/api/media/youtube-search', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        query?: string;
        type?: 'all' | 'video' | 'playlist' | 'channel';
        limit?: number;
      };
      const query = String(body.query || '').trim();
      const filterType = body.type || 'all';
      const limit = Math.min(12, Math.max(1, Number(body.limit || 6)));

      if (!query) {
        return res.status(400).json({ ok: false, error: 'Search query is required.' });
      }

      const searchRes = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: { client: { clientName: 'WEB', clientVersion: '2.20240101.00.00' } },
          query,
        }),
      });

      if (!searchRes.ok) {
        return res.status(502).json({ ok: false, error: 'YouTube search request failed.' });
      }

      const json = (await searchRes.json()) as unknown;
      const videos: Array<{
        videoId: string;
        title: string;
        channel: string;
        duration: string;
        views: string;
        url: string;
        thumbnail: string;
      }> = [];
      const playlists: Array<{
        playlistId: string;
        title: string;
        channel: string;
        videoCount: string;
        url: string;
        thumbnail: string;
      }> = [];
      const channels: Array<{
        channelId: string;
        title: string;
        handle: string;
        subscribers: string;
        url: string;
        thumbnail: string;
      }> = [];

      const readText = (node: any): string => {
        if (!node) return '';
        if (typeof node.simpleText === 'string') return node.simpleText;
        if (Array.isArray(node.runs)) return node.runs.map((r: any) => r?.text || '').join('');
        return '';
      };

      const walk = (node: any) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          for (const item of node) walk(item);
          return;
        }
        if (node.videoRenderer && (filterType === 'all' || filterType === 'video') && videos.length < limit) {
          const v = node.videoRenderer;
          if (v.videoId) {
            const thumbs = v.thumbnail?.thumbnails || [];
            videos.push({
              videoId: v.videoId,
              title: readText(v.title),
              channel: readText(v.ownerText) || readText(v.longBylineText),
              duration: readText(v.lengthText) || 'LIVE',
              views: readText(v.shortViewCountText) || readText(v.viewCountText),
              url: `https://www.youtube.com/watch?v=${v.videoId}`,
              thumbnail: thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
            });
          }
          return;
        }
        if (node.playlistRenderer && (filterType === 'all' || filterType === 'playlist') && playlists.length < limit) {
          const p = node.playlistRenderer;
          if (p.playlistId) {
            const thumbs = p.thumbnails?.[0]?.thumbnails || [];
            playlists.push({
              playlistId: p.playlistId,
              title: readText(p.title),
              channel: readText(p.shortBylineText) || readText(p.longBylineText),
              videoCount: readText(p.videoCountText) || String(p.videoCount || ''),
              url: `https://www.youtube.com/playlist?list=${p.playlistId}`,
              thumbnail: thumbs[thumbs.length - 1]?.url || '',
            });
          }
          return;
        }
        if (node.channelRenderer && (filterType === 'all' || filterType === 'channel') && channels.length < limit) {
          const c = node.channelRenderer;
          if (c.channelId) {
            const thumbs = c.thumbnail?.thumbnails || [];
            const rawThumb = thumbs[thumbs.length - 1]?.url || '';
            channels.push({
              channelId: c.channelId,
              title: readText(c.title),
              handle: readText(c.subscriberCountText),
              subscribers: readText(c.videoCountText),
              url: `https://www.youtube.com/channel/${c.channelId}`,
              thumbnail: rawThumb.startsWith('//') ? `https:${rawThumb}` : rawThumb,
            });
          }
          return;
        }
        for (const val of Object.values(node)) {
          walk(val);
        }
      };

      walk(json);
      res.json({ ok: true, query, type: filterType, videos, playlists, channels });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to search YouTube.',
      });
    }
  });

  // =========================================================================
  // YouTube Video Analyzer (Multimodal Video + Transcript + Fast Model)
  // =========================================================================
  app.post('/api/media/youtube-analyze', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        videoId?: string;
        urlOrQuery?: string;
        question?: string;
        mode?: 'summary' | 'takeaways' | 'study_notes' | 'visual_pacing' | 'timestamps' | 'qa';
      };
      const rawVideoId = String(body.videoId || '').trim();
      const urlOrQuery = String(body.urlOrQuery || '').trim();
      const question = String(body.question || '').trim();
      const mode = body.mode || (question ? 'qa' : 'summary');

      let videoId = /^[A-Za-z0-9_-]{11}$/.test(rawVideoId) ? rawVideoId : '';

      if (!videoId && urlOrQuery) {
        const urlMatch = urlOrQuery.match(
          /(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/
        );
        if (urlMatch?.[1]) {
          videoId = urlMatch[1];
        } else if (/^[A-Za-z0-9_-]{11}$/.test(urlOrQuery)) {
          videoId = urlOrQuery;
        } else {
          try {
            const searchRes = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                context: { client: { clientName: 'WEB', clientVersion: '2.20240101.00.00' } },
                query: urlOrQuery,
              }),
            });
            if (searchRes.ok) {
              const rawText = await searchRes.text();
              const idMatch = rawText.match(/"videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"/);
              if (idMatch?.[1]) videoId = idMatch[1];
            }
          } catch {}
        }
      }

      if (!videoId) {
        return res.status(400).json({
          ok: false,
          error: 'Could not resolve a YouTube video ID from the provided URL or query.',
        });
      }

      const watchUrl = `https://www.youtube.com/watch?v=${videoId}&hl=en`;
      let title = '';
      let author = '';
      let lengthSeconds = 0;
      let shortDescription = '';
      let transcriptLanguage = '';
      let transcriptText = '';

      const decodeHtmlEntities = (s: string) =>
        s
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;|&#x27;/g, "'")
          .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
          .replace(/\s+/g, ' ')
          .trim();

      const formatTimestamp = (sec: number) => {
        const total = Math.max(0, Math.floor(sec));
        const m = Math.floor(total / 60);
        const s = total % 60;
        return `${m}:${String(s).padStart(2, '0')}`;
      };

      try {
        const watchRes = await fetch(watchUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        if (watchRes.ok) {
          const html = await watchRes.text();
          const marker = 'var ytInitialPlayerResponse = ';
          const idx = html.indexOf(marker);
          if (idx !== -1) {
            const start = html.indexOf('{', idx + marker.length);
            if (start !== -1) {
              let depth = 0;
              let inStr = false;
              let esc = false;
              let end = -1;
              for (let i = start; i < html.length; i++) {
                const ch = html[i];
                if (esc) {
                  esc = false;
                  continue;
                }
                if (ch === '\\' && inStr) {
                  esc = true;
                  continue;
                }
                if (ch === '"') {
                  inStr = !inStr;
                  continue;
                }
                if (!inStr) {
                  if (ch === '{') depth++;
                  else if (ch === '}') {
                    depth--;
                    if (depth === 0) {
                      end = i + 1;
                      break;
                    }
                  }
                }
              }
              if (end !== -1) {
                try {
                  const player = JSON.parse(html.slice(start, end)) as {
                    videoDetails?: {
                      title?: string;
                      author?: string;
                      lengthSeconds?: string;
                      shortDescription?: string;
                    };
                    captions?: {
                      playerCaptionsTracklistRenderer?: {
                        captionTracks?: Array<{
                          baseUrl?: string;
                          languageCode?: string;
                          kind?: string;
                        }>;
                      };
                    };
                  };
                  if (player.videoDetails) {
                    title = player.videoDetails.title || title;
                    author = player.videoDetails.author || author;
                    lengthSeconds = Number(player.videoDetails.lengthSeconds || 0) || 0;
                    shortDescription = (player.videoDetails.shortDescription || '').slice(0, 3000);
                  }
                  const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
                  const chosen =
                    tracks.find((t) => t.languageCode === 'en' && t.kind !== 'asr') ||
                    tracks.find((t) => t.languageCode === 'en') ||
                    tracks.find((t) => (t.languageCode || '').startsWith('en')) ||
                    tracks[0];
                  if (chosen?.baseUrl) {
                    transcriptLanguage = chosen.languageCode || 'unknown';
                    const jsonUrl = `${chosen.baseUrl}&fmt=json3`;
                    try {
                      const capRes = await fetch(jsonUrl);
                      if (capRes.ok) {
                        const capData = (await capRes.json()) as {
                          events?: Array<{ tStartMs?: number; segs?: Array<{ utf8?: string }> }>;
                        };
                        const lines: string[] = [];
                        for (const ev of capData.events || []) {
                          const txt = (ev.segs || [])
                            .map((s) => s.utf8 || '')
                            .join('')
                            .replace(/\s+/g, ' ')
                            .trim();
                          if (txt) {
                            lines.push(`[${formatTimestamp((ev.tStartMs || 0) / 1000)}] ${txt}`);
                          }
                        }
                        transcriptText = lines.join('\n').slice(0, 15000);
                      }
                    } catch {}

                    if (!transcriptText) {
                      try {
                        const xmlRes = await fetch(chosen.baseUrl);
                        if (xmlRes.ok) {
                          const xml = await xmlRes.text();
                          const lines: string[] = [];
                          const re = /<text\s+start="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/g;
                          let m: RegExpExecArray | null;
                          while ((m = re.exec(xml)) !== null) {
                            const txt = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ''));
                            if (txt) {
                              lines.push(`[${formatTimestamp(Number(m[1]) || 0)}] ${txt}`);
                            }
                          }
                          transcriptText = lines.join('\n').slice(0, 15000);
                        }
                      } catch {}
                    }
                  }
                } catch {}
              }
            }
          }
        }
      } catch {}

      if (!title || !author) {
        try {
          const oeRes = await fetch(
            `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`
          );
          if (oeRes.ok) {
            const oe = (await oeRes.json()) as { title?: string; author_name?: string };
            if (!title && oe.title) title = oe.title;
            if (!author && oe.author_name) author = oe.author_name;
          }
        } catch {}
      }

      const hasTranscript = transcriptText.length > 0;
      let analysis = '';
      let usedMultimodalVideo = false;

      if (process.env.GEMINI_API_KEY) {
        const modeInstruction =
          mode === 'study_notes'
            ? `Create comprehensive, well-structured study notes with key concepts, definitions, formulas/steps, and [M:SS] timestamps for each topic.`
            : mode === 'visual_pacing'
              ? `Analyze the video's visual presentation, footage, on-screen elements, editing, pacing, clarity, and delivery—giving concrete feedback with [M:SS] timestamps.`
              : mode === 'takeaways'
                ? `Extract the top key takeaways as crisp bullet points with exact [M:SS] timestamps.`
                : mode === 'timestamps'
                  ? `List the key moments and topic transitions in chronological order with exact [M:SS] timestamps.`
                  : question
                    ? `User Question: ${question}\nAnswer the user's question directly and concisely. Whenever referencing specific moments, quotes, visuals, or topics, include their exact timestamp in [M:SS] or [H:MM:SS] format (e.g., [1:24]) so the user can click to jump directly there.`
                    : `Provide a concise, well-structured summary of what this video is about and its key takeaways. Include exact [M:SS] timestamps for key sections or highlights.`;

        const promptParts = [
          `You are analyzing a YouTube video for the user.`,
          `Title: ${title || 'Unknown'}`,
          `Channel: ${author || 'Unknown'}`,
          `Duration: ${lengthSeconds ? formatTimestamp(lengthSeconds) : 'Unknown'}`,
          `URL: https://www.youtube.com/watch?v=${videoId}`,
          shortDescription ? `Description:\n${shortDescription}` : '',
          hasTranscript
            ? `Transcript (${transcriptLanguage || 'auto'}):\n${transcriptText}`
            : `Transcript: Unavailable (captions are disabled or not provided; rely on video footage if attached and metadata).`,
          modeInstruction,
        ].filter(Boolean);

        // Try multimodal YouTube video URL analysis first so Gemini can inspect visuals & pacing too
        try {
          const modelRes = await generateWithFastModel({
            contents: [
              {
                role: 'user',
                parts: [
                  { fileData: { fileUri: `https://www.youtube.com/watch?v=${videoId}` } },
                  { text: promptParts.join('\n\n') },
                ],
              },
            ],
          });
          analysis = (modelRes.text || '').trim();
          if (analysis) usedMultimodalVideo = true;
        } catch (err) {
          console.warn('[YouTube Analyze] Multimodal fileData pass fell back to transcript-only:', err);
        }

        if (!analysis) {
          try {
            const modelRes = await generateWithFastModel({
              contents: [{ role: 'user', parts: [{ text: promptParts.join('\n\n') }] }],
            });
            analysis = (modelRes.text || '').trim();
          } catch (err) {
            console.warn('[YouTube Analyze] Fast model summary failed:', err);
          }
        }
      }

      res.json({
        ok: true,
        videoId,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        title: title || `YouTube Video (${videoId})`,
        author: author || 'Unknown Channel',
        lengthSeconds,
        hasTranscript,
        usedMultimodalVideo,
        transcriptLanguage: transcriptLanguage || null,
        transcriptCharCount: transcriptText.length,
        transcript: transcriptText,
        description: shortDescription,
        analysis,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to analyze YouTube video.',
      });
    }
  });

  // =========================================================================
  // Batch Media Resolver (Can fetch up to 200 curated songs at once)
  // =========================================================================
  app.get('/api/media/batch-search', async (req, res) => {
    const q = String(req.query.q || 'top hits').trim();
    const targetLimit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '200'), 10)));

    const tracks: Array<{
      id: string;
      title: string;
      artist: string;
      album: string;
      albumArt?: string;
      previewUrl?: string;
      durationMs: number;
      uri: string;
    }> = [];

    const seen = new Set<string>();

    const fetchTerm = async (term: string, count: number) => {
      try {
        const resp = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&limit=${count}`
        );
        if (resp.ok) {
          const data = (await resp.json()) as {
            results?: Array<{
              trackName?: string;
              artistName?: string;
              collectionName?: string;
              artworkUrl100?: string;
              previewUrl?: string;
              trackTimeMillis?: number;
            }>;
          };
          for (const r of data.results || []) {
            if (!r.trackName || !r.artistName) continue;
            const key = `${r.trackName.toLowerCase()}___${r.artistName.toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);

            tracks.push({
              id: `track_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              title: r.trackName,
              artist: r.artistName,
              album: r.collectionName || 'Single',
              albumArt: r.artworkUrl100 ? r.artworkUrl100.replace('100x100', '600x600') : undefined,
              previewUrl: r.previewUrl,
              durationMs: r.trackTimeMillis || 210000,
              uri: `https://open.spotify.com/search/${encodeURIComponent(`${r.trackName} ${r.artistName}`)}`,
            });
            if (tracks.length >= targetLimit) break;
          }
        }
      } catch {}
    };

    // Primary search query
    await fetchTerm(q, targetLimit);

    // If still below targetLimit, supplement with genre-specific or related terms to reach 200
    if (tracks.length < targetLimit) {
      const supplements = [
        `${q} greatest hits`,
        `${q} top tracks`,
        `${q} classics`,
        `${q} anthems`,
        `${q} radio`,
      ];
      for (const sup of supplements) {
        if (tracks.length >= targetLimit) break;
        await fetchTerm(sup, targetLimit - tracks.length);
      }
    }

    res.json({
      ok: true,
      query: q,
      total: tracks.length,
      tracks,
    });
  });

  // =========================================================================
  // Bulk Song List Resolver (Takes any user-provided list of songs & resolves metadata)
  // =========================================================================
  app.post('/api/media/resolve-list', express.json({ limit: '4mb' }), async (req, res) => {
    const rawList: string[] = Array.isArray(req.body?.songs) ? req.body.songs : [];
    const limit = Math.min(250, rawList.length);
    const subset = rawList.slice(0, limit);

    const resolveItem = async (raw: string, idx: number) => {
      const clean = raw.replace(/^[\d\s.\-•*#)]+/, '').trim();
      if (!clean) return null;

      let title = clean;
      let artist = 'Various Artists';
      if (clean.includes(' - ')) {
        const parts = clean.split(' - ');
        title = parts[0].trim();
        artist = parts.slice(1).join(' - ').trim();
      } else if (clean.includes(' by ')) {
        const parts = clean.split(' by ');
        title = parts[0].trim();
        artist = parts.slice(1).join(' by ').trim();
      }

      let album = 'Single';
      let albumArt: string | undefined;
      let previewUrl: string | undefined;
      let durationMs = 210000;

      try {
        const itunesRes = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(`${title} ${artist}`)}&media=music&limit=1`
        );
        if (itunesRes.ok) {
          const data = (await itunesRes.json()) as any;
          const hit = data.results?.[0];
          if (hit) {
            if (hit.trackName) title = hit.trackName;
            if (hit.artistName) artist = hit.artistName;
            if (hit.collectionName) album = hit.collectionName;
            if (hit.artworkUrl100) albumArt = hit.artworkUrl100.replace('100x100', '600x600');
            if (hit.previewUrl) previewUrl = hit.previewUrl;
            if (hit.trackTimeMillis) durationMs = hit.trackTimeMillis;
          }
        }
      } catch {}

      if (!albumArt) {
        albumArt = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80';
      }

      return {
        id: `track_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        title,
        artist,
        album,
        albumArt,
        previewUrl,
        durationMs,
        uri: `https://open.spotify.com/search/${encodeURIComponent(`${title} ${artist}`)}`,
      };
    };

    // Run in parallel chunks of 15 for fast response
    const results: any[] = [];
    const CHUNK_SIZE = 15;
    for (let i = 0; i < subset.length; i += CHUNK_SIZE) {
      const chunk = subset.slice(i, i + CHUNK_SIZE);
      const chunkRes = await Promise.all(chunk.map((item, cIdx) => resolveItem(item, i + cIdx)));
      for (const r of chunkRes) {
        if (r) results.push(r);
      }
    }

    res.json({
      ok: true,
      total: results.length,
      tracks: results,
    });
  });

  // Real-Time Weather Endpoint via Open-Meteo + Nominatim Geocoding (no API key required)
  const weatherCache = new Map<string, { expiresAt: number; payload: any }>();
  const WMO_LABELS: Record<number, string> = {
    0: 'Clear skies',
    1: 'Mainly clear',
    2: 'Partly cloudy',
    3: 'Overcast',
    45: 'Foggy',
    48: 'Depositing rime fog',
    51: 'Light drizzle',
    53: 'Moderate drizzle',
    55: 'Dense drizzle',
    56: 'Freezing drizzle',
    57: 'Heavy freezing drizzle',
    61: 'Light rain',
    63: 'Moderate rain',
    65: 'Heavy rain',
    66: 'Freezing rain',
    67: 'Heavy freezing rain',
    71: 'Light snow',
    73: 'Moderate snow',
    75: 'Heavy snow',
    77: 'Snow grains',
    80: 'Light rain showers',
    81: 'Moderate rain showers',
    82: 'Violent rain showers',
    85: 'Light snow showers',
    86: 'Heavy snow showers',
    95: 'Thunderstorm',
    96: 'Thunderstorm with hail',
    99: 'Severe thunderstorm with hail',
  };

  app.get('/api/weather', async (req, res) => {
    try {
      const rawLoc = String(req.query.location || '').trim();
      const rawLat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
      const rawLon = req.query.lon !== undefined ? Number(req.query.lon) : NaN;

      const cacheKey = Number.isFinite(rawLat) && Number.isFinite(rawLon)
        ? `coords:${rawLat.toFixed(3)},${rawLon.toFixed(3)}`
        : `loc:${rawLoc.toLowerCase() || 'auto'}`;

      const cached = weatherCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return res.json(cached.payload);
      }

      let lat = rawLat;
      let lon = rawLon;
      let resolvedName = rawLoc || 'Local Area';

      const coordMatch = rawLoc.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
      if (coordMatch) {
        lat = Number(coordMatch[1]);
        lon = Number(coordMatch[2]);
        resolvedName = `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
      } else if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && rawLoc) {
        const primaryQuery = rawLoc;
        const geoRes = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(primaryQuery)}&count=1&language=en&format=json`
        );
        const geoJson = (geoRes.ok ? await geoRes.json() : null) as any;
        let hit = geoJson?.results?.[0];

        if (!hit) {
          const nomRes = await fetch(
            `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(primaryQuery)}`,
            { headers: { 'User-Agent': 'Jarvis-AI-Studio/1.0' } }
          );
          const nomJson = (nomRes.ok ? await nomRes.json() : null) as any[];
          if (Array.isArray(nomJson) && nomJson[0]) {
            lat = Number(nomJson[0].lat);
            lon = Number(nomJson[0].lon);
            resolvedName = String(nomJson[0].display_name || primaryQuery).split(',').slice(0, 2).join(',').trim();
          }
        } else {
          lat = Number(hit.latitude);
          lon = Number(hit.longitude);
          resolvedName = [hit.name, hit.admin1 || hit.country_code].filter(Boolean).join(', ');
        }
      } else if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        try {
          const ipRes = await fetch('https://ipapi.co/json/');
          if (ipRes.ok) {
            const ipData = (await ipRes.json()) as any;
            if (Number.isFinite(Number(ipData.latitude)) && Number.isFinite(Number(ipData.longitude))) {
              lat = Number(ipData.latitude);
              lon = Number(ipData.longitude);
              resolvedName = [ipData.city, ipData.region_code || ipData.country_name].filter(Boolean).join(', ') || 'Detected Location';
            }
          }
        } catch {}
      }

      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return res.status(rawLoc ? 400 : 200).json({
          ok: false,
          unconfigured: !rawLoc,
          error: rawLoc
            ? `Could not geocode location "${rawLoc}". Try a city name or ZIP code.`
            : 'No weather location set and automatic lookup failed.',
        });
      }

      const wxRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,weather_code&temperature_unit=fahrenheit`
      );
      if (!wxRes.ok) {
        return res.status(502).json({ ok: false, error: 'Upstream weather provider error.' });
      }
      const wxJson = (await wxRes.json()) as any;
      const cur = wxJson?.current;
      if (!cur || typeof cur.temperature_2m !== 'number') {
        return res.status(502).json({ ok: false, error: 'Malformed weather response.' });
      }

      const code = Number(cur.weather_code ?? 0);
      const payload = {
        ok: true,
        weather: {
          tempF: Math.round(cur.temperature_2m),
          condition: WMO_LABELS[code] || 'Clear skies',
          humidity: Math.round(Number(cur.relative_humidity_2m ?? 0)),
          location: resolvedName,
          lat,
          lon,
          weatherCode: code,
        },
      };
      weatherCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, payload });
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  async function copyTextToMacClipboard(text: string): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const proc = spawn('pbcopy');
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`pbcopy exited with code ${code}`));
      });
      proc.stdin.write(text, 'utf8');
      proc.stdin.end();
    });
  }

  async function fetchCleanWebpage(
    targetUrl: string,
    timeoutMs = 7000
  ): Promise<{ ok: boolean; url: string; title: string; text: string; links: string[] }> {
    try {
      const parsed = new URL(targetUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        return { ok: false, url: targetUrl, title: '', text: '', links: [] };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const resp = await fetch(targetUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8',
        },
      });
      clearTimeout(timer);
      if (!resp.ok) {
        return { ok: false, url: targetUrl, title: '', text: '', links: [] };
      }
      const contentType = resp.headers.get('content-type') || '';
      const raw = await resp.text();
      if (contentType.includes('application/json') || contentType.includes('text/plain')) {
        return {
          ok: true,
          url: targetUrl,
          title: parsed.hostname,
          text: raw.slice(0, 14000),
          links: [],
        };
      }

      const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : parsed.hostname;

      const links: string[] = [];
      const seenLinks = new Set<string>();
      const hrefRegex = /href=["'](https?:\/\/[^"'\s<>]+)["']/gi;
      let lm: RegExpExecArray | null;
      while ((lm = hrefRegex.exec(raw)) !== null && links.length < 15) {
        const u = lm[1].trim();
        if (!seenLinks.has(u) && !/\.(css|js|png|jpg|jpeg|gif|svg|ico|woff2?)$/i.test(u)) {
          seenLinks.add(u);
          links.push(u);
        }
      }

      const cleaned = raw
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
        .replace(/<(?:nav|footer|header|aside)[\s\S]*?<\/(?:nav|footer|header|aside)>/gi, ' ')
        .replace(/<\/(?:p|div|li|h[1-6]|tr|br)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      return {
        ok: cleaned.length > 0,
        url: targetUrl,
        title,
        text: cleaned.slice(0, 14000),
        links,
      };
    } catch {
      return { ok: false, url: targetUrl, title: '', text: '', links: [] };
    }
  }

  // =========================================================================
  // Full-Page Reader & Targeted Extractor (/api/search/read-url)
  // =========================================================================
  app.post('/api/search/read-url', async (req, res) => {
    try {
      const url = String(req.body?.url || '').trim();
      const extractGoal = String(req.body?.extractGoal || '').trim();
      if (!url) {
        return res.status(400).json({ ok: false, error: 'URL is required.' });
      }
      const page = await fetchCleanWebpage(url, 9000);
      if (!page.ok) {
        return res.status(502).json({ ok: false, error: `Could not fetch readable content from ${url}.` });
      }
      let extracted = '';
      if (extractGoal && process.env.GEMINI_API_KEY) {
        try {
          const r = await generateWithFastModel({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `Read this webpage (${page.title} - ${page.url}) and extract exactly what is requested.\nGoal: ${extractGoal}\n\n--- PAGE CONTENT ---\n${page.text.slice(0, 12000)}`,
                  },
                ],
              },
            ],
          });
          extracted = (r.text || '').trim();
        } catch {}
      }
      return res.json({
        ok: true,
        url: page.url,
        title: page.title,
        text: page.text,
        extracted,
        links: page.links.slice(0, 10),
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // Academic, Wikipedia & GitHub Live Research (/api/search/academic)
  // =========================================================================
  app.post('/api/search/academic', async (req, res) => {
    try {
      const query = String(req.body?.query || '').trim();
      const source = String(req.body?.source || 'all').toLowerCase(); // 'all' | 'arxiv' | 'wikipedia' | 'github'
      if (!query) {
        return res.status(400).json({ ok: false, error: 'Query is required.' });
      }

      const [arxivResults, wikiResults, githubResults] = await Promise.all([
        source === 'all' || source === 'arxiv'
          ? (async () => {
              try {
                const resp = await fetch(
                  `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&start=0&max_results=5&sortBy=relevance&sortOrder=descending`
                );
                if (!resp.ok) return [];
                const xml = await resp.text();
                const entries: Array<{ title: string; summary: string; url: string; published: string; authors: string[] }> = [];
                const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
                let m: RegExpExecArray | null;
                while ((m = entryRegex.exec(xml)) !== null) {
                  const block = m[1];
                  const title = (block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '').replace(/\s+/g, ' ').trim();
                  const summary = (block.match(/<summary>([\s\S]*?)<\/summary>/)?.[1] || '').replace(/\s+/g, ' ').trim();
                  const url = (block.match(/<id>([\s\S]*?)<\/id>/)?.[1] || '').trim();
                  const published = (block.match(/<published>([\s\S]*?)<\/published>/)?.[1] || '').slice(0, 10);
                  const authors = Array.from(block.matchAll(/<name>([\s\S]*?)<\/name>/g)).map((a) => a[1].trim());
                  if (title && url) entries.push({ title, summary: summary.slice(0, 420), url, published, authors: authors.slice(0, 4) });
                }
                return entries;
              } catch {
                return [];
              }
            })()
          : Promise.resolve([]),
        source === 'all' || source === 'wikipedia'
          ? (async () => {
              try {
                const resp = await fetch(
                  `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=4&format=json&origin=*`
                );
                if (!resp.ok) return [];
                const data = (await resp.json()) as any;
                const hits = data?.query?.search || [];
                return hits.map((h: any) => ({
                  title: String(h.title || ''),
                  snippet: String(h.snippet || '').replace(/<[^>]+>/g, '').trim(),
                  url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(h.title || '').replace(/\s+/g, '_'))}`,
                }));
              } catch {
                return [];
              }
            })()
          : Promise.resolve([]),
        source === 'all' || source === 'github'
          ? (async () => {
              try {
                const resp = await fetch(
                  `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=5`,
                  { headers: { 'User-Agent': 'Jarvis-AI-Studio/1.0', Accept: 'application/vnd.github+json' } }
                );
                if (!resp.ok) return [];
                const data = (await resp.json()) as any;
                return (data?.items || []).map((repo: any) => ({
                  name: repo.full_name,
                  description: repo.description || '',
                  stars: repo.stargazers_count,
                  language: repo.language || 'Unknown',
                  url: repo.html_url,
                }));
              } catch {
                return [];
              }
            })()
          : Promise.resolve([]),
      ]);

      return res.json({
        ok: true,
        query,
        arxiv: arxivResults,
        wikipedia: wikiResults,
        github: githubResults,
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // Side-by-Side Comparison Matrix (/api/search/compare)
  // =========================================================================
  app.post('/api/search/compare', async (req, res) => {
    try {
      const items = Array.isArray(req.body?.items)
        ? (req.body.items as unknown[]).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 5)
        : [];
      const criteria = String(req.body?.criteria || '').trim();
      if (items.length < 2) {
        return res.status(400).json({ ok: false, error: 'Provide at least 2 items to compare.' });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ ok: false, error: 'GEMINI_API_KEY not configured.' });
      }

      const searchBlocks = await Promise.all(
        items.map((item) =>
          robustWebSearch(`${item} specs price pros cons ${criteria}`.trim(), 5).catch(() => null)
        )
      );

      const webContext = items
        .map((item, idx) => {
          const resList = searchBlocks[idx]?.results || [];
          return `=== ${item} ===\n` + resList.map((r: any) => `- ${r.title} (${r.url}): ${r.snippet}`).join('\n');
        })
        .join('\n\n');

      const grounded = await generateWithFastModel({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Compare these options side-by-side using the live web results below: ${items.join(' vs ')}.${
                  criteria ? `\nFocus criteria: ${criteria}` : ''
                }\n\n${webContext}\n\nInclude pricing, key specs/features, pros, cons, and a clear Winner/Best-For recommendation with source links.`,
              },
            ],
          },
        ],
      });

      const structured = await generateWithFastModel({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Convert this comparison into a clean JSON table for UI display.\nOptions: ${items.join(', ')}\n\nResearch:\n${grounded.text || ''}`,
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              title: { type: 'STRING' },
              verdict: { type: 'STRING' },
              columns: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: { key: { type: 'STRING' }, label: { type: 'STRING' } },
                  required: ['key', 'label'],
                },
              },
              rowsJson: { type: 'STRING', description: 'JSON array of row objects matching column keys' },
            },
            required: ['title', 'verdict', 'columns', 'rowsJson'],
          } as any,
        },
      });

      let parsed: any = {};
      try {
        parsed = JSON.parse(structured.text || '{}');
      } catch {}
      let rows: any[] = [];
      try {
        rows = JSON.parse(parsed.rowsJson || '[]');
      } catch {}

      return res.json({
        ok: true,
        items,
        title: parsed.title || `${items.join(' vs ')}`,
        verdict: parsed.verdict || '',
        columns: Array.isArray(parsed.columns) ? parsed.columns : [],
        rows: Array.isArray(rows) ? rows : [],
        analysis: (grounded.text || '').trim(),
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // Live Fact-Check Engine (/api/search/fact-check)
  // =========================================================================
  app.post('/api/search/fact-check', async (req, res) => {
    try {
      const claim = String(req.body?.claim || '').trim();
      if (!claim) {
        return res.status(400).json({ ok: false, error: 'Claim is required.' });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ ok: false, error: 'GEMINI_API_KEY not configured.' });
      }

      const web = await robustWebSearch(claim, 6).catch(() => null);
      const webResults = web?.results || [];
      const pageReads = await Promise.all(
        webResults.slice(0, 2).map((r: any) => fetchCleanWebpage(r.url, 5000))
      );
      const readable = pageReads.filter((p) => p.ok && p.text.length > 200);

      const grounded = await generateWithFastModel({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Fact-check this claim rigorously using the live web results below: "${claim}".\n\n--- WEB SEARCH ---\n${webResults
                  .map((r: any, i: number) => `${i + 1}. ${r.title} (${r.url}): ${r.snippet}`)
                  .join('\n')}${
                  readable.length > 0
                    ? `\n\n--- PAGE EXCERPTS ---\n${readable
                        .map((p) => `SOURCE: ${p.title} (${p.url})\n${p.text.slice(0, 3000)}`)
                        .join('\n\n')}`
                    : ''
                }\n\nState a clear verdict (Verified, Mostly True, Mixed / Needs Context, Outdated, or False), cite exact dates/numbers/evidence from the sources above, and list source URLs.`,
              },
            ],
          },
        ],
      });

      const sources = webResults
        .map((r: any) => ({ title: r.title || r.url, url: r.url }))
        .slice(0, 6);

      return res.json({
        ok: true,
        claim,
        report: (grounded.text || '').trim(),
        sources,
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // Community Intel: Reddit & Hacker News Live Search (/api/search/community)
  // =========================================================================
  app.post('/api/search/community', async (req, res) => {
    try {
      const query = String(req.body?.query || '').trim();
      const timeframe = String(req.body?.timeframe || 'month').trim(); // hour | day | week | month | year | all
      if (!query) {
        return res.status(400).json({ ok: false, error: 'Query is required.' });
      }

      const [redditPosts, hnPosts] = await Promise.all([
        (async () => {
          try {
            const resp = await fetch(
              `https://www.reddit.com/search.json?q=${encodeURIComponent(query)}&sort=relevance&t=${encodeURIComponent(timeframe)}&limit=6`,
              { headers: { 'User-Agent': 'Jarvis-AI-Studio/1.0 (macOS)' } }
            );
            if (!resp.ok) return [];
            const json = (await resp.json()) as any;
            const children = json?.data?.children || [];
            return children.map((c: any) => {
              const d = c?.data || {};
              return {
                title: String(d.title || ''),
                subreddit: String(d.subreddit_name_prefixed || ''),
                score: Number(d.score || 0),
                comments: Number(d.num_comments || 0),
                snippet: String(d.selftext || '').slice(0, 360).replace(/\s+/g, ' ').trim(),
                url: d.permalink ? `https://www.reddit.com${d.permalink}` : String(d.url || ''),
              };
            });
          } catch {
            return [];
          }
        })(),
        (async () => {
          try {
            const resp = await fetch(
              `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=6`
            );
            if (!resp.ok) return [];
            const json = (await resp.json()) as any;
            return (json?.hits || []).map((h: any) => ({
              title: String(h.title || ''),
              points: Number(h.points || 0),
              comments: Number(h.num_comments || 0),
              author: String(h.author || ''),
              createdAt: String(h.created_at || '').slice(0, 10),
              url: String(h.url || `https://news.ycombinator.com/item?id=${h.objectID}`),
              hnUrl: `https://news.ycombinator.com/item?id=${h.objectID}`,
            }));
          } catch {
            return [];
          }
        })(),
      ]);

      return res.json({ ok: true, query, reddit: redditPosts, hackerNews: hnPosts });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // Live Markets: Stocks, ETFs & Crypto (/api/intel/markets)
  // =========================================================================
  app.post('/api/intel/markets', async (req, res) => {
    try {
      const symbols: string[] = Array.isArray(req.body?.symbols)
        ? (req.body.symbols as unknown[]).map((s) => String(s || '').trim().toUpperCase()).filter(Boolean).slice(0, 8)
        : [];
      if (symbols.length === 0) {
        return res.status(400).json({ ok: false, error: 'Provide at least one stock or crypto symbol (e.g. AAPL, BTC).' });
      }

      const cryptoMap: Record<string, string> = {
        BTC: 'bitcoin',
        BITCOIN: 'bitcoin',
        ETH: 'ethereum',
        ETHEREUM: 'ethereum',
        SOL: 'solana',
        SOLANA: 'solana',
        DOGE: 'dogecoin',
        XRP: 'ripple',
        ADA: 'cardano',
        AVAX: 'avalanche-2',
      };

      const cryptoIds = Array.from(
        new Set(symbols.map((s) => cryptoMap[s]).filter(Boolean))
      );
      const stockSymbols = symbols.filter((s) => !cryptoMap[s]);

      const [cryptoQuotes, stockQuotes] = await Promise.all([
        cryptoIds.length > 0
          ? (async () => {
              try {
                const r = await fetch(
                  `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(cryptoIds.join(','))}&vs_currencies=usd&include_24hr_change=true`
                );
                if (!r.ok) return [];
                const json = (await r.json()) as Record<string, { usd?: number; usd_24h_change?: number }>;
                return Object.entries(json).map(([id, val]) => ({
                  symbol: id.toUpperCase(),
                  type: 'crypto',
                  price: val.usd ?? null,
                  changePercent: typeof val.usd_24h_change === 'number' ? Number(val.usd_24h_change.toFixed(2)) : null,
                  currency: 'USD',
                }));
              } catch {
                return [];
              }
            })()
          : Promise.resolve([]),
        Promise.all(
          stockSymbols.map(async (sym) => {
            try {
              const r = await fetch(
                `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=1d`,
                { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } }
              );
              if (!r.ok) return { symbol: sym, type: 'equity', price: null, changePercent: null, error: `HTTP ${r.status}` };
              const json = (await r.json()) as any;
              const meta = json?.chart?.result?.[0]?.meta;
              const price = typeof meta?.regularMarketPrice === 'number' ? meta.regularMarketPrice : null;
              const prev = typeof meta?.chartPreviousClose === 'number' ? meta.chartPreviousClose : null;
              const changePercent =
                price !== null && prev ? Number((((price - prev) / prev) * 100).toFixed(2)) : null;
              return {
                symbol: sym,
                name: meta?.shortName || meta?.longName || sym,
                type: 'equity',
                price,
                changePercent,
                currency: meta?.currency || 'USD',
              };
            } catch {
              return { symbol: sym, type: 'equity', price: null, changePercent: null, error: 'Fetch failed' };
            }
          })
        ),
      ]);

      return res.json({ ok: true, quotes: [...cryptoQuotes, ...stockQuotes] });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // Live News & Tech Briefing (/api/intel/news)
  // =========================================================================
  app.post('/api/intel/news', async (req, res) => {
    try {
      const topic = String(req.body?.topic || 'top').trim();
      const topicLower = topic.toLowerCase();

      const rssUrl =
        topicLower === 'top' || topicLower === 'headlines' || topicLower === 'general'
          ? 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en'
          : `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&hl=en-US&gl=US&ceid=US:en`;

      const [newsItems, hnTop] = await Promise.all([
        (async () => {
          try {
            const r = await fetch(rssUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
            });
            if (!r.ok) return [];
            const xml = await r.text();
            const items: Array<{ title: string; url: string; pubDate: string }> = [];
            const regex = /<item>([\s\S]*?)<\/item>/gi;
            let m: RegExpExecArray | null;
            while ((m = regex.exec(xml)) !== null && items.length < 8) {
              const b = m[1];
              const title = (b.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '')
                .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
                .replace(/<[^>]+>/g, '')
                .trim();
              const url = (b.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim();
              const pubDate = (b.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '').trim();
              if (title && url) items.push({ title, url, pubDate });
            }
            return items;
          } catch {
            return [];
          }
        })(),
        topicLower === 'tech' || topicLower === 'top' || topicLower === 'ai'
          ? (async () => {
              try {
                const r = await fetch('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=6');
                if (!r.ok) return [];
                const json = (await r.json()) as any;
                return (json?.hits || []).map((h: any) => ({
                  title: String(h.title || ''),
                  points: Number(h.points || 0),
                  comments: Number(h.num_comments || 0),
                  url: String(h.url || `https://news.ycombinator.com/item?id=${h.objectID}`),
                }));
              } catch {
                return [];
              }
            })()
          : Promise.resolve([]),
      ]);

      return res.json({ ok: true, topic, headlines: newsItems, hackerNewsFrontPage: hnTop });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // Live Image Search (DuckDuckGo Images + Wikimedia Commons Fallback)
  // =========================================================================
  app.post('/api/search/images', async (req, res) => {
    try {
      const query = String(req.body?.query || '').trim();
      const limit = Math.max(1, Math.min(18, Number(req.body?.limit) || 12));
      if (!query) {
        return res.status(400).json({ ok: false, error: 'Image search query is required.' });
      }

      const images: Array<{
        title: string;
        imageUrl: string;
        thumbnailUrl: string;
        sourceUrl: string;
        width?: number;
        height?: number;
      }> = [];

      // Tier 1: DuckDuckGo Images (vqd token + i.js JSON)
      try {
        const ua =
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
        const tokenResp = await fetch(
          `https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`,
          { headers: { 'User-Agent': ua, 'Accept-Language': 'en-US,en;q=0.9' } }
        );
        if (tokenResp.ok) {
          const html = await tokenResp.text();
          const vqdMatch = html.match(/vqd=["']?([0-9a-zA-Z_-]+)["']?/);
          if (vqdMatch?.[1]) {
            const imgResp = await fetch(
              `https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(query)}&vqd=${encodeURIComponent(vqdMatch[1])}&f=,,,,,&p=1`,
              {
                headers: {
                  'User-Agent': ua,
                  Referer: 'https://duckduckgo.com/',
                  Accept: 'application/json, text/javascript, */*; q=0.01',
                },
              }
            );
            if (imgResp.ok) {
              const json = (await imgResp.json()) as { results?: any[] };
              for (const item of json?.results || []) {
                if (images.length >= limit) break;
                if (item?.image) {
                  images.push({
                    title: String(item.title || query),
                    imageUrl: String(item.image),
                    thumbnailUrl: String(item.thumbnail || item.image),
                    sourceUrl: String(item.url || ''),
                    width: Number(item.width) || undefined,
                    height: Number(item.height) || undefined,
                  });
                }
              }
            }
          }
        }
      } catch (err) {
        console.warn('[Image Search] DuckDuckGo failed:', err);
      }

      // Tier 2 Fallback: Wikimedia Commons free public API
      if (images.length < 4) {
        try {
          const wikiResp = await fetch(
            `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${limit}&prop=imageinfo&iiprop=url|size&iiurlwidth=640&format=json&origin=*`
          );
          if (wikiResp.ok) {
            const json = (await wikiResp.json()) as any;
            const pages = Object.values(json?.query?.pages || {}) as any[];
            for (const p of pages) {
              if (images.length >= limit) break;
              const info = p?.imageinfo?.[0];
              if (info?.url && /\.(jpg|jpeg|png|webp)$/i.test(info.url)) {
                images.push({
                  title: String(p.title || query).replace(/^File:/i, '').replace(/\.[^.]+$/, ''),
                  imageUrl: String(info.url),
                  thumbnailUrl: String(info.thumburl || info.url),
                  sourceUrl: String(info.descriptionurl || info.url),
                  width: Number(info.width) || undefined,
                  height: Number(info.height) || undefined,
                });
              }
            }
          }
        } catch {}
      }

      return res.json({ ok: images.length > 0, query, images: images.slice(0, limit) });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // Sandboxed Python / Node VM Code Interpreter (/api/sandbox/run)
  // =========================================================================
  app.post('/api/sandbox/run', async (req, res) => {
    const language = String(req.body?.language || 'python').toLowerCase();
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    if (!code.trim()) {
      return res.status(400).json({ ok: false, error: 'Code snippet is required.' });
    }
    const isJs = language === 'js' || language === 'javascript' || language === 'node';
    const startedAt = Date.now();

    if (isJs) {
      const logs: string[] = [];
      const errs: string[] = [];
      const fmt = (args: unknown[]) =>
        args
          .map((a) => {
            if (typeof a === 'string') return a;
            try {
              return JSON.stringify(a);
            } catch {
              return String(a);
            }
          })
          .join(' ');
      const sandboxConsole = {
        log: (...a: unknown[]) => logs.push(fmt(a)),
        info: (...a: unknown[]) => logs.push(fmt(a)),
        warn: (...a: unknown[]) => errs.push(fmt(a)),
        error: (...a: unknown[]) => errs.push(fmt(a)),
      };
      try {
        const context = vm.createContext({
          console: sandboxConsole,
          Math,
          JSON,
          Date,
          Array,
          Object,
          Map,
          Set,
          RegExp,
          Number,
          String,
          Boolean,
          parseInt,
          parseFloat,
          isNaN,
          isFinite,
        });
        const evalResult = vm.runInContext(code, context, { timeout: 3000 });
        if (logs.length === 0 && evalResult !== undefined) {
          logs.push(typeof evalResult === 'string' ? evalResult : JSON.stringify(evalResult));
        }
        return res.json({
          ok: true,
          language: 'javascript',
          sandboxed: true,
          durationMs: Date.now() - startedAt,
          stdout: logs.join('\n').slice(0, 8000),
          stderr: errs.join('\n').slice(0, 4000),
          exitCode: 0,
        });
      } catch (err) {
        return res.json({
          ok: false,
          language: 'javascript',
          sandboxed: true,
          durationMs: Date.now() - startedAt,
          stdout: logs.join('\n').slice(0, 8000),
          stderr: String((err as Error)?.message ?? err).slice(0, 4000),
          exitCode: 1,
        });
      }
    }

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis_py_'));
    const tmpFile = path.join(tmpDir, 'script.py');
    try {
      await fs.writeFile(tmpFile, code, 'utf8');
      const result = await new Promise<{ stdout: string; stderr: string; exitCode: number }>((resolve) => {
        execFile(
          'python3',
          ['-I', tmpFile],
          {
            cwd: tmpDir,
            timeout: 8000,
            maxBuffer: 256 * 1024,
            env: {
              PATH: '/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin',
              HOME: tmpDir,
              PYTHONDONTWRITEBYTECODE: '1',
            },
          },
          (err, stdout, stderr) => {
            const exitCode = typeof (err as any)?.code === 'number' ? (err as any).code : err ? 1 : 0;
            resolve({
              stdout: String(stdout || '').slice(0, 8000),
              stderr: String(stderr || (err && !stderr ? err.message : '') || '').slice(0, 4000),
              exitCode,
            });
          }
        );
      });
      return res.json({
        ok: result.exitCode === 0,
        language: 'python',
        sandboxed: true,
        durationMs: Date.now() - startedAt,
        ...result,
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  // =========================================================================
  // Safe Mac App / URL Launcher (/api/desktop/launch)
  // =========================================================================
  const ALLOWED_MAC_APPS = new Set([
    'Finder',
    'Safari',
    'Google Chrome',
    'Arc',
    'Notes',
    'Calculator',
    'Calendar',
    'Reminders',
    'Messages',
    'Mail',
    'Spotify',
    'Music',
    'Terminal',
    'Preview',
    'System Settings',
    'Visual Studio Code',
    'Activity Monitor',
  ]);

  app.post('/api/desktop/launch', async (req, res) => {
    const target = String(req.body?.target || '').trim();
    if (!target) {
      return res.status(400).json({ ok: false, error: 'Target app name or URL is required.' });
    }
    try {
      if (/^https?:\/\//i.test(target)) {
        await reExecFileAsync('open', [target]);
        return res.json({ ok: true, opened: target, kind: 'url' });
      }
      const matchedApp = Array.from(ALLOWED_MAC_APPS).find(
        (a) => a.toLowerCase() === target.toLowerCase()
      );
      if (!matchedApp) {
        return res.status(403).json({
          ok: false,
          error: `"${target}" is not in the allowed Mac apps list (${Array.from(ALLOWED_MAC_APPS).join(', ')}).`,
        });
      }
      await reExecFileAsync('open', ['-a', matchedApp]);
      return res.json({ ok: true, opened: matchedApp, kind: 'app' });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // Local System Shutdown (equivalent to CTRL+C in terminal)
  // =========================================================================
  app.post('/api/system/shutdown', (_req, res) => {
    res.json({ ok: true, message: 'Powering down J.A.R.V.I.S. server in 5 seconds, sir. Goodbye.' });
    setTimeout(() => {
      console.log('[J.A.R.V.I.S.] Shutdown timer elapsed. Exiting cleanly...');
      try {
        server.close();
      } catch {}
      try {
        if (process.ppid && process.ppid > 1) {
          process.kill(process.ppid, 'SIGINT');
        }
      } catch {}
      process.exit(0);
    }, 5000);
  });

  // Local macOS Clipboard helper (pbcopy — no Accessibility permissions needed)
  app.post('/api/desktop/clipboard', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    if (!text.trim()) {
      return res.status(400).json({ ok: false, error: 'Text is required.' });
    }
    try {
      await copyTextToMacClipboard(text);
      return res.json({ ok: true, length: text.length });
    } catch (err) {
      return res.status(500).json({ ok: false, error: String((err as Error)?.message ?? err) });
    }
  });

  // Auto-Monitor Screen Share for incoming chat messages & copy first-person reply
  app.post('/api/desktop/monitor-reply', async (req, res) => {
    const frameBase64 = typeof req.body?.frameBase64 === 'string' ? req.body.frameBase64.trim() : '';
    const lastSeenMessage = typeof req.body?.lastSeenMessage === 'string' ? req.body.lastSeenMessage.trim() : '';
    if (!frameBase64) {
      return res.status(400).json({ ok: false, error: 'frameBase64 is required.' });
    }

    try {
      const prompt = [
        'Inspect this screen share frame of a messaging app or website (e.g. Snapchat Web, Messages, Discord, Instagram, WhatsApp).',
        'Look ONLY at the SINGLE VERY LAST (bottom-most, newest) message in the active open chat thread. Completely ignore older messages above it and ignore chat list previews on the side.',
        lastSeenMessage ? `The last incoming message already handled was: "${lastSeenMessage}".` : '',
        'Rules:',
        '1. Check ONLY that single newest bottom-most message. If it is from the user themselves ("Me", right-aligned, blue/purple/outgoing bubble), or if no open chat is visible, or if it matches lastSeenMessage, set hasNewIncomingMessage=false.',
        '2. Only if that single newest bottom-most message is an incoming message from the other person, extract senderName, that single incomingMessage, and write ONE short reply in FIRST PERSON ("I", "me", "my") as if the user is texting back.',
        '3. Write like a REAL human texting on Snapchat/iMessage — casual, imperfect, natural. Use lowercase if it fits, skip trailing periods on short texts, use natural texting language/slang/contractions (e.g. "yeah", "wait fr", "my bad", "rn", "bet", "nah"), and even slight human texting imperfections instead of polished AI grammar.',
        '4. NEVER reply to older messages, NEVER write multiple stiff sentences, NEVER use em-dashes or formal AI phrases ("I appreciate", "Certainly", "I\'d be happy to"), and NEVER mention J.A.R.V.I.S., AI, or "sir".',
      ]
        .filter(Boolean)
        .join('\n');

      const response = await generateWithFastModel({
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: 'image/jpeg', data: frameBase64 } },
              { text: prompt },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              hasNewIncomingMessage: { type: 'BOOLEAN' },
              senderName: { type: 'STRING' },
              incomingMessage: { type: 'STRING' },
              draftReply: { type: 'STRING' },
            },
            required: ['hasNewIncomingMessage', 'senderName', 'incomingMessage', 'draftReply'],
          } as any,
          temperature: 0.75,
        },
      });

      const raw = response.text?.trim() || '{}';
      const parsed = JSON.parse(raw) as {
        hasNewIncomingMessage?: boolean;
        senderName?: string;
        incomingMessage?: string;
        draftReply?: string;
      };

      const incomingMessage = String(parsed.incomingMessage ?? '').trim();
      const draftReply = String(parsed.draftReply ?? '').trim();
      const senderName = String(parsed.senderName ?? '').trim();

      if (
        !parsed.hasNewIncomingMessage ||
        !incomingMessage ||
        !draftReply ||
        (lastSeenMessage && incomingMessage.toLowerCase() === lastSeenMessage.toLowerCase())
      ) {
        return res.json({ ok: true, hasNew: false });
      }

      await copyTextToMacClipboard(draftReply);
      return res.json({
        ok: true,
        hasNew: true,
        senderName: senderName || 'Contact',
        incomingMessage,
        draftReply,
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: String((err as Error)?.message ?? err) });
    }
  });

  // WebSocket server for Gemini Live API (/ws/live), Chrome Extension Bridge (/ws/extension), and Rover RC (/ws/rover)
  const wss = new WebSocketServer({ noServer: true });
  const extWss = new WebSocketServer({ noServer: true });
  const roverWss = new WebSocketServer({ noServer: true });
  let activeExtensionWs: any = null;
  const pendingExtRequests = new Map<
    string,
    { resolve: (val: any) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }
  >();

  app.get('/api/extension/status', (_req, res) => {
    res.json({ ok: true, connected: Boolean(activeExtensionWs && activeExtensionWs.readyState === 1) });
  });

  app.post('/api/extension/command', async (req, res) => {
    const command = String(req.body?.command || '').trim();
    const args = (req.body?.args && typeof req.body.args === 'object' ? req.body.args : {}) as Record<string, unknown>;
    if (!command) {
      return res.status(400).json({ ok: false, error: 'command is required.' });
    }
    if (!activeExtensionWs || activeExtensionWs.readyState !== 1) {
      return res.status(503).json({
        ok: false,
        error: 'Chrome Extension is not connected. Load chrome-extension/ via chrome://extensions (Developer Mode -> Load unpacked).',
      });
    }
    const id = `ext_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      const result = await new Promise<any>((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingExtRequests.delete(id);
          reject(new Error('Chrome extension command timed out.'));
        }, 15000);
        pendingExtRequests.set(id, { resolve, reject, timer });
        activeExtensionWs.send(JSON.stringify({ id, command, args }));
      });
      return res.json(result);
    } catch (err) {
      return res.status(504).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  server.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url || '').split('?')[0];
    if (urlPath === '/ws/live' || urlPath === '/ws/live/') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else if (urlPath === '/ws/extension' || urlPath === '/ws/extension/') {
      extWss.handleUpgrade(request, socket, head, (ws) => {
        extWss.emit('connection', ws, request);
      });
    } else if (urlPath === '/ws/rover' || urlPath === '/ws/rover/') {
      roverWss.handleUpgrade(request, socket, head, (ws) => {
        roverWss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  roverWss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        if (msg && msg.action) {
          sendFastRoverPacket(msg);
        }
      } catch {
        // Ignore malformed packets
      }
    });
  });

  wss.on('connection', (ws) => {
    attachLiveWebSocketHandler(ws);
  });

  extWss.on('connection', (ws) => {
    activeExtensionWs = ws;
    console.log('[J.A.R.V.I.S.] Chrome Extension Bridge connected.');
    const serverPing = setInterval(() => {
      if (ws.readyState === 1) {
        try {
          ws.ping();
        } catch {}
      }
    }, 20000);
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg?.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          return;
        }
        if (msg?.id && pendingExtRequests.has(msg.id)) {
          const entry = pendingExtRequests.get(msg.id)!;
          clearTimeout(entry.timer);
          pendingExtRequests.delete(msg.id);
          entry.resolve(msg.result ?? { ok: false, error: 'Empty result' });
        }
      } catch {}
    });
    ws.on('close', () => {
      clearInterval(serverPing);
      if (activeExtensionWs === ws) {
        activeExtensionWs = null;
      }
    });
  });

  // Mount Vite dev middleware or serve production dist/
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '127.0.0.1', () => {
    console.log(`[J.A.R.V.I.S.] Server running locally on http://127.0.0.1:${PORT}`);
    // Pre-generate one fresh live boot greeting per persona into the rolling single-use queue
    if (process.env.GEMINI_API_KEY) {
      const tod = getServerTimeOfDay();
      void (async () => {
        for (const p of ['jarvis', 'friday', 'ultron', 'edith']) {
          try {
            await replenishBootQueue(p, tod);
          } catch {
            // Non-fatal background warm-up
          }
        }
      })();
    }
  });
}

startServer().catch((err) => {
  console.error('[J.A.R.V.I.S.] Fatal startup error:', err);
  process.exit(1);
});
