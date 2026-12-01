import type { Profile, ProfileLink } from '@/types/database';

/** Optional profile columns added by migration 0004 (docs/schema-0004.md). All optional so old rows still type-check. */
export interface RichProfileFields {
  activity?: string | null;
  accent_color?: string | null;
  links?: unknown;
  badges?: unknown;
}
export type RichProfile = Profile & RichProfileFields;

export const MAX_LINKS = 4;
export const LINK_LABEL_MAX = 32;
export const LINK_URL_MAX = 300;
export const ACTIVITY_MAX = 64;

// ---------------------------------------------------------------- accent color

const HEX6 = /^#[0-9a-f]{6}$/i;

export function isValidAccent(value: unknown): value is string {
  return typeof value === 'string' && HEX6.test(value);
}

/** "2EE6D0", "#2EE6D0 " -> "#2ee6d0". Returns null when it is not a 6-digit hex colour. Empty input -> null. */
export function normalizeAccent(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const withHash = t.startsWith('#') ? t : `#${t}`;
  return HEX6.test(withHash) ? withHash.toLowerCase() : null;
}

/** Accent to render for a stored value: anything that is not a valid #rrggbb is ignored. */
export function safeAccent(value: unknown): string | null {
  return isValidAccent(value) ? value.toLowerCase() : null;
}

export const ACCENT_PRESETS: { value: string; label: string }[] = [
  { value: '#2ee6d0', label: 'Neon teal' },
  { value: '#8b5cf6', label: 'Violet' },
  { value: '#3b82f6', label: 'Blue' },
  { value: '#22c55e', label: 'Green' },
  { value: '#eab308', label: 'Amber' },
  { value: '#f97316', label: 'Orange' },
  { value: '#ef4444', label: 'Red' },
  { value: '#ec4899', label: 'Pink' },
];

// ---------------------------------------------------------------- links

const SCHEME = /^[a-z][a-z0-9+.-]*:(\/\/|[^0-9])/i;
const HOSTNAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

/**
 * Normalises a user-typed link to a canonical https URL, or returns null.
 * "example.com/me" -> "https://example.com/me". http:, javascript:, data:, credentials in the URL, hosts without a dot are refused.
 */
export function normalizeLinkUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t || t.length > LINK_URL_MAX || /\s/.test(t)) return null;
  const hasScheme = SCHEME.test(t);
  if (hasScheme && !/^https:\/\//i.test(t)) return null;
  let u: URL;
  try { u = new URL(hasScheme ? t : `https://${t}`); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  if (!HOSTNAME.test(u.hostname)) return null;
  const href = u.toString();
  return href.length <= LINK_URL_MAX ? href : null;
}

/** Replaces C0 control characters and DEL with `with`. */
export function stripControl(raw: string, replacement = ''): string {
  let out = '';
  for (const ch of raw) {
    const c = ch.charCodeAt(0);
    out += c < 32 || c === 127 ? replacement : ch;
  }
  return out;
}

export function normalizeLinkLabel(raw: string): string {
  return stripControl(raw).replace(/\s+/g, ' ').trim().slice(0, LINK_LABEL_MAX);
}

export interface LinkDraft { label: string; url: string }

/** Validates the editor rows. Fully empty rows are dropped. Label defaults to the host. */
export function validateLinkDrafts(drafts: LinkDraft[]): { links: ProfileLink[]; error: string | null } {
  const links: ProfileLink[] = [];
  const rows = drafts.filter(d => d.label.trim() || d.url.trim());
  if (rows.length > MAX_LINKS) return { links: [], error: `You can add up to ${MAX_LINKS} links.` };
  for (const [i, d] of rows.entries()) {
    const url = normalizeLinkUrl(d.url);
    if (!url) return { links: [], error: `Link ${i + 1}: enter a valid https:// address.` };
    const label = normalizeLinkLabel(d.label) || linkHost(url);
    links.push({ label: label.slice(0, LINK_LABEL_MAX), url });
  }
  return { links, error: null };
}

export function linkHost(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

/** Tolerant reader for the `links` jsonb column: drops anything malformed or non-https, caps at 4. */
export function parseStoredLinks(raw: unknown): ProfileLink[] {
  if (!Array.isArray(raw)) return [];
  const out: ProfileLink[] = [];
  for (const item of raw) {
    if (out.length >= MAX_LINKS) break;
    if (typeof item !== 'object' || item === null) continue;
    const { label, url } = item as Record<string, unknown>;
    if (typeof url !== 'string') continue;
    const safe = normalizeLinkUrl(url);
    if (!safe) continue;
    const text = typeof label === 'string' ? normalizeLinkLabel(label) : '';
    out.push({ label: text || linkHost(safe), url: safe });
  }
  return out;
}

export function sameLinks(a: ProfileLink[], b: ProfileLink[]): boolean {
  return a.length === b.length && a.every((l, i) => l.label === b[i].label && l.url === b[i].url);
}

// ---------------------------------------------------------------- activity

export const ACTIVITY_PRESETS = ['Playing', 'Listening to', 'Watching', 'Studying'] as const;

/** Trims, collapses whitespace, strips control characters, caps at 64. Empty -> null. */
export function normalizeActivity(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const t = stripControl(raw, ' ').replace(/\s+/g, ' ').trim().slice(0, ACTIVITY_MAX).trim();
  return t || null;
}

// ---------------------------------------------------------------- badges

export type BadgeKey = 'founder' | 'supporter' | 'plus' | 'pro' | 'bug_hunter';

export const BADGE_META: Record<BadgeKey, { label: string; className: string }> = {
  founder: { label: 'Founder', className: 'border-nexus-yellow/50 bg-nexus-yellow/10 text-nexus-yellow' },
  supporter: { label: 'Supporter', className: 'border-nexus-green/50 bg-nexus-green/10 text-nexus-green' },
  plus: { label: 'Plus', className: 'border-primary/50 bg-primary/10 text-primary' },
  pro: { label: 'Pro', className: 'border-nexus-violet/50 bg-nexus-violet/10 text-nexus-violet' },
  bug_hunter: { label: 'Bug hunter', className: 'border-nexus-red/50 bg-nexus-red/10 text-nexus-red' },
};

const BADGE_ORDER = Object.keys(BADGE_META) as BadgeKey[];

/** Known badges only (unknown keys ignored), de-duplicated, in a stable display order. */
export function knownBadges(raw: unknown): BadgeKey[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set(raw.filter((k): k is string => typeof k === 'string'));
  return BADGE_ORDER.filter(k => set.has(k));
}
