// Floating Visual Timer HUD for J.A.R.V.I.S. (100% In-Browser)
import React, { useEffect, useState } from 'react';
import { Bell, Clock, Pause, Play, X } from 'lucide-react';
import { timerEngine, type JarvisTimer } from '../engine/timerEngine';

export function TimerHud() {
  const [timers, setTimers] = useState<JarvisTimer[]>([]);

  useEffect(() => {
    return timerEngine.subscribe(setTimers);
  }, []);

  if (timers.length === 0) return null;

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <div className="fixed top-20 right-5 z-40 flex flex-col gap-2 max-w-xs animate-in fade-in slide-in-from-right-4 duration-200">
      {timers.map((t) => {
        const pct = t.totalSeconds > 0 ? ((t.totalSeconds - t.remainingSeconds) / t.totalSeconds) * 100 : 0;
        const isDone = t.status === 'completed';

        return (
          <div
            key={t.id}
            className={`overflow-hidden rounded-xl border p-3 shadow-2xl backdrop-blur-md transition-all ${
              isDone
                ? 'border-rose-500/80 bg-[#16060B]/95 shadow-[0_0_24px_rgba(244,63,94,0.3)] animate-pulse'
                : 'border-[#38d4e0]/40 bg-[#070D18]/95 shadow-[0_0_20px_rgba(56,212,224,0.2)]'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {isDone ? (
                  <Bell className="h-4 w-4 text-rose-400 animate-bounce" />
                ) : (
                  <Clock className="h-4 w-4 text-[#38d4e0]" />
                )}
                <span className="font-mono text-xs font-semibold text-slate-100 truncate max-w-[140px]">
                  {t.label}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {!isDone && (
                  <button
                    type="button"
                    onClick={() =>
                      t.status === 'running' ? timerEngine.pauseTimer(t.id) : timerEngine.resumeTimer(t.id)
                    }
                    className="rounded p-1 text-slate-400 hover:text-white transition-colors"
                  >
                    {t.status === 'running' ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => timerEngine.cancelTimer(t.id)}
                  className="rounded p-1 text-slate-400 hover:text-white transition-colors"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>

            <div className="mt-2 flex items-baseline justify-between font-mono">
              <span
                className={`text-xl font-bold tracking-wider ${
                  isDone ? 'text-rose-400' : t.status === 'paused' ? 'text-amber-400' : 'text-[#38d4e0]'
                }`}
              >
                {isDone ? '0:00 (COMPLETE)' : formatTime(t.remainingSeconds)}
              </span>
              <span className="text-[10px] text-slate-400">
                {isDone ? 'ALERT' : t.status.toUpperCase()}
              </span>
            </div>

            {/* Glowing Progress bar */}
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-500 ${
                  isDone ? 'bg-rose-500' : t.status === 'paused' ? 'bg-amber-400' : 'bg-[#38d4e0]'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
