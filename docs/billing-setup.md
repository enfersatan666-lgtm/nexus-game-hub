# Billing setup (Stripe) — operator guide

Nexus Plus (5 EUR/month) and Nexus Pro (10 EUR/month) are sold through Stripe Checkout. The app never sees card data.
Do everything in **Stripe test mode first**. Nothing here costs money until you switch to live mode.

## What you need
- A Stripe account (https://dashboard.stripe.com/register).
- The Supabase CLI logged in and linked to your project (`supabase login`, `supabase link --project-ref <ref>`), and migrations `0004` and `0005` applied (`supabase db push`).
- The public URL of the app (used for redirects), e.g. `https://app.example.com`.

## 1. Create the products and prices (test mode)
1. In the Stripe dashboard, make sure the **Test mode** toggle is on.
2. Product catalogue > **Add product**: name `Nexus Plus`, pricing model **Recurring**, price `5.00 EUR`, billing period **Monthly**. Save.
3. Repeat: `Nexus Pro`, `10.00 EUR`, monthly.
4. Open each product and copy the **Price ID** (starts with `price_...`, NOT the product id `prod_...`).

## 2. Get the API key
Developers > API keys > **Secret key** (`sk_test_...`). Use a *restricted key* if you prefer (write access to: Customers, Checkout Sessions, Customer portal, Subscriptions read).

## 3. Enable the customer portal
Settings > Billing > **Customer portal**: activate it, allow "Cancel subscriptions" and "Update payment methods", and enable "Switch plans" with both prices (this is how users upgrade/downgrade between Plus and Pro; the app blocks a second checkout while a subscription is active).

## 4. Set the Supabase secrets
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically; you set the other five.

CLI:
```
supabase secrets set STRIPE_SECRET_KEY=sk_test_xxx STRIPE_PRICE_PLUS=price_xxx STRIPE_PRICE_PRO=price_yyy SITE_URL=https://app.example.com
```
(The webhook secret comes in step 6.) Dashboard path: Supabase project > **Edge Functions** > **Secrets** > add each name/value.
`SITE_URL` has no trailing slash. It is also an allowed CORS origin; `tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost` and `http://localhost:8080` are always allowed.

## 5. Deploy the functions
```
supabase functions deploy create-checkout-session
supabase functions deploy create-portal-session
supabase functions deploy stripe-webhook --no-verify-jwt
```
The webhook MUST be deployed with `--no-verify-jwt` (Stripe has no Supabase JWT); it authenticates requests with the Stripe signature instead. The other two keep JWT verification on.

## 6. Create the webhook endpoint
1. Stripe dashboard (test mode) > Developers > **Webhooks** > **Add endpoint**.
2. URL: `https://<project-ref>.supabase.co/functions/v1/stripe-webhook`
3. Events to send:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`
4. Save, then **Reveal signing secret** (`whsec_...`) and set it:
   `supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_xxx`

## 7. Test it
1. Run the app, sign in, open Settings > Account > Subscription (or any Upgrade button) and click **Subscribe**.
2. On the Stripe page use card `4242 4242 4242 4242`, any future expiry, any CVC, any postal code.
3. You return to `/channels?billing=success`; within a few seconds the plan badge flips to Plus/Pro.
4. Check: Stripe > Webhooks > your endpoint shows `200` deliveries; table `public.subscriptions` has your row; `profiles.tier` changed.
5. Other cards: `4000 0000 0000 0341` (attach succeeds, charge fails) to see `past_due`; `4000 0025 0000 3155` for 3-D Secure.
6. Click **Manage subscription**, cancel, and confirm the panel shows "Ends on ...".
Logs: Supabase > Edge Functions > each function > Logs (secrets are never logged).

Realtime note: for the UI to flip instantly, table `subscriptions` should be in the `supabase_realtime` publication. If it is not, the app still refreshes on window focus and after returning from checkout.

## 8. Go-live checklist
- [ ] Stripe account activated: business details, bank account, identity verification.
- [ ] Public business info and support email/phone (Settings > Public details); statement descriptor set.
- [ ] Terms of Service and **Refund policy** published at `/legal/terms` and `/legal/refunds` and linked in Stripe (Settings > Public details / Checkout).
- [ ] Tax: decide on VAT. The checkout currently has `automatic_tax` **disabled** (prices are what the customer pays). If you must charge VAT/OSS, enable Stripe Tax, set tax behaviour on the prices, then change `automatic_tax[enabled]` to `true` in `create-checkout-session/index.ts` and redeploy.
- [ ] Invoices/receipts: Settings > Billing > Invoices (customer emails, footer, legal entity).
- [ ] Repeat steps 1, 2, 3 and 6 in **live mode** (live products/prices, live `sk_live_...` key, live webhook endpoint and its new `whsec_...`), update all five secrets, redeploy not needed (secrets are read at runtime; redeploy if in doubt).
- [ ] Make one real purchase with your own card and refund it.
- [ ] Set up Stripe email alerts for failed webhooks and disputes.

## NEVER paste these in chat, GitHub issues/PRs, commits or screenshots
- `sk_live_...` / `sk_test_...` / `rk_...` (Stripe secret / restricted keys)
- `whsec_...` (webhook signing secret)
- the Supabase **service role** key
If one leaks: Stripe > Developers > API keys > **Roll key** (and roll the webhook secret), then `supabase secrets set` the new values. Publishable keys (`pk_...`) and Price IDs are not secret, but this app does not need `pk_...` at all.

## Troubleshooting
- "Payments are not configured yet" in the app: a function is not deployed (404) or a secret is missing (503). Check the function logs.
- Webhook `400 invalid_signature`: wrong `STRIPE_WEBHOOK_SECRET` (test and live endpoints have different secrets), or a proxy altered the body.
- Paid but still Free: webhook not delivered, or the price id in the secrets differs from the one purchased (unknown prices are ignored and logged as "unmapped user or price").
- Desktop (Tauri) app: the Stripe page is opened with `window.open`; the shell must forward external URLs to the default browser (opener/shell plugin or a new-window handler).
