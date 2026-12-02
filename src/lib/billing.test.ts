import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  encodeStripeForm, isUuid, normalizeSiteUrl, parseCheckoutBody, parseStripeSignatureHeader, resolveCorsOrigin,
  subscriptionToRow, tierFromPriceId, timingSafeEqual, verifyStripeSignature,
} from './billing';

const prices = { plus: 'price_plus', pro: 'price_pro' };
const UID = '123e4567-e89b-12d3-a456-426614174000';

describe('shared billing core', () => {
  it('src/lib/billing.ts and supabase/functions/_shared/billingCore.ts are byte-identical', () => {
    const a = readFileSync(path.resolve(__dirname, 'billing.ts'));
    const b = readFileSync(path.resolve(__dirname, '../../supabase/functions/_shared/billingCore.ts'));
    expect(a.equals(b)).toBe(true);
  });
});

describe('tierFromPriceId', () => {
  it('maps configured prices only', () => {
    expect(tierFromPriceId('price_plus', prices)).toBe('plus');
    expect(tierFromPriceId('price_pro', prices)).toBe('pro');
    expect(tierFromPriceId('price_other', prices)).toBeNull();
    expect(tierFromPriceId(undefined, prices)).toBeNull();
    expect(tierFromPriceId('', { plus: '', pro: '' })).toBeNull();
    expect(tierFromPriceId('price_plus', {})).toBeNull();
  });
});

describe('verifyStripeSignature', () => {
  const secret = 'whsec_test';
  const body = '{"id":"evt_1"}';
  const now = 1_700_000_000;
  const sign = (t: number, b = body, s = secret) => createHmac('sha256', s).update(`${t}.${b}`).digest('hex');

  it('accepts a valid signature', async () => {
    expect(await verifyStripeSignature(body, `t=${now},v1=${sign(now)}`, secret, now)).toEqual({ ok: true });
  });
  it('accepts when one of several v1 signatures matches', async () => {
    expect((await verifyStripeSignature(body, `t=${now},v1=${'0'.repeat(64)},v1=${sign(now)}`, secret, now)).ok).toBe(true);
  });
  it('rejects a tampered body, wrong secret and bad headers', async () => {
    expect((await verifyStripeSignature(body + ' ', `t=${now},v1=${sign(now)}`, secret, now)).ok).toBe(false);
    expect((await verifyStripeSignature(body, `t=${now},v1=${sign(now, body, 'other')}`, secret, now)).ok).toBe(false);
    expect(await verifyStripeSignature(body, null, secret, now)).toEqual({ ok: false, reason: 'missing_header' });
    expect(await verifyStripeSignature(body, 'garbage', secret, now)).toEqual({ ok: false, reason: 'malformed_header' });
    expect(await verifyStripeSignature(body, `t=${now},v1=${sign(now)}`, '', now)).toEqual({ ok: false, reason: 'no_secret' });
  });
  it('enforces the 5 minute tolerance', async () => {
    const header = `t=${now},v1=${sign(now)}`;
    expect((await verifyStripeSignature(body, header, secret, now + 299)).ok).toBe(true);
    expect(await verifyStripeSignature(body, header, secret, now + 301)).toEqual({ ok: false, reason: 'timestamp_out_of_tolerance' });
    expect((await verifyStripeSignature(body, header, secret, now - 301)).ok).toBe(false);
  });
  it('parses header parts', () => {
    expect(parseStripeSignatureHeader('t=5,v1=ab,v0=cd,v1=EF')).toEqual({ timestamp: 5, signatures: ['ab', 'ef'] });
    expect(parseStripeSignatureHeader('v1=ab')).toBeNull();
  });
  it('compares in a length-safe way', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('subscriptionToRow', () => {
  const sub = {
    id: 'sub_1', customer: 'cus_1', status: 'active', cancel_at_period_end: true,
    current_period_end: 1_800_000_000, items: { data: [{ price: { id: 'price_pro' } }] },
  };
  it('maps a subscription, deriving the tier from the price', () => {
    const row = subscriptionToRow({ ...sub, metadata: { tier: 'plus' } }, prices, UID, '2026-01-01T00:00:00.000Z');
    expect(row).toMatchObject({ user_id: UID, stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', tier: 'pro', status: 'active', cancel_at_period_end: true });
    expect(row?.current_period_end).toBe(new Date(1_800_000_000 * 1000).toISOString());
  });
  it('reads the period end from the item on newer API versions', () => {
    const row = subscriptionToRow({ ...sub, current_period_end: undefined, items: { data: [{ price: { id: 'price_plus' }, current_period_end: 1_800_000_000 }] } }, prices, UID);
    expect(row?.tier).toBe('plus');
    expect(row?.current_period_end).not.toBeNull();
  });
  it('refuses unknown prices and missing users', () => {
    expect(subscriptionToRow({ ...sub, items: { data: [{ price: { id: 'price_x' } }] } }, prices, UID)).toBeNull();
    expect(subscriptionToRow(sub, prices, null)).toBeNull();
  });
});

describe('helpers', () => {
  it('encodes nested Stripe form data', () => {
    expect(decodeURIComponent(encodeStripeForm({ mode: 'subscription', line_items: [{ price: 'p', quantity: 1 }], automatic_tax: { enabled: false }, skip: undefined })))
      .toBe('mode=subscription&line_items[0][price]=p&line_items[0][quantity]=1&automatic_tax[enabled]=false');
  });
  it('validates the checkout body', () => {
    expect(parseCheckoutBody({ tier: 'plus' })).toEqual({ tier: 'plus' });
    expect(parseCheckoutBody({ tier: 'free' })).toBeNull();
    expect(parseCheckoutBody(null)).toBeNull();
  });
  it('resolves CORS origins', () => {
    expect(resolveCorsOrigin('tauri://localhost', null)).toBe('tauri://localhost');
    expect(resolveCorsOrigin('https://app.example.com', 'https://app.example.com/')).toBe('https://app.example.com');
    expect(resolveCorsOrigin('https://evil.example', 'https://app.example.com')).toBeNull();
    expect(resolveCorsOrigin(null, null)).toBeNull();
  });
  it('normalizes SITE_URL and validates uuids', () => {
    expect(normalizeSiteUrl('https://a.b/')).toBe('https://a.b');
    expect(normalizeSiteUrl('javascript:alert(1)')).toBeNull();
    expect(isUuid(UID)).toBe(true);
    expect(isUuid('nope')).toBe(false);
  });
});
