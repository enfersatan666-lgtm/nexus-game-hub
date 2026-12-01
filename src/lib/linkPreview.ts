// Pure logic of the `link-preview` Edge Function: URL normalization, SSRF host checks, HTML meta parsing.
// NO imports and NO Deno / Node APIs: this file runs in Deno (Edge Function) AND in vitest.
// src/lib/linkPreview.ts is a byte-identical copy (a test enforces it): edit both together
// (cp supabase/functions/link-preview/core.ts src/lib/linkPreview.ts).

export const MAX_URL_LENGTH = 2048;
export const MAX_REDIRECTS = 3;
export const FETCH_TIMEOUT_MS = 5000;
export const MAX_BODY_BYTES = 1024 * 1024;
export const TITLE_MAX = 150;
export const DESCRIPTION_MAX = 300;
export const SITE_NAME_MAX = 80;
export const PREVIEW_TTL_MS = 24 * 60 * 60 * 1000;
/** Failed lookups (no usable metadata) are remembered only briefly. */
export const NEGATIVE_TTL_MS = 60 * 60 * 1000;

export interface LinkPreviewData {
  title: string | null;
  description: string | null;
  image_url: string | null;
  site_name: string | null;
}

// ---------------------------------------------------------------------------------------------- IP checks

/**
 * Parses an IPv4 host the way inet_aton / browsers do: 1 to 4 parts, each decimal, 0x-hex or 0-octal, the last
 * part filling the remaining bytes ("2130706433", "0x7f.1", "0177.0.0.1", "127.1"). Returns the 4 octets or null.
 */
export function parseIPv4Loose(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length < 1 || parts.length > 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    let n: number;
    if (/^0x[0-9a-f]*$/i.test(p)) n = p.length === 2 ? 0 : parseInt(p.slice(2), 16);
    else if (/^0[0-7]*$/.test(p)) n = p.length === 1 ? 0 : parseInt(p, 8);
    else if (/^[1-9][0-9]*$/.test(p)) n = parseInt(p, 10);
    else return null;
    if (!Number.isFinite(n)) return null;
    nums.push(n);
  }
  const last = nums[nums.length - 1];
  const head = nums.slice(0, -1);
  if (head.some(n => n > 255)) return null;
  const room = Math.pow(256, 5 - nums.length);
  if (last >= room) return null;
  const octets = head.slice();
  for (let i = nums.length - 1; i < 4; i += 1) {
    const shift = 3 - i;
    octets.push(Math.floor(last / Math.pow(256, shift)) % 256);
  }
  return octets;
}

/** True for every IPv4 range that must never be fetched (private, loopback, link-local, CGNAT, multicast, reserved). */
export function isBlockedIPv4(o: readonly number[]): boolean {
  const [a, b, c] = o;
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // 10/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64/10 CGNAT
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local, incl. 169.254.169.254 metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0/24, TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true; // 6to4 relay
  if (a === 192 && b === 168) return true; // 192.168/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast 224/4, reserved 240/4, broadcast
  return false;
}

/** Parses an IPv6 literal (no brackets, no zone) into 8 groups of 16 bits, or null. Accepts an embedded IPv4 tail. */
export function parseIPv6(input: string): number[] | null {
  if (!input || input.indexOf('%') !== -1) return null;
  let s = input.toLowerCase();
  const lastColon = s.lastIndexOf(':');
  if (lastColon === -1) return null;
  const tail = s.slice(lastColon + 1);
  if (tail.indexOf('.') !== -1) {
    const v4 = parseIPv4Loose(tail);
    if (!v4 || tail.split('.').length !== 4) return null;
    s = `${s.slice(0, lastColon + 1)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const toGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const out: number[] = [];
    for (const g of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const head = toGroups(halves[0]);
  if (!head) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const rest = toGroups(halves[1]);
  if (!rest) return null;
  const missing = 8 - head.length - rest.length;
  if (missing < 1) return null;
  return [...head, ...new Array<number>(missing).fill(0), ...rest];
}

const v4From = (hi: number, lo: number): number[] => [(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255];

/** True for every IPv6 range that must never be fetched, including addresses that embed a blocked IPv4. */
export function isBlockedIPv6(g: readonly number[]): boolean {
  if (g.length !== 8) return true;
  const allZeroTo = (n: number) => g.slice(0, n).every(x => x === 0);
  if (allZeroTo(7) && (g[7] === 0 || g[7] === 1)) return true; // :: and ::1
  if (allZeroTo(5) && g[5] === 0xffff) return isBlockedIPv4(v4From(g[6], g[7])); // ::ffff:a.b.c.d (IPv4-mapped)
  if (allZeroTo(4) && g[4] === 0xffff && g[5] === 0) return isBlockedIPv4(v4From(g[6], g[7])); // ::ffff:0:a.b.c.d (SIIT)
  if (allZeroTo(6)) return true; // ::a.b.c.d deprecated IPv4-compatible
  if (g[0] === 0x64 && g[1] === 0xff9b) {
    if (g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) return isBlockedIPv4(v4From(g[6], g[7])); // NAT64
    return true; // 64:ff9b:1::/48 local-use
  }
  if (g[0] === 0x2002) return true; // 6to4: embeds an IPv4 we cannot vouch for, never needed for public pages
  if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (deprecated)
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

/** True when `address` (an IPv4 or IPv6 literal, as returned by a DNS lookup) is not safe to connect to. */
export function isBlockedIp(address: string): boolean {
  const a = address.trim().replace(/^\[|\]$/g, '');
  if (a.indexOf(':') !== -1) {
    const g = parseIPv6(a);
    return !g || isBlockedIPv6(g);
  }
  const v4 = parseIPv4Loose(a);
  return !v4 || isBlockedIPv4(v4);
}

const BLOCKED_SUFFIXES = [
  '.localhost', '.local', '.localdomain', '.internal', '.lan', '.home', '.corp', '.intranet', '.private', '.home.arpa',
];

/**
 * Host-level SSRF check on the URL's hostname (no DNS): IP literals in any notation, localhost variants,
 * single-label and internal-looking names. DNS answers must additionally be checked with `isBlockedIp`.
 */
export function isBlockedHostname(hostname: string): boolean {
  let h = hostname.trim().toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  h = h.replace(/\.+$/, '');
  if (!h || h.length > 253) return true;
  if (h.indexOf(':') !== -1) return isBlockedIp(h);

  const labels = h.split('.');
  if (labels.some(l => l === '')) return true;
  // The last label being numeric ("127.1", "0x7f000001", "2130706433") means it is an IPv4 literal in disguise
  if (/^(0x[0-9a-f]*|[0-9]+)$/i.test(labels[labels.length - 1])) {
    const v4 = parseIPv4Loose(h);
    return !v4 || isBlockedIPv4(v4);
  }
  if (labels.length < 2) return true; // "localhost", "intranet", "metadata": single-label names
  if (h === 'localhost' || BLOCKED_SUFFIXES.some(s => h.endsWith(s))) return true;
  if (!/^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/.test(h)) return true; // punycode only (the URL parser already converts)
  return false;
}

// ---------------------------------------------------------------------------------------------- URLs

export type UrlCheck = { ok: true; url: string; hostname: string } | { ok: false; reason: string };

/**
 * Validates and normalizes a URL for fetching: http(s) only, no credentials, port 80/443 only, public host,
 * fragment removed, host lower-cased without trailing dot. The result is also the cache key source.
 */
export function checkUrl(raw: unknown): UrlCheck {
  if (typeof raw !== 'string') return { ok: false, reason: 'not_a_string' };
  const text = raw.trim();
  if (!text || text.length > MAX_URL_LENGTH) return { ok: false, reason: 'bad_length' };
  if (!/^https?:\/\//i.test(text)) return { ok: false, reason: 'bad_scheme' };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000- \u007f]/.test(text)) return { ok: false, reason: 'bad_chars' };
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return { ok: false, reason: 'unparseable' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'bad_scheme' };
  if (u.username || u.password) return { ok: false, reason: 'credentials' };
  if (u.port !== '' && u.port !== '80' && u.port !== '443') return { ok: false, reason: 'bad_port' };
  const host = u.hostname.replace(/\.+$/, '');
  if (isBlockedHostname(host)) return { ok: false, reason: 'blocked_host' };
  u.hash = '';
  if (u.hostname !== host) u.hostname = host;
  return { ok: true, url: u.href, hostname: host.toLowerCase() };
}

/** Normalized URL, or null when the URL must not be fetched. */
export function normalizeUrl(raw: unknown): string | null {
  const r = checkUrl(raw);
  return r.ok ? r.url : null;
}

/** Target of a redirect (absolute or relative `Location`), re-validated like any other URL. */
export function resolveRedirect(from: string, location: string): UrlCheck {
  let next: string;
  try {
    next = new URL(location, from).href;
  } catch {
    return { ok: false, reason: 'bad_redirect' };
  }
  return checkUrl(next);
}

export const isRedirectStatus = (status: number): boolean => status === 301 || status === 302 || status === 303 || status === 307 || status === 308;

export function isHtmlContentType(contentType: string | null | undefined): boolean {
  return /^\s*text\/html\s*(;|$)/i.test(contentType ?? '');
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

/** Whether a cached row is still usable. Rows without any metadata expire sooner. */
export function isCacheFresh(fetchedAt: string | number | Date, hasData: boolean, now: number = Date.now()): boolean {
  const t = new Date(fetchedAt).getTime();
  if (!Number.isFinite(t)) return false;
  return now - t < (hasData ? PREVIEW_TTL_MS : NEGATIVE_TTL_MS) && now >= t - 60_000;
}

// ---------------------------------------------------------------------------------------------- HTML

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“',
  rdquo: '”', laquo: '«', raquo: '»', bull: '•', middot: '·', euro: '€',
  pound: '£', yen: '¥', cent: '¢', deg: '°', times: '×', divide: '÷',
  eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', uuml: 'ü', ouml: 'ö',
  auml: 'ä', szlig: 'ß', ntilde: 'ñ', iexcl: '¡', iquest: '¿', larr: '←', rarr: '→',
};

/** Decodes named (common subset), decimal and hexadecimal entities. Single pass: "&amp;lt;" becomes "&lt;". */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,31});/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '';
      return String.fromCodePoint(code);
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named === undefined ? whole : named;
  });
}

/** Entities decoded, control / bidi / zero-width characters removed, whitespace collapsed, truncated with "…". */
export function cleanText(value: string | null | undefined, max: number): string | null {
  if (!value) return null;
  const cleaned = decodeEntities(value)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  const chars = Array.from(cleaned);
  return chars.length <= max ? cleaned : `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}

const MAX_TAG_LENGTH = 4096;
const MAX_WASTED_SCAN = 8 * 1024 * 1024;

/** Attributes of one tag (lower-cased names, entities NOT decoded). Input is bounded by MAX_TAG_LENGTH. */
export function parseAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    const name = m[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
}

interface ScannedTag { name: string; attrs: string; end: number }

/** Reads the tag starting at `html[start] === '<'`, honouring quoted attribute values. Bounded work per tag. */
function readTag(html: string, start: number): ScannedTag | null {
  const m = /^<([a-zA-Z][a-zA-Z0-9:-]*)/.exec(html.slice(start, start + 40));
  if (!m) return null;
  const name = m[1].toLowerCase();
  const attrStart = start + m[0].length;
  const limit = Math.min(html.length, start + MAX_TAG_LENGTH);
  let quote = '';
  let j = attrStart;
  for (; j < limit; j += 1) {
    const ch = html[j];
    if (quote) { if (ch === quote) quote = ''; } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '>') return { name, attrs: html.slice(attrStart, j), end: j + 1 };
  }
  return null;
}

export interface RawMeta {
  meta: Record<string, string>; // lower-cased property / name -> first content (raw)
  title: string | null; // raw <title> text
}

/** Single linear pass over the markup collecting <meta> and <title>; comments, <script> and <style> are skipped. */
export function scanHead(html: string): RawMeta {
  const meta: Record<string, string> = {};
  let title: string | null = null;
  let i = 0;
  let wasted = 0;
  const n = html.length;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    if (html.startsWith('<!--', lt)) {
      const e = html.indexOf('-->', lt + 4);
      i = e === -1 ? n : e + 3;
      continue;
    }
    const tag = readTag(html, lt);
    if (!tag) {
      // Unterminated / hostile markup: every failed attempt may scan MAX_TAG_LENGTH characters, so cap the total
      wasted += MAX_TAG_LENGTH;
      if (wasted > MAX_WASTED_SCAN) break;
      i = lt + 1;
      continue;
    }
    i = tag.end;
    if (tag.name === 'script' || tag.name === 'style') {
      const closer = tag.name === 'script' ? /<\/script/gi : /<\/style/gi;
      closer.lastIndex = i;
      const found = closer.exec(html);
      i = found ? found.index : n;
      continue;
    }
    if (tag.name === 'meta') {
      const a = parseAttributes(tag.attrs);
      const key = (a.property ?? a.name ?? '').trim().toLowerCase();
      if (key && a.content !== undefined && !(key in meta)) meta[key] = a.content;
    } else if (tag.name === 'title' && title === null) {
      const close = html.slice(i, i + 2000).search(/<\/title/i);
      title = html.slice(i, close === -1 ? i + 500 : i + close);
    } else if (tag.name === 'body') {
      // Metadata lives in <head>; keep scanning a little in case of sloppy markup, but stop once we have enough
      if (meta['og:title'] || title) break;
    }
  }
  return { meta, title };
}

function toHttpsImage(value: string | undefined, base: string): string | null {
  if (!value) return null;
  const raw = decodeEntities(value).trim();
  if (!raw || raw.length > MAX_URL_LENGTH) return null;
  let u: URL;
  try {
    u = new URL(raw, base);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  if (u.port !== '' && u.port !== '443') return null;
  if (isBlockedHostname(u.hostname)) return null;
  u.hash = '';
  return u.href.length <= MAX_URL_LENGTH ? u.href : null;
}

/** Extracts the preview fields from HTML. `finalUrl` (the URL after redirects) resolves relative image URLs. */
export function parseHtmlMeta(html: string, finalUrl: string): LinkPreviewData | null {
  const { meta, title: titleTag } = scanHead(html);
  const pick = (...keys: string[]): string | undefined => {
    for (const k of keys) if (meta[k] !== undefined && meta[k].trim() !== '') return meta[k];
    return undefined;
  };
  const title = cleanText(pick('og:title', 'twitter:title') ?? titleTag ?? undefined, TITLE_MAX);
  const description = cleanText(pick('og:description', 'twitter:description', 'description'), DESCRIPTION_MAX);
  const image = toHttpsImage(pick('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'), finalUrl);
  if (!title && !description && !image) return null;
  let host = '';
  try { host = new URL(finalUrl).hostname.replace(/^www\./, ''); } catch { /* ignore */ }
  const site = cleanText(pick('og:site_name', 'application-name'), SITE_NAME_MAX) ?? (host || null);
  return { title, description, image_url: image, site_name: site };
}

/** Charset label from a Content-Type header ("text/html; charset=ISO-8859-1"), or null. */
export function charsetFromContentType(contentType: string | null | undefined): string | null {
  const m = /charset\s*=\s*["']?([A-Za-z0-9_.:-]{1,40})/i.exec(contentType ?? '');
  return m ? m[1].toLowerCase() : null;
}

/** Charset declared by <meta charset> / http-equiv in the first bytes (given as a latin1 string), or null. */
export function charsetFromHtml(prefix: string): string | null {
  const m = /<meta[^>]+charset\s*=\s*["']?\s*([A-Za-z0-9_.:-]{1,40})/i.exec(prefix.slice(0, 2048));
  return m ? m[1].toLowerCase() : null;
}
