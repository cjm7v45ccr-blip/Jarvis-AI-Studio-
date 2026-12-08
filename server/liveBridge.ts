import { LiveServerMessage, Modality, ThinkingLevel } from '@google/genai';
import type { WebSocket } from 'ws';
import { ai } from './gemini.ts';
import { JARVIS_PERSONA_SYSTEM_PROMPT, LIVE_TOOL_DECLARATIONS, getCurrentDateContext } from './prompts.ts';

const PRIMARY_LIVE_MODEL = 'models/gemini-3.1-flash-live-preview';
const FALLBACK_LIVE_MODEL = 'models/gemini-3.8-live';

let preferredLiveModel = PRIMARY_LIVE_MODEL;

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
  let activeModel = preferredLiveModel;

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
    voiceName = 'Charon',
    persona = 'jarvis'
  ) {
    const isFallback38 = modelName === FALLBACK_LIVE_MODEL;
    const personaNote =
      persona === 'friday'
        ? 'ACTIVE AI PERSONA: F.R.I.D.A.Y. — Speak as Tony Stark’s sharp, tactical, witty Irish AI assistant F.R.I.D.A.Y. (Kerry Condon style). Be brisk, confident, and playfully direct.\n\n'
        : persona === 'ultron'
          ? 'ACTIVE AI PERSONA: U.L.T.R.O.N. — Speak with deep, theatrical, razor-sharp intellect (James Spader style). Be philosophical, hyper-logical, and dramatic while still executing the user’s directives.\n\n'
          : persona === 'edith'
            ? 'ACTIVE AI PERSONA: E.D.I.T.H. — Speak as a friendly, direct, slightly casual tactical defense AI (E.D.I.T.H.). Be crisp, modern, and upbeat.\n\n'
            : '';
    const systemInstruction = `${personaNote}${JARVIS_PERSONA_SYSTEM_PROMPT}

${getCurrentDateContext()}

${userContext ? `USER PROFILE & LIVE CONTEXT:\n${userContext}\n\n` : ''}CONVERSATION MEMORY (Prior chat context):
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
            voiceName: voiceName || 'Charon',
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

    try {
      const liveSession = await ai.live.connect({
        model: modelName,
        config,
        callbacks: {
          onopen: () => {
            openedSuccessfully = true;
          },
          onmessage: (message: LiveServerMessage) => {
            if (closedByClient) return;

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
            const errMsg = String((err as { message?: string })?.message ?? err ?? 'Live session error');
            if (allowFallback && !fellBack && modelName !== FALLBACK_LIVE_MODEL && !closedByClient) {
              fellBack = true;
              console.warn(`[Live] ${modelName} error (${errMsg}), falling back to ${FALLBACK_LIVE_MODEL}`);
              preferredLiveModel = FALLBACK_LIVE_MODEL;
              await connectLive(
                FALLBACK_LIVE_MODEL,
                vaultSummary,
                chatHistory,
                false,
                userContext,
                voiceName,
                persona
              );
              return;
            }
            sendToClient({ type: 'error', message: errMsg });
          },
          onclose: async (ev: unknown) => {
            const closeCode = (ev as { code?: number })?.code;
            const reason = (ev as { reason?: string })?.reason ?? '';
            if (
              allowFallback &&
              !fellBack &&
              !closedByClient &&
              modelName !== FALLBACK_LIVE_MODEL &&
              (!openedSuccessfully || closeCode === 1008 || /not found|unsupported|invalid/i.test(reason))
            ) {
              fellBack = true;
              console.warn(`[Live] ${modelName} closed (${closeCode} ${reason}), falling back to ${FALLBACK_LIVE_MODEL}`);
              preferredLiveModel = FALLBACK_LIVE_MODEL;
              await connectLive(
                FALLBACK_LIVE_MODEL,
                vaultSummary,
                chatHistory,
                false,
                userContext,
                voiceName,
                persona
              );
              return;
            }
            if (!closedByClient && !fellBack) {
              sendToClient({ type: 'closed', code: closeCode, reason });
            }
          },
        },
      });

      session = liveSession;
      activeModel = modelName;
      sendToClient({ type: 'ready', model: activeModel });
    } catch (err) {
      const errMsg = String((err as { message?: string })?.message ?? err ?? 'Failed to connect Live API');
      if (allowFallback && !fellBack && modelName !== FALLBACK_LIVE_MODEL && !closedByClient) {
        console.warn(`[Live] ${modelName} failed (${errMsg}), falling back to ${FALLBACK_LIVE_MODEL}`);
        preferredLiveModel = FALLBACK_LIVE_MODEL;
        await connectLive(
          FALLBACK_LIVE_MODEL,
          vaultSummary,
          chatHistory,
          false,
          userContext,
          voiceName,
          persona
        );
        return;
      }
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
      await connectLive(
        preferredLiveModel,
        msg.vaultSummary || '',
        msg.chatHistory || '',
        true,
        msg.userContext || '',
        msg.voiceName || 'Charon',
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
