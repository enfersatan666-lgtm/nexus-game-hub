// Creates a Stripe Checkout Session (subscription mode) for the signed-in user. verify_jwt: true.
// Body: { tier: 'plus' | 'pro' }  ->  { url }
// Secrets: STRIPE_SECRET_KEY, STRIPE_PRICE_PLUS, STRIPE_PRICE_PRO, SITE_URL.
// automatic_tax is deliberately DISABLED (tax setup is an operator decision; see docs/billing-setup.md).
import { isActiveStatus, normalizeSiteUrl, parseCheckoutBody } from '../_shared/billingCore.ts';
import { handlePreflight } from '../_shared/cors.ts';
import { fail, json, logError } from '../_shared/errors.ts';
import { priceMap, stripe, StripeError } from '../_shared/stripe.ts';
import { adminClient, userFromRequest } from '../_shared/supabaseAdmin.ts';

Deno.serve(async (req: Request) => {
  const pre = handlePreflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return fail(req, 405, 'method_not_allowed', 'Use POST.');

  try {
    const siteUrl = normalizeSiteUrl(Deno.env.get('SITE_URL'));
    const prices = priceMap();
    if (!Deno.env.get('STRIPE_SECRET_KEY') || !siteUrl || !prices.plus || !prices.pro) {
      return fail(req, 503, 'not_configured', 'Payments are not configured yet.');
    }

    const admin = adminClient();
    const user = await userFromRequest(req, admin);
    if (!user) return fail(req, 401, 'unauthorized', 'Please sign in again.');

    const body = parseCheckoutBody(await req.json().catch(() => null));
    if (!body) return fail(req, 400, 'invalid_tier', 'Choose Nexus Plus or Nexus Pro.');
    const priceId = prices[body.tier]!;

    // Existing mapping (service role read). Block double subscriptions: changes go through the portal.
    const { data: existing, error: readErr } = await admin
      .from('subscriptions')
      .select('stripe_customer_id,status,current_period_end')
      .eq('user_id', user.id)
      .maybeSingle();
    if (readErr) throw new Error(`subscriptions read failed: ${readErr.message}`);
    if (existing && isActiveStatus(existing.status)) {
      return fail(req, 409, 'already_subscribed', 'You already have an active subscription. Use "Manage subscription" to change plan.');
    }

    // Reuse or create the Stripe customer; the user id lives in customer metadata so the webhook can always map it back.
    let customerId: string | null = existing?.stripe_customer_id ?? null;
    if (!customerId) {
      const found = await stripe<{ data: Array<{ id: string }> }>('GET', '/customers/search', {
        query: `metadata['supabase_user_id']:'${user.id}'`,
        limit: 1,
      }).catch(() => ({ data: [] as Array<{ id: string }> }));
      customerId = found.data[0]?.id ?? null;
    }
    if (!customerId) {
      const created = await stripe<{ id: string }>('POST', '/customers', {
        email: user.email ?? undefined,
        metadata: { supabase_user_id: user.id },
      }, `nexus-customer-${user.id}`);
      customerId = created.id;
    }

    // Source of truth is Stripe, not our row (webhook lag, second tab, past_due...): never create a second live subscription.
    const subs = await stripe<{ data: Array<{ status?: string }> }>('GET', '/subscriptions', { customer: customerId, status: 'all', limit: 10 });
    if (subs.data.some((s) => ['active', 'trialing', 'past_due', 'unpaid'].includes(String(s.status)))) {
      return fail(req, 409, 'already_subscribed', 'You already have a subscription. Use "Manage subscription" to change plan.');
    }

    const session = await stripe<{ url?: string }>('POST', '/checkout/sessions', {
      mode: 'subscription',
      customer: customerId,
      client_reference_id: user.id,
      line_items: [{ price: priceId, quantity: 1 }],
      subscription_data: { metadata: { supabase_user_id: user.id, tier: body.tier } },
      metadata: { supabase_user_id: user.id },
      allow_promotion_codes: true,
      billing_address_collection: 'auto',
      automatic_tax: { enabled: false },
      success_url: `${siteUrl}/channels?billing=success`,
      cancel_url: `${siteUrl}/channels?billing=cancel`,
    });
    if (!session.url) throw new Error('Stripe returned no checkout url');
    return json(req, { url: session.url });
  } catch (err) {
    logError('create-checkout-session', err);
    if (err instanceof StripeError && err.status === 503) return fail(req, 503, 'not_configured', 'Payments are not configured yet.');
    return fail(req, 500, 'checkout_failed', 'Could not start checkout. Please try again later.');
  }
});
