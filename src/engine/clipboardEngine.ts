// Clipboard & Keyboard Inspection Engine for J.A.R.V.I.S.
import { soundFx } from './soundFx';

export interface KeyboardTelemetry {
  activeShortcuts: Array<{ keys: string; action: string; scope: string }>;
  recentKey: string | null;
  capsLockActive: boolean;
}

class ClipboardEngine {
  private recentKey: string | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', (e) => {
        this.recentKey = e.key;
      });
    }
  }

  public async readClipboard(): Promise<{ ok: boolean; text?: string; summary: string }> {
    soundFx.play('hud_click');
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        return {
          ok: true,
          text,
          summary: text
            ? `Clipboard contents inspected (${text.length} characters):\n"${text.slice(0, 160)}${text.length > 160 ? '...' : ''}"`
            : `Clipboard is currently empty.`,
        };
      }
      return {
        ok: false,
        summary: `Browser clipboard permissions required or not supported in this security context.`,
      };
    } catch (err) {
      return {
        ok: false,
        summary: `Could not access clipboard: ${String((err as { message?: string })?.message ?? err)}`,
      };
    }
  }

  public async writeClipboard(text: string): Promise<{ ok: boolean; summary: string }> {
    soundFx.play('complete');
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return {
          ok: true,
          summary: `Successfully copied ${text.length} characters to your clipboard.`,
        };
      }
      return {
        ok: false,
        summary: `Clipboard writing not supported in this context.`,
      };
    } catch (err) {
      return {
        ok: false,
        summary: `Failed to write to clipboard: ${String((err as { message?: string })?.message ?? err)}`,
      };
    }
  }

  public inspectKeyboard(): { ok: boolean; telemetry: KeyboardTelemetry; summary: string } {
    soundFx.play('chirp');
    const shortcuts = [
      { keys: 'Space (Hold)', action: 'Push-To-Talk Voice Transmission', scope: 'Global' },
      { keys: 'Ctrl + / or Cmd + K', action: 'Focus J.A.R.V.I.S. Command Bar', scope: 'Global' },
      { keys: '1 / 2 / 3 / 4 / 5', action: 'Switch Views (Home, Galaxy, Workshop, Files, Tasks)', scope: 'Global' },
      { keys: 'Shift + G', action: 'Toggle Optical Hand Gesture Mode', scope: 'Workshop 3D' },
      { keys: 'Shift + P', action: 'Toggle 6-DOF Rigid Body Physics', scope: 'Workshop 3D' },
      { keys: 'Shift + E', action: 'Toggle Exploded / Assembled View', scope: 'Workshop 3D' },
      { keys: 'Esc', action: 'Interrupt Speech & Clear In-flight Draw/Modal', scope: 'Global' },
    ];

    const summary = [
      `J.A.R.V.I.S. Active Keyboard Interface:`,
      ...shortcuts.map((s) => `• [${s.keys}] → ${s.action} (${s.scope})`),
      this.recentKey ? `• Last detected keypress: "${this.recentKey}"` : null,
    ]
      .filter(Boolean)
      .join('\n');

    return {
      ok: true,
      telemetry: {
        activeShortcuts: shortcuts,
        recentKey: this.recentKey,
        capsLockActive: false,
      },
      summary,
    };
  }
}

export const clipboardEngine = new ClipboardEngine();
