// Link preview for chat messages. verify_jwt: true (deployed by default; do NOT pass --no-verify-jwt).
// Body: { url: string }  ->  { title, description, image_url, site_name } | null
//
// SSRF defences (all pure logic lives in ./core.ts and is unit-tested through src/lib/linkPreview.ts):
//  - http/https only, ports 80/443 only, no credentials in the URL
//  - host checked as a literal (any IPv4 notation, IPv6, localhost variants) AND every DNS answer is checked
//  - redirects handled manually (max 3) and every hop is re-validated the same way
//  - 5 s overall timeout, 1 MB body cap, content-type must be text/html
// Residual risk: DNS rebinding between our lookup and fetch()'s own lookup (Deno cannot pin the resolved address).
// Abuse limits: every cache MISS costs one outbound fetch, so each user gets 20 misses / minute and 300 / day
// (public.link_preview_take, migration 0004). Cache hits are free. Over the limit -> HTTP 429.
// Results (also "nothing found") are cached in public.link_previews through the service role; the table is
// not readable by clients (it lists every URL ever previewed).
import { handlePreflight } from '../_shared/cors.ts';
import { fail, json, logError } from '../_shared/errors.ts';
import { adminClient, userFromRequest } from '../_shared/supabaseAdmin.ts';
import {
  FETCH_TIMEOUT_MS, MAX_BODY_BYTES, MAX_REDIRECTS, charsetFromContentType, charsetFromHtml, checkUrl, isBlockedIp,
  isCacheFresh, isHtmlContentType, isRedirectStatus, parseHtmlMeta, resolveRedirect, sha256Hex,
  type LinkPreviewData,
} from './core.ts';

const USER_AGENT = 'NexusLinkPreview/1.0 (link preview bot; +https://github.com)';

class Refused extends Error {}

/** A and AAAA records of a host. Deno.resolveDns first; DNS-over-HTTPS when the runtime does not offer it. */
async function lookup(hostname: string): Promise<string[]> {
  const out: string[] = [];
  const denoDns = (Deno as unknown as { resolveDns?: (h: string, t: string) => Promise<string[]> }).resolveDns;
  if (typeof denoDns === 'function') {
    for (const type of ['A', 'AAAA']) {
      try {
        out.push(...(await denoDns.call(Deno, hostname, type)));
      } catch (err) {
        const name = (err as { name?: string })?.name;
        if (name === 'NotFound' || name === 'NotFoundError') continue; // no record of this type
        throw err;
      }
    }
    return out;
  }
  for (const [type, code] of [['A', 1], ['AAAA', 28]] as const) {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${type}`, {
      headers: { Accept: 'application/dns-json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`doh ${res.status}`);
    const body = (await res.json()) as { Answer?: { type: number; data: string }[] };
    for (const a of body.Answer ?? []) if (a.type === code) out.push(a.data);
  }
  return out;
}

const IP_LITERAL = /^(\[.*\]|[0-9.]+|[0-9a-f:]+)$/i;

/** Throws Refused unless every address the host resolves to is public. */
async function assertPublicHost(hostname: string): Promise<void> {
  if (IP_LITERAL.test(hostname)) {
    if (isBlockedIp(hostname)) throw new Refused('blocked ip');
    return; // a public IP literal needs no lookup
  }
  const addresses = await lookup(hostname);
  if (addresses.length === 0) throw new Refused('no dns records');
  if (addresses.some(isBlockedIp)) throw new Refused('blocked dns answer');
}

async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < max) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    const room = max - total;
    chunks.push(value.length > room ? value.subarray(0, room) : value);
    total += Math.min(value.length, room);
  }
  await reader.cancel().catch(() => undefined);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { bytes.set(c, offset); offset += c.length; }
  return bytes;
}

function decode(bytes: Uint8Array, contentType: string | null): string {
  const sniff = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
  const label = charsetFromContentType(contentType) ?? charsetFromHtml(sniff) ?? 'utf-8';
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/** Fetches the page following at most MAX_REDIRECTS redirects, re-validating every hop. Returns null for non-HTML. */
async function fetchHtml(startUrl: string): Promise<{ html: string; finalUrl: string } | null> {
  const deadline = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const check = checkUrl(current);
    if (!check.ok) throw new Refused(check.reason);
    await assertPublicHost(check.hostname);

    const res = await fetch(check.url, {
      method: 'GET',
      redirect: 'manual',
      signal: deadline,
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html;q=1.0,*/*;q=0.1', 'Accept-Language': 'en' },
    });

    if (isRedirectStatus(res.status)) {
      await res.body?.cancel().catch(() => undefined);
      const location = res.headers.get('location');
      if (!location) return null;
      const next = resolveRedirect(check.url, location);
      if (!next.ok) throw new Refused(next.reason);
      current = next.url;
      continue;
    }
    if (!res.ok) { await res.body?.cancel().catch(() => undefined); return null; }
    const contentType = res.headers.get('content-type');
    if (!isHtmlContentType(contentType)) { await res.body?.cancel().catch(() => undefined); return null; }
    const declared = Number(res.headers.get('content-length') ?? '0');
    if (declared > MAX_BODY_BYTES * 20) { await res.body?.cancel().catch(() => undefined); return null; } // absurd size: skip early
    const bytes = await readCapped(res, MAX_BODY_BYTES);
    return { html: decode(bytes, contentType), finalUrl: check.url };
  }
  throw new Refused('too many redirects');
}

const hasData = (p: LinkPreviewData | null): boolean => !!p && !!(p.title || p.description || p.image_url);

Deno.serve(async (req: Request) => {
  const pre = handlePreflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return fail(req, 405, 'method_not_allowed', 'Use POST.');

  try {
    const admin = adminClient();
    // verify_jwt also lets the public anon key through: require a real signed-in user.
    const user = await userFromRequest(req, admin);
    if (!user) return fail(req, 401, 'unauthorized', 'Please sign in again.');

    let body: { url?: unknown } = {};
    try { body = (await req.json()) as { url?: unknown }; } catch { /* handled below */ }
    const check = checkUrl(body.url);
    if (!check.ok) return fail(req, 400, 'invalid_url', 'This link cannot be previewed.');

    const hash = await sha256Hex(check.url);
    const { data: cached } = await admin
      .from('link_previews')
      .select('title, description, image_url, site_name, fetched_at')
      .eq('url_hash', hash)
      .maybeSingle();
    if (cached) {
      const row: LinkPreviewData = {
        title: cached.title, description: cached.description, image_url: cached.image_url, site_name: cached.site_name,
      };
      if (isCacheFresh(cached.fetched_at, hasData(row))) return json(req, hasData(row) ? row : null);
    }

    const { data: allowed, error: quotaErr } = await admin.rpc('link_preview_take', { p_user: user.id });
    if (quotaErr) throw new Error(`quota check failed: ${quotaErr.message}`);   // fail closed: no quota, no outbound fetch
    if (allowed !== true) return fail(req, 429, 'rate_limited', 'Too many link previews. Try again in a minute.');

    let preview: LinkPreviewData | null = null;
    try {
      const page = await fetchHtml(check.url);
      preview = page ? parseHtmlMeta(page.html, page.finalUrl) : null;
    } catch (err) {
      if (!(err instanceof Refused)) logError('link-preview', err); // refusals are expected, not errors
      preview = null;
    }

    const { error } = await admin.from('link_previews').upsert({
      url_hash: hash,
      url: check.url,
      title: preview?.title ?? null,
      description: preview?.description ?? null,
      image_url: preview?.image_url ?? null,
      site_name: preview?.site_name ?? null,
      fetched_at: new Date().toISOString(),
    });
    if (error) logError('link-preview', error);

    return json(req, preview);
  } catch (err) {
    logError('link-preview', err);
    return fail(req, 500, 'preview_failed', 'Could not load the preview.');
  }
});
