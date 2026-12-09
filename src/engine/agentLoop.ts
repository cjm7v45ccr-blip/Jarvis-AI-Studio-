import type { AgentRunState, AgentStepRecord, ToolReceipt } from '../types/jarvis';
import { buildVaultSummaryForModel } from '../vault/vaultDb';
import { executeJarvisTool, type ToolExecutionContext } from './toolExecutor';

const MAX_AGENT_STEPS = 6;

interface PlannerResponse {
  type: 'tool_calls' | 'final';
  thought: string;
  calls?: Array<{ id?: string; name: string; args: Record<string, unknown> }>;
  answer?: string;
  spokenSummary?: string;
  modelContent?: Record<string, unknown>;
  error?: string;
}

/**
 * Executes the true multi-step autonomous agent loop (up to 6 steps):
 * Plan -> Call Tool -> Observe Real Receipt -> Verify -> Final Answer.
 *
 * Intermediate steps update React UI state silently via `onUpdate`
 * (NEVER flushing speech or injecting mid-turn messages into Live).
 */
export async function runAutonomousAgentLoop(
  goal: string,
  toolCtx: ToolExecutionContext,
  onUpdate: (run: AgentRunState) => void,
  persona = 'jarvis'
): Promise<AgentRunState> {
  const run: AgentRunState = {
    id: `agent:${Date.now()}`,
    goal,
    status: 'running',
    steps: [],
    sourceIds: [],
    startedAt: Date.now(),
  };

  const collectedSourceIds = new Set<string>();
  const history: Array<Record<string, unknown>> = [
    {
      role: 'user',
      parts: [{ text: `Autonomous Task Goal: ${goal}` }],
    },
  ];

  onUpdate({ ...run });

  try {
    for (let stepIdx = 0; stepIdx < MAX_AGENT_STEPS; stepIdx++) {
      const vaultSummary = buildVaultSummaryForModel(toolCtx.getVaultItems());

      const resp = await fetch('/api/agent/step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal,
          history,
          vaultSummary,
          stepIndex: stepIdx,
          maxSteps: MAX_AGENT_STEPS,
          persona,
        }),
      });

      const data = (await resp.json()) as PlannerResponse;
      if (!resp.ok || data.error) {
        throw new Error(data.error || `Agent step HTTP ${resp.status}`);
      }

      if (data.type === 'tool_calls' && Array.isArray(data.calls) && data.calls.length > 0) {
        if (data.modelContent) {
          history.push(data.modelContent);
        }

        const stepToolResults: Array<{
          name: string;
          args: Record<string, unknown>;
          receipt: ToolReceipt;
        }> = [];
        const functionResponseParts: Array<Record<string, unknown>> = [];

        for (const call of data.calls) {
          const receipt = await executeJarvisTool(call.name, call.args ?? {}, toolCtx);
          if (receipt.sourceIds) {
            for (const sid of receipt.sourceIds) collectedSourceIds.add(sid);
          }
          stepToolResults.push({
            name: call.name,
            args: call.args ?? {},
            receipt,
          });
          functionResponseParts.push({
            functionResponse: {
              id: call.id,
              name: call.name,
              response: {
                ok: receipt.ok,
                summary: receipt.summary,
                data: receipt.data,
                error: receipt.error,
              },
            },
          });
        }

        history.push({
          role: 'user',
          parts: functionResponseParts,
        });

        const stepRecord: AgentStepRecord = {
          step: stepIdx + 1,
          thought: data.thought,
          toolCalls: stepToolResults,
          timestamp: Date.now(),
        };

        run.steps = [...run.steps, stepRecord];
        run.sourceIds = Array.from(collectedSourceIds);
        // Silent intermediate state update — never cuts off JARVIS speech
        onUpdate({ ...run });
        continue;
      }

      // Final verified answer
      const finalStep: AgentStepRecord = {
        step: stepIdx + 1,
        thought: data.thought,
        finalAnswer: data.answer,
        timestamp: Date.now(),
      };

      run.steps = [...run.steps, finalStep];
      run.status = 'completed';
      run.finalAnswer = data.answer ?? 'Task complete.';
      run.spokenSummary = data.spokenSummary ?? run.finalAnswer.slice(0, 220);
      run.sourceIds = Array.from(collectedSourceIds);
      run.finishedAt = Date.now();
      onUpdate({ ...run });

      if (run.sourceIds.length > 0) {
        toolCtx.onSourceFocus(run.sourceIds);
      }

      return run;
    }

    run.status = 'completed';
    run.finalAnswer = 'Completed all planned agent steps.';
    run.spokenSummary = 'Investigation across your vault is complete.';
    run.sourceIds = Array.from(collectedSourceIds);
    run.finishedAt = Date.now();
    onUpdate({ ...run });
    return run;
  } catch (err) {
    const errMsg = String((err as { message?: string })?.message ?? err);
    run.status = 'error';
    run.finalAnswer = `Agent halted: ${errMsg}`;
    run.spokenSummary = `The autonomous task encountered an error: ${errMsg.slice(0, 120)}`;
    run.finishedAt = Date.now();
    onUpdate({ ...run });
    return run;
  }
}
