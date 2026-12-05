// Browser-Only Visual Timer System for J.A.R.V.I.S. (100% in-browser HUD, no OS cron/alarms)
import { soundFx } from './soundFx';

export interface JarvisTimer {
  id: string;
  label: string;
  totalSeconds: number;
  remainingSeconds: number;
  status: 'running' | 'paused' | 'completed';
  createdAt: number;
  completedAt?: number;
}

type TimerListener = (timers: JarvisTimer[]) => void;

class TimerEngine {
  private timers: JarvisTimer[] = [];
  private intervalId: number | null = null;
  private listeners: Set<TimerListener> = new Set();

  constructor() {
    this.startLoop();
  }

  private startLoop() {
    if (this.intervalId !== null) return;
    this.intervalId = window.setInterval(() => {
      let changed = false;
      const now = Date.now();
      for (const t of this.timers) {
        if (t.status === 'running') {
          if (t.remainingSeconds > 0) {
            t.remainingSeconds = Math.max(0, t.remainingSeconds - 1);
            changed = true;
          }
          if (t.remainingSeconds === 0) {
            t.status = 'completed';
            t.completedAt = now;
            changed = true;
            soundFx.play('timer_alarm');
          }
        }
      }
      if (changed) {
        this.notify();
      }
    }, 1000);
  }

  public subscribe(cb: TimerListener): () => void {
    this.listeners.add(cb);
    cb(this.getTimers());
    return () => this.listeners.delete(cb);
  }

  private notify() {
    const list = this.getTimers();
    this.listeners.forEach((cb) => {
      try {
        cb(list);
      } catch {}
    });
  }

  public getTimers(): JarvisTimer[] {
    return [...this.timers];
  }

  public startTimer(durationSeconds: number, label?: string): JarvisTimer {
    soundFx.play('chirp');
    const timer: JarvisTimer = {
      id: `timer_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: label && label.trim() ? label.trim() : 'Lab Countdown',
      totalSeconds: Math.max(1, Math.round(durationSeconds)),
      remainingSeconds: Math.max(1, Math.round(durationSeconds)),
      status: 'running',
      createdAt: Date.now(),
    };
    this.timers.unshift(timer);
    this.notify();
    return timer;
  }

  public pauseTimer(idOrPrefix?: string): boolean {
    const timer = this.findTimer(idOrPrefix);
    if (timer && timer.status === 'running') {
      timer.status = 'paused';
      this.notify();
      return true;
    }
    return false;
  }

  public resumeTimer(idOrPrefix?: string): boolean {
    const timer = this.findTimer(idOrPrefix);
    if (timer && timer.status === 'paused') {
      timer.status = 'running';
      this.notify();
      return true;
    }
    return false;
  }

  public cancelTimer(idOrPrefix?: string): boolean {
    const timer = this.findTimer(idOrPrefix);
    if (timer) {
      this.timers = this.timers.filter((t) => t.id !== timer.id);
      this.notify();
      return true;
    }
    return false;
  }

  public clearCompleted() {
    this.timers = this.timers.filter((t) => t.status !== 'completed');
    this.notify();
  }

  private findTimer(query?: string): JarvisTimer | undefined {
    if (!query) {
      // default to first active
      return this.timers.find((t) => t.status === 'running' || t.status === 'paused') || this.timers[0];
    }
    const q = query.toLowerCase().trim();
    return (
      this.timers.find((t) => t.id.toLowerCase() === q) ||
      this.timers.find((t) => t.label.toLowerCase().includes(q)) ||
      this.timers[0]
    );
  }
}

export const timerEngine = new TimerEngine();
