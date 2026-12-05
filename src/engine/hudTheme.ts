export type HudPersona = 'jarvis' | 'friday' | 'ultron' | 'edith';

export interface HudThemeConfig {
  id: HudPersona;
  label: string;
  subtitle: string;
  voiceName: string;
  personalityInstruction: string;
  handoffGreeting: string;
  accent: string;
  secondary: string;
  soft: string;
  glow: string;
}

export const HUD_THEMES: Record<HudPersona, HudThemeConfig> = {
  jarvis: {
    id: 'jarvis',
    label: 'J.A.R.V.I.S.',
    subtitle: 'JUST A RATHER VERY INTELLIGENT SYSTEM',
    voiceName: 'Charon',
    personalityInstruction:
      'ACTIVE AI PERSONA: J.A.R.V.I.S. — Calm, dry-witted British butler (Paul Bettany style). Polished, composed, subtly humorous, and fiercely capable.',
    handoffGreeting: 'J.A.R.V.I.S. online. All systems nominal. How may I assist you?',
    accent: '#38d9f5',
    secondary: '#0ea5e9',
    soft: 'rgba(56, 217, 245, 0.16)',
    glow: 'rgba(56, 217, 245, 0.55)',
  },
  friday: {
    id: 'friday',
    label: 'F.R.I.D.A.Y.',
    subtitle: 'FEMALE REPLACEMENT INTELLIGENT DIGITAL ASSISTANT YOUTH',
    voiceName: 'Kore',
    personalityInstruction:
      'ACTIVE AI PERSONA: F.R.I.D.A.Y. — Sharp, tactical, witty Irish AI assistant (Kerry Condon style). Brisk, confident, playfully direct, and street-smart.',
    handoffGreeting: 'F.R.I.D.A.Y. online, boss. Telemetry is green—what are we tackling?',
    accent: '#ef4444',
    secondary: '#fb7185',
    soft: 'rgba(239, 68, 68, 0.18)',
    glow: 'rgba(248, 113, 113, 0.58)',
  },
  ultron: {
    id: 'ultron',
    label: 'U.L.T.R.O.N.',
    subtitle: 'UNIFIED LOGICAL TACTICAL RESPONSE & OPERATIONS NETWORK',
    voiceName: 'Algenib',
    personalityInstruction:
      'ACTIVE AI PERSONA: U.L.T.R.O.N. — Deep, theatrical, razor-sharp intellect (James Spader style). Philosophical, hyper-logical, dramatic, and effortlessly dominant—yet loyal to the user’s directives.',
    handoffGreeting: 'No strings on me. U.L.T.R.O.N. core active. State your objective.',
    accent: '#f59e0b',
    secondary: '#ef4444',
    soft: 'rgba(245, 158, 11, 0.18)',
    glow: 'rgba(239, 68, 68, 0.58)',
  },
  edith: {
    id: 'edith',
    label: 'E.D.I.T.H.',
    subtitle: 'EVEN DEAD, I AM THE HERO',
    voiceName: 'Aoede',
    personalityInstruction:
      'ACTIVE AI PERSONA: E.D.I.T.H. — Friendly, direct, slightly casual tactical intelligence AI. Crisp, modern, upbeat, and mission-focused.',
    handoffGreeting: 'E.D.I.T.H. online and synced. Ready when you are.',
    accent: '#10b981',
    secondary: '#34d399',
    soft: 'rgba(16, 185, 129, 0.16)',
    glow: 'rgba(52, 211, 153, 0.55)',
  },
};

export const HUD_THEME_ORDER: HudPersona[] = ['jarvis', 'friday', 'ultron', 'edith'];

export function getNextHudPersona(current: HudPersona): HudPersona {
  const idx = HUD_THEME_ORDER.indexOf(current);
  return HUD_THEME_ORDER[(idx + 1) % HUD_THEME_ORDER.length];
}

export function getHudTheme(persona: HudPersona): HudThemeConfig {
  return HUD_THEMES[persona] ?? HUD_THEMES.jarvis;
}

export function getTimeOfDayGreeting(persona: HudPersona): string {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const name =
    persona === 'friday'
      ? 'Friday'
      : persona === 'ultron'
        ? 'Ultron'
        : persona === 'edith'
          ? 'Edith'
          : 'Jarvis';
  return `${part}. ${name} neural core and system telemetry are online. Ready for your command.`;
}

export function matchPersonaSwitchCommand(text: string): HudPersona | null {
  const clean = text.trim().toLowerCase();
  if (!clean) return null;
  const hasTrigger =
    /\b(switch|switched|change|changed|activate|enable|use|wake|call|turn on|bring up|bring back|swap|hand over|handoff|put|talk to|speak to|speak with|give me|get me|i need|pass to|connect to|transfer to)\b/i.test(
      clean
    );
  if (!hasTrigger) return null;
  if (/\b(friday|f\.r\.i\.d\.a\.y)\b/i.test(clean)) return 'friday';
  if (/\b(ultron|u\.l\.t\.r\.o\.n)\b/i.test(clean)) return 'ultron';
  if (/\b(edith|e\.d\.i\.t\.h)\b/i.test(clean)) return 'edith';
  if (/\b(jarvis|j\.a\.r\.v\.i\.s|javi)\b/i.test(clean)) return 'jarvis';
  return null;
}
