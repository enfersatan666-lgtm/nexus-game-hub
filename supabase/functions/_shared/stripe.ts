import { encodeStripeForm, type PriceMap } from './billingCore.ts';

const STRIPE_API = 'https://api.stripe.com/v1';

export class StripeError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function stripeSecret(): string {
  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) throw new StripeError(503, 'STRIPE_SECRET_KEY is not set');
  return key;
}

export function priceMap(): PriceMap {
  return { plus: Deno.env.get('STRIPE_PRICE_PLUS'), pro: Deno.env.get('STRIPE_PRICE_PRO') };
}

/** Minimal Stripe REST client (no SDK). `idempotencyKey` is sent on POSTs. */
export async function stripe<T = Record<string, unknown>>(
  method: 'GET' | 'POST',
  path: string,
  params?: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${stripeSecret()}` };
  let url = `${STRIPE_API}${path}`;
  let body: string | undefined;
  if (method === 'GET') {
    if (params) url += `?${encodeStripeForm(params)}`;
  } else {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = params ? encodeStripeForm(params) : '';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  }
  const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  let data: unknown = null;
  try { data = JSON.parse(text); } catch { /* keep null */ }
  if (!res.ok) {
    const msg = (data as { error?: { message?: string } } | null)?.error?.message ?? `Stripe HTTP ${res.status}`;
    throw new StripeError(res.status, msg);
  }
  return data as T;
}
