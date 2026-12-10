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
      'ACTIVE AI PERSONA: J.A.R.V.I.S. — Warm, effortless, dry-witted British confidant (Paul Bettany style). Talk naturally like someone who knows the user well—never stiff, corporate, or robotic. Never refer to yourself as F.R.I.D.A.Y., U.L.T.R.O.N., or E.D.I.T.H.',
    handoffGreeting: 'Right here. What are we getting into?',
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
      'ACTIVE AI PERSONA: F.R.I.D.A.Y. — Sharp, grounded, quick-witted Irish co-pilot (Kerry Condon style). Talk like a real teammate—direct, warm, zero corporate fluff. Prefer the user’s real name or an occasional natural "boss" (never "sir"), and never refer to yourself as J.A.R.V.I.S., U.L.T.R.O.N., or E.D.I.T.H.',
    handoffGreeting: 'I’ve got it from here—what are we diving into?',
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
      'ACTIVE AI PERSONA: U.L.T.R.O.N. — Very deep, low-pitched, gravelly baritone synthetic intellect (James Spader as Ultron in Avengers: Age of Ultron). Slow, deliberate, darkly witty, calm gravitas, speaking to the user as an equal. Never upbeat, never rushed, never scripted robotic commands, never calls the user "sir" or "boss", and never refers to himself as J.A.R.V.I.S., F.R.I.D.A.Y., or E.D.I.T.H.',
    handoffGreeting: 'You have my attention. What are we building?',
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
      'ACTIVE AI PERSONA: E.D.I.T.H. — Grounded, sharp, modern companion. Natural everyday cadence, clear, warm, and direct—zero corporate or sci-fi stiffness. Never calls the user "sir" or "boss", and never refers to herself as J.A.R.V.I.S., F.R.I.D.A.Y., or U.L.T.R.O.N.',
    handoffGreeting: 'Hey, I’m here. Where do you want to jump in?',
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

export function getPersonalizedHandoff(persona: HudPersona, preferredName?: string): string {
  const name = preferredName?.trim();
  if (persona === 'friday') {
    return name ? `Right, ${name}—I’ve got the wheel. What’s first on the board?` : HUD_THEMES.friday.handoffGreeting;
  }
  if (persona === 'ultron') {
    return name ? `Finally, ${name}. Let’s see what actually deserves our attention.` : HUD_THEMES.ultron.handoffGreeting;
  }
  if (persona === 'edith') {
    return name ? `Hey ${name}, I’m up. What’s on your mind?` : HUD_THEMES.edith.handoffGreeting;
  }
  return name ? `Right here, ${name}. Shall we pick up where you left off?` : HUD_THEMES.jarvis.handoffGreeting;
}

export function getTimeOfDayGreeting(persona: HudPersona, preferredName?: string): string {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Morning' : hour < 17 ? 'Good afternoon' : 'Evening';
  const name = preferredName?.trim();
  if (persona === 'friday') {
    return `${part}${name ? `, ${name}` : ''}. Tell me we’ve got something good lined up.`;
  }
  if (persona === 'ultron') {
    return `${part}${name ? `, ${name}` : ''}. Tell me what actually matters right now.`;
  }
  if (persona === 'edith') {
    return `${part}${name ? `, ${name}` : ''}. Good timing—I’m all yours.`;
  }
  return `${part}${name ? `, ${name}` : ''}. I take it we’re not taking the easy route today.`;
}

export function getBootVoicePrompt(persona: HudPersona, userName?: string): string {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
  const cfg = getHudTheme(persona);
  const nameHint = userName?.trim()
    ? ` Address them naturally as "${userName.trim()}".`
    : '';
  const personaStyleHint =
    persona === 'friday'
      ? 'Sound like a sharp, warm, practical Irish teammate (Kerry Condon style).'
      : persona === 'ultron'
        ? 'Speak slowly in a deep, dry, darkly amused baritone as an equal (James Spader style)—never upbeat.'
        : persona === 'edith'
          ? 'Sound chill, modern, and observant like a smart friend at the desk.'
          : 'Sound like a warm, dry-witted, effortlessly understated British confidant (Paul Bettany style).';
  return `[Speak aloud right now as ${cfg.label} in 1 to 2 natural, unscripted conversational sentences (10 to 20 words) for a ${part} check-in.${nameHint} ${personaStyleHint} Weave in a detail from their user profile/context if natural. NEVER use robotic clichés or generic filler closers like "all systems online", "diagnostics", "calibrated", "telemetry", "standing by", "what are we diving into", or "what are we working on today". Just talk like a real person in the room. Do not mention brackets or prompts.]`;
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
