import { LEGAL_CONFIG, type LegalConfig } from '@/legal/config';

/* ---------- Placeholder substitution ---------- */

/** Replaces {{KEY}} tokens with config values. Unknown keys are left untouched. */
export function substitutePlaceholders(text: string, config: LegalConfig = LEGAL_CONFIG): string {
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(config, key) ? config[key as keyof LegalConfig] : match,
  );
}

/* ---------- Tiny, safe Markdown parser (AST only, no HTML is ever produced) ---------- */

export type Inline =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'link'; href: string; external: boolean; children: Inline[] };

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; id: string; children: Inline[]; text: string }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'quote'; children: Inline[] }
  | { type: 'hr' };

/** Returns a safe href or null. Only http(s), mailto, same-site paths and anchors are allowed. */
export function sanitizeHref(raw: string): { href: string; external: boolean } | null {
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\u0000- \u007f-\u009f]+/g, '');
  if (!cleaned) return null;
  if (/^https?:\/\//i.test(cleaned)) return { href: cleaned, external: true };
  if (/^mailto:/i.test(cleaned)) return { href: cleaned, external: true };
  if (cleaned.startsWith('#')) return { href: cleaned, external: false };
  if (cleaned.startsWith('/') && !cleaned.startsWith('//') && !cleaned.includes('\\')) return { href: cleaned, external: false };
  return null;
}

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  const flush = () => { if (buf) { out.push({ type: 'text', value: buf }); buf = ''; } };
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const ch = rest[0];
    if (ch === '\\' && rest.length > 1 && /[\\`*_[\]()#>{}!-]/.test(rest[1])) { buf += rest[1]; i += 2; continue; }
    let m: RegExpMatchArray | null;
    if (ch === '`' && (m = rest.match(/^`([^`]+)`/))) {
      flush(); out.push({ type: 'code', value: m[1] }); i += m[0].length; continue;
    }
    if (ch === '[' && (m = rest.match(/^\[([^\]]{1,300})\]\(([^)\s]{1,2000})\)/))) {
      const safe = sanitizeHref(m[2]);
      const children = parseInline(m[1]);
      flush();
      if (safe) out.push({ type: 'link', ...safe, children });
      else out.push(...children); // unsafe target: keep the label as inert text
      i += m[0].length; continue;
    }
    if (ch === '*' && rest[1] === '*' && (m = rest.match(/^\*\*(?=\S)(.+?)\*\*/))) {
      flush(); out.push({ type: 'strong', children: parseInline(m[1]) }); i += m[0].length; continue;
    }
    if (ch === '*' && (m = rest.match(/^\*(?=[^\s*])(.+?)\*/))) {
      flush(); out.push({ type: 'em', children: parseInline(m[1]) }); i += m[0].length; continue;
    }
    buf += ch; i += 1;
  }
  flush();
  return out;
}

export function inlineToText(nodes: Inline[]): string {
  return nodes.map(n => (n.type === 'text' || n.type === 'code' ? n.value : inlineToText(n.children))).join('');
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  const usedIds = new Map<string, number>();
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushPara = () => {
    if (para.length) { blocks.push({ type: 'paragraph', children: parseInline(para.join(' ')) }); para = []; }
  };
  const flushList = () => {
    if (list) { blocks.push({ type: 'list', ordered: list.ordered, items: list.items.map(parseInline) }); list = null; }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) { flushPara(); flushList(); continue; }
    let m: RegExpMatchArray | null;
    if ((m = trimmed.match(/^(#{1,3})\s+(.*)$/))) {
      flushPara(); flushList();
      const children = parseInline(m[2]);
      const text = inlineToText(children);
      const base = slugify(text);
      const n = usedIds.get(base) ?? 0;
      usedIds.set(base, n + 1);
      blocks.push({ type: 'heading', level: m[1].length as 1 | 2 | 3, id: n ? `${base}-${n}` : base, children, text });
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) { flushPara(); flushList(); blocks.push({ type: 'hr' }); continue; }
    if ((m = trimmed.match(/^>\s?(.*)$/))) {
      flushPara(); flushList();
      blocks.push({ type: 'quote', children: parseInline(m[1]) });
      continue;
    }
    if ((m = trimmed.match(/^[-*]\s+(.*)$/))) {
      flushPara();
      if (!list || list.ordered) { flushList(); list = { ordered: false, items: [] }; }
      list.items.push(m[1]);
      continue;
    }
    if ((m = trimmed.match(/^\d+[.)]\s+(.*)$/))) {
      flushPara();
      if (!list || !list.ordered) { flushList(); list = { ordered: true, items: [] }; }
      list.items.push(m[1]);
      continue;
    }
    if (list) { list.items[list.items.length - 1] += ` ${trimmed}`; continue; } // list item continuation
    para.push(trimmed);
  }
  flushPara(); flushList();
  return blocks;
}

export interface TocEntry { id: string; text: string }

/** Level-2 headings, used for the table of contents. */
export function extractToc(blocks: Block[]): TocEntry[] {
  return blocks.flatMap(b => (b.type === 'heading' && b.level === 2 ? [{ id: b.id, text: b.text }] : []));
}
