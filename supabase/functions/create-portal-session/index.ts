// Creates a Stripe Billing Portal session for the signed-in subscriber. verify_jwt: true.
// Body: ignored  ->  { url }
// Secrets: STRIPE_SECRET_KEY, SITE_URL.
import { normalizeSiteUrl } from '../_shared/billingCore.ts';
import { handlePreflight } from '../_shared/cors.ts';
import { fail, json, logError } from '../_shared/errors.ts';
import { stripe, StripeError } from '../_shared/stripe.ts';
import { adminClient, userFromRequest } from '../_shared/supabaseAdmin.ts';

Deno.serve(async (req: Request) => {
  const pre = handlePreflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return fail(req, 405, 'method_not_allowed', 'Use POST.');

  try {
    const siteUrl = normalizeSiteUrl(Deno.env.get('SITE_URL'));
    if (!Deno.env.get('STRIPE_SECRET_KEY') || !siteUrl) return fail(req, 503, 'not_configured', 'Payments are not configured yet.');

    const admin = adminClient();
    const user = await userFromRequest(req, admin);
    if (!user) return fail(req, 401, 'unauthorized', 'Please sign in again.');

    const { data, error } = await admin.from('subscriptions').select('stripe_customer_id').eq('user_id', user.id).maybeSingle();
    if (error) throw new Error(`subscriptions read failed: ${error.message}`);
    const customer = data?.stripe_customer_id;
    if (!customer) return fail(req, 404, 'no_customer', 'No subscription found for this account.');

    const session = await stripe<{ url?: string }>('POST', '/billing_portal/sessions', {
      customer,
      return_url: `${siteUrl}/channels`,
    });
    if (!session.url) throw new Error('Stripe returned no portal url');
    return json(req, { url: session.url });
  } catch (err) {
    logError('create-portal-session', err);
    if (err instanceof StripeError && err.status === 503) return fail(req, 503, 'not_configured', 'Payments are not configured yet.');
    return fail(req, 500, 'portal_failed', 'Could not open the billing portal. Please try again later.');
  }
});
