/**
 * Pure emoji logic (no React, no Supabase): search, ':name:' shortcodes,
 * reaction aggregation, recent emojis and custom-emoji file validation.
 */

export interface EmojiEntry {
  char: string;
  /** snake_case name, e.g. "thumbsup". */
  name: string;
  keywords: string[];
  category: string;
}

export interface CustomEmoji {
  id: string;
  server_id: string;
  name: string;
  image_url: string;
  created_by: string | null;
  created_at: string;
}

/** name -> image url, used by the markdown renderer. */
export type EmojiMap = ReadonlyMap<string, string>;

// ── Names & shortcodes ───────────────────────────────────────────────────────

export const EMOJI_NAME_RE = /^[a-z0-9_]{2,32}$/;
export const isValidEmojiName = (name: string) => EMOJI_NAME_RE.test(name);

/** Matches a complete ':name:' shortcode. */
export const SHORTCODE_RE = /:([a-z0-9_]{2,32}):/y;

/** Extracts the distinct names of ':name:' shortcodes found in `text`. */
export function extractShortcodes(text: string): string[] {
  const found = new Set<string>();
  const re = /:([a-z0-9_]{2,32}):/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    found.add(m[1]);
    re.lastIndex = m.index + m[0].length - 1; // allow ":a_b::c_d:" chains
  }
  return [...found];
}

// ── Search ───────────────────────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/[\s-]+/g, '_');

/**
 * Ranks emojis against a query: exact name > name prefix > name contains >
 * keyword prefix > keyword contains. Stable w.r.t. dataset order inside a rank.
 */
export function searchEmojis(entries: readonly EmojiEntry[], query: string, limit = 80): EmojiEntry[] {
  const q = norm(query.trim().replace(/^:/, '').replace(/:$/, ''));
  if (!q) return [];
  const scored: { e: EmojiEntry; s: number; i: number }[] = [];
  entries.forEach((e, i) => {
    let s = 0;
    if (e.name === q) s = 5;
    else if (e.name.startsWith(q)) s = 4;
    else if (e.name.includes(q)) s = 3;
    else if (e.keywords.some(k => k.startsWith(q))) s = 2;
    else if (e.keywords.some(k => k.includes(q))) s = 1;
    if (s > 0) scored.push({ e, s, i });
  });
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  const seen = new Set<string>();
  const out: EmojiEntry[] = [];
  for (const { e } of scored) {
    if (seen.has(e.char)) continue;
    seen.add(e.char);
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

/** Same ranking for custom server emojis (name only). */
export function searchCustomEmojis(emojis: readonly CustomEmoji[], query: string, limit = 80): CustomEmoji[] {
  const q = norm(query.trim().replace(/^:/, '').replace(/:$/, ''));
  if (!q) return [];
  return emojis
    .map((e, i) => ({ e, i, s: e.name === q ? 3 : e.name.startsWith(q) ? 2 : e.name.includes(q) ? 1 : 0 }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map(x => x.e);
}

// ── ':name' autocomplete in the composer ─────────────────────────────────────

/**
 * If the caret sits right after ":xx" (2+ name chars, ':' at the start of the
 * text or after whitespace), returns the position of ':' and the query.
 */
export function findShortcodeQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s):([a-zA-Z0-9_]{2,32})$/.exec(before);
  if (!m) return null;
  return { start: before.length - m[2].length - 1, query: m[2].toLowerCase() };
}

/** Replaces the ":query" at [start, caret) by `insertion` (+ trailing space). */
export function applyShortcodeCompletion(text: string, start: number, caret: number, insertion: string) {
  const next = `${text.slice(0, start)}${insertion} ${text.slice(caret)}`;
  return { text: next, caret: start + insertion.length + 1 };
}

// ── Reactions ────────────────────────────────────────────────────────────────

export const CUSTOM_REACTION_PREFIX = 'custom:';
export const customReactionKey = (emojiId: string) => `${CUSTOM_REACTION_PREFIX}${emojiId}`;
export const isCustomReaction = (emoji: string) => emoji.startsWith(CUSTOM_REACTION_PREFIX);
export const customReactionId = (emoji: string) => emoji.slice(CUSTOM_REACTION_PREFIX.length);

export interface ReactionRow {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
  /** Display name of the reacting user (joined client-side). */
  username?: string | null;
}

export interface ReactionGroup {
  emoji: string;
  count: number;
  mine: boolean;
  userIds: string[];
  usernames: string[];
}

/** Groups reaction rows by emoji, ordered by the first time each emoji was used. */
export function aggregateReactions(rows: readonly ReactionRow[], currentUserId: string | null | undefined): ReactionGroup[] {
  const sorted = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const groups = new Map<string, ReactionGroup>();
  for (const r of sorted) {
    let g = groups.get(r.emoji);
    if (!g) {
      g = { emoji: r.emoji, count: 0, mine: false, userIds: [], usernames: [] };
      groups.set(r.emoji, g);
    }
    if (g.userIds.includes(r.user_id)) continue; // unique(message, user, emoji)
    g.count += 1;
    g.userIds.push(r.user_id);
    g.usernames.push(r.username ?? 'Unknown');
    if (currentUserId && r.user_id === currentUserId) g.mine = true;
  }
  return [...groups.values()];
}

/** Tooltip text: "alice, bob and 3 others". */
export function formatReactors(usernames: readonly string[], max = 5): string {
  if (usernames.length === 0) return '';
  if (usernames.length <= max) {
    if (usernames.length === 1) return usernames[0];
    return `${usernames.slice(0, -1).join(', ')} and ${usernames[usernames.length - 1]}`;
  }
  const rest = usernames.length - max;
  return `${usernames.slice(0, max).join(', ')} and ${rest} other${rest === 1 ? '' : 's'}`;
}

// ── Emoji-only detection (jumbo rendering) ───────────────────────────────────

const UNICODE_EMOJI_ONLY_RE =
  /^(?:(?:\p{Regional_Indicator}{2})|(?:[\p{Extended_Pictographic}#*0-9](?:️?⃣|️|\p{Emoji_Modifier}|‍\p{Extended_Pictographic})*))+$/u;

/** True when `text` (whitespace ignored) is only unicode emoji. */
export function isUnicodeEmojiOnly(text: string): boolean {
  const t = text.replace(/\s+/g, '');
  if (!t) return false;
  // plain digits / '#' / '*' are not emoji unless followed by U+20E3
  if (/^[0-9#*]+$/.test(t)) return false;
  return UNICODE_EMOJI_ONLY_RE.test(t);
}

/** Counts grapheme clusters (falls back to code points). */
export function countGraphemes(text: string): number {
  const t = text.replace(/\s+/g, '');
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment(s: string): Iterable<unknown> } }).Segmenter;
  if (Seg) return [...new Seg(undefined, { granularity: 'grapheme' }).segment(t)].length;
  return [...t].length;
}

export const JUMBO_MAX_EMOJIS = 20;

// ── Recents ──────────────────────────────────────────────────────────────────

/** Moves `key` to the front, de-duplicated, capped at `max`. */
export function pushRecent(list: readonly string[], key: string, max = 24): string[] {
  return [key, ...list.filter(k => k !== key)].slice(0, max);
}

// ── Custom emoji upload validation ───────────────────────────────────────────

export const EMOJI_MAX_BYTES = 256 * 1024;
export const EMOJI_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export const EMOJI_MAX_ASPECT = 1.3;

/** English error message, or null when the file passes the cheap checks. */
export function validateEmojiFile(file: Pick<File, 'type' | 'size'>): string | null {
  if (!(EMOJI_MIME_TYPES as readonly string[]).includes(file.type)) {
    return 'Unsupported file type. Use a PNG, JPEG, WebP or GIF image.';
  }
  if (file.size === 0) return 'This file is empty.';
  if (file.size > EMOJI_MAX_BYTES) {
    return `This image is ${Math.ceil(file.size / 1024)} KB. The maximum size for an emoji is 256 KB.`;
  }
  return null;
}

/** Emojis must be roughly square. */
export function validateEmojiDimensions(width: number, height: number): string | null {
  if (!width || !height) return 'Could not read the image dimensions.';
  const ratio = Math.max(width, height) / Math.min(width, height);
  if (ratio > EMOJI_MAX_ASPECT) return 'The image must be roughly square (a 1:1 ratio works best).';
  return null;
}
