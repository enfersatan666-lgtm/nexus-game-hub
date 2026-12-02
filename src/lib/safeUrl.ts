/**
 * URL guards for every value that comes from the database or from other users (avatars, banners, attachment
 * links, redirects). The rule is "refuse by default": anything that is not clearly what we expect becomes null.
 * Pure functions, no React, no network (tested in safeUrl.test.ts).
 */

export const MAX_URL_LENGTH = 2048;
const ATTACHMENT_PATH_PREFIX = '/storage/v1/object/public/attachments/';

function parse(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_URL_LENGTH) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f\s]/.test(raw)) return null;
  try { return new URL(raw); } catch { return null; }
}

/** Absolute https URL without credentials, or null (javascript:, data:, http:, file:, blob:, relative... all refused). */
export function safeHttpsUrl(raw: unknown): string | null {
  const u = parse(raw);
  if (!u || u.protocol !== 'https:' || u.username || u.password) return null;
  return u.href;
}

/** https URL, or a URL of our own Supabase project (which is plain http on a local dev stack). For images uploaded through the app. */
export function safeMediaUrl(raw: unknown, origin: string | null = supabaseOrigin()): string | null {
  const https = safeHttpsUrl(raw);
  if (https) return https;
  const u = parse(raw);
  return u && origin && u.origin === origin && !u.username && !u.password ? u.href : null;
}

/** Origin of the configured Supabase project (the only host attachments may come from), or null when unknown. */
export function supabaseOrigin(): string | null {
  try {
    const raw = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    return raw ? new URL(raw).origin : null;
  } catch {
    return null;
  }
}

/**
 * Attachment URL accepted for rendering: it must point at our own public `attachments` bucket. A member can insert any
 * string in message_attachments.url, so without this check an `<a href>` could carry `javascript:` or a tracking host.
 * `origin` is injectable for tests; without a configured origin only https is accepted.
 */
export function safeAttachmentUrl(raw: unknown, origin: string | null = supabaseOrigin()): string | null {
  const u = parse(raw);
  if (!u || u.username || u.password) return null;
  if (origin ? u.origin !== origin : u.protocol !== 'https:') return null;
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (!u.pathname.startsWith(ATTACHMENT_PATH_PREFIX) || u.pathname.includes('..')) return null;
  return u.href;
}

/** `url("…")` value for a CSS declaration, or null. The URL is re-serialised and quoted, so it cannot close the url(). */
export function cssUrl(raw: unknown): string | null {
  const href = safeHttpsUrl(raw);
  if (!href) return null;
  return `url("${href.replace(/["\\()'\n\r]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)}")`;
}

/**
 * Same-origin path for a post-login redirect: starts with a single "/", no scheme, no "//", no backslash, no control
 * characters. Anything else gives `fallback`.
 */
export function safeRedirectPath(raw: unknown, fallback = '/channels'): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 512) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f\\]/.test(raw)) return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//')) return fallback;
  try {
    const u = new URL(raw, 'http://nexus.invalid');
    if (u.origin !== 'http://nexus.invalid') return fallback;
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return fallback;
  }
}
