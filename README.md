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

## Placeholders to decide (search for `TODO(georges)`)

- Which cities open first (seeded: Ottawa, Gatineau, Montreal, Toronto, Los Angeles, plus Canada and US country prices).
- The service list and every price (only the $99 Windows install is confirmed).
- Eze-Tech's commission (`platform_settings.commission_percent`, placeholder 20).
- App store identifiers: new ids `net.ezetech.customer` / `net.ezetech.pro`. Reusing the 2019 ids (`com.ezepostit.ezeuser` / `com.ezepostit.ezetech`) would update the old store listings instead, which needs the original store accounts.

## Roadmap

See the phased plan: Phase 1 foundations and dispatch (this), Phase 2 MVP app flows and push ringing, Phase 3 Stripe Connect payments and background checks, Phase 4 AI triage and self-help, Phase 5 launch.
