export interface WorkshopStreamHandlers {
  onTitle: (title: string) => void;
  onWait: (line: string) => void;
  onPartStart: (name: string, status: string) => void;
  onPartComplete: (name: string, status: string, code: string) => void;
  onSay: (line: string) => void;
}

/**
 * Incremental line-oriented parser for the strict gemini-4-hydrogen 3D Workshop protocol:
 *   //@title <Title>
 *   //@wait <Optional status remark>
 *   //@part <kebab-name> | <Short status>
 *   <JS body of async (THREE, W)>
 *   //@end
 *   //@say <Closing spoken summary>
 */
export class WorkshopStreamParser {
  private buffer = '';
  private currentPart: { name: string; status: string; lines: string[] } | null = null;
  private handlers: WorkshopStreamHandlers;
  public sawSay = false;
  public emittedParts = 0;

  constructor(handlers: WorkshopStreamHandlers) {
    this.handlers = handlers;
  }

  public push(chunk: string) {
    this.buffer += chunk.replace(/\r\n/g, '\n');
    let nlIdx = this.buffer.indexOf('\n');
    while (nlIdx !== -1) {
      const line = this.buffer.slice(0, nlIdx);
      this.buffer = this.buffer.slice(nlIdx + 1);
      this.processLine(line);
      nlIdx = this.buffer.indexOf('\n');
    }
  }

  public finish() {
    if (this.buffer.trim().length > 0) {
      this.processLine(this.buffer);
      this.buffer = '';
    }
    // If a part was left open at stream EOF, flush it cleanly
    if (this.currentPart && this.currentPart.lines.length > 0) {
      const code = this.cleanCode(this.currentPart.lines.join('\n'));
      if (code.length > 0) {
        this.emittedParts++;
        this.handlers.onPartComplete(this.currentPart.name, this.currentPart.status, code);
      }
      this.currentPart = null;
    }
  }

  private cleanCode(raw: string): string {
    return raw
      .replace(/^```[a-zA-Z]*\s*/gm, '')
      .replace(/^```\s*$/gm, '')
      .trim();
  }

  private processLine(rawLine: string) {
    const trimmed = rawLine.trim();

    // Strip stray markdown fence lines
    if (/^```/.test(trimmed)) return;

    const titleMatch = trimmed.match(/^\/\/@title\s+(.+)$/i);
    if (titleMatch) {
      this.handlers.onTitle(titleMatch[1].trim());
      return;
    }

    const waitMatch = trimmed.match(/^\/\/@wait\s+(.+)$/i);
    if (waitMatch) {
      this.handlers.onWait(waitMatch[1].trim());
      return;
    }

    const partMatch = trimmed.match(/^\/\/@part\s+([a-zA-Z0-9_-]+)(?:\s*\|\s*(.+))?$/i);
    if (partMatch) {
      // If a previous part didn't have //@end, close it safely first
      if (this.currentPart) {
        const code = this.cleanCode(this.currentPart.lines.join('\n'));
        if (code) {
          this.emittedParts++;
          this.handlers.onPartComplete(this.currentPart.name, this.currentPart.status, code);
        }
      }
      const name = partMatch[1].toLowerCase().replace(/[^a-z0-9-]/g, '-');
      const status = (partMatch[2] ?? `Building ${name}`).trim();
      this.currentPart = { name, status, lines: [] };
      this.handlers.onPartStart(name, status);
      return;
    }

    if (/^\/\/@end\b/i.test(trimmed)) {
      if (this.currentPart) {
        const code = this.cleanCode(this.currentPart.lines.join('\n'));
        this.emittedParts++;
        this.handlers.onPartComplete(this.currentPart.name, this.currentPart.status, code);
        this.currentPart = null;
      }
      return;
    }

    const sayMatch = trimmed.match(/^\/\/@say\s+(.+)$/i);
    if (sayMatch) {
      this.sawSay = true;
      this.handlers.onSay(sayMatch[1].trim());
      return;
    }

    if (this.currentPart) {
      this.currentPart.lines.push(rawLine);
    }
  }
}
