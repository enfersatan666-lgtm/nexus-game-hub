/**
 * Mention tokens stored in message content:
 *   <@userId>   user mention        <@&roleId>   role mention        @everyone   everyone
 * The composer shows human-readable `@Name` text; `serializeMentions` converts it to tokens on send and
 * `tokensToDisplay` converts tokens back (editing). Pure functions only (tested in mentions.test.ts).
 */

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
/** Sticky matchers, used by the markdown parser at a given index. */
export const USER_TOKEN_STICKY = new RegExp(`<@(${UUID})>`, 'y');
export const ROLE_TOKEN_STICKY = new RegExp(`<@&(${UUID})>`, 'y');
export const EVERYONE_TOKEN = '@everyone';

export type MentionSegment =
  | { type: 'text'; value: string }
  | { type: 'user'; id: string }
  | { type: 'role'; id: string }
  | { type: 'everyone' };

export interface MentionSet { userIds: string[]; roleIds: string[]; everyone: boolean }

export const userToken = (id: string) => `<@${id}>`;
export const roleToken = (id: string) => `<@&${id}>`;

const EVERYONE_RE = /(^|[^\w<])@everyone(?![\w])/g;

/** Splits content into text / mention segments. */
export function tokenizeMentions(content: string): MentionSegment[] {
  const re = new RegExp(`<@&(${UUID})>|<@(${UUID})>|(^|[^\\w<])@everyone(?![\\w])`, 'g');
  const out: MentionSegment[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  const pushText = (v: string) => {
    if (!v) return;
    const prev = out[out.length - 1];
    if (prev && prev.type === 'text') prev.value += v; else out.push({ type: 'text', value: v });
  };
  while ((m = re.exec(content)) !== null) {
    if (m[1]) { pushText(content.slice(last, m.index)); out.push({ type: 'role', id: m[1].toLowerCase() }); }
    else if (m[2]) { pushText(content.slice(last, m.index)); out.push({ type: 'user', id: m[2].toLowerCase() }); }
    else { pushText(content.slice(last, m.index) + m[3]); out.push({ type: 'everyone' }); }
    last = m.index + m[0].length;
  }
  pushText(content.slice(last));
  return out;
}

/** Distinct mentioned ids found in content (what gets sent in mentioned_* columns). */
export function extractMentions(content: string): MentionSet {
  const userIds = new Set<string>();
  const roleIds = new Set<string>();
  let everyone = false;
  for (const s of tokenizeMentions(content)) {
    if (s.type === 'user') userIds.add(s.id);
    else if (s.type === 'role') roleIds.add(s.id);
    else if (s.type === 'everyone') everyone = true;
  }
  return { userIds: [...userIds], roleIds: [...roleIds], everyone };
}

export interface MentionMessageLike {
  content: string;
  mentioned_user_ids?: string[] | null;
  mentioned_role_ids?: string[] | null;
  mention_everyone?: boolean | null;
}

/** Does the message ping me (directly, through one of my roles, or @everyone)? */
export function messageMentionsUser(
  message: MentionMessageLike, userId: string, myRoleIds: readonly string[] = [],
): boolean {
  if (!userId) return false;
  if (message.mention_everyone) return true;
  if (message.mentioned_user_ids?.includes(userId)) return true;
  if (message.mentioned_role_ids?.some(r => myRoleIds.includes(r))) return true;
  // Optimistic / not-yet-reloaded rows: fall back to the tokens themselves
  const set = extractMentions(message.content);
  return set.userIds.includes(userId.toLowerCase()) || set.roleIds.some(r => myRoleIds.includes(r));
}

// ── Autocomplete query ───────────────────────────────────────────────────────

export interface MentionQuery { start: number; query: string }

/** `@xyz` immediately before the caret (preceded by start-of-text or whitespace), else null. */
export function findMentionQuery(text: string, caret: number): MentionQuery | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([^\s@<>]{0,32})$/.exec(before);
  if (!m) return null;
  return { start: before.length - m[2].length - 1, query: m[2] };
}

/** Replaces `@query` (from `start` to `caret`) with `insert` followed by a space. */
export function applyMentionCompletion(
  text: string, start: number, caret: number, insert: string,
): { text: string; caret: number } {
  const after = text.slice(caret);
  const tail = after.startsWith(' ') ? after : ` ${after}`;
  const head = `${text.slice(0, start)}${insert}`;
  return { text: `${head}${tail}`, caret: head.length + 1 };
}

export interface MentionCandidate {
  key: string;
  /** User / role id (undefined for @everyone). */
  id?: string;
  kind: 'user' | 'role' | 'everyone';
  /** Name without the leading @ */
  name: string;
  /** Token written in content */
  token: string;
  color?: string | null;
  avatarUrl?: string | null;
}

/** Ranks candidates: prefix matches first, then substring matches; users before roles at equal rank. */
export function filterMentionCandidates(
  candidates: readonly MentionCandidate[], query: string, limit = 8,
): MentionCandidate[] {
  const q = query.toLowerCase();
  const kindRank = { everyone: 0, user: 1, role: 2 } as const;
  const scored: { c: MentionCandidate; score: number }[] = [];
  for (const c of candidates) {
    const n = c.name.toLowerCase();
    const idx = q ? n.indexOf(q) : 0;
    if (idx === -1) continue;
    scored.push({ c, score: (idx === 0 ? 0 : 10) + kindRank[c.kind] });
  }
  scored.sort((a, b) => a.score - b.score || a.c.name.localeCompare(b.c.name));
  return scored.slice(0, limit).map(s => s.c);
}

// ── Display <-> token conversion ─────────────────────────────────────────────

export interface MentionPick { label: string; token: string }

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Converts the composer text (`@Alice`) into content tokens (`<@id>`) using the mentions the user
 * picked from the autocomplete. Longest label first so `@Alice B` wins over `@Alice`. A label only
 * matches when preceded by start/whitespace and not followed by a word character.
 */
export function serializeMentions(text: string, picks: readonly MentionPick[]): string {
  if (picks.length === 0) return text;
  const unique = new Map<string, string>();
  for (const p of picks) unique.set(p.label, p.token);
  const labels = [...unique.keys()].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(^|\\s)(${labels.map(l => escapeRe(`@${l}`)).join('|')})(?![\\w])`, 'g');
  return text.replace(re, (_m, pre: string, full: string) => `${pre}${unique.get(full.slice(1)) ?? full}`);
}

/** Drops picks whose `@label` no longer appears in the text. */
export function prunePicks(text: string, picks: readonly MentionPick[]): MentionPick[] {
  return picks.filter(p => text.includes(`@${p.label}`));
}

export interface MentionResolver {
  user: (id: string) => { name: string } | undefined;
  role: (id: string) => { name: string; color: string | null } | undefined;
}

/** `<@id>` -> `@Name` (unknown => `@unknown`), returning the picks needed to serialize it back. */
export function tokensToDisplay(content: string, resolver: MentionResolver): { text: string; picks: MentionPick[] } {
  const picks: MentionPick[] = [];
  let text = '';
  for (const s of tokenizeMentions(content)) {
    if (s.type === 'text') text += s.value;
    else if (s.type === 'everyone') text += EVERYONE_TOKEN;
    else if (s.type === 'user') {
      const name = resolver.user(s.id)?.name;
      if (name) { text += `@${name}`; picks.push({ label: name, token: userToken(s.id) }); } else text += '@unknown';
    } else {
      const name = resolver.role(s.id)?.name;
      if (name) { text += `@${name}`; picks.push({ label: name, token: roleToken(s.id) }); } else text += '@unknown';
    }
  }
  return { text, picks };
}

/** Plain text rendering of mention tokens (reply excerpts, notifications). */
export function mentionsToPlain(content: string, resolver: MentionResolver): string {
  return tokensToDisplay(content, resolver).text;
}

/** Reset helper kept for tests of the @everyone matcher. */
export const hasEveryone = (content: string) => { EVERYONE_RE.lastIndex = 0; return EVERYONE_RE.test(content); };
