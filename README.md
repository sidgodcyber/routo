# Routo

Seat booking for outstation shared taxis in India. *Ride Together. Split the Fare.*
Launch corridor: Haldwani ↔ Delhi.

The brief is in [docs/BRIEF.md](docs/BRIEF.md), and every choice it left open is in [DECISIONS.md](DECISIONS.md).

## Status

| Phase | Scope | State |
| --- | --- | --- |
| 1 | Schema, row level security, seed data | Done |
| 2 | Auth (phone OTP) and roles | Next |
| 3 | Driver KYC and trip creation | |
| 4 | Search, seat map, seat holds | |
| 5 | Payments, cancellations, refunds | |
| 6 | Manifest, live tracking, SOS | |
| 7 | Admin dashboard | |
| 8 | Payouts and polish | |

## Repository

```
apps/mobile        Expo + Expo Router app, passenger and driver modes (phase 2 on)
apps/admin         Next.js operations dashboard (phase 3 on)
packages/shared    Types, zod schemas, fare / cancellation / commission maths, with tests
supabase/
  migrations/      The schema, in order: foundation, geography, drivers and vehicles,
                   trips, bookings and payments, payouts, safety, row level security
  seed.sql         Haldwani ↔ Delhi cities, hubs and routes
  tests/           Database tests: business rules, access rules, seat races
docs/BRIEF.md      The brief and the answers to the plan's questions
```

## Prerequisites

- Node.js 22 or newer
- pnpm 10 (`corepack enable`, or `npm install -g pnpm`)
- Docker Desktop, only to run the local Supabase stack. The tests do not need it.

## Setup

```bash
pnpm install
cp .env.example .env        # Phase 1 reads nothing from it yet
```

## Run the tests

```bash
pnpm test           # everything
pnpm test:shared    # fare, cancellation and commission maths (about 2 s)
pnpm test:db        # database tests (about 30 s)
pnpm typecheck
```

`pnpm test:db` needs no Docker and no running Supabase. It downloads nothing at run time. Each run:

1. starts a throwaway Postgres 17 in your temp folder;
2. applies a small stand-in for Supabase's `auth` schema and default grants;
3. applies every migration, then the seed twice, to prove the seed can be re-run;
4. runs the tests and deletes the database.

What the tests prove, by file:

- [schema.test.ts](supabase/tests/schema.test.ts): RLS is on for every table, clients have no write access to money tables, the enums match `packages/shared`, the default settings, and the seed.
- [rules.test.ts](supabase/tests/rules.test.ts): each business rule the database enforces, including with every trigger switched off for the six-seat cap.
- [rls.test.ts](supabase/tests/rls.test.ts): what visitors, passengers, drivers and admins can and cannot read or change, acting exactly as the apps will through the API.
- [seat-race.test.ts](supabase/tests/seat-race.test.ts): concurrent transactions competing for one seat; exactly one wins.

## Run the local Supabase stack

Once Docker Desktop is running:

```bash
pnpm db:start       # first run downloads the Supabase images (a few minutes)
pnpm db:reset       # applies supabase/migrations and supabase/seed.sql
```

`pnpm db:start` prints the local URLs and keys. Copy the anon and service role keys into `.env`. Studio (the database UI) runs at http://127.0.0.1:54323.

`pnpm db:types` writes the generated database types to `packages/shared/src/database.types.ts`.

## Create the first admin

No screen grants the admin role. After signing up once through the app (Phase 2), run this in Studio's SQL editor, replacing the phone number. Supabase stores it with the country code and without the `+`.

```sql
insert into public.user_roles (user_id, role)
select id, 'admin' from public.profiles where phone = '919876543210';
```

## Before launch

- Check every hub pin on a map. The seed coordinates are approximate.
- Set each route's reference fare in the admin dashboard. Until it is set, no trip on that route can be a return deal.
- Confirm the GST rate with a CA (`platform_settings.gst_rate_bps`, default 5%).
