/**
 * Pure billing logic shared by the app (tests) and the Supabase Edge Functions.
 * IMPORTANT: this file is kept BYTE-IDENTICAL with supabase/functions/_shared/billingCore.ts
 * (a test enforces it). No imports, no Deno / browser specific APIs except Web Crypto (globalThis.crypto).
 */

export type PaidTier = 'plus' | 'pro';

export const PLAN_PRICE_EUR: Record<PaidTier, number> = { plus: 5, pro: 10 };

export interface PriceMap {
  plus?: string | null;
  pro?: string | null;
}

export function isPaidTier(value: unknown): value is PaidTier {
  return value === 'plus' || value === 'pro';
}

/** Tier for a Stripe price id. Only ever derived from server-side configuration, never from client input. */
export function tierFromPriceId(priceId: unknown, prices: PriceMap): PaidTier | null {
  if (typeof priceId !== 'string' || priceId === '') return null;
  if (prices.plus && priceId === prices.plus) return 'plus';
  if (prices.pro && priceId === prices.pro) return 'pro';
  return null;
}

/** Statuses for which the user should currently enjoy the paid features (informational; the DB trigger decides). */
export function isActiveStatus(status: unknown): boolean {
  return status === 'active' || status === 'trialing';
}

/** Parse `t=123,v1=abc,v1=def` into a timestamp and the list of v1 signatures. */
export function parseStripeSignatureHeader(header: string | null | undefined): { timestamp: number; signatures: string[] } | null {
  if (!header) return null;
  let timestamp = NaN;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key === 't') timestamp = Number(value);
    else if (key === 'v1' && /^[0-9a-f]+$/i.test(value)) signatures.push(value.toLowerCase());
  }
  if (!Number.isFinite(timestamp) || signatures.length === 0) return null;
  return { timestamp, signatures };
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

/** HMAC-SHA256 hex digest (Web Crypto). */
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

/** Constant-time string comparison (length difference is not secret: signatures have a fixed length). */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const STRIPE_TOLERANCE_SECONDS = 300;

export type SignatureResult = { ok: true } | { ok: false; reason: 'missing_header' | 'malformed_header' | 'timestamp_out_of_tolerance' | 'no_match' | 'no_secret' };

/** Verify a Stripe-Signature header over `${t}.${rawBody}`. `nowSeconds` is injectable for tests. */
export async function verifyStripeSignature(
  rawBody: string,
  header: string | null | undefined,
  secret: string | null | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  toleranceSeconds: number = STRIPE_TOLERANCE_SECONDS,
): Promise<SignatureResult> {
  if (!secret) return { ok: false, reason: 'no_secret' };
  if (!header) return { ok: false, reason: 'missing_header' };
  const parsed = parseStripeSignatureHeader(header);
  if (!parsed) return { ok: false, reason: 'malformed_header' };
  if (Math.abs(nowSeconds - parsed.timestamp) > toleranceSeconds) return { ok: false, reason: 'timestamp_out_of_tolerance' };
  const expected = await hmacSha256Hex(secret, `${parsed.timestamp}.${rawBody}`);
  let match = false;
  for (const candidate of parsed.signatures) {
    if (timingSafeEqual(expected, candidate)) match = true; // no early exit
  }
  return match ? { ok: true } : { ok: false, reason: 'no_match' };
}

/** Encode a nested object the way Stripe expects (application/x-www-form-urlencoded with bracket keys). */
export function encodeStripeForm(data: Record<string, unknown>): string {
  const pairs: string[] = [];
  const walk = (prefix: string, value: unknown) => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) value.forEach((v, i) => walk(`${prefix}[${i}]`, v));
    else if (typeof value === 'object') for (const [k, v] of Object.entries(value as Record<string, unknown>)) walk(`${prefix}[${k}]`, v);
    else pairs.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(value))}`);
  };
  for (const [k, v] of Object.entries(data)) walk(k, v);
  return pairs.join('&');
}

/** Fixed app origins allowed to call the functions from a browser / the Tauri shell. */
export const STATIC_ALLOWED_ORIGINS: readonly string[] = [
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'http://localhost:8080',
];

/** Origin to echo back in Access-Control-Allow-Origin, or null if it is not allowed. */
export function resolveCorsOrigin(origin: string | null | undefined, siteUrl: string | null | undefined): string | null {
  if (!origin) return null;
  const site = siteUrl ? siteUrl.replace(/\/+$/, '') : null;
  if (STATIC_ALLOWED_ORIGINS.includes(origin)) return origin;
  if (site && origin === site) return origin;
  return null;
}

/** Strip trailing slashes; returns null unless it is an http(s) URL. */
export function normalizeSiteUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().replace(/\/+$/, '');
  return /^https?:\/\/[^\s/]+/i.test(trimmed) ? trimmed : null;
}

/** Validate the checkout request body. Only the tier is accepted from the client. */
export function parseCheckoutBody(body: unknown): { tier: PaidTier } | null {
  if (!body || typeof body !== 'object') return null;
  const tier = (body as { tier?: unknown }).tier;
  return isPaidTier(tier) ? { tier } : null;
}

export interface SubscriptionRow {
  user_id: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string;
  tier: PaidTier;
  status: string;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  updated_at: string;
}

interface StripeSubscriptionLike {
  id?: unknown;
  customer?: unknown;
  status?: unknown;
  current_period_end?: unknown;
  cancel_at_period_end?: unknown;
  items?: { data?: Array<{ price?: { id?: unknown } | null; current_period_end?: unknown }> };
  metadata?: Record<string, unknown> | null;
}

function idOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string') return (value as { id: string }).id;
  return null;
}

/** First subscription item whose price maps to a known tier. */
export function tierFromSubscription(sub: StripeSubscriptionLike, prices: PriceMap): PaidTier | null {
  for (const item of sub.items?.data ?? []) {
    const tier = tierFromPriceId(item?.price?.id, prices);
    if (tier) return tier;
  }
  return null;
}

/** Map a Stripe subscription object to a `subscriptions` row. Returns null if it cannot be mapped safely. */
export function subscriptionToRow(
  sub: StripeSubscriptionLike,
  prices: PriceMap,
  userId: string | null,
  nowIso: string = new Date().toISOString(),
): SubscriptionRow | null {
  const id = typeof sub.id === 'string' ? sub.id : null;
  const tier = tierFromSubscription(sub, prices);
  if (!id || !tier || !userId || typeof sub.status !== 'string') return null;
  // Newer Stripe API versions moved current_period_end onto the subscription items.
  const rawEnd = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
  const end = typeof rawEnd === 'number' && Number.isFinite(rawEnd) ? new Date(rawEnd * 1000).toISOString() : null;
  return {
    user_id: userId,
    stripe_customer_id: idOf(sub.customer),
    stripe_subscription_id: id,
    tier,
    status: sub.status,
    current_period_end: end,
    cancel_at_period_end: sub.cancel_at_period_end === true,
    updated_at: nowIso,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}
