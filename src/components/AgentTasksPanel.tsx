import { useState } from 'react';
import { CheckSquare, Play, Plus, Sparkles, Square, Trash2 } from 'lucide-react';
import type { AgentRunState, TaskItem } from '../types/jarvis';

interface AgentTasksPanelProps {
  agentRuns: AgentRunState[];
  tasks: TaskItem[];
  onRunAgent: (goal: string) => void;
  onAddTask: (title: string) => void;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
}

type TaskFilter = 'all' | 'open' | 'completed';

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
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');

  const isAnyRunning = agentRuns.some((r) => r.status === 'running');
  const openCount = tasks.filter((t) => !t.completed).length;

  const visibleTasks = tasks.filter((t) => {
    if (taskFilter === 'open') return !t.completed;
    if (taskFilter === 'completed') return t.completed;
    return true;
  });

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
    <div className="grid h-full w-full grid-cols-1 overflow-y-auto bg-[#04070D] text-[#EEF4FC] lg:grid-cols-12 lg:overflow-hidden">
      {/* Autonomous Multi-Step Agent Trace */}
      <div className="flex flex-col overflow-hidden border-r border-white/[0.07] lg:col-span-7">
        <div className="border-b border-white/[0.07] bg-[#060B15]/85 px-6 py-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold tracking-tight text-[#F2F7FD]">
                Autonomous Multi-Step Agent
              </h2>
              <p className="mt-0.5 text-xs text-[#7E95B0]">
                Up to 6 verified steps with real tool receipts and silent background updates.
              </p>
            </div>
            <span className="font-mono text-[11px] tabular-nums text-[#738AA5] whitespace-nowrap">
              {agentRuns.length} {agentRuns.length === 1 ? 'run' : 'runs'}
            </span>
          </div>

          <form onSubmit={handleRunAgent} className="mt-4 flex gap-2">
            <input
              type="text"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder="e.g., Audit project blockers, add a checklist task, and export a summary markdown file"
              className="flex-1 rounded-xl border border-white/[0.09] bg-[#080F1C] px-3.5 py-2.5 text-xs text-[#EEF4FC] placeholder:text-[#627993] focus:border-[var(--hud-accent)]/55 focus:outline-none transition-colors"
            />
            <button
              type="submit"
              disabled={isAnyRunning || !goalInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--hud-accent)] px-4 py-2.5 text-xs font-semibold text-[#04070D] hover:brightness-110 disabled:opacity-40 whitespace-nowrap shrink-0 transition-all cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>{isAnyRunning ? 'Running…' : 'Run Agent'}</span>
            </button>
          </form>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {agentRuns.length === 0 ? (
            <div className="jarvis-panel flex flex-col items-center justify-center rounded-2xl p-10 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-[var(--hud-accent)] mb-3">
                <Sparkles className="h-5 w-5" />
              </div>
              <p className="font-display text-sm font-medium text-[#E5EFFA]">
                No autonomous runs yet
              </p>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-[#7E95B0]">
                Launch a multi-step goal above or ask J.A.R.V.I.S. by voice or chat to investigate across vault files, analyze CSV datasets, or organize tasks.
              </p>
            </div>
          ) : (
            agentRuns.map((run) => (
              <div
                key={run.id}
                className="jarvis-panel rounded-2xl p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-semibold text-[#F1F6FD] leading-snug">
                      {run.goal}
                    </h3>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px] text-[#7D94AF]">
                      <span
                        className={`inline-flex items-center gap-1.5 font-medium capitalize ${
                          run.status === 'completed'
                            ? 'text-emerald-400'
                            : run.status === 'error'
                              ? 'text-rose-400'
                              : 'text-[var(--hud-accent)]'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            run.status === 'completed'
                              ? 'bg-emerald-400'
                              : run.status === 'error'
                                ? 'bg-rose-400'
                                : 'bg-[var(--hud-accent)] animate-pulse'
                          }`}
                        />
                        {run.status}
                      </span>
                      <span className="text-white/20">·</span>
                      <span className="font-mono text-[11px] tabular-nums">{run.steps.length} / 6 steps</span>
                      <span className="text-white/20">·</span>
                      <span className="font-mono text-[11px] tabular-nums">
                        {new Date(run.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>
                </div>

                {run.steps.length > 0 && (
                  <div className="space-y-3 border-t border-white/[0.07] pt-3.5">
                    {run.steps.map((st) => (
                      <div key={st.step} className="space-y-1.5 text-xs">
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono text-[11px] font-medium text-[var(--hud-accent)] shrink-0 tabular-nums">
                            Step {st.step}
                          </span>
                          <span className="text-[#CBD9EA] leading-relaxed">{st.thought}</span>
                        </div>
                        {st.toolCalls?.map((tc, idx) => (
                          <div
                            key={`${st.step}-${idx}`}
                            className="ml-3 rounded-xl border border-white/[0.07] bg-[#050A13] px-3.5 py-2.5 font-mono text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[#DCE8F6]">
                                {tc.name}({JSON.stringify(tc.args)})
                              </span>
                              <span
                                className={`shrink-0 ${
                                  tc.receipt.ok ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {tc.receipt.ok ? 'ok' : 'error'}
                              </span>
                            </div>
                            <div className="mt-1 font-sans text-[11.5px] text-[#8AA2BD]">
                              {tc.receipt.summary}
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}

                {run.finalAnswer && (
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3.5 text-xs leading-relaxed text-[#E3EDF9] whitespace-pre-wrap">
                    {run.finalAnswer}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Persisted Tasks Panel */}
      <div className="flex flex-col overflow-hidden bg-[#050912]/60 lg:col-span-5">
        <div className="border-b border-white/[0.07] bg-[#060B15]/85 px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <h2 className="font-display text-lg font-semibold tracking-tight text-[#F2F7FD] whitespace-nowrap">
              Tasks
            </h2>
            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-[#7D94AF]">
              <span>{openCount} open</span>
              <span className="text-white/20">·</span>
              <span>{tasks.length} total</span>
            </div>
          </div>

          <form onSubmit={handleAddTask} className="mt-4 flex gap-2">
            <input
              type="text"
              value={taskInput}
              onChange={(e) => setTaskInput(e.target.value)}
              placeholder="Add a task…"
              className="flex-1 rounded-xl border border-white/[0.09] bg-[#080F1C] px-3.5 py-2.5 text-xs text-[#EEF4FC] placeholder:text-[#627993] focus:border-[var(--hud-accent)]/55 focus:outline-none transition-colors"
            />
            <button
              type="submit"
              disabled={!taskInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3.5 py-2.5 text-xs font-medium text-[#EEF4FC] hover:border-[var(--hud-accent)]/45 hover:bg-[var(--hud-accent)]/12 hover:text-white disabled:opacity-40 whitespace-nowrap transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
              <span>Add</span>
            </button>
          </form>

          {/* Interactive Filter Tabs */}
          <div className="mt-3.5 flex items-center gap-1">
            {(['all', 'open', 'completed'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTaskFilter(tab)}
                className={`rounded-lg px-2.5 py-1 text-[11.5px] font-medium capitalize transition-colors cursor-pointer ${
                  taskFilter === tab
                    ? 'bg-white/[0.08] text-white border border-white/[0.1]'
                    : 'border border-transparent text-[#7D94AF] hover:bg-white/[0.04] hover:text-slate-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-5">
          {visibleTasks.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-6 text-center text-xs text-[#738AA5]">
              {tasks.length === 0
                ? 'No tasks yet. Add one above or ask J.A.R.V.I.S. to create one.'
                : `No ${taskFilter} tasks.`}
            </div>
          ) : (
            visibleTasks.map((task) => (
              <div
                key={task.id}
                className="group flex items-start justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#080E1A]/85 px-3.5 py-3 hover:border-white/[0.13] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onToggleTask(task.id)}
                  className="flex flex-1 items-start gap-3 text-left cursor-pointer"
                >
                  {task.completed ? (
                    <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <Square className="mt-0.5 h-4 w-4 shrink-0 text-[#68809B] group-hover:text-[var(--hud-accent)] transition-colors" />
                  )}
                  <span
                    className={`text-xs leading-relaxed ${
                      task.completed ? 'text-[#6A819C] line-through' : 'text-[#E3EDF9]'
                    }`}
                  >
                    {task.title}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteTask(task.id)}
                  title="Delete task"
                  aria-label="Delete task"
                  className="rounded-md p-1 text-[#68809B] opacity-60 group-hover:opacity-100 hover:bg-rose-500/12 hover:text-rose-300 transition-all cursor-pointer"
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
