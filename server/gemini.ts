import { GoogleGenAI, ThinkingLevel, Type, Content, Part } from '@google/genai';
import {
  VISUAL_PROMPT_INJECTION_RULE,
  WORKSHOP_SYSTEM_PROMPT,
  buildPersonaSystemPrompt,
  getCurrentDateContext,
  normalizePersona,
} from './prompts.ts';
import { selectToolsForPrompt } from './toolRegistry.ts';
import { isRateLimitError, tryOllamaChatFallback } from './localLlm.ts';

export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Model architecture (100% Free-Tier Gemini API):
// 1. Live: gemini-3.1-flash-live-preview (automatic fallback to gemini-3.8-live)
// 2. Text Chat / Fast Reasoning / Agent: gemini-3.5-flash-lite -> gemini-3.1-flash-lite -> gemini-2.5-flash (per-request fallback, never sticky)
// 3. 3D Workshop & Code Studio: gemini-4-hydrogen -> gemini-3.8-flash -> gemini-3.7-flash -> gemini-2.5-flash (per-request fallback, never sticky)

const PRIMARY_FAST_MODEL = 'gemini-3.5-flash-lite';
export const WORKSHOP_MODEL = 'gemini-4-hydrogen';
export const WORKSHOP_FALLBACK_MODEL = 'gemini-3.8-flash';

let activeFastModel = PRIMARY_FAST_MODEL;
let activeWorkshopModel = WORKSHOP_MODEL;

export function supportsThinkingLevel(model: string): boolean {
  // Gemini 2.x and legacy models do not support ThinkingLevel enum; only Gemini 3.x and 4.x preview models support thinkingLevel.
  return /gemini-(?:3|4)/i.test(model);
}

export async function generateWithFastModel(
  params: Omit<Parameters<typeof ai.models.generateContent>[0], 'model'>
) {
  const fastCandidates = Array.from(
    new Set([
      activeFastModel,
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
    ])
  ).filter((m) => m && !m.includes('2.0') && !m.includes('2.5-pro'));

  let lastErr: unknown = null;
  for (const candidate of fastCandidates) {
    try {
      const config = { ...params.config };
      if (config.thinkingConfig && !supportsThinkingLevel(candidate)) {
        delete config.thinkingConfig;
      }
      const res = await ai.models.generateContent({
        ...params,
        config,
        model: candidate,
      });
      return res;
    } catch (err) {
      lastErr = err;
      const errMsg = String((err as { message?: string })?.message ?? err);

      // If failed due to thinking configuration, retry on candidate without thinkingConfig immediately
      if (/thinking/i.test(errMsg) && params.config?.thinkingConfig) {
        try {
          const strippedConfig = { ...params.config };
          delete strippedConfig.thinkingConfig;
          const res = await ai.models.generateContent({
            ...params,
            config: strippedConfig,
            model: candidate,
          });
          return res;
        } catch {
          // Fall through to next candidate
        }
      }

      console.warn(`[Gemini Fast] Candidate ${candidate} failed (${errMsg}), cascading to next fallback...`);
    }
  }
  throw lastErr || new Error('All fast model candidates failed');
}

export function getActiveFastModel(): string {
  return activeFastModel;
}

export function setActiveFastModel(modelName: string): string {
  activeFastModel = modelName;
  return activeFastModel;
}

export function getActiveWorkshopModel(): string {
  return activeWorkshopModel;
}

export function setActiveWorkshopModel(modelName: string): string {
  activeWorkshopModel = modelName;
  return activeWorkshopModel;
}

export interface ChatTurnInput {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  vaultSummary: string;
  userContext?: string;
  persona?: string;
  imageBase64?: string;
  imageMimeType?: string;
  toolResults?: Array<{ id?: string; name: string; response: Record<string, unknown> }>;
  previousModelContent?: Content;
  toolHistory?: Array<{
    modelContent: Content;
    toolResults: Array<{ id?: string; name: string; response: Record<string, unknown> }>;
    screenshotBase64?: string;
  }>;
}

export async function runFastChatTurn(input: ChatTurnInput) {
  const contents: Content[] = [];

  for (const m of input.messages) {
    contents.push({
      role: m.role,
      parts: [{ text: m.text }],
    });
  }

  const hasToolHistory = Array.isArray(input.toolHistory) && input.toolHistory.length > 0;
  if (!hasToolHistory && input.imageBase64 && contents.length > 0) {
    const lastUser = contents[contents.length - 1];
    if (lastUser.role === 'user') {
      lastUser.parts = [
        {
          inlineData: {
            mimeType: input.imageMimeType || 'image/jpeg',
            data: input.imageBase64,
          },
        },
        ...(lastUser.parts || []),
      ];
    }
  }

  if (hasToolHistory) {
    for (const step of input.toolHistory!) {
      if (step.modelContent) contents.push(step.modelContent);
      if (step.toolResults?.length) {
        const parts: Part[] = step.toolResults.map((tr) => ({
          functionResponse: {
            id: tr.id,
            name: tr.name,
            response: tr.response,
          },
        }));
        if (step.screenshotBase64) {
          parts.push({
            inlineData: {
              mimeType: 'image/jpeg',
              data: step.screenshotBase64,
            },
          });
        }
        contents.push({ role: 'user', parts });
      }
    }
  } else if (input.previousModelContent && input.toolResults && input.toolResults.length > 0) {
    contents.push(input.previousModelContent);
    const parts: Part[] = input.toolResults.map((tr) => ({
      functionResponse: {
        id: tr.id,
        name: tr.name,
        response: tr.response,
      },
    }));
    if (input.imageBase64) {
      parts.push({
        inlineData: {
          mimeType: input.imageMimeType || 'image/jpeg',
          data: input.imageBase64,
        },
      });
    }
    contents.push({ role: 'user', parts });
  }

  const systemInstruction = `${buildPersonaSystemPrompt(input.persona)}\n\n${getCurrentDateContext()}${input.userContext ? `\n\nUSER PROFILE & LIVE CONTEXT:\n${input.userContext}` : ''}\n\nCURRENT VAULT INDEX:\n${input.vaultSummary}`;
  const lastUserText = [...input.messages].reverse().find((m) => m.role === 'user')?.text || '';
  const selectedTools = selectToolsForPrompt(lastUserText, 'chat');

  try {
    const response = await generateWithFastModel({
      contents,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        tools: [{ functionDeclarations: selectedTools }],
      },
    });

    const candidateContent = response.candidates?.[0]?.content;
    const functionCalls = response.functionCalls ?? [];

    return {
      text: response.text ?? '',
      functionCalls: functionCalls.map((fc) => ({
        id: fc.id,
        name: fc.name,
        args: (fc.args ?? {}) as Record<string, unknown>,
      })),
      modelContent: candidateContent,
      model: activeFastModel,
    };
  } catch (err) {
    if (isRateLimitError(err)) {
      const local = await tryOllamaChatFallback(systemInstruction, input.messages);
      if (local) {
        return {
          text: local.text,
          functionCalls: [],
          modelContent: { role: 'model', parts: [{ text: local.text }] },
          model: local.model,
        };
      }
    }
    throw err;
  }
}

export async function runFastChatTurnStream(
  input: ChatTurnInput,
  onChunk: (text: string) => void
) {
  const contents: Content[] = [];
  for (const m of input.messages) {
    contents.push({ role: m.role, parts: [{ text: m.text }] });
  }

  const hasToolHistory = Array.isArray(input.toolHistory) && input.toolHistory.length > 0;
  if (!hasToolHistory && input.imageBase64 && contents.length > 0) {
    const lastUser = contents[contents.length - 1];
    if (lastUser.role === 'user') {
      lastUser.parts = [
        { inlineData: { mimeType: input.imageMimeType || 'image/jpeg', data: input.imageBase64 } },
        ...(lastUser.parts || []),
      ];
    }
  }

  if (hasToolHistory) {
    for (const step of input.toolHistory!) {
      if (step.modelContent) contents.push(step.modelContent);
      if (step.toolResults?.length) {
        const parts: Part[] = step.toolResults.map((tr) => ({
          functionResponse: { id: tr.id, name: tr.name, response: tr.response },
        }));
        if (step.screenshotBase64) {
          parts.push({ inlineData: { mimeType: 'image/jpeg', data: step.screenshotBase64 } });
        }
        contents.push({ role: 'user', parts });
      }
    }
  } else if (input.previousModelContent && input.toolResults && input.toolResults.length > 0) {
    contents.push(input.previousModelContent);
    const parts: Part[] = input.toolResults.map((tr) => ({
      functionResponse: { id: tr.id, name: tr.name, response: tr.response },
    }));
    if (input.imageBase64) {
      parts.push({ inlineData: { mimeType: input.imageMimeType || 'image/jpeg', data: input.imageBase64 } });
    }
    contents.push({ role: 'user', parts });
  }

  const systemInstruction = `${buildPersonaSystemPrompt(input.persona)}\n\n${getCurrentDateContext()}${input.userContext ? `\n\nUSER PROFILE & LIVE CONTEXT:\n${input.userContext}` : ''}\n\nCURRENT VAULT INDEX:\n${input.vaultSummary}`;
  const lastUserText = [...input.messages].reverse().find((m) => m.role === 'user')?.text || '';
  const selectedTools = selectToolsForPrompt(lastUserText, 'chat');

  const fastCandidates = Array.from(
    new Set([activeFastModel, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'])
  ).filter((m) => m && !m.includes('2.0') && !m.includes('2.5-pro'));

  let lastErr: unknown = null;
  for (const candidate of fastCandidates) {
    try {
      const config: Record<string, any> = {
        systemInstruction,
        tools: [{ functionDeclarations: selectedTools }],
      };
      if (supportsThinkingLevel(candidate)) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }
      const stream = await ai.models.generateContentStream({
        model: candidate,
        contents,
        config,
      });

      let fullText = '';
      const functionCalls: Array<{ id?: string; name?: string; args: Record<string, unknown> }> = [];
      const collectedParts: Part[] = [];

      for await (const chunk of stream) {
        const t = chunk.text;
        if (t) {
          fullText += t;
          onChunk(t);
        }
        const fcs = chunk.functionCalls ?? [];
        for (const fc of fcs) {
          functionCalls.push({
            id: fc.id,
            name: fc.name,
            args: (fc.args ?? {}) as Record<string, unknown>,
          });
        }
        const parts = chunk.candidates?.[0]?.content?.parts ?? [];
        for (const p of parts) {
          collectedParts.push(p);
        }
      }

      const modelContent: Content | undefined =
        collectedParts.length > 0
          ? { role: 'model', parts: collectedParts }
          : fullText
            ? { role: 'model', parts: [{ text: fullText }] }
            : undefined;

      return {
        text: fullText,
        functionCalls,
        modelContent,
        model: candidate,
      };
    } catch (err) {
      lastErr = err;
      console.warn(`[Gemini Stream] Candidate ${candidate} failed, cascading...`);
    }
  }

  if (isRateLimitError(lastErr)) {
    const local = await tryOllamaChatFallback(systemInstruction, input.messages);
    if (local) {
      onChunk(local.text);
      return {
        text: local.text,
        functionCalls: [],
        modelContent: { role: 'model', parts: [{ text: local.text }] },
        model: local.model,
      };
    }
  }

  throw lastErr || new Error('All fast streaming model candidates failed');
}

export async function runVisionPrecheck(
  imageBase64: string,
  mimeType = 'image/jpeg',
  hint = '',
  rawPersona?: string
) {
  const persona = normalizePersona(rawPersona);
  const spokenTone =
    persona === 'friday'
      ? 'one crisp, confident F.R.I.D.A.Y. tactical sentence (may use "boss", never "sir")'
      : persona === 'ultron'
        ? 'one measured, articulate U.L.T.R.O.N. sentence with cool gravitas (never "sir" or "boss")'
        : persona === 'edith'
          ? 'one clear, modern E.D.I.T.H. tactical sentence (never "sir" or "boss")'
          : 'one concise J.A.R.V.I.S. British butler sentence';
  const prompt = `${VISUAL_PROMPT_INJECTION_RULE}
Inspect this image carefully and classify what is shown for a 3D Workshop & Personal Assistant.
${hint ? `User context: ${hint}` : ''}
Return strict JSON matching the schema:
- kind: "plan" (floorplan, schematic, blueprint, PCB layout, diagram), "object" (a distinct physical object, gadget, hardware, furniture), "scene" (a room, desk, environment, landscape), "page" (document, webpage, code, text notes), or "nothing" (blank/unusable).
- title: concise 2-6 word label for what is shown.
- spoken_line: ${spokenTone} describing what you observe.
- bbox: normalized bounding box (0 to 1000) of the main subject { x, y, w, h }.`;

  const response = await generateWithFastModel({
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType, data: imageBase64 } },
          { text: prompt },
        ],
      },
    ],
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          kind: {
            type: Type.STRING,
            enum: ['plan', 'object', 'scene', 'page', 'nothing'],
          },
          title: { type: Type.STRING },
          spoken_line: { type: Type.STRING },
          bbox: {
            type: Type.OBJECT,
            properties: {
              x: { type: Type.NUMBER },
              y: { type: Type.NUMBER },
              w: { type: Type.NUMBER },
              h: { type: Type.NUMBER },
            },
            required: ['x', 'y', 'w', 'h'],
          },
        },
        required: ['kind', 'title', 'spoken_line', 'bbox'],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  return JSON.parse(raw);
}

export async function analyzeUploadedFileWithGemini(
  filename: string,
  mimeType: string,
  base64Data?: string,
  textSnippet?: string
) {
  const parts: Part[] = [];
  if (base64Data) {
    parts.push({
      inlineData: {
        mimeType,
        data: base64Data,
      },
    });
  }
  parts.push({
    text: `${VISUAL_PROMPT_INJECTION_RULE}
You are indexing a real file uploaded by the user into their personal knowledge vault.
Filename: ${filename}
MIME Type: ${mimeType}
${textSnippet ? `Extracted text excerpt:\n${textSnippet.slice(0, 12000)}` : ''}

Return strict JSON with:
- summary: 2-3 crisp factual sentences summarizing the actual contents.
- extractedText: Full readable text or detailed structured transcription of key facts, specs, tables, or visual elements found in the file (up to 6000 chars). Do not invent facts.
- tags: 2 to 5 concise lowercase topic keywords.`,
  });

  const response = await generateWithFastModel({
    contents: [{ role: 'user', parts }],
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          extractedText: { type: Type.STRING },
          tags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['summary', 'extractedText', 'tags'],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  return JSON.parse(raw) as { summary: string; extractedText: string; tags: string[] };
}

export interface AgentStepInput {
  goal: string;
  history: Content[];
  vaultSummary: string;
  stepIndex: number;
  maxSteps: number;
  persona?: string;
}

export async function runAgentPlannerStep(input: AgentStepInput) {
  const persona = normalizePersona(input.persona);
  const systemInstruction = `${buildPersonaSystemPrompt(persona)}

${getCurrentDateContext()}

AUTONOMOUS AGENT LOOP PROTOCOL (Step ${input.stepIndex + 1} of ${input.maxSteps}):
- You operate in a verified loop: Plan -> Call Tool -> Observe Real Receipt -> Verify -> Final Answer.
- Call one or more real tools if you need to inspect files, search notes, analyze a CSV, create/update notes, manage tasks, create downloadable files, or trigger 3D workshop actions.
- NEVER claim you saved a note, analyzed a CSV, updated a task, or created a file unless you actually called the tool and observed { ok: true } in its receipt.
- If the user's vault does not contain the requested information, say so candidly.
- When you have verified all needed receipts and are ready to deliver the final answer (or if this is the final step), respond directly with a concise, clear final answer (no further tool calls).
- Start your final answer with a short spoken summary strictly in your active AI persona's voice (1-2 sentences), followed by any structured details if helpful.

CURRENT VAULT INDEX:
${input.vaultSummary}`;

  const isFinalStep = input.stepIndex >= input.maxSteps - 1;

  const selectedAgentTools = isFinalStep ? undefined : [{ functionDeclarations: selectToolsForPrompt(input.goal, 'agent') }];
  const response = await generateWithFastModel({
    contents: input.history,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      tools: selectedAgentTools,
    },
  });

  const candidateContent = response.candidates?.[0]?.content;
  const functionCalls = response.functionCalls ?? [];

  if (functionCalls.length > 0 && !isFinalStep) {
    return {
      type: 'tool_calls' as const,
      thought: response.text?.trim() || `Executing ${functionCalls.map((f) => f.name).join(', ')}...`,
      calls: functionCalls.map((fc) => ({
        id: fc.id,
        name: fc.name,
        args: (fc.args ?? {}) as Record<string, unknown>,
      })),
      modelContent: candidateContent,
    };
  }

  const defaultDoneLine =
    persona === 'friday'
      ? 'All done, boss.'
      : persona === 'ultron'
        ? 'Objective complete.'
        : persona === 'edith'
          ? 'Task complete.'
          : 'Task completed, sir.';
  const finalText = (response.text ?? '').trim() || defaultDoneLine;
  // Extract first 1-2 sentences for spokenSummary
  const sentences = finalText.replace(/\n+/g, ' ').match(/[^.!?]+[.!?]+/g);
  const spokenSummary = sentences ? sentences.slice(0, 2).join(' ').trim() : finalText.slice(0, 220);

  return {
    type: 'final' as const,
    thought: 'Verified tool receipts and synthesized final response.',
    answer: finalText,
    spokenSummary,
    modelContent: candidateContent,
  };
}

export interface WorkshopStreamInput {
  mode: 'build' | 'edit' | 'repair';
  prompt: string;
  existingParts?: Array<{ name: string; status: string; code: string }>;
  brokenPart?: { name: string; code: string; error: string };
  imageBase64?: string;
  imageMimeType?: string;
  visionPrecheck?: string;
}

export async function streamWorkshopBuild(
  input: WorkshopStreamInput,
  onChunk: (text: string) => void
): Promise<{ fullText: string; continued: boolean }> {
  const thinkingLevel = ThinkingLevel.MEDIUM;

  const userParts: Part[] = [];
  if (input.imageBase64) {
    userParts.push({
      inlineData: {
        mimeType: input.imageMimeType || 'image/jpeg',
        data: input.imageBase64,
      },
    });
  }

  let promptText = '';
  if (input.mode === 'build') {
    promptText = `Build a high-craft modular 3D model for: "${input.prompt}".
${input.visionPrecheck ? `Vision pre-check context: ${input.visionPrecheck}` : ''}
Compose 5 to 7 realistic, well-proportioned machined/architectural parts using the W builder kit. Ensure every part is grounded properly on Y=0 or attached cleanly to its parent assembly, with realistic PBR finishes and contrasting materials. Remember to end with //@say.`;
  } else if (input.mode === 'edit') {
    const partList = (input.existingParts ?? [])
      .map((p) => `--- Existing part: ${p.name} (${p.status}) ---\n${p.code}`)
      .join('\n\n');
    promptText = `EDIT EXISTING 3D MODEL IN PLACE.
User edit instruction: "${input.prompt}"

Existing parts currently on stage:
${partList}

Output ONLY the //@part blocks that should be updated (using their EXACT existing kebab-case name) or newly added. Do not re-emit unchanged parts. End with //@say.`;
  } else {
    promptText = `SINGLE-PART REPAIR RETRY.
Part name: ${input.brokenPart?.name}
Runtime error thrown: ${input.brokenPart?.error}
Broken code:
${input.brokenPart?.code}

Fix the bug cleanly. Ensure all numbers are finite positive dimensions, valid THREE / W API calls, and return a THREE.Object3D. Emit ONLY:
//@part ${input.brokenPart?.name} | Repaired ${input.brokenPart?.name}
<fixed JS body>
//@end
//@say <brief butler note confirming the repair>`;
  }

  userParts.push({ text: promptText });

  const initialContents: Content[] = [{ role: 'user', parts: userParts }];

  let fullText = '';
  const candidateModels = Array.from(
    new Set([
      activeWorkshopModel,
      'gemini-4-hydrogen', // Primary: 3D Workshop & Code Studio Builder
      'gemini-3.8-flash', // Fallback workshop model (before 3.7 flash)
      'gemini-3.7-flash', // Gemini 3.7 flash for modular model building
      'gemini-2.5-flash', // Backup code generation model
    ])
  ).filter((m) => m && !m.includes('2.0') && !m.includes('2.5-pro'));

  let success = false;
  let usedWorkshopModel = activeWorkshopModel;
  let lastErr: unknown = null;

  for (const modelCandidate of candidateModels) {
    try {
      fullText = '';
      const modelConfig: Record<string, any> = {
        systemInstruction: WORKSHOP_SYSTEM_PROMPT,
      };
      if (supportsThinkingLevel(modelCandidate)) {
        modelConfig.thinkingConfig = { thinkingLevel };
      }

      const stream = await ai.models.generateContentStream({
        model: modelCandidate,
        contents: initialContents,
        config: modelConfig,
      });

      for await (const chunk of stream) {
        const t = chunk.text;
        if (t) {
          fullText += t;
          onChunk(t);
        }
      }

      if (fullText.trim().length > 0) {
        usedWorkshopModel = modelCandidate;
        success = true;
        break;
      }
    } catch (err) {
      lastErr = err;
      const errMsg = String((err as { message?: string })?.message ?? err);
      console.warn(
        `[3D Workshop] Model ${modelCandidate} failed (${errMsg}), falling back to next candidate in cascade...`
      );

      // If it failed due to thinking configuration on this candidate, retry without thinkingConfig immediately
      if (/thinking/i.test(errMsg)) {
        try {
          fullText = '';
          const retryStream = await ai.models.generateContentStream({
            model: modelCandidate,
            contents: initialContents,
            config: {
              systemInstruction: WORKSHOP_SYSTEM_PROMPT,
            },
          });
          for await (const chunk of retryStream) {
            const t = chunk.text;
            if (t) {
              fullText += t;
              onChunk(t);
            }
          }
          if (fullText.trim().length > 0) {
            usedWorkshopModel = modelCandidate;
            success = true;
            break;
          }
        } catch {
          // fall through to next candidate in cascade
        }
      }

      onChunk(`\n//@wait Generative servers busy. Seamlessly rerouting 3D fabrication pipeline...\n`);
    }
  }

  if (!success) {
    throw lastErr || new Error('All 3D generative model candidates were unable to complete the request.');
  }

  // Automatic single continuation turn if stream ended without //@say
  let continued = false;
  if (!/^\s*\/\/@say\b/m.test(fullText)) {
    continued = true;
    try {
      const continuationConfig: Record<string, any> = {
        systemInstruction: WORKSHOP_SYSTEM_PROMPT,
      };
      if (supportsThinkingLevel(usedWorkshopModel)) {
        continuationConfig.thinkingConfig = { thinkingLevel };
      }

      const continuationStream = await ai.models.generateContentStream({
        model: usedWorkshopModel,
        contents: [
          ...initialContents,
          { role: 'model', parts: [{ text: fullText }] },
          {
            role: 'user',
            parts: [
              {
                text: 'Your previous output stopped before emitting //@say. Seamlessly continue from the exact point you stopped, closing any unfinished //@part with //@end, finishing any remaining parts, and ending with //@say.',
              },
            ],
          },
        ],
        config: continuationConfig,
      });

      for await (const chunk of continuationStream) {
        const t = chunk.text;
        if (t) {
          fullText += t;
          onChunk(t);
        }
      }
    } catch (continuationErr) {
      console.warn('[3D Workshop] Continuation warning:', continuationErr);
    }
  }

  return { fullText, continued };
}

const CODE_STUDIO_SYSTEM_PROMPT = `You are J.A.R.V.I.S. Code Studio — an expert software engineer & architect.
When asked to write, build, or edit code, output clean, complete, production-ready code using ONLY this exact structured tag format (no markdown backticks outside files, no extra commentary outside tags):

//@title <Concise Project Title>
//@summary <1-2 sentence summary of what the code does>
//@file <relative/filename.ext> | <language>
<complete file source code here>
//@endfile

Rules:
1. You may output one or multiple //@file ... //@endfile blocks (e.g., index.html, styles.css, app.js, or main.py, or Component.tsx).
2. If building a web app, UI, game, visualization, or interactive page, ALWAYS include a self-contained runnable \`index.html\` (or \`index.html\` + \`styles.css\` + \`app.js\`) so it can render immediately in the live preview iframe.
3. Never leave TODOs, placeholders, or truncated snippets — write complete, working code.
4. If existing files are provided and the user asks for an edit/refactor, output the updated complete files.`;

export async function streamCodeGeneration({
  prompt,
  title,
  language,
  existingFiles,
  resumeBuffer,
  isContinue,
  thinkingLevel = ThinkingLevel.MEDIUM,
  onChunk,
}: {
  prompt: string;
  title?: string;
  language?: string;
  existingFiles?: Array<{ path: string; language: string; content: string }>;
  resumeBuffer?: string;
  isContinue?: boolean;
  thinkingLevel?: ThinkingLevel;
  onChunk: (chunk: string) => void;
}): Promise<{ fullText: string; modelUsed: string }> {
  const parts: string[] = [];
  if (title) parts.push(`Requested Title: ${title}`);
  if (language) parts.push(`Preferred Language / Stack: ${language}`);
  if (resumeBuffer && resumeBuffer.trim().length > 0) {
    parts.push(
      `RESUME MODE — PARTIAL OUTPUT ALREADY STREAMED:\n${resumeBuffer.slice(-14000)}\n\nCRITICAL INSTRUCTION: The final //@file block above is INCOMPLETE and still open. Start your response with the VERY NEXT CHARACTER/LINE to continue that exact file seamlessly, then close it with //@endfile and write any remaining new files. Do NOT repeat //@title, //@summary, or any code/lines already written above.`
    );
  } else if (existingFiles && existingFiles.length > 0) {
    parts.push(
      `EXISTING PROJECT FILES:\n${existingFiles
        .map((f) => `--- ${f.path} (${f.language}) ---\n${f.content}`)
        .join('\n\n')}`
    );
    if (isContinue) {
      parts.push(
        `CONTINUE MODE — CRITICAL INSTRUCTION: Do NOT rewrite or repeat any already-complete files listed above. Output ONLY the remaining, missing, or incomplete //@file blocks needed to finish the project.`
      );
    }
  }
  parts.push(`USER REQUEST:\n${prompt}`);

  const contents: Content[] = [{ role: 'user', parts: [{ text: parts.join('\n\n') }] }];

  const candidateModels = Array.from(
    new Set([
      activeWorkshopModel,
      'gemini-4-hydrogen', // Primary: 3D Workshop & Code Studio Builder
      'gemini-3.8-flash', // Fallback workshop model (before 3.7 flash)
      'gemini-3.7-flash', // Gemini 3.7 flash for code studio building
      'gemini-2.5-flash', // Backup code generation model
    ])
  ).filter((m) => m && !m.includes('2.0') && !m.includes('2.5-pro'));

  let fullText = '';
  let usedModel = activeWorkshopModel;
  let success = false;
  let lastErr: unknown = null;

  for (const modelCandidate of candidateModels) {
    try {
      fullText = '';
      const modelConfig: Record<string, any> = {
        systemInstruction: CODE_STUDIO_SYSTEM_PROMPT,
      };
      if (supportsThinkingLevel(modelCandidate)) {
        modelConfig.thinkingConfig = { thinkingLevel };
      }

      const stream = await ai.models.generateContentStream({
        model: modelCandidate,
        contents,
        config: modelConfig,
      });

      for await (const chunk of stream) {
        const t = chunk.text;
        if (t) {
          fullText += t;
          onChunk(t);
        }
      }

      if (fullText.trim().length > 0) {
        usedModel = modelCandidate;
        success = true;
        break;
      }
    } catch (err) {
      lastErr = err;
      const errMsg = String((err as { message?: string })?.message ?? err);
      console.warn(`[Code Studio] Model ${modelCandidate} failed (${errMsg}), falling back...`);
      if (/thinking/i.test(errMsg)) {
        try {
          fullText = '';
          const retryStream = await ai.models.generateContentStream({
            model: modelCandidate,
            contents,
            config: { systemInstruction: CODE_STUDIO_SYSTEM_PROMPT },
          });
          for await (const chunk of retryStream) {
            const t = chunk.text;
            if (t) {
              fullText += t;
              onChunk(t);
            }
          }
          if (fullText.trim().length > 0) {
            usedModel = modelCandidate;
            success = true;
            break;
          }
        } catch {}
      }
    }
  }

  if (!success) {
    throw lastErr instanceof Error
      ? lastErr
      : new Error('All Workshop/Code models failed to generate code.');
  }

  // Auto-continue once if the stream cut off inside an unclosed //@file block
  const lastFileIdx = fullText.lastIndexOf('//@file');
  const lastEndFileIdx = fullText.lastIndexOf('//@endfile');
  if (lastFileIdx > lastEndFileIdx && fullText.length > 200) {
    try {
      const contConfig: Record<string, any> = {
        systemInstruction: CODE_STUDIO_SYSTEM_PROMPT,
      };
      if (supportsThinkingLevel(usedModel)) {
        contConfig.thinkingConfig = { thinkingLevel };
      }
      const contStream = await ai.models.generateContentStream({
        model: usedModel,
        contents: [
          ...contents,
          { role: 'model', parts: [{ text: fullText }] },
          {
            role: 'user',
            parts: [
              {
                text: 'Continue seamlessly from the exact character where you stopped, closing the current //@endfile and completing any remaining files.',
              },
            ],
          },
        ],
        config: contConfig,
      });
      for await (const chunk of contStream) {
        const t = chunk.text;
        if (t) {
          fullText += t;
          onChunk(t);
        }
      }
    } catch (contErr) {
      console.warn('[Code Studio] Auto-continuation warning:', contErr);
    }
  }

  return { fullText, modelUsed: usedModel };
}
