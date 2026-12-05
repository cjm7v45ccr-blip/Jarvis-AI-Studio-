import React, { useState, useMemo, useEffect } from 'react';
import { ExternalLink, Globe, Copy, Check, Terminal, Play } from 'lucide-react';
import { mediaControl, parseTimestampToSeconds } from '../../engine/mediaControl';

const YouTubeMessageContext = React.createContext<{ videoId?: string; title?: string }>({});

function extractYouTubeIdFromText(text: string): string | undefined {
  const m = text.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return m?.[1];
}

function TimestampSeekChip({ label, seconds }: { label: string; seconds: number }) {
  const ytCtx = React.useContext(YouTubeMessageContext);
  const [hasVideo, setHasVideo] = useState(() => Boolean(mediaControl.getState().currentTrack?.youtubeVideoId));

  useEffect(() => {
    return mediaControl.subscribe((s) => {
      setHasVideo(Boolean(s.currentTrack?.youtubeVideoId));
    });
  }, []);

  if (!ytCtx.videoId && !hasVideo) {
    return <>{label}</>;
  }

  const display = label.replace(/^\[|\]$/g, '');
  const handleClick = () => {
    if (ytCtx.videoId) {
      mediaControl.playYouTubeVideoAt(ytCtx.videoId, seconds, ytCtx.title);
    } else {
      mediaControl.seekVideo(seconds);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      title={ytCtx.videoId ? `Jump "${ytCtx.title || 'quoted video'}" to ${display}` : `Jump video to ${display}`}
      className="inline-flex items-center gap-1 mx-0.5 rounded-md border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/12 px-1.5 py-0.5 font-mono text-[11.5px] font-medium text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/22 transition-colors cursor-pointer align-baseline"
    >
      <Play className="h-2.5 w-2.5 fill-current shrink-0" />
      <span>{display}</span>
    </button>
  );
}

export function renderTimestampTokens(text: string, keyPrefix: string): React.ReactNode {
  const parts = text.split(
    /(\[\d{1,2}:\d{2}(?::\d{2})?\]|\b\d{1,2}:\d{2}(?::\d{2})?\b(?!\s*(?:am|pm|a\.m\.|p\.m\.)\b))/gi
  );
  if (parts.length === 1) return text;
  return parts.map((part, i) => {
    if (!part) return null;
    const sec = parseTimestampToSeconds(part);
    if (sec !== null) {
      return <TimestampSeekChip key={`${keyPrefix}-ts-${i}`} label={part} seconds={sec} />;
    }
    return part;
  });
}

export interface SourceCitation {
  title: string;
  url: string;
  domain: string;
}

function extractDomainName(url: string, rawTitle?: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

    if (host.includes('wikipedia.org')) return 'Wikipedia';
    if (host.includes('washingtonpost.com')) return 'Washington Post';
    if (host.includes('nytimes.com')) return 'NYTimes';
    if (host.includes('reuters.com')) return 'Reuters';
    if (host.includes('bloomberg.com')) return 'Bloomberg';
    if (host.includes('github.com')) return 'GitHub';
    if (host.includes('arxiv.org')) return 'arXiv';
    if (host.includes('nature.com')) return 'Nature';
    if (host.includes('theverge.com')) return 'The Verge';
    if (host.includes('techcrunch.com')) return 'TechCrunch';
    if (host.includes('wired.com')) return 'Wired';
    if (host.includes('bbc.com') || host.includes('bbc.co.uk')) return 'BBC News';
    if (host.includes('cnn.com')) return 'CNN';
    if (host.includes('google.com')) return 'Google';
    if (host.includes('washington.edu') || host.includes('cs.washington.edu')) return 'UW';
    if (host.includes('mit.edu')) return 'MIT';
    if (host.includes('stanford.edu')) return 'Stanford';
    if (host.includes('berkeley.edu')) return 'UC Berkeley';

    // If rawTitle is concise (1-3 words), use it
    if (rawTitle && rawTitle.split(/\s+/).length <= 3 && !rawTitle.toLowerCase().includes('http')) {
      return rawTitle.replace(/[\[\]]/g, '').trim();
    }

    // Capitalize domain prefix
    const parts = host.split('.');
    if (parts.length >= 2) {
      const mainPart = parts[parts.length - 2];
      return mainPart.charAt(0).toUpperCase() + mainPart.slice(1);
    }
    return host;
  } catch {
    return rawTitle || 'Source';
  }
}

/**
 * Extracts external links and search citations, separating them from the main prose.
 */
export function extractCitations(text: string): {
  cleanText: string;
  citations: SourceCitation[];
} {
  const citations: SourceCitation[] = [];
  const seenUrls = new Set<string>();

  // Match markdown links: [Title](https://...)
  const linkRegex = /\[([^\]]+)\]\((https?:\/\/[^\s\)]+)\)/g;
  let match: RegExpExecArray | null;

  while ((match = linkRegex.exec(text)) !== null) {
    const rawTitle = match[1].trim();
    const url = match[2].trim();
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      const domain = extractDomainName(url, rawTitle);
      citations.push({
        title: rawTitle,
        url,
        domain,
      });
    }
  }

  // Also match bare URLs if any
  const bareUrlRegex = /(^|\s)(https?:\/\/[^\s\)]+)(?=$|\s)/g;
  while ((match = bareUrlRegex.exec(text)) !== null) {
    const url = match[2].trim();
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      const domain = extractDomainName(url);
      citations.push({
        title: domain,
        url,
        domain,
      });
    }
  }

  // Remove trailing "Sources:", "References:", "Citations:" sections if the model produced a list of links
  let cleanText = text
    .replace(/(?:\r?\n){1,2}(?:#{1,4}\s*)?(?:Sources|References|Citations):\s*(?:\r?\n(?:[-*]|\d+\.)\s*\[?[^\n]+)+$/gi, '')
    .trim();

  // If inline links like [Wikipedia](url) exist, replace them with clean highlighted text or leave clean
  cleanText = cleanText.replace(/\[([^\]]+)\]\((https?:\/\/[^\s\)]+)\)/g, (_m, title, _url) => {
    return `**${title}**`;
  });

  return { cleanText, citations };
}

/**
 * Renders rich modern markdown with KaTeX math, syntax-highlighted code blocks, tables, and lists.
 */
export function MarkdownContent({ text }: { text: string }) {
  const blocks = useMemo(() => {
    if (!text) return [];

    // Split code blocks first
    const codeBlockRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    const parts: Array<{ type: 'code' | 'text'; lang?: string; content: string }> = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = codeBlockRegex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parts.push({ type: 'text', content: text.slice(lastIndex, match.index) });
      }
      parts.push({
        type: 'code',
        lang: match[1] || 'plaintext',
        content: match[2].trimEnd(),
      });
      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < text.length) {
      parts.push({ type: 'text', content: text.slice(lastIndex) });
    }

    return parts;
  }, [text]);

  return (
    <div className="chat-message space-y-3 font-sans text-[15px] leading-[1.65] text-[#e6edf3] tracking-[-0.01em]">
      {blocks.map((block, bIdx) => {
        if (block.type === 'code') {
          return <CodeBlock key={bIdx} code={block.content} language={block.lang} />;
        }
        return <TextParagraphs key={bIdx} text={block.content} />;
      })}
    </div>
  );
}

function CodeBlock({ code, language }: { code: string; language?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-white/[0.09] bg-[#050A13] font-mono text-xs shadow-lg">
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-white/[0.025] px-3.5 py-2">
        <div className="flex items-center gap-2">
          <Terminal className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
          <span className="text-[11px] font-medium text-[#9BB0C9]">{language || 'code'}</span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] text-[#9BB0C9] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-4 leading-relaxed text-[#E3EFFA]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function TextParagraphs({ text }: { text: string }) {
  const paragraphs = text.split(/\n{2,}/);

  return (
    <>
      {paragraphs.map((p, pIdx) => {
        const trimmed = p.trim();
        if (!trimmed) return null;

        // Headings (only style the heading line itself; render any following lines normally)
        if (/^#{1,3}\s+/.test(trimmed)) {
          const newlineIdx = trimmed.indexOf('\n');
          const headingLine = newlineIdx === -1 ? trimmed : trimmed.slice(0, newlineIdx);
          const restText = newlineIdx === -1 ? '' : trimmed.slice(newlineIdx + 1).trim();

          const headingEl = headingLine.startsWith('### ') ? (
            <h4 className="font-display font-semibold text-[15px] text-[var(--hud-accent)] mt-3.5 mb-1">
              {renderInlineSpans(headingLine.replace(/^###\s+/, ''))}
            </h4>
          ) : headingLine.startsWith('## ') ? (
            <h3 className="font-display font-semibold text-[17px] text-[#F1F6FD] mt-4 mb-1.5 tracking-tight">
              {renderInlineSpans(headingLine.replace(/^##\s+/, ''))}
            </h3>
          ) : (
            <h2 className="font-display font-semibold text-[19px] text-[#F1F6FD] mt-4 mb-2 tracking-tight">
              {renderInlineSpans(headingLine.replace(/^#\s+/, ''))}
            </h2>
          );

          if (!restText) {
            return <React.Fragment key={pIdx}>{headingEl}</React.Fragment>;
          }
          return (
            <React.Fragment key={pIdx}>
              {headingEl}
              <TextParagraphs text={restText} />
            </React.Fragment>
          );
        }

        // Unordered List
        if (/^[-*]\s+/m.test(trimmed)) {
          const lines = trimmed.split(/\n/);
          return (
            <ul key={pIdx} className="my-2 space-y-1.5 pl-1">
              {lines.map((line, lIdx) => {
                const itemText = line.replace(/^[-*]\s+/, '').trim();
                if (!itemText) return null;
                return (
                  <li key={lIdx} className="flex items-start gap-2.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--hud-accent)] mt-2.5 shrink-0 opacity-85" />
                    <span className="flex-1">{renderInlineSpans(itemText)}</span>
                  </li>
                );
              })}
            </ul>
          );
        }

        // Ordered List
        if (/^\d+\.\s+/m.test(trimmed)) {
          const lines = trimmed.split(/\n/);
          return (
            <ol key={pIdx} className="my-2 space-y-1.5 pl-1">
              {lines.map((line, lIdx) => {
                const match = line.match(/^(\d+)\.\s+(.*)/);
                if (!match) return <div key={lIdx}>{renderInlineSpans(line)}</div>;
                return (
                  <li key={lIdx} className="flex items-start gap-2.5">
                    <span className="font-mono text-xs font-semibold text-[var(--hud-accent)] mt-0.5 shrink-0 tabular-nums">
                      {match[1]}.
                    </span>
                    <span className="flex-1">{renderInlineSpans(match[2])}</span>
                  </li>
                );
              })}
            </ol>
          );
        }

        // Blockquote
        if (trimmed.startsWith('> ')) {
          return (
            <blockquote
              key={pIdx}
              className="my-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5 italic text-[#C5D8EA]"
            >
              {renderInlineSpans(trimmed.replace(/^>\s+/, ''))}
            </blockquote>
          );
        }

        return (
          <p key={pIdx} className="leading-[1.65]">
            {renderInlineSpans(trimmed)}
          </p>
        );
      })}
    </>
  );
}

function renderInlineSpans(text: string): React.ReactNode {
  // Extract KaTeX math blocks into placeholders first so bold (**...**) or italic (*...*) can wrap math cleanly
  const mathNodes: React.ReactNode[] = [];
  const tokenized = text.replace(/(\$\$[\s\S]*?\$\$|\$(?!\s)[^\$\n]+?(?<!\s)\$(?!\d))/g, (match) => {
    const idx = mathNodes.length;
    if (match.startsWith('$$') && match.endsWith('$$') && match.length > 4) {
      const tex = match.slice(2, -2).trim();
      let html: string | null = null;
      if (typeof window !== 'undefined' && (window as any).katex) {
        try {
          html = (window as any).katex.renderToString(tex, { displayMode: true, throwOnError: false });
        } catch {}
      }
      mathNodes.push(
        html ? (
          <span
            key={`m-${idx}`}
            className="my-2 block text-center text-[#dffaff]"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <code key={`m-${idx}`} className="block my-2 text-center text-[#46e8f6] font-mono">{tex}</code>
        )
      );
    } else {
      const tex = match.slice(1, -1).trim();
      let html: string | null = null;
      if (typeof window !== 'undefined' && (window as any).katex) {
        try {
          html = (window as any).katex.renderToString(tex, { displayMode: false, throwOnError: false });
        } catch {}
      }
      mathNodes.push(
        html ? (
          <span
            key={`m-${idx}`}
            className="inline-block px-0.5 text-[#dffaff] font-serif"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <code key={`m-${idx}`} className="rounded bg-[#38d4e0]/10 px-1 py-0.5 text-[#46e8f6] font-mono text-xs">{tex}</code>
        )
      );
    }
    return `\u0000MATH_${idx}\u0000`;
  });

  const restoreMath = (str: string, prefixKey: string): React.ReactNode => {
    const parts = str.split(/(\u0000MATH_\d+\u0000)/g);
    return parts.map((p, i) => {
      const m = p.match(/^\u0000MATH_(\d+)\u0000$/);
      if (m) {
        const node = mathNodes[Number(m[1])];
        return React.isValidElement(node) ? React.cloneElement(node, { key: `${prefixKey}-${i}` }) : node;
      }
      return <React.Fragment key={`${prefixKey}-t-${i}`}>{renderTimestampTokens(p, `${prefixKey}-${i}`)}</React.Fragment>;
    });
  };

  // Handle inline markdown: inline code `...`, bold **...**, italic *...*
  const tokens = tokenized.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);

  return tokens.map((token, tIdx) => {
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={`t-${tIdx}`}
          className="rounded-md border border-white/[0.09] bg-white/[0.05] px-1.5 py-0.5 font-mono text-[12.5px] text-[var(--hud-accent)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={`t-${tIdx}`} className="font-semibold text-white">
          {restoreMath(token.slice(2, -2), `b-${tIdx}`)}
        </strong>
      );
    }
    if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      return (
        <em key={`t-${tIdx}`} className="italic text-[#cde6ec]">
          {restoreMath(token.slice(1, -1), `i-${tIdx}`)}
        </em>
      );
    }
    return restoreMath(token, `r-${tIdx}`);
  });
}

/**
 * Modern AI Message Component:
 * - Markdown formatted text without border bubbles
 * - Clean horizontal row of glass citation source chips
 */
export function ModernAIMessage({
  text,
  sourceVaultItems = [],
  onOpenSourceItem,
  youtubeVideoId,
  youtubeTitle,
}: {
  text: string;
  sourceVaultItems?: Array<{ id: string; path: string }>;
  onOpenSourceItem?: (item: any) => void;
  youtubeVideoId?: string;
  youtubeTitle?: string;
}) {
  const { cleanText, citations } = useMemo(() => extractCitations(text), [text]);
  const resolvedVideoId = useMemo(
    () => youtubeVideoId || extractYouTubeIdFromText(text),
    [youtubeVideoId, text]
  );

  const allCitations = useMemo(() => {
    const list = [...citations];
    // Also include vault notes as source pills
    sourceVaultItems.forEach((v) => {
      if (!list.some((c) => c.title === v.path)) {
        list.push({
          title: v.path,
          url: `#vault:${v.id}`,
          domain: 'Vault Note',
        });
      }
    });
    return list;
  }, [citations, sourceVaultItems]);

  return (
    <div className="w-full max-w-[720px] break-words [overflow-wrap:anywhere]">
      {/* Clean borderless Markdown prose floating directly on canvas */}
      <YouTubeMessageContext.Provider value={{ videoId: resolvedVideoId, title: youtubeTitle }}>
        <MarkdownContent text={cleanText} />
      </YouTubeMessageContext.Provider>

      {/* Horizontal row of small glass source pills (Wikipedia, Washington Post, UW, etc.) */}
      {allCitations.length > 0 && (
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5 pt-1">
          {allCitations.map((src, i) => {
            const isVault = src.url.startsWith('#vault:');
            return (
              <a
                key={i}
                href={isVault ? undefined : src.url}
                target={isVault ? undefined : '_blank'}
                rel={isVault ? undefined : 'noopener noreferrer'}
                onClick={
                  isVault && onOpenSourceItem
                    ? (e) => {
                        e.preventDefault();
                        const vItem = sourceVaultItems.find((v) => `#vault:${v.id}` === src.url);
                        if (vItem) onOpenSourceItem(vItem);
                      }
                    : undefined
                }
                title={src.title}
                className="group inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#08101E]/75 backdrop-blur-md px-2.5 py-1 text-[11px] font-medium text-[#A9BED6] hover:border-[var(--hud-accent)]/45 hover:bg-[var(--hud-accent)]/10 hover:text-white transition-all cursor-pointer"
              >
                <Globe className="h-3 w-3 text-[var(--hud-accent)]" />
                <span className="font-sans truncate max-w-[150px]">{src.domain}</span>
                {!isVault && (
                  <ExternalLink className="h-2.5 w-2.5 text-[#6D85A0] group-hover:text-[var(--hud-accent)] transition-colors" />
                )}
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
