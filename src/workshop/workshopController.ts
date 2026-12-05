import type { WorkshopPart } from '../types/jarvis';
import { WorkshopStreamParser } from './streamParser';

export interface StreamWorkshopCallbacks {
  onTitle: (title: string) => void;
  onWait: (line: string) => void;
  onPartStart: (name: string, status: string) => void;
  onPartComplete: (name: string, status: string, code: string) => void;
  onSay: (line: string) => void;
  onDone: (continued: boolean) => void;
  onError: (message: string) => void;
}

export async function runWorkshopStreamRequest(
  payload: {
    mode: 'build' | 'edit' | 'repair';
    prompt: string;
    existingParts?: Array<{ name: string; status: string; code: string }>;
    brokenPart?: { name: string; code: string; error: string };
    imageBase64?: string;
    imageMimeType?: string;
    visionPrecheck?: string;
    model?: string;
  },
  callbacks: StreamWorkshopCallbacks
): Promise<void> {
  const parser = new WorkshopStreamParser({
    onTitle: callbacks.onTitle,
    onWait: callbacks.onWait,
    onPartStart: callbacks.onPartStart,
    onPartComplete: callbacks.onPartComplete,
    onSay: callbacks.onSay,
  });

  const resp = await fetch('/api/workshop/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!resp.ok || !resp.body) {
    const errText = await resp.text().catch(() => resp.statusText);
    callbacks.onError(errText || `HTTP ${resp.status}`);
    return;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let sseBuf = '';
  let continued = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    sseBuf += decoder.decode(value, { stream: true });

    let sepIdx = sseBuf.indexOf('\n\n');
    while (sepIdx !== -1) {
      const block = sseBuf.slice(0, sepIdx);
      sseBuf = sseBuf.slice(sepIdx + 2);

      let eventType = 'message';
      let dataStr = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) eventType = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }

      if (dataStr) {
        try {
          const parsed = JSON.parse(dataStr);
          if (eventType === 'chunk' && typeof parsed.text === 'string') {
            parser.push(parsed.text);
          } else if (eventType === 'done') {
            continued = Boolean(parsed.continued);
          } else if (eventType === 'error') {
            callbacks.onError(String(parsed.message || 'Workshop streaming error'));
            return;
          }
        } catch {
          // ignore malformed SSE packet
        }
      }
      sepIdx = sseBuf.indexOf('\n\n');
    }
  }

  parser.finish();
  callbacks.onDone(continued);
}

/**
 * Instant zero-LLM natural language stage command matcher.
 * Returns { command, value } if the user's phrase is a direct workshop stage command, else null.
 */
export function matchInstantStageCommand(
  input: string,
  hasPartsOnStage: boolean
): { command: string; value?: string } | null {
  if (!hasPartsOnStage) return null;
  const s = input.trim().toLowerCase();

  if (/\b(pull it apart|explode|exploded view|disassemble|separate parts)\b/.test(s)) {
    return { command: 'explode' };
  }
  if (/\b(put it back together|reassemble|assemble|collapse view|unexplode)\b/.test(s)) {
    return { command: 'assemble' };
  }
  if (/\b(toggle[- ]?physics|enable physics|disable physics|turn on physics|turn off physics|physics mode|gravity|drop parts)\b/.test(s)) {
    return { command: 'toggle-physics' };
  }
  if (/\b(3d print|export stl|download stl|save stl|print it)\b/.test(s)) {
    return { command: 'export_stl' };
  }
  if (/\b(stop spinning|stop rotating|freeze rotation|pause spin)\b/.test(s)) {
    return { command: 'stop_spinning' };
  }
  if (/\b(spin it|start spinning|turntable|rotate slowly)\b/.test(s)) {
    return { command: 'toggle_spin' };
  }
  if (/\b(top view|from above|overhead view|look from top)\b/.test(s)) {
    return { command: 'camera', value: 'top' };
  }
  if (/\b(front view|from the front|head on)\b/.test(s)) {
    return { command: 'camera', value: 'front' };
  }
  if (/\b(side view|profile view|from the side)\b/.test(s)) {
    return { command: 'camera', value: 'side' };
  }
  if (/\b(iso view|isometric|reset camera|reset view|default view)\b/.test(s)) {
    return { command: 'camera', value: 'iso' };
  }
  if (/\b(zoom in|closer|get closer)\b/.test(s)) {
    return { command: 'camera', value: 'zoom_in' };
  }
  if (/\b(zoom out|pull back|further back)\b/.test(s)) {
    return { command: 'camera', value: 'zoom_out' };
  }
  if (/\b(studio light|studio lighting)\b/.test(s)) {
    return { command: 'lighting', value: 'studio' };
  }
  if (/\b(day light|daylight|day lighting|bright light)\b/.test(s)) {
    return { command: 'lighting', value: 'day' };
  }
  if (/\b(sunset light|sunset lighting|golden hour)\b/.test(s)) {
    return { command: 'lighting', value: 'sunset' };
  }
  if (/\b(night light|night lighting|dark lighting|night mode)\b/.test(s)) {
    return { command: 'lighting', value: 'night' };
  }
  return null;
}

export function serializePartsForEdit(parts: WorkshopPart[]) {
  return parts
    .filter((p) => p.code.trim().length > 0)
    .map((p) => ({ name: p.name, status: p.status, code: p.code }));
}
