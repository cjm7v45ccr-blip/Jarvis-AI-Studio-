import { useState } from 'react';
import { CheckSquare, Play, Plus, Square, Trash2 } from 'lucide-react';
import type { AgentRunState, TaskItem } from '../types/jarvis';

interface AgentTasksPanelProps {
  agentRuns: AgentRunState[];
  tasks: TaskItem[];
  onRunAgent: (goal: string) => void;
  onAddTask: (title: string) => void;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
}

export function AgentTasksPanel({
  agentRuns,
  tasks,
  onRunAgent,
  onAddTask,
  onToggleTask,
  onDeleteTask,
}: AgentTasksPanelProps) {
  const [goalInput, setGoalInput] = useState('');
  const [taskInput, setTaskInput] = useState('');

  const isAnyRunning = agentRuns.some((r) => r.status === 'running');

  const handleRunAgent = (e: React.FormEvent) => {
    e.preventDefault();
    const g = goalInput.trim();
    if (!g || isAnyRunning) return;
    setGoalInput('');
    onRunAgent(g);
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    const t = taskInput.trim();
    if (!t) return;
    setTaskInput('');
    onAddTask(t);
  };

  return (
    <div className="grid h-full w-full grid-cols-1 overflow-y-auto bg-[#03060B] lg:grid-cols-12 lg:overflow-hidden">
      {/* Autonomous Multi-Step Agent Trace */}
      <div className="flex flex-col overflow-hidden border-r border-white/[0.08] lg:col-span-7">
        <div className="border-b border-white/[0.08] p-5">
          <h2 className="font-display text-base font-semibold text-slate-100">
            Autonomous Multi-Step Agent
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Up to 6 verified steps: Plan → Tool Call → Real Receipt → Verify → Final Answer.
            Intermediate steps update silently without interrupting speech.
          </p>

          <form onSubmit={handleRunAgent} className="mt-4 flex gap-2">
            <input
              type="text"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder="e.g., Audit BertoPad PCB blockers, add a fabrication checklist task, and export a summary markdown file"
              className="flex-1 rounded-lg border border-slate-800 bg-[#10131C] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isAnyRunning || !goalInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              {isAnyRunning ? 'Running…' : 'Run Agent'}
            </button>
          </form>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {agentRuns.length === 0 ? (
            <div className="rounded-lg border border-slate-800/80 bg-[#10131C] p-6 text-xs text-slate-400">
              No autonomous runs yet. Ask J.A.R.V.I.S. by voice/chat to investigate across files,
              analyze an uploaded CSV, or launch a multi-step goal above.
            </div>
          ) : (
            agentRuns.map((run) => (
              <div
                key={run.id}
                className="rounded-xl border border-slate-800 bg-[#10131C] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-slate-100">{run.goal}</h3>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                      <span
                        className={
                          run.status === 'completed'
                            ? 'text-emerald-400'
                            : run.status === 'error'
                              ? 'text-rose-400'
                              : 'text-sky-400'
                        }
                      >
                        {run.status}
                      </span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">{run.steps.length} / 6 steps</span>
                      <span>·</span>
                      <span>{new Date(run.startedAt).toLocaleTimeString()}</span>
                    </div>
                  </div>
                </div>

                {run.steps.length > 0 && (
                  <div className="mt-4 space-y-3 border-t border-slate-800/80 pt-3">
                    {run.steps.map((st) => (
                      <div key={st.step} className="space-y-1.5 text-xs">
                        <div className="flex items-center gap-2 font-mono text-slate-400">
                          <span className="text-sky-400">Step {st.step}</span>
                          <span>·</span>
                          <span className="font-sans text-slate-300">{st.thought}</span>
                        </div>
                        {st.toolCalls?.map((tc, idx) => (
                          <div
                            key={`${st.step}-${idx}`}
                            className="ml-4 rounded-md border border-slate-800/90 bg-[#0B0D12] px-3 py-2 font-mono text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-200">
                                {tc.name}({JSON.stringify(tc.args)})
                              </span>
                              <span className={tc.receipt.ok ? 'text-emerald-400' : 'text-rose-400'}>
                                {tc.receipt.ok ? 'ok: true' : 'ok: false'}
                              </span>
                            </div>
                            <div className="mt-1 font-sans text-slate-400">
                              {tc.receipt.summary}
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}

                {run.finalAnswer && (
                  <div className="mt-4 border-t border-slate-800/80 pt-3 text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
                    {run.finalAnswer}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Real Persisted Tasks Panel */}
      <div className="flex flex-col overflow-hidden lg:col-span-5">
        <div className="border-b border-slate-800/90 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <h2 className="font-display text-base font-semibold text-slate-100 whitespace-nowrap">
              Persisted Tasks
            </h2>
            <span className="inline-flex items-center rounded-full border border-slate-800/80 bg-slate-900/90 px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-400">
              {tasks.filter((t) => !t.completed).length} open · {tasks.length} total
            </span>
          </div>

          <form onSubmit={handleAddTask} className="mt-4 flex gap-2">
            <input
              type="text"
              value={taskInput}
              onChange={(e) => setTaskInput(e.target.value)}
              placeholder="Add a real task to IndexedDB…"
              className="flex-1 rounded-lg border border-slate-800 bg-[#10131C] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!taskInput.trim()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </form>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-5">
          {tasks.length === 0 ? (
            <div className="text-xs text-slate-500">No tasks stored.</div>
          ) : (
            tasks.map((task) => (
              <div
                key={task.id}
                className="flex items-start justify-between gap-3 rounded-lg border border-slate-800/80 bg-[#10131C] px-3.5 py-2.5"
              >
                <button
                  type="button"
                  onClick={() => onToggleTask(task.id)}
                  className="flex flex-1 items-start gap-2.5 text-left"
                >
                  {task.completed ? (
                    <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                  )}
                  <span
                    className={`text-xs leading-relaxed ${
                      task.completed ? 'text-slate-500 line-through' : 'text-slate-200'
                    }`}
                  >
                    {task.title}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteTask(task.id)}
                  title="Delete task"
                  className="text-slate-500 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
