# Sailors Mtracker

**Every rupee should have a purpose, and you should always know where it went.**

Sailors Mtracker (formerly Paisa Pilot) is a personal finance app (React + TypeScript + Supabase, installable PWA) that shows — at any point in the month — how much you have, earn and spend, where it went, how each budget is doing, what you can safely spend per day, and how your habits are changing.

- **Overview** – spent vs budget, remaining budget, daily allowance, income, net savings & savings rate, total balance / net worth, cash flow, spending pace/daily/weekly/6-month/income-vs-expense charts, top categories (click → transactions), budget summary, data-driven insights, recent transactions, recurring payments due.
- **Transactions** – expense, income, transfer, refund (and transparent balance adjustments); fast entry with recent-category/account chips; edit, duplicate, delete (with confirmation), details; search (description, merchant, notes, tags, category, account, amount) with filters, sorting, pagination; CSV import with column mapping, validation, duplicate detection and preview; CSV export. Shortcuts: <kbd>N</kbd> new transaction, <kbd>/</kbd> search.
- **Budgets** – monthly limits per category (parent budgets cover subcategories), multi-month creation, copy from last month, pause, optional rollover, accurate over-budget numbers (bars cap at 100%, numbers never do), threshold alerts (50/70/85/100% + overspend, customisable, once per period), alert history.
- **Recurring** – schedules (daily/weekly/monthly/yearly), reminders, one-tap record/skip, optional auto-record, detection of recurring patterns in your history. Each occurrence can only be recorded once — even from two devices.
- **Insights** – comparisons (same point last month, last month, 3- and 6-month averages), biggest increases/decreases, weekday vs weekend, day-of-week pattern, unusual transactions (with the reason), month-end forecast and budgets at risk, transparent financial-health indicators (no opaque score), recurring-cost share, three-month overspending.
- **Reports** – any month or custom range, scoped by category or account: overview, category breakdown, patterns, comparisons, budget performance, insights, recommendations. CSV export and print-to-PDF.
- **Accounts** – cash, bank, UPI, savings, credit cards (liabilities), opening balances, current balances, net worth, archive, balance adjustments.
- **Categories** – parent/child tree (starter set included), add/rename/recolour/re-icon/reorder/archive/delete-when-safe.
- **Settings** – profile, currency (INR), timezone (Asia/Kolkata default), date format, theme (light/dark/system), default account, notifications and thresholds, browser and push notifications, data export (CSV + JSON backup), delete data / account, privacy info.
- **Cloud sync** – Supabase Postgres with Row Level Security; realtime refresh across devices; offline capture of new transactions with an idempotent sync queue; optimistic-concurrency protection against overwriting edits made on another device.
- **Demo mode** – clearly labelled sample data stored only in the browser, resettable, never uploaded.

---

## Live setup (this deployment)

| Piece | Where |
|---|---|
| App | https://paisa-pilot-xi.vercel.app (Vercel project `paisa-pilot`, team Sailor; every push to `main` redeploys) |
| Code | https://github.com/srujan-tej/paisa-pilot |
| Database | Supabase project `paisa-pilot` (`temtblzpwgiessfmwvwl`, Mumbai), all three migrations applied, `delete-account` Edge Function deployed |

## 1. Quick start (local)

Requirements: **Node.js 20+** (22 recommended) and npm.

```bash
npm install            # .npmrc sets legacy-peer-deps
cp .env.example .env.local
npm run dev            # http://localhost:5173
```

Without Supabase variables the app opens a setup screen with **Try the demo**. Add the variables (section 2) for real cloud data.

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run typecheck` | Strict TypeScript check |
| `npm run lint` | ESLint |
| `npm test` | Unit tests for all financial calculations (Vitest) |
| `npm run test:db` | Applies the migrations to a throwaway local PostgreSQL and runs the database/RLS test suite (needs PostgreSQL ≥ 15 binaries installed) |
| `npm run build` | Type check + production build (with service worker) into `dist/` |
| `npm run preview` | Serve the production build locally |

## 2. Supabase setup

1. **Create a project** at [supabase.com](https://supabase.com) (any region close to you, e.g. Mumbai `ap-south-1`).
2. **Run the migrations.** Either:
   - **SQL Editor:** open *SQL Editor → New query*, paste the contents of `supabase/migrations/20261219000001_schema.sql`, run it; then do the same for `20261219000002_security_and_functions.sql` and `20261219000003_ensure_profile_invoker.sql` (in that order).
   - **CLI:** `npx supabase link --project-ref <ref>` then `npx supabase db push`.
3. **Environment variables.** From *Project Settings → API Keys* copy the **Project URL** and the **publishable key** (`sb_publishable_…`; the legacy `anon` key also works):
   ```
   VITE_SUPABASE_URL=https://<ref>.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```
   Never use the `service_role`/secret key in the frontend — the app refuses to start with one.
4. **Authentication** (*Authentication → URL Configuration*): set **Site URL** to your deployed URL (or `http://localhost:5173`) and add these **Redirect URLs**: `http://localhost:5173/**`, `https://<your-domain>/**`. Email confirmation can stay on (recommended). Password reset links land on `/reset-password`.
5. *(Optional)* **Google login:** *Authentication → Sign In / Providers → Google*, add your OAuth client ID/secret, and add `https://<ref>.supabase.co/auth/v1/callback` as an authorised redirect URI in Google Cloud. The "Continue with Google" button shows an error until this is configured.
6. Sign up in the app. A profile and notification preferences are created automatically; a short onboarding (timezone, first accounts, starter categories, first budgets — all skippable) follows.

**What the migrations create:** `profiles`, `accounts`, `categories`, `transactions`, `budgets`, `recurring_transactions`, `notification_preferences`, `notifications`, `budget_alert_events`, `push_subscriptions`, the `account_balances` view, indexes (incl. trigram search), check constraints, composite foreign keys that make cross-user references impossible, RLS on every table, triggers (updated_at/version, new-user bootstrap, budget alerts), and RPCs `seed_starter_categories`, `post_recurring`, `delete_my_data`, `ensure_profile`.

**Seed data:** the in-app demo is the recommended way to explore. `supabase/seed.sql` is an optional script for a *test* user in local development only.

## 3. Deployment

### Vercel
1. Push the project to GitHub and import it in Vercel (framework: Vite — `vercel.json` is included).
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in *Settings → Environment Variables* (Production + Preview), then deploy.
3. Add the Vercel URL to Supabase Site URL / Redirect URLs (section 2.4).

### Netlify
`netlify.toml` is included (build `npm run build`, publish `dist`, SPA redirect). Add the same environment variables in *Site configuration → Environment variables*.

### Custom domain
Add the domain in your host's dashboard, point DNS (CNAME to the host or its A records), wait for HTTPS, then update Supabase Site URL and Redirect URLs. HTTPS is required for the PWA, service worker and notifications.

**Sub-path hosting:** set `VITE_BASE_PATH=/your-path/` at build time.

## 4. PWA, offline and notifications

- **Install:** the app ships a manifest, icons (incl. maskable) and a service worker. Use the browser's *Install app* / *Add to Home Screen*. Updates show a "new version — Reload" prompt.
- **Offline:** the app shell is cached. In cloud mode, new transactions recorded offline are saved in IndexedDB and uploaded automatically when you reconnect (client-generated IDs make retries idempotent — no duplicates). Editing or deleting existing records needs a connection, so changes from another device are never silently overwritten. The header shows *Synced / Offline / Syncing / Unable to sync*.
- **In-app notifications:** budget alerts are generated **in the database** (trigger on transactions/budgets), so they are consistent across devices and fire exactly once per threshold per budget period. Reminders for due recurring payments and the monthly report appear in the notification centre.
- **Browser notifications (app open):** opt in under *Settings → Notifications*; permission is requested only when you switch it on.

### Background push (app closed) — needs extra setup
Not active until you complete all of these:
1. Generate VAPID keys: `npx web-push generate-vapid-keys`.
2. Frontend env: `VITE_VAPID_PUBLIC_KEY=<public key>` and redeploy.
3. Secrets: `npx supabase secrets set VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=… VAPID_SUBJECT=mailto:you@example.com PUSH_WEBHOOK_SECRET=<random string>`.
4. Deploy: `npx supabase functions deploy send-push --no-verify-jwt`.
5. *Database → Webhooks → Create*: table `notifications`, event `INSERT`, type *Supabase Edge Function* → `send-push`, add HTTP header `x-webhook-secret: <same random string>`.
6. In the app: *Settings → Background push* on each device. (iPhone/iPad: install to Home Screen first, iOS 16.4+.)

### Account deletion
*Delete all financial data* works out of the box. *Delete account* (removes the login too) needs: `npx supabase functions deploy delete-account`.

### Optional: auto-record without opening the app
Auto-record schedules run when the app opens. To run them on a timer instead, enable `pg_cron` and schedule a job calling `post_recurring` for due rows (as the owning user) — not required for normal use.

## 5. How the numbers are calculated

Money is stored as **integer paise** (`bigint`); rupee strings are parsed straight into paise and never summed as floats. Calendar dates are stored as `date` in your timezone (default Asia/Kolkata), so a purchase at 11:55 pm IST stays on that day. All formulas live in `src/lib/finance/` (pure, unit-tested) and are mirrored in SQL where the database needs them.

| Figure | Definition |
|---|---|
| Income | Sum of income transactions in the period |
| Expenses | Expense transactions − refunds in the period |
| Net savings | Income − expenses |
| Savings rate | Net savings ÷ income × 100 ("—" when income is 0) |
| Total balance | Current balance of all asset accounts (cash, bank, UPI, savings, other) |
| Net worth | Assets − credit-card balances owed (accounts marked "include in net worth") |
| Cash flow | Net worth at period end − net worth at period start (transfers cancel out; adjustments included) |
| Budget remaining | Effective limit − net spending in the budget's category tree (can be negative) |
| Utilisation | Net spending ÷ effective limit × 100 — never capped |
| Effective limit | Limit + unused funds carried over from the previous contiguous budget (only if rollover is on) |
| Daily allowance | Σ max(0, remaining) of chosen budgets ÷ days left in the month including today — never negative |
| Forecast | Spent so far + days left × blend(this month's daily pace, 3-month daily average) weighted by elapsed share of the month |

**Accounting rules:** income/refunds add to the account; expenses subtract; **transfers** move money between two accounts and never count as income or expense; a **credit-card purchase** is an expense on the card account (amount owed rises); **paying the card** is a transfer bank → card (owed falls, no second expense); **adjustments** change a balance transparently without touching income/expense. Parent-category totals are the sum of their subcategories (each transaction counted once); nested budgets (e.g. Coffee inside a Food budget) are excluded from budget totals so nothing is double-counted. Archived categories keep their history.

**Insights** are rule-based and only appear when there is enough data (e.g. unusual-transaction checks need ≥ 5 earlier transactions in the category). No data is sent to AI services.

## 6. Testing

- `npm test` — 52 unit tests covering the scenarios in the brief: budget ₹2,000/₹1,570 → ₹430, 78.5%; overspend ₹2,250 → −₹250, ₹250 over, 112.5%; income ₹30,000 / expenses ₹18,000 → ₹12,000, 40%; ₹5,000 bank→cash transfer; ₹1,000 card purchase and payment; first/last day, leap-year February, IST-midnight boundaries; refunds; category aggregation; threshold crossings; monthly comparisons; unusual transactions; recurring dates; forecasts; CSV import validation and duplicate detection; balance history; nested budgets.
- `npm run test:db` — applies both migrations to a throwaway PostgreSQL on top of a stub of Supabase's `auth` schema and asserts: profile bootstrap, starter categories, transfer and credit-card balances, check constraints, optimistic concurrency, budget alerts (each threshold once; multi-threshold jumps notify once; no repeats), refunds, rollover, idempotent recurring posting, **RLS isolation** (user B cannot read, update, delete, reference or forge user A's data; anon has no access), and `delete_my_data`.

## 7. Project structure

```
src/
  lib/finance/      pure calculation modules + tests (money, dates, ledger, budgets, analytics, recurring, csv, report)
  services/         repository interface, demo + Supabase implementations, offline queue, exporters, push
  hooks/            TanStack Query hooks and derived finance views
  contexts/         theme, auth, data source, period, quick-add
  components/       ui primitives, layout, charts, transactions, budgets, dashboard, common
  pages/            one file per screen
  sw.ts             service worker
supabase/
  migrations/       schema + RLS/functions
  functions/        delete-account, send-push (Edge Functions)
  tests/            local DB test runner + SQL tests
  seed.sql          optional local test data
```

## 8. Assumptions & decisions

- Single currency (INR) today; `currency` columns exist for future multi-currency.
- A transfer is stored as one row (source = `account_id`, destination = `transfer_to_account_id`) so it can never be half-recorded.
- Transfers and adjustments can't be imported from CSV (they need two accounts / explicit intent).
- Recurring schedules remind by default; auto-record is opt-in per schedule.
- Alerts don't re-arm within a period if spending later drops (e.g. after a refund) — this avoids repeat notifications.
- shadcn/ui-style components are implemented in-repo on Radix primitives rather than via the shadcn CLI.

## 9. Needs your configuration

| Feature | Status without setup | To enable |
|---|---|---|
| Cloud sync, auth | Setup screen + demo | Supabase project, migrations, env vars (section 2) |
| Google login | Button shows an error | Google provider in Supabase |
| Background push | Off, clearly labelled | VAPID keys, `send-push` function, webhook (section 4) |
| Delete account | Shows "not set up" | Deploy `delete-account` function |
| Timed auto-record | Runs when the app opens | Optional `pg_cron` job |
