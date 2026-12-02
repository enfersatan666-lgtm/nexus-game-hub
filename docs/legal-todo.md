# Legal: what the operator must do before launch

The files in `legal/*.md` (Terms, Privacy, Guidelines, Refunds) are TEMPLATES, not legal advice.

1. Fill `src/legal/config.ts` (name, address, contact email, status, SIRET, VAT note, governing law). Until no `TODO_` value remains, `isConfigured()` is false and the legal pages show a "draft template" banner.
2. Register your business status (for France: micro-entrepreneur or company, SIRET) and decide on VAT (e.g. franchise en base de TVA).
3. Have a lawyer review all four documents (Terms, Privacy, Guidelines, Refunds), then bump `LEGAL_VERSION` and `LEGAL_LAST_UPDATED` in `src/legal/config.ts` on every material change.
4. Create a real contact mailbox for `CONTACT_EMAIL` and answer rights requests within one month (GDPR).
5. Sign / accept the data processing terms of Supabase, Stripe and GitHub, and check the transfer mechanisms (DPF / SCC) they offer.
6. Stripe: complete the account activation, set the legal business info, enable the customer portal for cancellation, and show the express-consent wording for the 14-day withdrawal waiver (see `legal/refund-policy.md` section 3) at checkout.
7. A DPO is not required at this scale (no large-scale systematic monitoring or sensitive data). Keep a simple record of processing activities (GDPR art. 30).
8. No cookie banner is needed while only strictly necessary localStorage (session and preferences) is used. If you ever add analytics or ads, add consent first and update the Privacy Policy.
9. Mandatory legal notices (France, LCEN): publisher identity and hosting provider must be reachable; add them to the Terms or a dedicated page if needed.
10. Routes required in `src/App.tsx`: `/legal/:doc` (LegalPage) serving `/legal/terms`, `/legal/privacy`, `/legal/guidelines`, `/legal/refunds`, public (outside ProtectedRoute and AuthRoute).
