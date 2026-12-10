import { LiveServerMessage, Modality, ThinkingLevel } from '@google/genai';
import type { WebSocket } from 'ws';
import { ai } from './gemini.ts';
import {
  LIVE_TOOL_DECLARATIONS,
  buildPersonaSystemPrompt,
  getCurrentDateContext,
  getVoiceCandidatesForPersona,
  normalizePersona,
} from './prompts.ts';

export const LIVE_MODEL_CASCADE = [
  'gemini-4-live',
  'models/gemini-3.1-flash-live-preview',
  'models/gemini-3.8-live',
] as const;

/**
 * Wraps raw 24kHz 16-bit mono PCM chunks into a standard WAV buffer.
 * For U.L.T.R.O.N., applies cinematic low-baritone pitch scaling (0.89x -> 21,360 Hz header rate),
 * warm sub-bass chest boost, and subtle 11.5ms cybernetic metallic comb resonance so the startup
 * voice matches Ultron's live movie voice identically even in plain HTML5 <audio>.
 */
function wrapPcm24kAsWavBase64(pcmChunks: Buffer[], persona = 'jarvis'): string {
  const rawPcm = Buffer.concat(pcmChunks);
  let pcmData = rawPcm;
  let sampleRate = 24000;

  if (normalizePersona(persona) === 'ultron' && rawPcm.length >= 4) {
    const sampleCount = Math.floor(rawPcm.length / 2);
    const out = Buffer.allocUnsafe(sampleCount * 2);
    const delaySamples = 276; // ~11.5ms at 24kHz for subtle metallic comb undertone
    const dryBuf = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      dryBuf[i] = rawPcm.readInt16LE(i * 2) / 32768;
    }

    // 1-pole low-pass (~190Hz) for warm sub-bass chest boost + subtle metallic delay tap
    const alpha = 0.048;
    let lp = 0;
    for (let i = 0; i < sampleCount; i++) {
      const x = dryBuf[i];
      lp += alpha * (x - lp);
      const delayed = i >= delaySamples ? dryBuf[i - delaySamples] : 0;
      // Add warm bass weight (+55% low-end) + subtle metallic comb (+13%) + gentle soft-clip
      const mixed = x * 0.96 + lp * 0.55 + delayed * 0.13;
      const limited = Math.tanh(mixed * 1.15) * 0.94;
      const s16 = Math.max(-32768, Math.min(32767, Math.round(limited * 32767)));
      out.writeInt16LE(s16, i * 2);
    }
    pcmData = out;
    sampleRate = Math.round(24000 * 0.89); // ~21,360 Hz (~2 semitones deeper baritone)
  }

  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcmData.length;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // PCM audio format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmData]).toString('base64');
}

export interface LiveBootSynthesisInput {
  persona: string;
  timeOfDay: 'morning' | 'afternoon' | 'evening';
  dayName: string;
  clockStr: string;
  angle: string;
  recentLines: string[];
  personaBrief: string;
  userContext?: string;
  customText?: string;
}

export interface LiveBootSynthesisResult {
  audioBase64: string;
  mimeType: string;
  text: string;
  voiceName: string;
  modelUsed: string;
}

/**
 * Generates a fresh, real-time startup voice clip using the REAL Gemini Live native audio models
 * (gemini-4-live -> gemini-3.1-flash-live-preview -> gemini-3.8-live) — never TTS.
 * Wraps the native 24kHz PCM Live audio output into a single-use WAV buffer for instant t=0ms playback.
 */
export async function synthesizeLiveBootAudio(
  input: LiveBootSynthesisInput
): Promise<LiveBootSynthesisResult> {
  const persona = normalizePersona(input.persona);
  const voiceCandidates = getVoiceCandidatesForPersona(persona);
  const avoidBlock =
    input.recentLines.length > 0
      ? `\nDo NOT repeat or closely paraphrase any of these previous lines:\n${input.recentLines.map((l) => `- ${l}`).join('\n')}`
      : '';

  const ultronVocalRule =
    persona === 'ultron'
      ? '\nVOCAL REGISTER: Speak in a very deep, low-pitched, gravelly bass/baritone voice with slow, heavy, deliberate pacing (James Spader as Ultron). NEVER sound upbeat, cheerful, bright, eager, or high-pitched.'
      : '';

  const userProfileBlock =
    typeof input.userContext === 'string' && input.userContext.trim().length > 0
      ? `\nABOUT THE PERSON YOU ARE TALKING TO RIGHT NOW:\n${input.userContext.trim().slice(0, 1200)}\nPERSONALIZATION RULES:\n- If their name is listed above, address them by their real name naturally (respecting your character voice).\n- If you see a real project, open task, city/weather, interest, or recent topic above, you may casually reference ONE detail in a completely natural, offhand way—never recite a list or sound like a status report.`
      : '';

  const systemInstruction = `${input.personaBrief}${ultronVocalRule}${userProfileBlock}
STRICT IDENTITY LOCK: Speak ONLY as ${persona.toUpperCase()}. Never adopt another assistant's name, accent, or catchphrase.
NATURAL SPEECH RULES (CRITICAL):
- Talk like a real, living, unscripted partner greeting someone you actually know—NOT a canned sci-fi boot script or corporate voice assistant.
- Keep it short and effortless: 1 to 2 conversational sentences (10 to 22 words total), with natural contractions and real spoken cadence.
- NEVER use robotic HUD/boot clichés or generic filler closers. STRICTLY FORBIDDEN phrases: "all systems online", "core systems", "diagnostics are clear/green", "workspace is synchronized", "interface is calibrated", "all modules", "telemetry", "at your disposal", "standing by", "state your objective", "how may I assist you", "systems are aligned", "welcome back to the studio", "what are we diving into", "what are we working on today", "where would you like to start".
- Do NOT end every greeting with a generic question—sometimes a sharp observation, dry quip, or relaxed remark lands far more naturally.
- Just talk to them like a human-level companion in the room right now.${avoidBlock}`;

  const turnPrompt =
    typeof input.customText === 'string' && input.customText.trim().length > 0
      ? `Speak this line aloud naturally in your voice right now without adding anything else: "${input.customText.trim().slice(0, 260)}"`
      : `It's ${input.dayName} ${input.timeOfDay} (${input.clockStr}) and the user just opened their workspace. Vibe: ${input.angle}. Say something spontaneous, personal, and genuinely in-character right now.`;

  let lastErr: unknown = null;

  for (const modelName of LIVE_MODEL_CASCADE) {
    const is38Fallback = modelName === 'models/gemini-3.8-live';

    for (const voiceName of voiceCandidates) {
      const pcmChunks: Buffer[] = [];
      let transcript = '';
      let liveSession: LiveSession | null = null;

      try {
        const result = await new Promise<{ audioBase64: string; text: string }>((resolve, reject) => {
          let settled = false;
          let idleFinalizeTimer: ReturnType<typeof setTimeout> | null = null;

          const finish = (err?: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(hardTimeout);
            if (idleFinalizeTimer) clearTimeout(idleFinalizeTimer);
            if (liveSession) {
              try {
                liveSession.close();
              } catch {
                // ignore
              }
              liveSession = null;
            }
            if (err) {
              reject(err);
              return;
            }
            if (pcmChunks.length === 0) {
              reject(new Error(`No audio chunks received from ${modelName} (${voiceName})`));
              return;
            }
            resolve({
              audioBase64: wrapPcm24kAsWavBase64(pcmChunks, persona),
              text: transcript.replace(/\s+/g, ' ').trim(),
            });
          };

          const hardTimeout = setTimeout(() => {
            if (pcmChunks.length > 0) {
              finish();
            } else {
              finish(new Error(`Live boot voice timed out on ${modelName} (${voiceName})`));
            }
          }, 12000);

          const config: Record<string, unknown> = {
            responseModalities: [Modality.AUDIO],
            temperature: 0.95,
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName,
                },
              },
            },
            outputAudioTranscription: {},
            systemInstruction,
          };

          if (!is38Fallback) {
            config.thinkingConfig = {
              thinkingLevel: ThinkingLevel.MINIMAL,
            };
          }

          void ai.live
            .connect({
              model: modelName,
              config,
              callbacks: {
                onmessage: (message: LiveServerMessage) => {
                  if (settled) return;
                  const sc = message.serverContent;
                  if (sc?.modelTurn?.parts) {
                    for (const part of sc.modelTurn.parts) {
                      if (part.inlineData?.data) {
                        pcmChunks.push(Buffer.from(part.inlineData.data, 'base64'));
                        if (idleFinalizeTimer) clearTimeout(idleFinalizeTimer);
                        idleFinalizeTimer = setTimeout(() => {
                          if (!settled && pcmChunks.length > 0) finish();
                        }, 1600);
                      }
                    }
                  }
                  if (sc?.outputTranscription?.text) {
                    transcript += sc.outputTranscription.text;
                  }
                  if (sc?.turnComplete) {
                    finish();
                  }
                },
                onerror: (err: unknown) => {
                  const msg = String((err as { message?: string })?.message ?? err ?? 'Live error');
                  finish(new Error(msg));
                },
                onclose: (ev: unknown) => {
                  if (!settled) {
                    if (pcmChunks.length > 0) {
                      finish();
                    } else {
                      const code = (ev as { code?: number })?.code ?? 0;
                      const reason = (ev as { reason?: string })?.reason ?? '';
                      finish(new Error(`Live closed before audio (${code} ${reason})`));
                    }
                  }
                },
              },
            })
            .then((session) => {
              if (settled) {
                try {
                  session.close();
                } catch {
                  // ignore
                }
                return;
              }
              liveSession = session;
              session.sendClientContent({
                turns: [{ role: 'user', parts: [{ text: turnPrompt }] }],
                turnComplete: true,
              });
            })
            .catch((err) => {
              finish(err instanceof Error ? err : new Error(String(err)));
            });
        });

        return {
          audioBase64: result.audioBase64,
          mimeType: 'audio/wav',
          text: result.text || input.customText?.trim() || '',
          voiceName,
          modelUsed: modelName,
        };
      } catch (err) {
        lastErr = err;
        const errStr = String(err);
        console.warn(`[Boot Live Voice] ${modelName} (${persona}/${voiceName}) failed:`, errStr);
        // Only try alternate voice on the same model if the error looks like a voice/invalid-arg issue
        if (!/1007|1008|voice|invalid|unsupported/i.test(errStr)) {
          break;
        }
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? 'All Gemini Live models failed'));
}

type LiveSession = Awaited<ReturnType<typeof ai.live.connect>>;

interface ClientLiveMessage {
  type: 'init' | 'audio' | 'video' | 'text' | 'toolResponse' | 'close';
  vaultSummary?: string;
  chatHistory?: string;
  userContext?: string;
  voiceName?: string;
  persona?: string;
  resumptionHandle?: string;
  data?: string;
  text?: string;
  functionResponses?: Array<{
    id: string;
    name: string;
    response: Record<string, unknown>;
  }>;
}

export function attachLiveWebSocketHandler(clientWs: WebSocket) {
  let session: LiveSession | null = null;
  let closedByClient = false;
  let activeModel: string = LIVE_MODEL_CASCADE[0];
  let activeAttemptId = 0;

  const sendToClient = (payload: Record<string, unknown>) => {
    if (clientWs.readyState === clientWs.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  async function connectLive(
    cascadeIndex: number,
    voiceIndex: number,
    vaultSummary: string,
    chatHistory: string,
    userContext = '',
    rawPersona = 'jarvis',
    resumptionHandle?: string
  ) {
    const modelName = LIVE_MODEL_CASCADE[cascadeIndex] ?? LIVE_MODEL_CASCADE[LIVE_MODEL_CASCADE.length - 1];
    const persona = normalizePersona(rawPersona);
    const voiceCandidates = getVoiceCandidatesForPersona(persona);
    const resolvedVoice = voiceCandidates[voiceIndex] ?? voiceCandidates[0];
    const hasNextVoice = voiceIndex + 1 < voiceCandidates.length;
    const hasNextModel = cascadeIndex + 1 < LIVE_MODEL_CASCADE.length;
    const attemptId = ++activeAttemptId;

    const is38Fallback = modelName === 'models/gemini-3.8-live';
    const systemInstruction = `${buildPersonaSystemPrompt(persona)}

${getCurrentDateContext()}

${userContext ? `USER PROFILE & LIVE CONTEXT:\n${userContext}\n\n` : ''}CONVERSATION MEMORY (Prior chat context — stay strictly in your own active persona; NEVER mimic any prior assistant):
${chatHistory || '(New session initiated)'}

USER VAULT SUMMARY (Real IndexedDB notes & uploads):
${vaultSummary || '(Loading vault...)'}`;

    // Per Live API rules:
    // - gemini-4-live and gemini-3.1-flash-live-preview support thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }
    // - gemini-3.8-live does NOT support thinkingConfig
    // - Enable contextWindowCompression so audio+video sessions never terminate at 2 minutes
    // - Synchronous tools ONLY in MINIMAL mode (no enableAffectiveDialog, no proactiveAudio: false)
    const config: Record<string, unknown> = {
      responseModalities: [Modality.AUDIO],
      temperature: 0.7,
      contextWindowCompression: {
        slidingWindow: {},
      },
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: resolvedVoice,
          },
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      systemInstruction,
      tools: [{ functionDeclarations: LIVE_TOOL_DECLARATIONS }],
    };

    if (!is38Fallback) {
      config.thinkingConfig = {
        thinkingLevel: ThinkingLevel.MINIMAL,
      };
      config.sessionResumption = resumptionHandle ? { handle: resumptionHandle } : {};
    }

    let openedSuccessfully = false;
    let fellBack = false;

    const triggerFallback = async (reasonMsg: string) => {
      if (fellBack || closedByClient || attemptId !== activeAttemptId) return false;
      const isVoiceIssue = /voice|1007|invalid/i.test(reasonMsg) && hasNextVoice;
      if (!isVoiceIssue && !hasNextModel) return false;

      fellBack = true;
      if (session) {
        try {
          session.close();
        } catch {
          // ignore
        }
        session = null;
      }

      if (isVoiceIssue) {
        const nextVoice = voiceCandidates[voiceIndex + 1];
        console.warn(
          `[Live:${persona}] Voice ${resolvedVoice} rejected on ${modelName} (${reasonMsg}), stepping to ${nextVoice}`
        );
        await connectLive(cascadeIndex, voiceIndex + 1, vaultSummary, chatHistory, userContext, persona);
        return true;
      }

      const nextModel = LIVE_MODEL_CASCADE[cascadeIndex + 1];
      console.warn(
        `[Live:${persona}/${resolvedVoice}] ${modelName} issue (${reasonMsg}), falling back to ${nextModel}`
      );
      await connectLive(cascadeIndex + 1, 0, vaultSummary, chatHistory, userContext, persona);
      return true;
    };

    try {
      const liveSession = await ai.live.connect({
        model: modelName,
        config,
        callbacks: {
          onopen: () => {
            if (attemptId !== activeAttemptId || closedByClient) return;
            openedSuccessfully = true;
          },
          onmessage: (message: LiveServerMessage) => {
            if (closedByClient || attemptId !== activeAttemptId) return;

            const sc = message.serverContent;
            if (sc?.modelTurn?.parts) {
              for (const part of sc.modelTurn.parts) {
                if (part.inlineData?.data) {
                  sendToClient({ type: 'audio', data: part.inlineData.data });
                }
              }
            }
            if (sc?.inputTranscription?.text) {
              sendToClient({ type: 'inputTranscript', text: sc.inputTranscription.text });
            }
            if (sc?.outputTranscription?.text) {
              sendToClient({ type: 'outputTranscript', text: sc.outputTranscription.text });
            }
            if (sc?.turnComplete) {
              sendToClient({ type: 'turnComplete' });
            }
            if (sc?.interrupted) {
              sendToClient({ type: 'interrupted' });
              sendToClient({ type: 'turnComplete' });
            }
            const sru = (message as any).sessionResumptionUpdate;
            if (sru?.newHandle) {
              sendToClient({
                type: 'sessionResumption',
                handle: sru.newHandle,
                resumable: Boolean(sru.resumable),
              });
            }
            if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
              sendToClient({
                type: 'toolCall',
                functionCalls: message.toolCall.functionCalls.map((fc) => ({
                  id: fc.id,
                  name: fc.name,
                  args: fc.args ?? {},
                })),
              });
            }
          },
          onerror: async (err: unknown) => {
            if (attemptId !== activeAttemptId || closedByClient) return;
            const errMsg = String((err as { message?: string })?.message ?? err ?? 'Live session error');
            if (await triggerFallback(errMsg)) return;
            sendToClient({ type: 'error', message: errMsg });
          },
          onclose: async (ev: unknown) => {
            if (attemptId !== activeAttemptId || closedByClient) return;
            const closeCode = (ev as { code?: number })?.code;
            const reason = (ev as { reason?: string })?.reason ?? '';
            if (
              !openedSuccessfully ||
              closeCode === 1007 ||
              closeCode === 1008 ||
              /not found|unsupported|invalid/i.test(reason)
            ) {
              if (await triggerFallback(`closed ${closeCode} ${reason}`)) return;
            }
            if (!closedByClient && !fellBack && attemptId === activeAttemptId) {
              sendToClient({ type: 'closed', code: closeCode, reason });
            }
          },
        },
      });

      if (closedByClient || attemptId !== activeAttemptId) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        return;
      }

      session = liveSession;
      activeModel = modelName;
      sendToClient({ type: 'ready', model: activeModel, persona, voiceName: resolvedVoice });
    } catch (err) {
      if (attemptId !== activeAttemptId || closedByClient) return;
      const errMsg = String((err as { message?: string })?.message ?? err ?? 'Failed to connect Live API');
      if (await triggerFallback(errMsg)) return;
      sendToClient({ type: 'error', message: errMsg });
    }
  }

  clientWs.on('message', async (raw) => {
    let msg: ClientLiveMessage;
    try {
      msg = JSON.parse(raw.toString()) as ClientLiveMessage;
    } catch {
      return;
    }

    if (msg.type === 'init') {
      if (!process.env.GEMINI_API_KEY) {
        sendToClient({
          type: 'error',
          message: 'GEMINI_API_KEY is not configured in server environment.',
        });
        return;
      }
      // If a previous Live session existed on this socket, tear it down cleanly first
      if (session) {
        try {
          session.close();
        } catch {
          // ignore
        }
        session = null;
      }
      await connectLive(
        0,
        0,
        msg.vaultSummary || '',
        msg.chatHistory || '',
        msg.userContext || '',
        msg.persona || 'jarvis',
        msg.resumptionHandle
      );
      return;
    }

    if (!session) return;

    try {
      if (msg.type === 'audio' && msg.data) {
        session.sendRealtimeInput({
          audio: {
            data: msg.data,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } else if (msg.type === 'video' && msg.data) {
        session.sendRealtimeInput({
          video: {
            data: msg.data,
            mimeType: 'image/jpeg',
          },
        });
      } else if (msg.type === 'text' && msg.text) {
        session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: msg.text }] }],
          turnComplete: true,
        });
      } else if (msg.type === 'toolResponse' && msg.functionResponses) {
        session.sendToolResponse({
          functionResponses: msg.functionResponses.map((fr) => ({
            id: fr.id,
            name: fr.name,
            response: fr.response,
          })),
        });
      } else if (msg.type === 'close') {
        closedByClient = true;
        session.close();
        session = null;
      }
    } catch (err) {
      sendToClient({
        type: 'error',
        message: String((err as { message?: string })?.message ?? err),
      });
    }
  });

  clientWs.on('close', () => {
    closedByClient = true;
    if (session) {
      try {
        session.close();
      } catch {
        // ignore close errors
      }
      session = null;
    }
  });
}
