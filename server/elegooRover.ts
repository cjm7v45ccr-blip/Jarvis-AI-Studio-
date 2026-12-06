import os from 'os';
import dgram from 'dgram';
import { ThinkingLevel } from '@google/genai';
import { generateWithFastModel } from './gemini.ts';

const udpSocket = dgram.createSocket('udp4');
udpSocket.unref();
const ROVER_UDP_PORT = 8888;

let activeRoverUrl = (process.env.ELEGOO_ROVER_URL || 'http://jarvis-rover.local').replace(/\/+$/, '');

export type AutonomousRoverMode = 'idle' | 'follow_person' | 'explore' | 'sentry' | 'navigate_to';

export interface RoverTelemetryState {
  url: string;
  connected: boolean;
  cameraReady: boolean;
  uartDetected: boolean;
  uartRx?: number;
  uartTx?: number;
  rssi?: number;
  ip?: string;
  mode?: string;
  autonomousMode: AutonomousRoverMode;
  lastDistanceCm: number | null;
  lastServoAngle: number;
  servoCenterDeg: number;
  turnMsPer90: number;
  steeringTrim: number;
  qualityPreset: 'low' | 'med' | 'high';
  hudVisible: boolean;
  lastUpdatedAt: number;
  recentLog: Array<{ ts: number; action: string; summary: string; ok: boolean }>;
}

const telemetryState: RoverTelemetryState = {
  url: activeRoverUrl,
  connected: false,
  cameraReady: false,
  uartDetected: false,
  autonomousMode: 'idle',
  lastDistanceCm: null,
  lastServoAngle: 60,
  servoCenterDeg: 60,
  turnMsPer90: 430,
  steeringTrim: 0,
  qualityPreset: 'med',
  hudVisible: false,
  lastUpdatedAt: 0,
  recentLog: [],
};

let autoLoopToken = 0;
let consecutiveStatusFailures = 0;

function pushLog(action: string, summary: string, ok: boolean) {
  telemetryState.recentLog.unshift({ ts: Date.now(), action, summary, ok });
  if (telemetryState.recentLog.length > 12) {
    telemetryState.recentLog.length = 12;
  }
  telemetryState.lastUpdatedAt = Date.now();
}

export function getRoverTelemetry(): RoverTelemetryState {
  return { ...telemetryState, url: activeRoverUrl };
}

export function setRoverHudVisible(visible: boolean): boolean {
  telemetryState.hudVisible = visible;
  telemetryState.lastUpdatedAt = Date.now();
  return telemetryState.hudVisible;
}

export function getRoverUrl(): string {
  return activeRoverUrl;
}

function resolveRoverIpv4(): string | null {
  if (telemetryState.ip && /^\d+\.\d+\.\d+\.\d+$/.test(telemetryState.ip)) {
    return telemetryState.ip;
  }
  try {
    const host = new URL(activeRoverUrl).hostname;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return host;
  } catch {
    // ignore
  }
  return null;
}

/**
 * Zero-handshake UDP control path (<2ms LAN latency) for real-time keyboard RC driving.
 */
export function sendFastRoverPacket(payload: Record<string, unknown>): void {
  const action = String(payload.action || '').toLowerCase();
  if (action === 'stop') {
    autoLoopToken++;
    telemetryState.autonomousMode = 'idle';
  } else if (action === 'move') {
    autoLoopToken++;
    telemetryState.autonomousMode = 'idle';
  } else if (action === 'servo' && typeof payload.angle === 'number') {
    telemetryState.lastServoAngle = Math.max(0, Math.min(180, payload.angle));
  }

  const ipv4 = resolveRoverIpv4();
  const outboundPayload =
    action === 'move' && telemetryState.steeringTrim !== 0 && payload.trim === undefined
      ? { ...payload, trim: telemetryState.steeringTrim }
      : payload;
  if (ipv4) {
    const buf = Buffer.from(JSON.stringify(outboundPayload));
    udpSocket.send(buf, ROVER_UDP_PORT, ipv4, () => {
      // Fire-and-forget UDP datagram for zero-latency steering
    });
    return;
  }

  // Fallback to non-blocking HTTP if only mDNS hostname is known
  void fetch(`${activeRoverUrl}/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(outboundPayload),
  }).catch(() => null);
}

export function setRoverUrl(url: string): string {
  let normalized = url.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `http://${normalized}`;
  }
  activeRoverUrl = normalized;
  telemetryState.url = normalized;
  return activeRoverUrl;
}

async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 7000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithRetry(url: string, options: RequestInit = {}, timeoutMs = 7000): Promise<Response> {
  try {
    return await fetchWithTimeout(url, options, timeoutMs);
  } catch {
    await sleep(120);
    return await fetchWithTimeout(url, options, timeoutMs);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseUltrasonicCm(raw: unknown): number | null {
  const str = String(raw ?? '').trim();
  const match = str.match(/(\d{1,4})/);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) ? val : null;
}

export interface RoverToolResult {
  ok: boolean;
  summary: string;
  data?: Record<string, unknown>;
  imageBase64?: string;
  imageMimeType?: string;
  hudVisible?: boolean;
  error?: string;
}

async function captureFrameBase64(baseUrl: string): Promise<string | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetchWithTimeout(`${baseUrl}/capture`, { method: 'GET' }, 9000);
      if (resp.ok) {
        return Buffer.from(await resp.arrayBuffer()).toString('base64');
      }
    } catch {
      // Retry once after a short pause if ESP32 camera mutex was busy
    }
    await sleep(250);
  }
  return null;
}

async function refreshRoverStatus(baseUrl: string): Promise<Record<string, unknown> | null> {
  try {
    const resp = await fetchWithTimeout(`${baseUrl}/status`, { method: 'GET' }, 3500);
    if (!resp.ok) {
      consecutiveStatusFailures++;
      if (consecutiveStatusFailures >= 4) telemetryState.connected = false;
      return null;
    }
    consecutiveStatusFailures = 0;
    const status = (await resp.json()) as Record<string, unknown>;
    telemetryState.connected = true;
    telemetryState.cameraReady = Boolean(status.cameraReady);
    telemetryState.uartDetected = Boolean(status.uartDetected);
    telemetryState.uartRx = typeof status.uartRx === 'number' ? status.uartRx : undefined;
    telemetryState.uartTx = typeof status.uartTx === 'number' ? status.uartTx : undefined;
    telemetryState.rssi = typeof status.rssi === 'number' ? status.rssi : undefined;
    telemetryState.ip = typeof status.ip === 'string' ? status.ip : undefined;
    telemetryState.mode = typeof status.mode === 'string' ? status.mode : undefined;
    if (typeof status.distanceCm === 'number' && status.distanceCm > 0) {
      telemetryState.lastDistanceCm = status.distanceCm;
    }
    if (status.quality === 'low' || status.quality === 'med' || status.quality === 'high') {
      telemetryState.qualityPreset = status.quality;
    }
    return status;
  } catch {
    consecutiveStatusFailures++;
    if (consecutiveStatusFailures >= 4) telemetryState.connected = false;
    return null;
  }
}

async function discoverRoverUrl(): Promise<string | null> {
  const candidates: string[] = ['http://jarvis-rover.local', 'http://192.168.4.1'];
  const ifaces = os.networkInterfaces();
  const prefixes = new Set<string>();
  for (const list of Object.values(ifaces)) {
    for (const addr of list ?? []) {
      if (addr.family === 'IPv4' && !addr.internal && addr.address) {
        const parts = addr.address.split('.');
        if (parts.length === 4) {
          prefixes.add(`${parts[0]}.${parts[1]}.${parts[2]}`);
        }
      }
    }
  }
  for (const prefix of prefixes) {
    for (let i = 1; i <= 254; i++) {
      candidates.push(`http://${prefix}.${i}`);
    }
  }

  // Probe in batches of 48 with a 650ms timeout
  for (let i = 0; i < candidates.length; i += 48) {
    const batch = candidates.slice(i, i + 48);
    const hits = await Promise.all(
      batch.map(async (url) => {
        try {
          const resp = await fetchWithTimeout(`${url}/status`, { method: 'GET' }, 650);
          if (!resp.ok) return null;
          const json = (await resp.json()) as Record<string, unknown>;
          if (json && json.device === 'elegoo-smart-car-v4') return url;
        } catch {
          // ignore
        }
        return null;
      })
    );
    const found = hits.find((u) => u !== null);
    if (found) return found;
  }
  return null;
}

async function executeSingleRoverAction(
  args: Record<string, unknown>,
  waitAfterMove = false
): Promise<RoverToolResult> {
  try {
    return await executeSingleRoverActionInner(args, waitAfterMove);
  } catch (err) {
    const msg = String((err as { message?: string })?.message ?? err);
    const isAbort = /abort|timeout/i.test(msg);
    const summary = isAbort
      ? 'Rover HTTP request timed out briefly; retrying on next tick.'
      : `Rover action error: ${msg}`;
    return { ok: false, error: isAbort ? 'ROVER_TIMEOUT' : 'ROVER_ERROR', summary };
  }
}

async function executeSingleRoverActionInner(
  args: Record<string, unknown>,
  waitAfterMove = false
): Promise<RoverToolResult> {
  const action = String(args.action || 'status').trim().toLowerCase();
  const baseUrl = getRoverUrl();

  if (action === 'disconnect') {
    autoLoopToken++;
    telemetryState.autonomousMode = 'idle';
    // Best-effort motor stop if still reachable
    await fetchWithTimeout(
      `${baseUrl}/command`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'stop' }),
      },
      1000
    ).catch(() => null);

    telemetryState.connected = false;
    telemetryState.cameraReady = false;
    telemetryState.uartDetected = false;
    telemetryState.hudVisible = false;
    const summary = 'Disconnected from Elegoo Rover V4 and closed Rover HUD.';
    pushLog('disconnect', summary, true);
    return {
      ok: true,
      summary,
      hudVisible: false,
      data: getRoverTelemetry() as unknown as Record<string, unknown>,
    };
  }

  if (action === 'set_servo_center') {
    const center = Math.max(20, Math.min(160, Number(args.angle ?? telemetryState.lastServoAngle ?? 60)));
    telemetryState.servoCenterDeg = center;
    const summary = `Servo straight-ahead center calibrated to ${center}°.`;
    pushLog('set_servo_center', summary, true);
    return { ok: true, summary, data: { servoCenterDeg: center } };
  }

  if (action === 'set_turn_calibration') {
    const msPer90 = Math.max(180, Math.min(1200, Math.round(Number(args.ms_per_90 ?? args.msPer90 ?? 430))));
    telemetryState.turnMsPer90 = msPer90;
    const summary = `Precision turn timing calibrated to ${msPer90}ms per 90°.`;
    pushLog('set_turn_calibration', summary, true);
    return { ok: true, summary, data: { turnMsPer90: msPer90 } };
  }

  if (action === 'set_steering_trim') {
    const trim = Math.max(-25, Math.min(25, Math.round(Number(args.trim ?? args.steering_trim ?? 0))));
    telemetryState.steeringTrim = trim;
    const label = trim === 0 ? 'Neutral (0)' : trim < 0 ? `Left ${Math.abs(trim)}` : `Right ${trim}`;
    const summary = `Steering neutral alignment calibrated to ${label}.`;
    pushLog('set_steering_trim', summary, true);
    return { ok: true, summary, data: { steeringTrim: trim } };
  }

  if (action === 'test_steering') {
    const speed = Math.max(120, Math.min(220, Math.round(Number(args.speed ?? 165))));
    const durationMs = Math.max(300, Math.min(1500, Math.round(Number(args.duration_ms ?? 650))));
    const trim =
      args.trim !== undefined
        ? Math.max(-25, Math.min(25, Math.round(Number(args.trim))))
        : telemetryState.steeringTrim;
    telemetryState.steeringTrim = trim;

    const resp = await fetchWithRetry(`${baseUrl}/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'move',
        direction: 'forward',
        speed,
        duration_ms: durationMs,
        trim,
      }),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok || data.ok === false) {
      const summary = `Steering alignment test failed: ${String(data.error || resp.statusText)}`;
      pushLog('test_steering', summary, false);
      return { ok: false, error: String(data.error || `HTTP_${resp.status}`), summary, data };
    }
    await sleep(durationMs);
    sendFastRoverPacket({ action: 'stop' });
    const summary = `Ran ${durationMs}ms straight alignment check (trim ${trim > 0 ? `+${trim}` : trim}).`;
    pushLog('test_steering', summary, true);
    return { ok: true, summary, data: { ...data, steeringTrim: trim, durationMs } };
  }

  if (action === 'hud') {
    const show = args.hud_visible !== undefined ? Boolean(args.hud_visible) : true;
    setRoverHudVisible(show);
    if (show && !telemetryState.connected) {
      let st = await refreshRoverStatus(baseUrl);
      if (!st) {
        const discovered = await discoverRoverUrl();
        if (discovered) {
          const newUrl = setRoverUrl(discovered);
          st = await refreshRoverStatus(newUrl);
        }
      }
    }
    const summary = show
      ? telemetryState.connected
        ? `Rover Live HUD opened (connected at ${getRoverUrl()}).`
        : 'Rover Live HUD opened (rover offline — click Connect or power on the rover).'
      : 'Rover Live HUD closed.';
    pushLog('hud', summary, true);
    return { ok: true, summary, hudVisible: show, data: getRoverTelemetry() as unknown as Record<string, unknown> };
  }

  if (action === 'wait' || action === 'delay' || action === 'pause') {
    const ms = Math.max(50, Math.min(5000, Number(args.duration_ms ?? args.ms ?? 400)));
    await sleep(ms);
    return { ok: true, summary: `Waited ${ms}ms.` };
  }

  if (action === 'connect' || action === 'status' || action === 'scan_uart') {
    if (action === 'scan_uart') {
      await fetchWithTimeout(`${baseUrl}/scan_uart`, { method: 'GET' }, 6000).catch(() => null);
    }
    let resolvedUrl = baseUrl;
    let status = await refreshRoverStatus(resolvedUrl);
    if (!status && action === 'connect') {
      const discovered = await discoverRoverUrl();
      if (discovered) {
        resolvedUrl = setRoverUrl(discovered);
        status = await refreshRoverStatus(resolvedUrl);
      }
    }
    if (!status) {
      if (action === 'connect') {
        telemetryState.connected = false;
        telemetryState.hudVisible = false;
      }
      const summary = `Rover at ${resolvedUrl} did not respond.`;
      if (action !== 'status') {
        pushLog(action, summary, false);
      }
      return { ok: false, error: 'ROVER_UNREACHABLE', hudVisible: telemetryState.hudVisible, summary };
    }
    if (action === 'connect') {
      setRoverHudVisible(true);
    }
    const uartNote = status.uartDetected
      ? `UART linked (RX=${status.uartRx}, TX=${status.uartTx})`
      : 'UART NOT DETECTED (check 4-pin cable, battery switch, and shield CAM switch)';
    const summary = `Elegoo Rover V4 online at ${resolvedUrl} (IP: ${status.ip ?? 'unknown'}, camera: ${
      status.cameraReady ? 'ready' : 'unavailable'
    }, ${uartNote}).`;
    if (action !== 'status') {
      pushLog(action, summary, true);
    }
    return {
      ok: true,
      summary,
      hudVisible: telemetryState.hudVisible,
      data: { url: resolvedUrl, ...status },
    };
  }

  if (action === 'stop') {
    autoLoopToken++;
    telemetryState.autonomousMode = 'idle';
    const resp = await fetchWithTimeout(`${baseUrl}/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'stop' }),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    const summary = 'Emergency stop sent & autonomous mode halted.';
    pushLog('stop', summary, resp.ok && data.ok !== false);
    return { ok: resp.ok && data.ok !== false, summary, data };
  }

  if (action === 'move') {
    const direction = String(args.direction || 'forward').toLowerCase();
    const speed = Math.max(0, Math.min(255, Number(args.speed ?? 165)));
    const durationMs = Math.max(100, Math.min(10000, Number(args.duration_ms ?? 900)));

    const resp = await fetchWithRetry(`${baseUrl}/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'move',
        direction,
        speed,
        duration_ms: durationMs,
        trim: telemetryState.steeringTrim,
      }),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok || data.ok === false) {
      const summary = `Failed to move rover ${direction}: ${data.error || resp.statusText}`;
      pushLog('move', summary, false);
      return { ok: false, error: String(data.error || `HTTP_${resp.status}`), summary, data };
    }
    if (waitAfterMove) {
      await sleep(durationMs + 60);
    }
    const uartWarning = !telemetryState.uartDetected
      ? ' Note: ESP32 accepted the command, but Arduino Uno UART is not currently detected—verify the 4-pin cable, CAM switch, and car battery.'
      : '';
    const summary = `Rover driving ${direction} at speed ${speed}/255 for ${durationMs}ms.${uartWarning}`;
    pushLog('move', summary, true);
    return {
      ok: true,
      summary,
      data: { ...data, uartDetected: telemetryState.uartDetected },
    };
  }

  if (action === 'turn' || action === 'rotate') {
    autoLoopToken++;
    telemetryState.autonomousMode = 'idle';

    const rawDir = String(args.direction || 'right').toLowerCase();
    const direction: 'left' | 'right' =
      rawDir === 'left' || rawDir === 'ccw' || rawDir === 'counterclockwise' ? 'left' : 'right';
    const degrees = Math.max(15, Math.min(360, Math.round(Number(args.degrees ?? args.angle ?? 90))));
    const speed = Math.max(120, Math.min(255, Math.round(Number(args.speed ?? 205))));
    const msPer90 = Math.max(
      180,
      Math.min(1200, Math.round(Number(args.ms_per_90 ?? args.msPer90 ?? telemetryState.turnMsPer90 ?? 430)))
    );
    telemetryState.turnMsPer90 = msPer90;

    const steeringTrim =
      args.steering_trim !== undefined || args.trim !== undefined
        ? Math.max(-25, Math.min(25, Math.round(Number(args.steering_trim ?? args.trim ?? 0))))
        : telemetryState.steeringTrim;
    telemetryState.steeringTrim = steeringTrim;

    // Compensate left vs right turn symmetry using calibrated neutral wheel alignment trim
    const trimMultiplier = Math.max(
      0.7,
      Math.min(1.3, 1 + (direction === 'right' ? 1 : -1) * (steeringTrim * 0.012))
    );
    const durationMs = Math.max(100, Math.min(3800, Math.round((degrees / 90) * msPer90 * trimMultiplier)));

    const resp = await fetchWithRetry(`${baseUrl}/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'move',
        direction,
        speed,
        duration_ms: durationMs,
      }),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok || data.ok === false) {
      const summary = `Failed to turn rover ${direction} ${degrees}°: ${data.error || resp.statusText}`;
      pushLog('turn', summary, false);
      return { ok: false, error: String(data.error || `HTTP_${resp.status}`), summary, data };
    }

    // Hold for the calibrated rotation duration then send a crisp brake stop to eliminate coasting
    await sleep(durationMs);
    sendFastRoverPacket({ action: 'stop' });

    const uartWarning = !telemetryState.uartDetected
      ? ' Note: Arduino Uno UART is not currently detected—verify cable and battery switch.'
      : '';
    const summary = `Executed ${degrees}° ${direction} turn (${durationMs}ms at speed ${speed}/255).${uartWarning}`;
    pushLog('turn', summary, true);
    return {
      ok: true,
      summary,
      data: { ...data, direction, degrees, durationMs, msPer90, uartDetected: telemetryState.uartDetected },
    };
  }

  if (action === 'servo' || action === 'pan' || action === 'look') {
    const servo = Math.max(1, Math.min(2, Number(args.servo ?? 1)));
    const angle = Math.max(0, Math.min(180, Number(args.angle ?? 90)));

    const resp = await fetchWithTimeout(`${baseUrl}/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'servo', servo, angle }),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok || data.ok === false) {
      const summary = `Failed to set servo ${servo} to ${angle}°: ${data.error || resp.statusText}`;
      pushLog('servo', summary, false);
      return { ok: false, error: String(data.error || `HTTP_${resp.status}`), summary, data };
    }
    telemetryState.lastServoAngle = angle;
    const uartWarning = !telemetryState.uartDetected
      ? ' Note: ESP32 accepted the command, but Arduino Uno UART is not currently detected—physical servo may not move until UART is linked.'
      : '';
    const summary = `Rover servo ${servo} set to ${angle}°.${uartWarning}`;
    pushLog('servo', summary, true);
    return {
      ok: true,
      summary,
      data: { ...data, uartDetected: telemetryState.uartDetected },
    };
  }

  if (action === 'sensor' || action === 'ultrasonic' || action === 'distance') {
    const sensorType = String(args.sensor_type || (action === 'sensor' ? 'ultrasonic' : action));
    const resp = await fetchWithRetry(
      `${baseUrl}/sensor?type=${encodeURIComponent(sensorType)}`,
      { method: 'GET' },
      6000
    );
    const data = (await resp.json()) as Record<string, unknown>;
    const cm = parseUltrasonicCm(data.raw);
    if (cm !== null) {
      telemetryState.lastDistanceCm = cm;
      telemetryState.uartDetected = true;
    }
    const summary =
      cm !== null
        ? `Ultrasonic sensor: ${cm} cm (raw: ${data.raw}).`
        : `Rover ${sensorType} sensor returned no response from Arduino Uno (raw: "${data.raw || ''}").`;
    pushLog('sensor', summary, cm !== null);
    return {
      ok: resp.ok && data.ok !== false,
      summary,
      data: { ...data, distanceCm: cm },
    };
  }

  if (action === 'capture' || action === 'camera' || action === 'see') {
    setRoverHudVisible(true);
    const resp = await fetchWithTimeout(`${baseUrl}/capture`, { method: 'GET' }, 6000);
    if (!resp.ok) {
      const summary = `Failed to capture frame from rover camera at ${baseUrl}/capture (HTTP ${resp.status}).`;
      pushLog('capture', summary, false);
      return { ok: false, error: `HTTP_${resp.status}`, summary };
    }
    const arrayBuf = await resp.arrayBuffer();
    const base64 = Buffer.from(arrayBuf).toString('base64');

    let visionDescription = 'Camera frame captured.';
    try {
      const visionPrompt =
        String(args.prompt || '').trim() ||
        'You are the vision system of a small wheeled robot rover. Describe concisely what is directly in front of the rover, any obstacles, approximate clearance, and the safest direction to move.';
      const visionResp = await generateWithFastModel({
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: 'image/jpeg', data: base64 } },
              { text: visionPrompt },
            ],
          },
        ],
      });
      if (visionResp.text) {
        visionDescription = visionResp.text.trim();
      }
    } catch (visionErr) {
      visionDescription = `Camera frame captured (${Math.round(arrayBuf.byteLength / 1024)} KB), but vision analysis failed: ${String(visionErr)}`;
    }

    pushLog('capture', visionDescription, true);
    return {
      ok: true,
      summary: visionDescription,
      imageBase64: base64,
      imageMimeType: 'image/jpeg',
      hudVisible: true,
      data: {
        url: `${baseUrl}/capture`,
        bytes: arrayBuf.byteLength,
        vision: visionDescription,
      },
    };
  }

  if (action === 'scan_surroundings') {
    setRoverHudVisible(true);
    const center = telemetryState.servoCenterDeg;
    const angles = [
      { label: 'left', angle: Math.min(180, center + 55) },
      { label: 'center', angle: center },
      { label: 'right', angle: Math.max(0, center - 55) },
    ];
    const readings: Record<string, number | null> = {};
    for (const item of angles) {
      await executeSingleRoverAction({ action: 'servo', servo: 1, angle: item.angle }, false);
      await sleep(280);
      const s = await executeSingleRoverAction({ action: 'sensor', sensor_type: 'ultrasonic' }, false);
      readings[item.label] = (s.data?.distanceCm as number | null) ?? null;
    }
    // Re-center servo and capture center camera view
    await executeSingleRoverAction({ action: 'servo', servo: 1, angle: center }, false);
    const cam = await executeSingleRoverAction(
      { action: 'capture', prompt: args.prompt || 'Identify obstacles and open paths in front of the rover.' },
      false
    );

    const leftCm = readings.left;
    const centerCm = readings.center;
    const rightCm = readings.right;
    let clearerSide = 'unknown';
    if (leftCm !== null || rightCm !== null || centerCm !== null) {
      const best = [
        { side: 'center', cm: centerCm ?? -1 },
        { side: 'left', cm: leftCm ?? -1 },
        { side: 'right', cm: rightCm ?? -1 },
      ].sort((a, b) => b.cm - a.cm)[0];
      if (best.cm >= 0) clearerSide = best.side;
    }

    const summary = `3-Point Sweep — Left: ${leftCm ?? 'N/A'} cm, Center: ${centerCm ?? 'N/A'} cm, Right: ${rightCm ?? 'N/A'} cm (Clearer: ${clearerSide}). Vision: ${cam.summary}`;
    pushLog('scan_surroundings', summary, true);
    return {
      ok: true,
      summary,
      imageBase64: cam.imageBase64,
      imageMimeType: cam.imageMimeType,
      hudVisible: true,
      data: { leftCm, centerCm, rightCm, clearerSide, vision: cam.summary },
    };
  }

  if (action === 'smart_advance') {
    const safeMinCm = Math.max(10, Math.min(100, Number(args.min_clearance_cm ?? 25)));
    const sensorRes = await executeSingleRoverAction({ action: 'sensor', sensor_type: 'ultrasonic' }, false);
    const dist = (sensorRes.data?.distanceCm as number | null) ?? null;

    if (dist !== null && dist <= safeMinCm) {
      const scan = await executeSingleRoverAction({ action: 'scan_surroundings' }, false);
      const clearer = String(scan.data?.clearerSide || 'left');
      const turnDir = clearer === 'right' ? 'right' : 'left';
      await executeSingleRoverAction({ action: 'move', direction: turnDir, speed: 170, duration_ms: 450 }, true);
      const summary = `Obstacle detected ahead (${dist} cm <= ${safeMinCm} cm). Scanned surroundings and turned ${turnDir} toward clearer path. ${scan.summary}`;
      return {
        ok: true,
        summary,
        imageBase64: scan.imageBase64,
        imageMimeType: scan.imageMimeType,
        hudVisible: true,
        data: { avoidedObstacleCm: dist, turned: turnDir, scan: scan.data },
      };
    }

    const speed = Math.max(80, Math.min(255, Number(args.speed ?? 165)));
    const durationMs = Math.max(200, Math.min(5000, Number(args.duration_ms ?? 900)));
    const moveRes = await executeSingleRoverAction(
      { action: 'move', direction: 'forward', speed, duration_ms: durationMs },
      true
    );
    return {
      ok: moveRes.ok,
      summary: `Clearance ${dist !== null ? `${dist} cm` : 'unknown'}. ${moveRes.summary}`,
      data: { clearanceCm: dist, ...moveRes.data },
    };
  }

  if (
    action === 'follow_person' ||
    action === 'follow' ||
    action === 'explore' ||
    action === 'sentry' ||
    action === 'navigate_to' ||
    action === 'go_to'
  ) {
    const mode: AutonomousRoverMode =
      action === 'follow' || action === 'follow_person'
        ? 'follow_person'
        : action === 'explore'
        ? 'explore'
        : action === 'navigate_to' || action === 'go_to'
        ? 'navigate_to'
        : 'sentry';

    const navTarget = String(args.target || args.prompt || 'the target').trim();

    setRoverHudVisible(true);
    const token = ++autoLoopToken;
    telemetryState.autonomousMode = mode;

    const startMsg =
      mode === 'follow_person'
        ? 'Autonomous Follow-Me mode started. Jarvis will track and follow you safely (say "stop rover" or click STOP anytime).'
        : mode === 'explore'
        ? 'Autonomous Explore mode started. Jarvis is navigating and avoiding obstacles.'
        : mode === 'navigate_to'
        ? `Autonomous Navigation started toward "${navTarget}". Jarvis will steer, avoid obstacles, and drive until it arrives.`
        : 'Autonomous Sentry mode started. Jarvis is sweeping the room and watching for movement.';
    pushLog(mode, startMsg, true);

    // Run autonomous loop in background
    void (async () => {
      const center = telemetryState.servoCenterDeg;
      const sentryAngles = [Math.min(180, center + 55), center, Math.max(0, center - 55), center];

      // Ensure UART is linked and camera is centered before starting
      if (!telemetryState.uartDetected) {
        await executeSingleRoverAction({ action: 'scan_uart' }, false);
      }
      if (mode === 'follow_person' || mode === 'explore' || mode === 'navigate_to') {
        await executeSingleRoverAction({ action: 'servo', servo: 1, angle: center }, false);
        await sleep(200);
      }

      let missCount = 0;

      // For Explore mode: activate the onboard real-time ESP32 autonomous brain (zero cloud delay!)
      if (mode === 'explore') {
        const autoResp = await fetchWithTimeout(
          `${baseUrl}/command`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'auto', mode: 'explore', center, speed: 175 }),
          },
          3000
        ).catch(() => null);

        if (autoResp && autoResp.ok) {
          pushLog('explore', 'Onboard ESP32 real-time explore active (zero-latency obstacle avoidance).', true);
          for (let tick = 0; tick < 80 && autoLoopToken === token; tick++) {
            await sleep(1200);
            if (autoLoopToken !== token) break;
            const st = await refreshRoverStatus(baseUrl);
            if (st && typeof st.distanceCm === 'number' && st.distanceCm > 0) {
              telemetryState.lastDistanceCm = st.distanceCm;
            }
            if (tick % 3 === 0) {
              const b64 = await captureFrameBase64(baseUrl);
              if (b64 && autoLoopToken === token) {
                const v = await generateWithFastModel({
                  config: { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } },
                  contents: [
                    {
                      role: 'user',
                      parts: [
                        { inlineData: { mimeType: 'image/jpeg', data: b64 } },
                        { text: 'In 6 words or less, what is in front of this rover right now?' },
                      ],
                    },
                  ],
                }).catch(() => null);
                if (v?.text) pushLog('explore', `Exploring — sees: ${v.text.trim()}`, true);
              }
            }
          }
          if (autoLoopToken === token) {
            telemetryState.autonomousMode = 'idle';
            await executeSingleRoverAction({ action: 'stop' }, false).catch(() => null);
            pushLog('explore', 'Autonomous explore session finished.', true);
          }
          return;
        }
      }

      for (let iter = 0; iter < 60 && autoLoopToken === token; iter++) {
        try {
          if (mode === 'follow_person') {
            const [sensorRes, base64] = await Promise.all([
              executeSingleRoverAction({ action: 'sensor', sensor_type: 'ultrasonic' }, false),
              captureFrameBase64(baseUrl),
            ]);
            const dist = (sensorRes.data?.distanceCm as number | null) ?? null;

            if (!base64 || autoLoopToken !== token) {
              if (dist !== null && dist <= 25) {
                await executeSingleRoverAction({ action: 'stop' }, false);
                pushLog('follow_person', `Holding (${dist} cm clearance).`, true);
              } else {
                pushLog('follow_person', 'Camera busy — retrying...', true);
              }
              await sleep(250);
              continue;
            }
            const visionResp = await generateWithFastModel({
              config: { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } },
              contents: [
                {
                  role: 'user',
                  parts: [
                    { inlineData: { mimeType: 'image/jpeg', data: base64 } },
                    {
                      text: 'Forward rover camera. Is a person visible? Reply ONLY compact JSON: {"found":true/false,"position":"left"|"center"|"right"|"none","size":"far"|"medium"|"close","note":"3 words"}',
                    },
                  ],
                },
              ],
            });
            if (autoLoopToken !== token) break;

            const rawText = (visionResp.text || '').trim();
            const jsonMatch = rawText.match(/\{[\s\S]*\}/);
            let parsed: { found?: boolean; position?: string; size?: string; note?: string } = {};
            try {
              parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
            } catch {
              parsed = { found: /"found"\s*:\s*true/i.test(rawText), position: 'center', size: 'medium', note: rawText.slice(0, 60) };
            }

            if (dist !== null && dist <= 25) {
              missCount = 0;
              await executeSingleRoverAction({ action: 'stop' }, false);
              pushLog('follow_person', `Holding (${dist} cm away). ${parsed.note || ''}`, true);
              await sleep(250);
            } else if (!parsed.found) {
              missCount++;
              pushLog('follow_person', `Searching (${missCount})...`, true);
              await executeSingleRoverAction(
                { action: 'move', direction: missCount % 6 < 3 ? 'left' : 'right', speed: 180, duration_ms: 240 },
                true
              );
            } else {
              missCount = 0;
              if (parsed.position === 'left') {
                pushLog('follow_person', `Target left (${parsed.note || ''}) — steering left.`, true);
                await executeSingleRoverAction({ action: 'move', direction: 'left', speed: 180, duration_ms: 210 }, true);
              } else if (parsed.position === 'right') {
                pushLog('follow_person', `Target right (${parsed.note || ''}) — steering right.`, true);
                await executeSingleRoverAction({ action: 'move', direction: 'right', speed: 180, duration_ms: 210 }, true);
              } else if (parsed.size === 'close') {
                await executeSingleRoverAction({ action: 'stop' }, false);
                pushLog('follow_person', `Target close (${parsed.note || ''}) — holding.`, true);
                await sleep(350);
              } else {
                // Continuous non-blocking forward motion while next frame is evaluated!
                pushLog('follow_person', `Following (${parsed.note || ''}).`, true);
                await executeSingleRoverAction({ action: 'move', direction: 'forward', speed: 190, duration_ms: 1400 }, false);
              }
            }
          } else if (mode === 'navigate_to') {
            const [sensorRes, base64] = await Promise.all([
              executeSingleRoverAction({ action: 'sensor', sensor_type: 'ultrasonic' }, false),
              captureFrameBase64(baseUrl),
            ]);
            const dist = (sensorRes.data?.distanceCm as number | null) ?? null;

            if (!base64 || autoLoopToken !== token) {
              if (dist !== null && dist <= 22) {
                pushLog('navigate_to', `Obstacle (${dist} cm) — steering left.`, true);
                await executeSingleRoverAction({ action: 'move', direction: 'left', speed: 180, duration_ms: 280 }, true);
              } else {
                pushLog('navigate_to', `Advancing (${dist ?? '?'} cm)...`, true);
                await executeSingleRoverAction({ action: 'move', direction: 'forward', speed: 175, duration_ms: 900 }, false);
              }
              continue;
            }
            const visionResp = await generateWithFastModel({
              config: { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } },
              contents: [
                {
                  role: 'user',
                  parts: [
                    { inlineData: { mimeType: 'image/jpeg', data: base64 } },
                    {
                      text: `Forward camera of a rover navigating to: "${navTarget}". Reply ONLY compact JSON: {"arrived":true/false,"visible":true/false,"position":"left"|"center"|"right"|"none","obstacleAhead":true/false,"clearSide":"left"|"right"|"none","note":"4 words"}`,
                    },
                  ],
                },
              ],
            });
            if (autoLoopToken !== token) break;

            const rawText = (visionResp.text || '').trim();
            const jsonMatch = rawText.match(/\{[\s\S]*\}/);
            let parsed: {
              arrived?: boolean;
              visible?: boolean;
              position?: string;
              obstacleAhead?: boolean;
              clearSide?: string;
              note?: string;
            } = {};
            try {
              parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
            } catch {
              parsed = { visible: true, position: 'center', note: rawText.slice(0, 60) };
            }

            if (parsed.arrived || (parsed.visible && dist !== null && dist <= 30)) {
              pushLog('navigate_to', `Arrived at ${navTarget}! (${parsed.note || ''})`, true);
              await executeSingleRoverAction({ action: 'stop' }, false);
              break;
            }

            if ((dist !== null && dist <= 22) || parsed.obstacleAhead) {
              const turnDir = parsed.clearSide === 'right' ? 'right' : 'left';
              pushLog('navigate_to', `Obstacle (${dist ?? '?'} cm) — steering ${turnDir}.`, true);
              await executeSingleRoverAction({ action: 'move', direction: turnDir, speed: 180, duration_ms: 300 }, true);
            } else if (!parsed.visible) {
              missCount++;
              const searchDir = missCount % 8 < 4 ? 'left' : 'right';
              pushLog('navigate_to', `Searching for ${navTarget} (${searchDir})...`, true);
              await executeSingleRoverAction({ action: 'move', direction: searchDir, speed: 175, duration_ms: 250 }, true);
            } else if (parsed.position === 'left') {
              missCount = 0;
              pushLog('navigate_to', `${navTarget} left — steering left.`, true);
              await executeSingleRoverAction({ action: 'move', direction: 'left', speed: 175, duration_ms: 210 }, true);
            } else if (parsed.position === 'right') {
              missCount = 0;
              pushLog('navigate_to', `${navTarget} right — steering right.`, true);
              await executeSingleRoverAction({ action: 'move', direction: 'right', speed: 175, duration_ms: 210 }, true);
            } else {
              // Continuous non-blocking forward motion while next frame is evaluated!
              missCount = 0;
              pushLog('navigate_to', `Driving toward ${navTarget} (${parsed.note || ''}).`, true);
              await executeSingleRoverAction({ action: 'move', direction: 'forward', speed: 190, duration_ms: 1400 }, false);
            }
          } else if (mode === 'explore') {
            await executeSingleRoverAction({ action: 'smart_advance', min_clearance_cm: 28, speed: 175, duration_ms: 900 }, false);
            await sleep(100);
          } else if (mode === 'sentry') {
            const angle = sentryAngles[iter % sentryAngles.length];
            await executeSingleRoverAction({ action: 'servo', servo: 1, angle }, false);
            await sleep(300);
            await executeSingleRoverAction(
              { action: 'capture', prompt: 'Sentry check: report if you see any person or notable movement in one short sentence.' },
              false
            );
            await sleep(1600);
          }
        } catch (err) {
          const msg = String((err as { message?: string })?.message ?? err);
          if (!/abort|timeout/i.test(msg)) {
            pushLog(mode, `Recovered from step issue: ${msg}`, false);
          }
          await sleep(250);
        }
      }
      if (autoLoopToken === token) {
        telemetryState.autonomousMode = 'idle';
        await executeSingleRoverAction({ action: 'stop' }, false).catch(() => null);
        pushLog(mode, `Autonomous ${mode} session finished.`, true);
      }
    })();

    return {
      ok: true,
      summary: startMsg,
      hudVisible: true,
      data: { autonomousMode: mode },
    };
  }

  if (action === 'quality') {
    const rawPreset = String(args.preset || 'med').toLowerCase();
    const preset: 'low' | 'med' | 'high' =
      rawPreset === 'low' || rawPreset === 'fast'
        ? 'low'
        : rawPreset === 'high' || rawPreset === 'sharp'
          ? 'high'
          : 'med';

    const resp = await fetchWithRetry(`${baseUrl}/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'quality', preset }),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    const ok = resp.ok && data.ok !== false;
    if (ok) {
      telemetryState.qualityPreset = preset;
    }
    const label = preset === 'low' ? 'Low (320×240)' : preset === 'high' ? 'High (640×480)' : 'Med (400×296)';
    const summary = ok
      ? `Camera stream quality switched to ${label}.`
      : `Failed to switch camera quality: ${String(data.error || resp.statusText)}`;
    pushLog('quality', summary, ok);
    return {
      ok,
      summary,
      data: { ...data, preset },
    };
  }

  if (action === 'leds') {
    const whiteOn = args.white !== false;
    const redOn = args.red !== false;
    const mask =
      typeof args.mask === 'number'
        ? args.mask
        : (whiteOn ? 1 : 0) | (redOn ? 2 : 0);
    const resp = await fetchWithTimeout(`${baseUrl}/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'leds', mask }),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    return {
      ok: resp.ok && data.ok !== false,
      summary: `Rover LEDs updated (White A4: ${whiteOn ? 'ON' : 'OFF'}, Red A5: ${redOn ? 'ON' : 'OFF'}).`,
      data,
    };
  }

  if (action === 'raw') {
    const jsonCmd = String(args.raw_json || args.json || '').trim();
    const resp = await fetchWithTimeout(`${baseUrl}/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'raw', json: jsonCmd }),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    return {
      ok: resp.ok && data.ok !== false,
      summary: `Sent raw Elegoo command: ${jsonCmd}`,
      data,
    };
  }

  return {
    ok: false,
    error: 'UNSUPPORTED_ACTION',
    summary: `Unsupported rover action "${action}". Use status, connect, scan_uart, move, turn, stop, servo, sensor, capture, scan_surroundings, smart_advance, hud, or sequence.`,
  };
}

export async function executeRoverControl(args: Record<string, unknown>): Promise<RoverToolResult> {
  if (args.url && typeof args.url === 'string' && args.url.trim()) {
    setRoverUrl(args.url);
  }

  const baseUrl = getRoverUrl();

  try {
    // Refresh status lazily if we haven't connected yet
    if (!telemetryState.connected && args.action !== 'connect' && args.action !== 'status') {
      await refreshRoverStatus(baseUrl);
    }

    // Multi-action sequence support: either args.steps[] or action === 'sequence'
    const steps = Array.isArray(args.steps) ? (args.steps as Array<Record<string, unknown>>) : null;
    if (steps && steps.length > 0) {
      const stepResults: Array<{ step: number; action: string; ok: boolean; summary: string }> = [];
      let latestImageBase64: string | undefined;
      let latestImageMimeType: string | undefined;

      for (let i = 0; i < Math.min(steps.length, 15); i++) {
        const stepArgs = steps[i] || {};
        const res = await executeSingleRoverAction(stepArgs, true);
        stepResults.push({
          step: i + 1,
          action: String(stepArgs.action || 'unknown'),
          ok: res.ok,
          summary: res.summary,
        });
        if (res.imageBase64) {
          latestImageBase64 = res.imageBase64;
          latestImageMimeType = res.imageMimeType;
        }
        if (!res.ok) {
          // Emergency stop if a step in the sequence failed
          await executeSingleRoverAction({ action: 'stop' }, false).catch(() => null);
          break;
        }
      }

      const allOk = stepResults.every((r) => r.ok);
      const combinedSummary = stepResults.map((r) => `${r.step}. [${r.action}] ${r.summary}`).join('\n');
      return {
        ok: allOk,
        summary: `Executed ${stepResults.length} rover steps:\n${combinedSummary}`,
        imageBase64: latestImageBase64,
        imageMimeType: latestImageMimeType,
        hudVisible: telemetryState.hudVisible,
        data: { steps: stepResults, telemetry: getRoverTelemetry() },
      };
    }

    return await executeSingleRoverAction(args, false);
  } catch (err) {
    const msg = String((err as { message?: string })?.message ?? err);
    telemetryState.connected = false;
    return {
      ok: false,
      error: 'ROVER_UNREACHABLE',
      summary: `Could not reach Elegoo Rover at ${baseUrl} (${msg}). Ensure the ESP32 is powered on and connected to Wi-Fi, or pass url:"http://<ip>".`,
    };
  }
}
