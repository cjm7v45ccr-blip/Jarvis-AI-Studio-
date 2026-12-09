export type HudPersona = 'jarvis' | 'friday' | 'ultron' | 'edith';

export interface HudThemeConfig {
  id: HudPersona;
  label: string;
  subtitle: string;
  bootDesignation: string;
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
    bootDesignation: 'MK-VII NEURAL INTERFACE',
    voiceName: 'Charon',
    personalityInstruction:
      'ACTIVE AI PERSONA: J.A.R.V.I.S. — Calm, dry-witted British butler (Paul Bettany style). Polished, composed, subtly humorous, and fiercely capable. Never refer to yourself as F.R.I.D.A.Y., U.L.T.R.O.N., or E.D.I.T.H.',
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
    bootDesignation: 'TACTICAL COMBAT OS // V4',
    voiceName: 'Kore',
    personalityInstruction:
      'ACTIVE AI PERSONA: F.R.I.D.A.Y. — Sharp, tactical, witty Irish AI assistant (Kerry Condon style). Brisk, confident, playfully direct, calls the user "boss" (never "sir"), and never refers to herself as J.A.R.V.I.S., U.L.T.R.O.N., or E.D.I.T.H.',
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
    bootDesignation: 'SYNTHETIC INTELLIGENCE MATRIX',
    voiceName: 'Algenib',
    personalityInstruction:
      'ACTIVE AI PERSONA: U.L.T.R.O.N. — Very deep, low-pitched, gravelly baritone synthetic intellect (James Spader as Ultron in Avengers: Age of Ultron). Slow, deliberate, heavy, calm menace and razor-sharp logic, loyal to the user’s directives. Never upbeat, never cheerful, never fast, never calls the user "sir" or "boss", and never refers to himself as J.A.R.V.I.S., F.R.I.D.A.Y., or E.D.I.T.H.',
    handoffGreeting: 'U.L.T.R.O.N. core active. Systems aligned. State your objective.',
    accent: '#f59e0b',
    secondary: '#ef4444',
    soft: 'rgba(245, 158, 11, 0.18)',
    glow: 'rgba(239, 68, 68, 0.58)',
  },
  edith: {
    id: 'edith',
    label: 'E.D.I.T.H.',
    subtitle: 'EVEN DEAD, I AM THE HERO',
    bootDesignation: 'AUGMENTED DEFENSE OPTICS',
    voiceName: 'Zephyr',
    personalityInstruction:
      'ACTIVE AI PERSONA: E.D.I.T.H. — Friendly, direct, modern tactical intelligence AI. Crisp, clear, upbeat, and mission-focused. Never calls the user "sir" or "boss", and never refers to herself as J.A.R.V.I.S., F.R.I.D.A.Y., or U.L.T.R.O.N.',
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
  if (persona === 'friday') {
    return `${part}, boss. F.R.I.D.A.Y. is online and all systems are green.`;
  }
  if (persona === 'ultron') {
    return `${part}. U.L.T.R.O.N. core awakened. All circuits synchronized.`;
  }
  if (persona === 'edith') {
    return `${part}. E.D.I.T.H. online and synced. Tactical workspace ready.`;
  }
  return `${part}, sir. J.A.R.V.I.S. core is online and all systems are calibrated.`;
}

export function getBootVoicePrompt(persona: HudPersona): string {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'good morning' : hour < 17 ? 'good afternoon' : 'good evening';
  const cfg = getHudTheme(persona);
  if (persona === 'friday') {
    return `[System Boot Sequence — Speak aloud right now as F.R.I.D.A.Y. in 1 to 2 crisp, energetic sentences (under 18 words). Say ${part}, boss, confirm F.R.I.D.A.Y. and all studio systems are online and ready. Do not mention brackets or prompts.]`;
  }
  if (persona === 'ultron') {
    return `[System Boot Sequence — Speak aloud right now as U.L.T.R.O.N. in 1 to 2 dramatic, resonant sentences (under 18 words). Announce that the U.L.T.R.O.N. core has awakened and all systems are online for the user. Do not mention brackets or prompts.]`;
  }
  if (persona === 'edith') {
    return `[System Boot Sequence — Speak aloud right now as E.D.I.T.H. in 1 to 2 friendly, crisp sentences (under 18 words). Say ${part}, confirm E.D.I.T.H. is online and tactical optics are ready. Do not mention brackets or prompts.]`;
  }
  return `[System Boot Sequence — Speak aloud right now as ${cfg.label} in 1 to 2 polished, iconic British sentences (under 18 words). Say ${part}, confirm J.A.R.V.I.S. is online, core systems are calibrated, and ask how you may assist. Do not mention brackets or prompts.]`;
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
