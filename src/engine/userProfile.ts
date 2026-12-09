import type { TaskItem } from '../types/jarvis';
import type { BriefingEvent, WeatherSnapshot } from './dailyBriefing';

export type CommunicationStyle = 'butler' | 'warm' | 'technical' | 'concise';

export interface UserProfile {
  preferredName: string;
  salutation: string;
  role: string;
  currentProjects: string;
  interests: string;
  communicationStyle: CommunicationStyle;
  personalNotes: string;
}

const STORAGE_KEY = 'jarvis_user_profile_v1';

const DEFAULT_PROFILE: UserProfile = {
  preferredName: '',
  salutation: 'sir',
  role: '',
  currentProjects: '',
  interests: '',
  communicationStyle: 'butler',
  personalNotes: '',
};

const STYLE_LABELS: Record<CommunicationStyle, string> = {
  butler: 'Dry, impeccably polite British butler with sharp wit',
  warm: 'Warm, personal, conversational, and encouraging',
  technical: 'Direct, engineering-grade technical depth with zero fluff',
  concise: 'Ultra-concise executive bullet-level replies',
};

class UserProfileEngine {
  private profile: UserProfile = { ...DEFAULT_PROFILE };

  constructor() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          this.profile = { ...DEFAULT_PROFILE, ...parsed };
        }
      }
    } catch {}
  }

  public getProfile(): UserProfile {
    return { ...this.profile };
  }

  public updateProfile(patch: Partial<UserProfile>): UserProfile {
    this.profile = {
      ...this.profile,
      ...patch,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.profile));
      // Clear any prefetched boot clips so the updated profile takes effect immediately
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith('jarvis_next_boot_voice_')) {
          localStorage.removeItem(k);
        }
      }
    } catch {}
    return this.getProfile();
  }

  public getProfileHash(location?: string): string {
    const p = this.profile;
    const sigParts = [
      p.preferredName.trim(),
      p.role.trim(),
      p.currentProjects.trim(),
      p.interests.trim(),
      p.communicationStyle,
      location && location.trim() && location.trim() !== 'Unset' ? location.trim() : '',
    ].filter(Boolean);
    const sigStr = sigParts.join('|') || 'anon';
    let h = 5381;
    for (let i = 0; i < sigStr.length; i++) {
      h = ((h << 5) + h + sigStr.charCodeAt(i)) >>> 0;
    }
    return h.toString(16);
  }

  public buildUserContextString(opts?: {
    tasks?: TaskItem[];
    weather?: WeatherSnapshot | null;
    events?: BriefingEvent[];
    location?: string;
    nowPlaying?: string;
  }): string {
    const p = this.profile;
    const lines: string[] = [];

    if (p.preferredName.trim()) lines.push(`User Name: ${p.preferredName.trim()}`);
    if (p.salutation.trim()) lines.push(`Preferred Address / Salutation: "${p.salutation.trim()}"`);
    if (p.role.trim()) lines.push(`Role / Focus: ${p.role.trim()}`);
    if (p.currentProjects.trim()) lines.push(`Active Projects & Goals: ${p.currentProjects.trim()}`);
    if (p.interests.trim()) lines.push(`Interests & Topics: ${p.interests.trim()}`);
    lines.push(`Preferred Communication Style: ${STYLE_LABELS[p.communicationStyle]}`);
    if (p.personalNotes.trim()) lines.push(`Personal Notes & Context: ${p.personalNotes.trim()}`);

    const loc = opts?.location?.trim() || opts?.weather?.location;
    if (loc && loc !== 'Unset') {
      if (opts?.weather?.available) {
        lines.push(
          `User Location & Live Weather: ${loc} — ${opts.weather.tempF}°F, ${opts.weather.condition}, Humidity ${opts.weather.humidity}%`
        );
      } else {
        lines.push(`User Set Location: ${loc}`);
      }
    }

    const events = opts?.events ?? [];
    if (events.length > 0) {
      const evtSummary = events
        .slice(0, 6)
        .map((e) => `${e.date}${e.time ? ` ${e.time}` : ''}: ${e.title}`)
        .join(' | ');
      lines.push(`Scheduled Calendar Events: ${evtSummary}`);
    }

    const pendingTasks = (opts?.tasks ?? []).filter((t) => !t.completed);
    if (pendingTasks.length > 0) {
      lines.push(
        `Pending Tasks (${pendingTasks.length}): ${pendingTasks
          .slice(0, 5)
          .map((t) => t.title)
          .join(' | ')}`
      );
    }

    if (opts?.nowPlaying?.trim()) {
      lines.push(`Now Playing in Media HUD: ${opts.nowPlaying.trim()}`);
    }

    return lines.join('\n');
  }
}

export const userProfileEngine = new UserProfileEngine();
