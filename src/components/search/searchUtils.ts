/** Pure helpers for the search dialog (fuzzy quick switcher, highlighting, grouping). */

/**
 * Subsequence fuzzy score: null when `query` is not a subsequence of `text` (case/accents-insensitive).
 * Higher is better: prefix and word-start matches and consecutive runs score more, long gaps less.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = normalize(query);
  const t = normalize(text);
  if (!q) return 0;
  const direct = t.indexOf(q);
  if (direct !== -1) return 1000 - direct * 5 - (t.length - q.length) + (direct === 0 ? 200 : 0);
  let score = 0;
  let ti = 0;
  let streak = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found === -1) return null;
    const gap = found - ti;
    streak = gap === 0 ? streak + 1 : 0;
    const wordStart = found === 0 || /[\s\-_#/]/.test(t[found - 1]);
    score += 10 + streak * 8 + (wordStart ? 15 : 0) - Math.min(gap, 10);
    ti = found + 1;
  }
  return score - (t.length - q.length) * 0.5;
}

export function fuzzyFilter<T>(items: readonly T[], query: string, getText: (item: T) => string): T[] {
  if (!query.trim()) return [...items];
  return items
    .map((item, index) => ({ item, index, score: fuzzyScore(query.trim(), getText(item)) }))
    .filter((x): x is { item: T; index: number; score: number } => x.score !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(x => x.item);
}

function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export interface Segment { text: string; match: boolean }

/** Splits `text` into segments, flagging case-insensitive occurrences of `query` (literal, not regex). */
export function splitHighlight(text: string, query: string): Segment[] {
  const q = query.trim();
  if (!q) return text ? [{ text, match: false }] : [];
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  const out: Segment[] = [];
  let i = 0;
  while (i < text.length) {
    const at = lower.indexOf(needle, i);
    if (at === -1) { out.push({ text: text.slice(i), match: false }); break; }
    if (at > i) out.push({ text: text.slice(i, at), match: false });
    out.push({ text: text.slice(at, at + needle.length), match: true });
    i = at + needle.length;
  }
  return out;
}

/** Keeps a window of `radius` characters around the first match so long messages stay readable. */
export function snippetAround(content: string, query: string, radius = 70): string {
  const flat = content.replace(/\s+/g, ' ').trim();
  if (flat.length <= radius * 2) return flat;
  const at = flat.toLowerCase().indexOf(query.trim().toLowerCase());
  if (at === -1) return flat.slice(0, radius * 2) + '…';
  const start = Math.max(0, at - radius);
  const end = Math.min(flat.length, at + query.trim().length + radius);
  return (start > 0 ? '…' : '') + flat.slice(start, end) + (end < flat.length ? '…' : '');
}

export interface SearchHit {
  id: string;
  channel_id: string;
  user_id: string;
  content: string;
  created_at: string;
  username: string | null;
  avatar_url: string | null;
}

export interface HitGroup { channelId: string; hits: SearchHit[] }

/** Groups hits by channel, keeping the order of first appearance (results arrive newest first). */
export function groupHitsByChannel(hits: readonly SearchHit[]): HitGroup[] {
  const groups: HitGroup[] = [];
  const index = new Map<string, HitGroup>();
  for (const h of hits) {
    let g = index.get(h.channel_id);
    if (!g) { g = { channelId: h.channel_id, hits: [] }; index.set(h.channel_id, g); groups.push(g); }
    g.hits.push(h);
  }
  return groups;
}

/** Appends a page of hits, dropping duplicates by id. */
export function mergeHits(current: readonly SearchHit[], page: readonly SearchHit[]): SearchHit[] {
  const seen = new Set(current.map(h => h.id));
  return [...current, ...page.filter(h => !seen.has(h.id))];
}

export const MIN_QUERY_LENGTH = 2;
export const PAGE_SIZE = 30;

/** Wraps an index into [0, length). */
export const wrapIndex = (i: number, length: number): number => (length === 0 ? 0 : ((i % length) + length) % length);
