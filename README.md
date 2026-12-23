# the-wealth-code

The Wealth Code is a static personal-finance planning app. The dashboard includes a monthly budget, debt payoff planner, emergency fund planner, compound growth calculator, credit utilization calculator, medical bill checklist, and a rule-based coaching preview.

## Run locally

Serve the repository directory with any static HTTP server. For example, with Python installed, run `python -m http.server 8000` and open `http://localhost:8000/`. No build step is required.

## Supabase

The app uses the project URL and **publishable** key in `app.js`. Never put a secret or service-role key in a static site. The checked-in Supabase JavaScript bundle is version 2.121.0, with its license in `vendor/SUPABASE-LICENSE`.

The existing `public.user_financial_data` table stores one row per user with `user_id` (UUID primary key), `data` (JSONB), and `updated_at` (timestamptz). Authenticated users need SELECT, INSERT, and UPDATE permissions restricted by RLS to `auth.uid() = user_id`. Add the table to the `supabase_realtime` publication for change notifications. The app does not require DELETE access.

In Supabase Auth URL configuration, set the site URL to the deployed Pages URL and allow the exact deployed callback URL, including the repository path. Enable email or Google authentication as required. Email confirmation and Google OAuth depend on the provider configuration.

Guest data stays in browser storage. On the first sign-in without a cloud row, the app copies the guest snapshot to the account. Existing cloud data takes precedence on subsequent sign-ins. Local copies and previous versions remain available through Restore local copy on the same browser. Browser storage is not encrypted and can be cleared by the browser or device owner. Avoid entering sensitive identifiers or medical records.

Cloud writes compare the last observed timestamp before updating. Conflicting changes pause synchronization and offer a choice of local or cloud versions. Both versions are backed up locally before resolving. Older versions of the app that write unconditionally can still overwrite newer rows, so use the current Pages URL on all devices. There is no automatic field-level merge.

## Tests

With Node.js 24 or newer, run `node --test tests/sync.test.cjs` for synchronization tests. Run `node tests/browser.cjs` for browser checks using Edge or Chromium. Set `BROWSER_BIN` to the executable if it is not detected. Browser checks use a local mock and do not touch production data.

Run `node tests/live.cjs` for read-only checks against the configured Supabase project. These check Auth settings, invalid login rejection, the OAuth URL, anonymous read protection, and a Realtime subscription. A successful authenticated login and cross-device data delivery require a real test account and are covered by the simulated browser tests until one is available.

## GitHub Pages

Publish the root of the `main` branch using GitHub Pages. All assets use relative paths so the site works under `/the-wealth-code/`. The live site is [The Wealth Code](https://nami-onepiece.github.io/the-wealth-code/). The older `index-date-fixed.html` is retained for reference and redirects visitors to the current app.

This app is an educational planning tool. Calculations are estimates and do not provide financial, legal, tax, or medical advice.
