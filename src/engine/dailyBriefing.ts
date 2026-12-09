// Daily Executive Briefing Engine for J.A.R.V.I.S.
import { soundFx } from './soundFx';
import { userProfileEngine } from './userProfile';
import type { TaskItem } from '../types/jarvis';

export interface WeatherSnapshot {
  tempF: number | null;
  condition: string;
  humidity: number | null;
  location: string;
  available: boolean;
}

export interface BriefingEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time?: string;
}

export interface DailyBriefingData {
  timeStr: string;
  dateStr: string;
  dateContext?: string;
  weather: WeatherSnapshot;
  events: BriefingEvent[];
  pendingTasks: Array<{ id: string; title: string }>;
  systemStatus: string;
  spokenScript: string;
}

function nthWeekdayOfMonth(year: number, month0: number, weekday: number, nth: number): Date {
  const first = new Date(year, month0, 1);
  const offset = (weekday - first.getDay() + 7) % 7;
  return new Date(year, month0, 1 + offset + (nth - 1) * 7);
}

function lastWeekdayOfMonth(year: number, month0: number, weekday: number): Date {
  const last = new Date(year, month0 + 1, 0);
  const offset = (last.getDay() - weekday + 7) % 7;
  return new Date(year, month0 + 1, 0 - offset);
}

function getObservancesForYear(year: number): Array<{ date: Date; name: string }> {
  const thanksgiving = nthWeekdayOfMonth(year, 10, 4, 4);
  const blackFriday = new Date(year, 10, thanksgiving.getDate() + 1);
  const cyberMonday = new Date(year, 10, thanksgiving.getDate() + 4);
  return [
    { date: new Date(year, 0, 1), name: "New Year's Day" },
    { date: nthWeekdayOfMonth(year, 0, 1, 3), name: 'Martin Luther King Jr. Day' },
    { date: new Date(year, 1, 14), name: "Valentine's Day" },
    { date: nthWeekdayOfMonth(year, 1, 1, 3), name: "Presidents' Day" },
    { date: lastWeekdayOfMonth(year, 4, 1), name: 'Memorial Day' },
    { date: new Date(year, 5, 19), name: 'Juneteenth' },
    { date: new Date(year, 6, 4), name: 'Independence Day' },
    { date: nthWeekdayOfMonth(year, 8, 1, 1), name: 'Labor Day' },
    { date: new Date(year, 9, 31), name: 'Halloween' },
    { date: new Date(year, 10, 11), name: 'Veterans Day' },
    { date: thanksgiving, name: 'Thanksgiving Day' },
    { date: blackFriday, name: 'Black Friday' },
    { date: cyberMonday, name: 'Cyber Monday' },
    { date: new Date(year, 11, 24), name: 'Christmas Eve' },
    { date: new Date(year, 11, 25), name: 'Christmas Day' },
    { date: new Date(year, 11, 31), name: "New Year's Eve" },
  ];
}

function getCalendarContext(now: Date): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msPerDay = 24 * 60 * 60 * 1000;
  const observances = [
    ...getObservancesForYear(now.getFullYear()),
    ...getObservancesForYear(now.getFullYear() + 1),
  ];

  const todayHits: string[] = [];
  const upcoming: Array<{ days: number; name: string; weekday: string }> = [];

  for (const obs of observances) {
    const d = new Date(obs.date.getFullYear(), obs.date.getMonth(), obs.date.getDate());
    const diffDays = Math.round((d.getTime() - today.getTime()) / msPerDay);
    if (diffDays === 0) {
      todayHits.push(obs.name);
    } else if (diffDays >= 1 && diffDays <= 4) {
      upcoming.push({
        days: diffDays,
        name: obs.name,
        weekday: d.toLocaleDateString('en-US', { weekday: 'long' }),
      });
    }
  }

  const parts: string[] = [];
  if (todayHits.length > 0) {
    parts.push(`Today is ${todayHits.join(' & ')}.`);
  }
  if (upcoming.length > 0) {
    const nextStr = upcoming
      .slice(0, 2)
      .map((u) => (u.days === 1 ? `tomorrow is ${u.name}` : `${u.name} is coming up on ${u.weekday}`))
      .join(', and ');
    parts.push(`${nextStr.charAt(0).toUpperCase()}${nextStr.slice(1)}.`);
  }
  return parts.join(' ');
}

const BRIEFING_ENABLED_KEY = 'jarvis_daily_briefing_enabled';
const LAST_BRIEFING_KEY = 'jarvis_last_briefing_date';
const WEATHER_LOC_KEY = 'jarvis_weather_location';
const WEATHER_COORDS_KEY = 'jarvis_weather_coords';
const BRIEFING_EVENTS_KEY = 'jarvis_briefing_events';

class DailyBriefingEngine {
  private enabledOnStartup: boolean = true;
  private location: string = '';
  private coords: { lat: number; lon: number; label: string } | null = null;
  private events: BriefingEvent[] = [];
  private lastWeather: WeatherSnapshot | null = null;

  constructor() {
    try {
      const saved = localStorage.getItem(BRIEFING_ENABLED_KEY);
      if (saved !== null) {
        this.enabledOnStartup = saved === 'true';
      }
      const savedLoc = localStorage.getItem(WEATHER_LOC_KEY);
      if (savedLoc) {
        this.location = savedLoc;
      }
      const savedCoords = localStorage.getItem(WEATHER_COORDS_KEY);
      if (savedCoords) {
        const parsed = JSON.parse(savedCoords);
        if (typeof parsed?.lat === 'number' && typeof parsed?.lon === 'number') {
          this.coords = parsed;
        }
      }
      const savedEvents = localStorage.getItem(BRIEFING_EVENTS_KEY);
      if (savedEvents) {
        const parsedEvents = JSON.parse(savedEvents);
        if (Array.isArray(parsedEvents)) {
          this.events = parsedEvents;
        }
      }
    } catch {}
  }

  public getEvents(): BriefingEvent[] {
    return [...this.events].sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));
  }

  private saveEvents(): void {
    try {
      localStorage.setItem(BRIEFING_EVENTS_KEY, JSON.stringify(this.events));
    } catch {}
  }

  public addEvent(title: string, date?: string, time?: string): BriefingEvent[] {
    const cleanTitle = title.trim();
    if (!cleanTitle) return this.getEvents();
    const targetDate = (date || this.getTodayDateKey()).trim();
    this.events.push({
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      date: targetDate,
      ...(time && time.trim() ? { time: time.trim() } : {}),
    });
    this.saveEvents();
    return this.getEvents();
  }

  public removeEvent(id: string): BriefingEvent[] {
    this.events = this.events.filter((e) => e.id !== id);
    this.saveEvents();
    return this.getEvents();
  }

  public isEnabled(): boolean {
    return this.enabledOnStartup;
  }

  public setEnabled(val: boolean) {
    this.enabledOnStartup = val;
    try {
      localStorage.setItem(BRIEFING_ENABLED_KEY, String(val));
    } catch {}
  }

  public getLocation(): string {
    return this.location || this.coords?.label || '';
  }

  public getCoords(): { lat: number; lon: number; label: string } | null {
    return this.coords ? { ...this.coords } : null;
  }

  private notifyLocationChanged(): void {
    try {
      window.dispatchEvent(
        new CustomEvent('jarvis-settings-location-changed', {
          detail: {
            location: this.getLocation(),
            coords: this.coords ? { ...this.coords } : null,
          },
        })
      );
    } catch {}
  }

  public setLocation(loc: string): void {
    const clean = loc.trim();
    this.location = clean;
    this.coords = null;
    try {
      if (clean) {
        localStorage.setItem(WEATHER_LOC_KEY, clean);
      } else {
        localStorage.removeItem(WEATHER_LOC_KEY);
      }
      localStorage.removeItem(WEATHER_COORDS_KEY);
    } catch {}
    this.notifyLocationChanged();
  }

  public setCoords(lat: number, lon: number, label: string, silent = false): void {
    this.coords = { lat, lon, label };
    this.location = label;
    try {
      localStorage.setItem(WEATHER_COORDS_KEY, JSON.stringify(this.coords));
      localStorage.setItem(WEATHER_LOC_KEY, label);
    } catch {}
    if (!silent) {
      this.notifyLocationChanged();
    }
  }

  private getTodayDateKey(): string {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  public shouldRunToday(): boolean {
    if (!this.enabledOnStartup) return false;
    try {
      const lastDate = localStorage.getItem(LAST_BRIEFING_KEY);
      return lastDate !== this.getTodayDateKey();
    } catch {
      return false;
    }
  }

  public markRunToday(): void {
    try {
      localStorage.setItem(LAST_BRIEFING_KEY, this.getTodayDateKey());
    } catch {}
  }

  public async fetchCurrentWeather(locationOverride?: string): Promise<WeatherSnapshot> {
    const targetLoc = (locationOverride ?? this.location).trim();
    try {
      const params = new URLSearchParams();
      if (locationOverride && locationOverride.trim()) {
        params.set('location', locationOverride.trim());
      } else if (this.coords) {
        params.set('lat', String(this.coords.lat));
        params.set('lon', String(this.coords.lon));
      } else if (targetLoc) {
        params.set('location', targetLoc);
      }
      const query = params.toString();
      const resp = await fetch(`/api/weather${query ? `?${query}` : ''}`);
      if (!resp.ok) {
        return {
          tempF: null,
          condition: 'Unavailable',
          humidity: null,
          location: targetLoc || 'Unset',
          available: false,
        };
      }
      const data = (await resp.json()) as any;
      if (!data?.ok || !data.weather) {
        return {
          tempF: null,
          condition: 'Unavailable',
          humidity: null,
          location: targetLoc || 'Unset',
          available: false,
        };
      }
      const snap: WeatherSnapshot = {
        tempF: Number(data.weather.tempF),
        condition: String(data.weather.condition),
        humidity: Number(data.weather.humidity),
        location: targetLoc || String(data.weather.location),
        available: true,
      };
      this.lastWeather = snap;
      return snap;
    } catch {
      return {
        tempF: null,
        condition: 'Unavailable',
        humidity: null,
        location: targetLoc || 'Unset',
        available: false,
      };
    }
  }

  public getLastWeather(): WeatherSnapshot | null {
    return this.lastWeather;
  }

  public async generateBriefing(
    tasks: TaskItem[],
    _vaultCount: number,
    locationOverride?: string
  ): Promise<DailyBriefingData> {
    soundFx.play('repulsor');
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = now.toLocaleDateString([], {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });

    const profile = userProfileEngine.getProfile();
    const addressAs = profile.salutation.trim() || profile.preferredName.trim() || 'sir';

    const pending = tasks.filter((t) => !t.completed);
    const topTasks = pending.slice(0, 3).map((t) => ({ id: t.id, title: t.title }));
    const dateContext = getCalendarContext(now);

    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const msPerDay = 24 * 60 * 60 * 1000;
    const todayEvents: BriefingEvent[] = [];
    const upcomingEvents: Array<{ event: BriefingEvent; days: number }> = [];
    for (const evt of this.getEvents()) {
      const [y, m, d] = evt.date.split('-').map(Number);
      if (!y || !m || !d) continue;
      const evtTime = new Date(y, m - 1, d).getTime();
      const diff = Math.round((evtTime - todayMidnight) / msPerDay);
      if (diff === 0) todayEvents.push(evt);
      else if (diff >= 1 && diff <= 3) upcomingEvents.push({ event: evt, days: diff });
    }
    const relevantEvents = [...todayEvents, ...upcomingEvents.map((u) => u.event)];

    const weather = await this.fetchCurrentWeather(locationOverride);

    const weatherSentence = weather.available
      ? `Telemetry for ${weather.location} reports ${weather.condition.toLowerCase()} at ${weather.tempF} degrees Fahrenheit with ${weather.humidity}% humidity.`
      : `Live weather telemetry is currently unavailable${weather.location && weather.location !== 'Unset' ? ` for ${weather.location}` : ' (set your location in Settings)'}.`;

    const eventParts: string[] = [];
    if (todayEvents.length > 0) {
      const list = todayEvents
        .slice(0, 3)
        .map((e) => (e.time ? `${e.title} at ${e.time}` : e.title))
        .join(', ');
      eventParts.push(`Scheduled for today: ${list}.`);
    }
    if (upcomingEvents.length > 0) {
      const next = upcomingEvents[0];
      const when = next.days === 1 ? 'tomorrow' : `in ${next.days} days`;
      eventParts.push(`Upcoming ${when}: ${next.event.title}${next.event.time ? ` at ${next.event.time}` : ''}.`);
    }
    const eventSentence = eventParts.length > 0 ? ` ${eventParts.join(' ')}` : '';

    const taskSentence =
      topTasks.length > 0
        ? `You have ${pending.length} pending agenda item${pending.length > 1 ? 's' : ''}, with top priority: "${topTasks[0].title}".`
        : `Your agenda is currently clear of pending tasks.`;

    const focusSentence = profile.currentProjects.trim()
      ? ` Active focus remains on ${profile.currentProjects.trim()}.`
      : '';

    const dateSegment = dateContext ? ` ${dateContext}` : '';
    const spokenScript = `Good morning, ${addressAs}. The current time is ${timeStr} on ${dateStr}.${dateSegment} ${weatherSentence}${eventSentence} ${taskSentence}${focusSentence} The 3D Workshop and knowledge vault are fully synchronized. Standing by for your directive.`;

    return {
      timeStr,
      dateStr,
      dateContext: dateContext || undefined,
      weather,
      events: relevantEvents,
      pendingTasks: topTasks,
      systemStatus: '100% Operational',
      spokenScript,
    };
  }
}

export const dailyBriefingEngine = new DailyBriefingEngine();
