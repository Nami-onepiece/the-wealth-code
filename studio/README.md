# Wealth Code Studio

Standalone Thai-language planning app. The existing Wealth Code app and its data remain available. Studio stores its plans in a separate table and can copy a signed-in user's old plan on request. Legacy debts are combined using a balance-weighted APR, which is an approximation.

## Run

Serve the `studio/` directory from an HTTPS static host. For local UI development, serve it at `http://localhost:8000` with any static server. The Supabase URL and publishable key in `app.mjs` point to the existing project. Never place Stripe secrets or a Supabase service-role key in browser code.

Run `node --test studio/tests/model.test.mjs` from the repository root. Run `node studio/tests/browser.cjs` with Edge or Chromium installed. Set `BROWSER_BIN` if needed. The browser and server models must match. After editing the server model, copy `supabase/functions/_shared/model.mjs` to `studio/model.mjs` and rerun the tests. Check functions with `deno check --frozen --lock=supabase/functions/deno.lock supabase/functions/studio-*/index.ts`.

## Backend

The additive migration in `supabase/migrations/` creates `studio_plans` and `studio_billing`. Plans use owner-only RLS and revision checks. Billing is read-only to the owner and writable only by the server. The migration enables plan change notifications when the Realtime publication exists.

Deploy the three functions from `supabase/functions/` to the same Supabase project. Their gateway JWT checks are disabled because the application endpoints verify bearer tokens with Supabase Auth and the webhook verifies Stripe signatures. Keep that verification in place.

Set these Supabase Edge Function secrets using the dashboard or CLI. Use a restricted local environment file outside the repository.

| Secret | Value |
| --- | --- |
| `STUDIO_PUBLIC_URL` | Exact HTTPS URL of the deployed Studio directory, including its trailing slash |
| `STRIPE_SECRET_KEY` | Stripe test secret key, or live secret key for production |
| `STRIPE_PRICE_ID` | Active recurring Stripe Price ID in the same mode |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for this endpoint in the same mode |
| `BILLING_LIVE_ENABLED` | Leave unset for test mode. Set to `true` only when intentionally enabling live billing |
| `STUDIO_DEV_ORIGIN` | Optional exact local origin, such as `http://localhost:8000` |

Create a Stripe webhook endpoint at `https://<project-ref>.supabase.co/functions/v1/studio-stripe-webhook` for `checkout.session.completed` and `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`. Configure Stripe Customer Portal in the same mode. Configure Supabase Auth redirect URLs to include the Studio URL.

Use test mode first. Complete a test Checkout, verify the webhook succeeds, generate and export a report, then test cancellation and failed payments. Live and test entitlements are separated. Use a separate Supabase project for live billing when possible, since Stripe customer IDs are mode-specific. Switching modes in an existing billing row requires an explicit administrator migration.

## Hosting and security

### Vercel deployment

Import the GitHub repository and select the `wealth-code-studio` branch. Set the project Root Directory to `studio` and Framework Preset to Other. The included `vercel.json` builds a public-only `dist` directory and sets security headers. The same build can be run locally with `node studio/build.cjs`. Publish the contents of `studio/dist` to another static host if preferred.

After obtaining the HTTPS URL, set `STUDIO_PUBLIC_URL` and the Supabase Auth redirect allowlist to that exact URL. Configure Stripe in test mode first. The Stripe signing secret is created for the webhook endpoint in Stripe. Do not commit or paste secret keys into chat.

Choose a commercial-compatible static host and publish the contents of `studio/`. GitHub Pages terms restrict commercial SaaS hosting, so the paid app is maintained on a separate source branch and is not published to the existing Pages site. Stripe hosts payment entry. The report endpoint checks subscription status server-side. The browser never determines entitlement.

The model is educational and uses a single aggregate debt with monthly interest, fixed payments and an effective annual savings return. It excludes fees, taxes and inflation. Cloud plans are private to the signed-in user. Local backups are stored unencrypted in the browser.
