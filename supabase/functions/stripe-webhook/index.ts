// Stripe webhook receiver. verify_jwt: false (deploy with --no-verify-jwt); authenticity comes from the Stripe-Signature HMAC.
// Handles: checkout.session.completed, customer.subscription.created|updated|deleted, invoice.payment_failed.
// Idempotent: every handler re-reads the subscription from Stripe and upserts by user_id, so replays and out-of-order events converge.
// Secrets: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_PLUS, STRIPE_PRICE_PRO.
import { isUuid, subscriptionToRow, verifyStripeSignature } from '../_shared/billingCore.ts';
import { logError } from '../_shared/errors.ts';
import { priceMap, stripe } from '../_shared/stripe.ts';
import { adminClient } from '../_shared/supabaseAdmin.ts';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const reply = (status: number, body: Obj) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function resolveUserId(admin: ReturnType<typeof adminClient>, sub: Obj, hint?: string | null): Promise<string | null> {
  const fromMeta = sub.metadata?.supabase_user_id ?? hint;
  if (isUuid(fromMeta)) return fromMeta;
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id;
  if (!customerId) return null;
  const { data } = await admin.from('subscriptions').select('user_id').eq('stripe_customer_id', customerId).maybeSingle();
  if (data?.user_id) return data.user_id as string;
  const customer = await stripe<Obj>('GET', `/customers/${encodeURIComponent(customerId)}`).catch(() => null);
  const meta = customer?.metadata?.supabase_user_id;
  return isUuid(meta) ? meta : null;
}

async function syncSubscription(admin: ReturnType<typeof adminClient>, sub: Obj, hint?: string | null): Promise<string> {
  const userId = await resolveUserId(admin, sub, hint);
  const row = subscriptionToRow(sub, priceMap(), userId);
  if (!row) {
    // Unknown price or unmapped user: acknowledge (retrying will not help) but leave a trace.
    console.warn(`[stripe-webhook] ignored subscription ${String(sub.id)}: unmapped user or price`);
    return 'ignored';
  }
  const { error } = await admin.from('subscriptions').upsert(row, { onConflict: 'user_id' });
  if (error) throw new Error(`upsert failed: ${error.message}`);
  return 'synced';
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });

  const rawBody = await req.text();
  const check = await verifyStripeSignature(rawBody, req.headers.get('Stripe-Signature'), Deno.env.get('STRIPE_WEBHOOK_SECRET'));
  if (!check.ok) {
    console.warn(`[stripe-webhook] rejected: ${check.reason}`);
    return reply(check.reason === 'no_secret' ? 503 : 400, { error: 'invalid_signature' });
  }

  let event: Obj;
  try { event = JSON.parse(rawBody); } catch { return reply(400, { error: 'invalid_json' }); }
  const object: Obj = event?.data?.object ?? {};

  try {
    const admin = adminClient();
    let result = 'ignored';
    switch (event.type) {
      case 'checkout.session.completed': {
        if (object.mode === 'subscription' && object.subscription) {
          const subId = typeof object.subscription === 'string' ? object.subscription : object.subscription.id;
          const sub = await stripe<Obj>('GET', `/subscriptions/${encodeURIComponent(subId)}`);
          result = await syncSubscription(admin, sub, object.client_reference_id ?? object.metadata?.supabase_user_id);
        }
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        // The event payload may be stale if events arrive out of order: re-read the live subscription (deleted ones remain readable).
        result = await syncSubscription(admin, await stripe<Obj>('GET', `/subscriptions/${encodeURIComponent(object.id)}`).catch(() => object));
        break;
      case 'invoice.payment_failed': {
        const subId = typeof object.subscription === 'string' ? object.subscription : object.subscription?.id
          ?? object.parent?.subscription_details?.subscription;
        if (subId) result = await syncSubscription(admin, await stripe<Obj>('GET', `/subscriptions/${encodeURIComponent(subId)}`));
        break;
      }
      default:
        break;
    }
    console.log(`[stripe-webhook] ${event.type} ${String(event.id)} -> ${result}`);
    return reply(200, { received: true });
  } catch (err) {
    logError('stripe-webhook', err);
    return reply(500, { error: 'processing_failed' }); // Stripe retries with backoff
  }
});
