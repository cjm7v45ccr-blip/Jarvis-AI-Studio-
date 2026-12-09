import { LiveServerMessage, Modality, ThinkingLevel } from '@google/genai';
import type { WebSocket } from 'ws';
import { ai } from './gemini.ts';
import {
  LIVE_TOOL_DECLARATIONS,
  buildPersonaSystemPrompt,
  getCanonicalVoiceForPersona,
  getCurrentDateContext,
  normalizePersona,
} from './prompts.ts';

const PRIMARY_LIVE_MODEL = 'models/gemini-3.1-flash-live-preview';
const FALLBACK_LIVE_MODEL = 'models/gemini-3.8-live';

// Core guaranteed prebuilt voices supported universally by Gemini Live & TTS
const SUPPORTED_LIVE_VOICES = new Set(['Charon', 'Kore', 'Fenrir', 'Zephyr', 'Puck']);

type LiveSession = Awaited<ReturnType<typeof ai.live.connect>>;

interface ClientLiveMessage {
  type: 'init' | 'audio' | 'video' | 'text' | 'toolResponse' | 'close';
  vaultSummary?: string;
  chatHistory?: string;
  userContext?: string;
  voiceName?: string;
  persona?: string;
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
  let activeModel = PRIMARY_LIVE_MODEL;
  let activeAttemptId = 0;

  const sendToClient = (payload: Record<string, unknown>) => {
    if (clientWs.readyState === clientWs.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  async function connectLive(
    modelName: string,
    vaultSummary: string,
    chatHistory: string,
    allowFallback: boolean,
    userContext = '',
    requestedVoiceName = '',
    rawPersona = 'jarvis'
  ) {
    const attemptId = ++activeAttemptId;
    const persona = normalizePersona(rawPersona);
    const canonicalVoice = getCanonicalVoiceForPersona(persona);
    // Always enforce the persona's canonical supported voice so no assistant ever fails or mixes voices
    const resolvedVoice =
      requestedVoiceName && SUPPORTED_LIVE_VOICES.has(requestedVoiceName) && requestedVoiceName === canonicalVoice
        ? requestedVoiceName
        : canonicalVoice;

    const isFallback38 = modelName === FALLBACK_LIVE_MODEL;
    const systemInstruction = `${buildPersonaSystemPrompt(persona)}

${getCurrentDateContext()}

${userContext ? `USER PROFILE & LIVE CONTEXT:\n${userContext}\n\n` : ''}CONVERSATION MEMORY (Prior chat context — stay strictly in your own active persona; NEVER mimic any prior assistant):
${chatHistory || '(New session initiated)'}

USER VAULT SUMMARY (Real IndexedDB notes & uploads):
${vaultSummary || '(Loading vault...)'}`;

    // Per Live API rules:
    // - gemini-3.1-flash-live-preview supports thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }
    // - gemini-3.8-live does NOT support thinkingConfig
    // - Enable contextWindowCompression so audio+video sessions never terminate at 2 minutes
    // - Synchronous tools ONLY (no Behavior.NON_BLOCKING, no proactiveAudio, no enableAffectiveDialog, no responseSchema)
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

    if (!isFallback38) {
      config.thinkingConfig = {
        thinkingLevel: ThinkingLevel.MINIMAL,
      };
    }

    let openedSuccessfully = false;
    let fellBack = false;

    const triggerFallback = async (reasonMsg: string) => {
      if (fellBack || !allowFallback || closedByClient || attemptId !== activeAttemptId) return false;
      if (modelName === FALLBACK_LIVE_MODEL) return false;
      fellBack = true;
      console.warn(
        `[Live:${persona}/${resolvedVoice}] ${modelName} issue (${reasonMsg}), falling back to ${FALLBACK_LIVE_MODEL}`
      );
      if (session) {
        try {
          session.close();
        } catch {
          // ignore
        }
        session = null;
      }
      await connectLive(
        FALLBACK_LIVE_MODEL,
        vaultSummary,
        chatHistory,
        false,
        userContext,
        resolvedVoice,
        persona
      );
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
        PRIMARY_LIVE_MODEL,
        msg.vaultSummary || '',
        msg.chatHistory || '',
        true,
        msg.userContext || '',
        msg.voiceName || '',
        msg.persona || 'jarvis'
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
