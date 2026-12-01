import React from 'react';
import { countGraphemes, isUnicodeEmojiOnly, JUMBO_MAX_EMOJIS, type EmojiMap } from '@/lib/emoji';

/**
 * Minimal, safe inline markdown renderer. Produces React elements only (no
 * dangerouslySetInnerHTML), so message content can never inject markup.
 *
 * Supported: ```code block```, `inline code`, **bold**, *italic*, http(s) links,
 * and ':name:' custom emojis (only when an emoji map is supplied; the image URL
 * always comes from the map, never from the message text).
 */

export type MdNode =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'codeblock'; value: string; lang: string | null }
  | { type: 'bold'; children: MdNode[] }
  | { type: 'italic'; children: MdNode[] }
  | { type: 'link'; href: string; value: string }
  | { type: 'emoji'; name: string; url: string };

const URL_RE = /https?:\/\/[^\s<>"']+/y;
const TRAILING_PUNCT = /[.,;:!?)\]}'"]+$/;

/** Only absolute http(s) URLs are ever turned into links. */
export function isSafeUrl(href: string): boolean {
  try {
    const u = new URL(href);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function pushText(nodes: MdNode[], value: string) {
  if (!value) return;
  const last = nodes[nodes.length - 1];
  if (last && last.type === 'text') last.value += value;
  else nodes.push({ type: 'text', value });
}

const EMOJI_RE = /:([a-z0-9_]{2,32}):/y;

/** Parses inline markup (no code blocks). */
export function parseInline(src: string, emojis?: EmojiMap): MdNode[] {
  const nodes: MdNode[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];

    // inline code
    if (ch === '`') {
      const end = src.indexOf('`', i + 1);
      if (end > i + 1 && !src.slice(i + 1, end).includes('\n')) {
        nodes.push({ type: 'code', value: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // bold
    if (ch === '*' && src[i + 1] === '*') {
      const end = src.indexOf('**', i + 2);
      if (end > i + 2) {
        nodes.push({ type: 'bold', children: parseInline(src.slice(i + 2, end), emojis) });
        i = end + 2;
        continue;
      }
    }

    // italic (single *, not followed by whitespace, closing * not preceded by whitespace)
    if (ch === '*' && src[i + 1] !== '*' && src[i + 1] !== undefined && !/\s/.test(src[i + 1])) {
      let end = i + 1;
      let found = -1;
      while ((end = src.indexOf('*', end)) !== -1) {
        if (src[end + 1] === '*' || src[end - 1] === '*') { end += 1; continue; }
        if (!/\s/.test(src[end - 1]) && end > i + 1) { found = end; }
        break;
      }
      if (found > -1) {
        nodes.push({ type: 'italic', children: parseInline(src.slice(i + 1, found), emojis) });
        i = found + 1;
        continue;
      }
    }

    // links
    if ((ch === 'h' || ch === 'H') && /^https?:\/\//i.test(src.slice(i, i + 8))) {
      URL_RE.lastIndex = i;
      const m = URL_RE.exec(src);
      if (m) {
        let url = m[0];
        const trail = url.match(TRAILING_PUNCT);
        if (trail) url = url.slice(0, url.length - trail[0].length);
        if (url.length > 8 && isSafeUrl(url)) {
          nodes.push({ type: 'link', href: url, value: url });
          i += url.length;
          continue;
        }
      }
    }

    // custom emoji :name:
    if (ch === ':' && emojis && emojis.size > 0) {
      EMOJI_RE.lastIndex = i;
      const m = EMOJI_RE.exec(src);
      const url = m ? emojis.get(m[1]) : undefined;
      if (m && url) {
        nodes.push({ type: 'emoji', name: m[1], url });
        i += m[0].length;
        continue;
      }
    }

    pushText(nodes, ch);
    i += 1;
  }
  return nodes;
}

/** Parses full content: fenced code blocks first, then inline markup. */
export function parseMarkdown(content: string, emojis?: EmojiMap): MdNode[] {
  const nodes: MdNode[] = [];
  const fence = /```([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = fence.exec(content)) !== null) {
    if (m.index > last) pushSegment(nodes, content.slice(last, m.index), false, true, emojis);
    let body = m[1];
    let lang: string | null = null;
    const langMatch = body.match(/^([A-Za-z0-9_+-]+)\n/);
    if (langMatch) { lang = langMatch[1]; body = body.slice(langMatch[0].length); }
    body = body.replace(/^\n/, '').replace(/\s+$/, '');
    nodes.push({ type: 'codeblock', value: body, lang });
    last = m.index + m[0].length;
  }
  if (last < content.length) pushSegment(nodes, content.slice(last), true, false, emojis);
  return nodes;
}

/** Adds inline nodes for a text segment, stripping the single newline adjoining a code block. */
function pushSegment(nodes: MdNode[], seg: string, afterBlock: boolean, beforeBlock: boolean, emojis?: EmojiMap) {
  let s = seg;
  if (afterBlock || nodes.length > 0) s = s.replace(/^\n/, '');
  if (beforeBlock) s = s.replace(/\n$/, '');
  if (!s) return;
  nodes.push(...parseInline(s, emojis));
}

// ── Rendering ────────────────────────────────────────────────────────────────

/** Wraps case-insensitive matches of `query` in <mark>. */
function highlightText(text: string, query: string | undefined, key: string): React.ReactNode {
  const q = query?.trim();
  if (!q) return text;
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  const parts: React.ReactNode[] = [];
  let from = 0;
  let idx: number;
  let n = 0;
  while ((idx = lower.indexOf(needle, from)) !== -1) {
    if (idx > from) parts.push(text.slice(from, idx));
    parts.push(
      <mark key={`${key}-m${n++}`} className="bg-primary/25 text-foreground rounded-sm px-0.5">
        {text.slice(idx, idx + needle.length)}
      </mark>,
    );
    from = idx + needle.length;
  }
  if (from === 0) return text;
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

function renderNodes(nodes: MdNode[], highlight: string | undefined, prefix: string, jumbo = false): React.ReactNode[] {
  return nodes.map((node, i) => {
    const key = `${prefix}${i}`;
    switch (node.type) {
      case 'text':
        return <React.Fragment key={key}>{highlightText(node.value, highlight, key)}</React.Fragment>;
      case 'code':
        return (
          <code key={key} className="rounded bg-nexus-darkest border border-border/60 px-1 py-px font-mono text-[0.85em] text-primary">
            {node.value}
          </code>
        );
      case 'codeblock':
        return (
          <pre key={key} className="my-1 overflow-x-auto rounded-md border border-border/60 bg-nexus-darkest p-3 font-mono text-xs leading-5 whitespace-pre text-foreground/90">
            <code>{node.value}</code>
          </pre>
        );
      case 'bold':
        return <strong key={key} className="font-semibold text-foreground">{renderNodes(node.children, highlight, `${key}.`, jumbo)}</strong>;
      case 'italic':
        return <em key={key}>{renderNodes(node.children, highlight, `${key}.`, jumbo)}</em>;
      case 'emoji':
        return (
          <img
            key={key}
            src={node.url}
            alt={`:${node.name}:`}
            title={`:${node.name}:`}
            draggable={false}
            loading="lazy"
            className={`inline-block object-contain align-[-0.3em] ${jumbo ? 'h-10 w-10' : 'h-6 w-6'}`}
          />
        );
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary break-all"
          >
            {node.value}
          </a>
        );
    }
  });
}

/**
 * Emoji-only message (custom and/or unicode, at most JUMBO_MAX_EMOJIS) => bigger emojis.
 */
export function isJumbo(nodes: MdNode[]): boolean {
  let count = 0;
  let sawEmoji = false;
  for (const n of nodes) {
    if (n.type === 'emoji') { count += 1; sawEmoji = true; continue; }
    if (n.type !== 'text') return false;
    if (!n.value.trim()) continue;
    if (!isUnicodeEmojiOnly(n.value)) return false;
    count += countGraphemes(n.value);
    sawEmoji = true;
  }
  return sawEmoji && count <= JUMBO_MAX_EMOJIS;
}

export function renderMarkdown(
  content: string,
  options: { highlight?: string; emojis?: EmojiMap } = {},
): React.ReactNode[] {
  const nodes = parseMarkdown(content, options.emojis);
  if (isJumbo(nodes)) {
    return [
      <span key="jumbo" className="text-[2rem] leading-[2.5rem]">
        {renderNodes(nodes, options.highlight, 'md', true)}
      </span>,
    ];
  }
  return renderNodes(nodes, options.highlight, 'md');
}
