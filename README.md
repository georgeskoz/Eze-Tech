# Eze-Tech

On-demand tech support: customers request help, nearby vetted technicians get a 30-second ringing offer, and an admin portal runs the marketplace. This is the 2026 rebuild of the 2019 Ionic apps.

## What's here

| Path | What it is |
| --- | --- |
| `apps/customer` | Customer app (Expo / React Native, iOS + Android) |
| `apps/technician` | Technician app "Eze Tech Pro" (Expo) |
| `apps/admin` | Admin portal (Next.js) |
| `apps/api` | API (NestJS): jobs, offers, technician presence, admin actions |
| `apps/dispatch-worker` | Rings technicians, expires 30-second offers, cascades to the next best tech |
| `packages/shared` | Match score, job state machine, business placeholders |
| `packages/db` | Postgres client and dispatch logic shared by the API and worker |
| `packages/client` | Typed API client and brand colours, shared by the apps and admin |
| `supabase/` | Database migrations, seed data and database tests |

## Cities, prices and payments

- **Markets.** A market is a city (Ottawa, Gatineau, Los Angeles...) or a whole country as the fallback. The customer is always served by the market they are standing in right now: someone from Ottawa visiting LA sees "Los Angeles" at the top of the app, LA technicians and LA prices in US dollars.
- **Flat prices.** Every service (for example "Windows 10/11 installation with updates") has one flat price per market, set by the admin in the portal under *Services & prices*. The customer pays that amount however long the job takes. A city uses its own price if it has one, else its country's price; with neither, the service isn't offered there. The price is copied onto the job when it's booked, so later changes don't affect it.
- **On site or remote.** Each service can be offered on site, remotely, or both. On-site jobs go to technicians near the customer. Remote jobs go to any online technician who offers remote support, wherever they are.
- **Card only.** Customers pay by card in the app (Stripe, Phase 3). There is no cash option anywhere, and the database rejects any other payment method.

## Business accounts, invoices, tax and terms

- **Business accounts.** A customer can register a business and add contact people (by email or phone). Contacts can request support for the business; the invoice is addressed to the business, and its owners see all of the business's jobs and invoices. Someone invited before they sign up joins automatically when they register.
- **Invoices.** Completing a job issues an invoice automatically (`EZ-2026-001001`...), with the flat price, the sales taxes and the total. Customers can print it or share it as a PDF (email, messages, files) from the app; admins see every invoice in the portal under *Invoices*.
- **70/30 split.** Technicians keep 70% of each job's pre-tax price and Eze-Tech keeps 30% (`platform_settings.technician_share_percent`). Technicians see what they will earn on the ringing offer.
- **Sales tax.** Rates live in the `tax_rates` table, by country and province/state, and are applied where the service is supplied (the customer's location): GST 5% + QST 9.975% in Quebec, HST 13% in Ontario, GST 5% in Alberta, and so on. Repair labour is generally not taxed in California. To be confirmed by an accountant before launch.
- **Terms and privacy.** Customers must accept the customer terms and the privacy policy before requesting help; technicians accept the technician agreement and the privacy policy before going online. Each acceptance is stored with the document version. Drafts for legal review are in `docs/legal/`.

## How dispatch works

1. A customer picks a service, on site or remote. The job is saved as `draft`, then `searching` when they confirm.
2. Candidates are approved, online technicians who are not busy or already ringing. For on-site jobs they must have a fresh location inside both the search radius and their own service radius; for remote jobs they must offer remote support.
3. Each candidate is scored: **35% skill fit, 25% ETA, 20% Bayesian rating, 10% reliability, 10% price**, plus a small fairness boost for techs who haven't had a job offer in a while.
4. **Customer picks** mode shows the ranked list (rating, ETA) and rings the chosen tech. **Auto-match** rings the top tech. With flat prices, price no longer separates technicians.
5. An offer is a database row with `expires_at` 30 seconds out. Accepting is one atomic conditional update, so two techs can never win the same job. Database indexes allow only one live ring per job and per tech.
6. Decline or expiry puts the job back to `searching`; auto-match rings the next tech, up to 5 rings or 15 minutes, then the job expires.

No Redis: Postgres (Supabase) does offers, locks, geo search (PostGIS), realtime and scheduled jobs.

## Run it locally

Requirements: Node 22, pnpm 10, and Postgres 16 with PostGIS and pgvector (or the Supabase CLI).

```bash
pnpm install
pnpm -r --filter "./packages/*" build
cp .env.example .env            # fill in values
pnpm db:test                    # migrations + database, dispatch and API tests on a throwaway DB
pnpm --filter @eze/api dev      # API on :4000
pnpm --filter @eze/dispatch-worker dev
pnpm --filter @eze/admin dev    # admin on :3001
pnpm --filter @eze/customer dev # Expo
```

## Hosted database (Supabase)

Project `fwmtyvobwfjlapxuydkv` (free tier, US East) has all migrations in `supabase/migrations` and `supabase/seed.sql`
loaded, with pg_cron on (offer expiry every 5 s, search timeout every minute). The apps' `.env.example` files already
hold the public URL and publishable key: `cp apps/customer/.env.example apps/customer/.env` and so on. The API and the
dispatch worker also need the service role key and a direct database URL, which stay in your own `.env` only.

## Admin portal on Vercel

- The admin portal runs on Vercel; the API and the dispatch worker run on Render (`render.yaml`) because they must stay on all the time.
- Vercel project: import this repository and set **Root Directory** to `apps/admin`. Nothing else to fill in: the live settings (public values only) are in `apps/admin/.env.production`. Each merge to `main` updates the portal.
- The portal calls the API through its own address (`/backend/...`, passed on by `apps/admin/next.config.ts`), so a new domain needs no change on the API. If the API moves, change `EZE_API_URL` in `apps/admin/.env.production`.

## Job flow and notifications (Phase 2)

- Technician: accept the 30-second ring, then "I'm on my way", "I've arrived", "Start the work", "Job is done".
  Remote jobs go straight from accepted to working. Directions open in Apple/Google Maps.
- Customer: sees the technician's first name, rating and, while they drive over, distance and ETA (refreshed every
  15 s; exact position stops being shared once they arrive). Confirms the job is done (or "not finished yet"), then
  rates 1 to 5 stars. The invoice is issued on confirmation.
- Pushes go out from the dispatch worker on every job status change (`eze_job_event`), through Expo push. Job offers
  use the Android `ring` channel (max importance, long vibration) and iOS time-sensitive delivery, and expire after
  30 seconds. Phones register their token with `POST /devices`. Set `PUSH_ENABLED=false` to only log pushes locally.
- Real pushes need an Expo (EAS) project: put its id in each app's `app.json` under `extra.eas.projectId`, and add
  the Firebase (Android) and Apple push credentials to that project. Until then the apps skip push registration.

## Technician sign-up and approval

- In the Pro app, "My profile": legal name, bio, on-site and/or remote, travel distance, skills with a level
  (Basic/Good/Expert), and documents. Required before approval, not before sending the profile (admin setting `technician_required_documents`, Georges
  Dec 2026): a government ID showing the right to work in Canada or the USA, and a police background check. Certificates and insurance are optional.
- Files go to the private `technician-documents` storage bucket, in a folder per technician. Only that technician and
  admins can read them. Bank details are never collected here (Stripe, Phase 3).
- "Send for review" checks the profile is complete. In the admin portal, /technicians lists who is waiting; documents
  open through 5-minute signed links. Approve (documents accepted, skills verified, tech can go online), Ask for
  changes (note shown to the tech), or Suspend (takes them offline at once). Every decision goes to the audit log.

## AI helper (before booking)

- The customer describes the problem. The AI suggests up to 4 safe quick fixes, the right service from the city's price list, and on-site vs remote.
- If the tips work, nothing is booked. If not, the customer books the suggested service in one tap (or picks one themselves). The technician sees a short AI summary on the offer.
- The AI turns on when the server has an AI key: `GEMINI_API_KEY` (Google Gemini, model `GEMINI_MODEL`, default `gemini-3.6-flash`) or `ANTHROPIC_API_KEY` (Claude, model `AI_MODEL`, default `claude-opus-5-5`). `AI_PROVIDER=gemini` or `anthropic` picks one when both are set. Without a key the app says the helper is unavailable and the customer picks a service as usual.
- Google's free Gemini tier may use what is sent to improve Google's products; switch to a paid tier (or Claude) before real customers use it.
- Limits per customer: `AI_LIMIT_PER_HOUR` (10) and `AI_LIMIT_PER_DAY` (30). Usage counts (tokens only) are kept in `ai_requests`; the problem text is never stored or logged by the AI step.

## Chat, jobs board and customers

- Customer and technician can message each other while the technician is on the job (accepted until the customer confirms). The other person gets a push with a short preview; tapping it opens the chat. Chat closes when the job ends.
- Admin portal: **Jobs** board (live now, needs attention, all; search; refreshes every 10 seconds), a page per job with the timeline, technicians rung, the chat (read-only) and buttons to cancel or confirm the job; **Customers** list with job counts and block/unblock (logged in the audit log).

## Catalog editing, problems and accounts

- **Services & prices** (admin): rename or hide a category, add skills, and per service edit the name, what's included, typical time and the skills a technician needs (matching uses these).
- **Report a problem**: up to 14 days after a job ends, the customer (or technician) picks what went wrong and explains. The admin **Disputes** page (where an admin can also open one for someone who phoned or emailed) decides: full, partial or no refund, with a note both people see. A refund goes back to the customer's card through Stripe right away.
- **My account** (customer app): name, saved addresses (the phone finds them on the map), delete account. On-site requests now ask for the address (prefilled from the phone; add apartment or buzzer). Technicians can delete their account from their profile.
- Deleting an account erases name, email, phone, addresses, documents and devices, and blocks the sign-in. Jobs, invoices and payments are kept without the name (tax records). With `SUPABASE_SERVICE_ROLE_KEY` set on the server, the sign-in and private document files are also removed from Supabase.

## Support cases, payouts and accounting (admin portal)

- **Support cases**: questions and complaints that aren't a dispute about a finished job. An admin opens a case (from the page, or from a job), adds notes, closes it with what was done, and can reopen it. An email or phone typed in the form links the case to that account. Admins only: nothing is shown or sent to the person.
- **Payouts**: what each technician is owed and was sent, by technician and by job, after refunds.
- **Accounting**: sales, refunds, sales tax by province/state, the technician share and Eze-Tech's share, by month, with a spreadsheet for the accountant. Computed from invoices and refunds; Stripe's card fees and other expenses are not in it.

## French (Quebec)

- Both apps are in English and Quebec French. They start in the phone's language; people can switch in My account (customer) or My profile (technician). The choice is saved to the account so notifications arrive in the same language.
- App text: English strings are wrapped in `t('...')`; the French is in `packages/client/src/fr.ts`. `pnpm --filter @eze/shared test` fails if a string has no French or a `{placeholder}` doesn't match.
- Service, category and skill names have French versions (`name_fr`, `description_fr`), edited in the admin's Services & prices. Notifications (`apps/dispatch-worker/src/push-text.ts`) and invoices are in French too (TPS/TVQ/TVH).
- Error messages from the server are shown in French too (the app translates them; the same test checks every server message has French).
- The admin portal is in English and French too: EN/FR switch at the top right of every page (remembered in the browser; starts in the browser's language).

## Card payments and payouts (Stripe)

- **Card only, never cash.** When the customer sends a request, the total (flat price + sales tax where they are) is **held** on their card with Stripe's card form. Nothing is charged yet.
- **Charged when done:** when the customer taps "Yes, everything works" (or an admin confirms), the card is charged, the job becomes *paid* and the invoice is marked paid.
- **Technician payout:** their 70% of the pre-tax price goes to their Stripe account (Stripe Connect, Accounts v2, Express dashboard). Technicians set it up from *My profile > Payouts* on Stripe's own page (photo ID and bank details go to Stripe, never to us). If they haven't finished, the money waits and goes out as soon as they have.
- **Cancelled or expired** before the work: the hold is released, nothing is charged. A card held for a request that was never sent is released after 2 hours.
- **Refunds** come from the Disputes page: the amount the admin picks (before tax) goes back to the card with its sales tax, and the technician's payout is reduced in the same proportion.
- Charges that didn't go through and payouts waiting for the technician's setup are retried every minute; admin *Payments* lists what needs a look. A payout Stripe refused waits for an admin to press *Try again* on the *Payouts* page.
- Server settings: `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, `PUBLIC_API_URL` (see `.env.example`). Without a key, payments are off.
- Before going live: accept the platform's loss liability and set the branding in the Stripe Dashboard (Connect settings), turn on Radar, and switch to live keys.

## Placeholders to decide (search for `TODO(georges)`)

- Which cities open first (seeded: Ottawa, Gatineau, Montreal, Toronto, Los Angeles, plus Canada and US country prices).
- The service list and every price (only the $99 Windows install is confirmed).
- Company legal name, address and GST/HST/QST registration numbers for invoices (`platform_settings`).
- Tax treatment per province/state (accountant), and the legal drafts in `docs/legal/` (lawyer, plus French versions for Quebec).
- App store identifiers: new ids `net.ezetech.customer` / `net.ezetech.pro`. Reusing the 2019 ids (`com.ezepostit.ezeuser` / `com.ezepostit.ezetech`) would update the old store listings instead, which needs the original store accounts.

## Roadmap

See the phased plan: Phase 1 foundations and dispatch (this), Phase 2 MVP app flows and push ringing, Phase 3 Stripe Connect payments and background checks, Phase 4 AI triage and self-help, Phase 5 launch.
