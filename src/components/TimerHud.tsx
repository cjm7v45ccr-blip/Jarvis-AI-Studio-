// Floating Visual Timer HUD (100% In-Browser)
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Clock, Pause, Play, X } from 'lucide-react';
import { timerEngine, type JarvisTimer } from '../engine/timerEngine';
import { hudSideToastMotion } from '../engine/hudMotion';

export function TimerHud() {
  const [timers, setTimers] = useState<JarvisTimer[]>([]);

  useEffect(() => {
    return timerEngine.subscribe(setTimers);
  }, []);

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <div className="pointer-events-none fixed top-20 right-5 z-40 flex w-64 flex-col gap-2.5">
      <AnimatePresence mode="popLayout">
        {timers.map((t) => {
          const pct = t.totalSeconds > 0 ? ((t.totalSeconds - t.remainingSeconds) / t.totalSeconds) * 100 : 0;
          const isDone = t.status === 'completed';

          return (
            <motion.div
              key={t.id}
              layout
              {...hudSideToastMotion}
              className={`jarvis-hud-plate pointer-events-auto overflow-hidden rounded-2xl p-3.5 origin-right ${
                isDone
                  ? 'border-rose-500/55 shadow-[0_18px_48px_-14px_rgba(244,63,94,0.45)]'
                  : 'border-white/[0.11]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {isDone ? (
                    <Bell className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                  ) : (
                    <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--hud-accent)]" />
                  )}
                  <span className="text-xs font-medium text-[#EEF4FC] truncate">
                    {t.label}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {!isDone && (
                    <button
                      type="button"
                      onClick={() =>
                        t.status === 'running' ? timerEngine.pauseTimer(t.id) : timerEngine.resumeTimer(t.id)
                      }
                      title={t.status === 'running' ? 'Pause timer' : 'Resume timer'}
                      className="flex h-6 w-6 items-center justify-center rounded-lg text-[#859BB2] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
                    >
                      {t.status === 'running' ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => timerEngine.cancelTimer(t.id)}
                    title="Dismiss timer"
                    className="flex h-6 w-6 items-center justify-center rounded-lg text-[#859BB2] hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span
                  className={`font-mono text-2xl font-semibold tabular-nums tracking-tight ${
                    isDone ? 'text-rose-300' : t.status === 'paused' ? 'text-amber-300' : 'text-[#F1F6FC]'
                  }`}
                >
                  {isDone ? '0:00' : formatTime(t.remainingSeconds)}
                </span>
                <span className="text-[11px] font-medium capitalize text-[#7D92A8]">
                  {isDone ? 'Complete' : t.status}
                </span>
              </div>

              <div className="mt-3 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className={`h-full transition-all duration-300 ${
                    isDone ? 'bg-rose-500' : t.status === 'paused' ? 'bg-amber-400' : 'bg-[var(--hud-accent)]'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                />
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
