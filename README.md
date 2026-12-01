# Routo

Seat booking for outstation shared taxis in India. *Ride Together. Split the Fare.*
Launch corridor: Haldwani ↔ Delhi.

Two Android apps and a web dashboard:

- **Routo** (`apps/passenger`): search, seat map, booking, payment, tracking, my rides, profile.
- **Routo Partner** (`apps/driver`): KYC, vehicles, trips, manifest, start and end with selfie, live location, earnings.
- The admin dashboard (`apps/admin`) for Routo staff.

One phone number is one account in both apps. The brief is in [docs/BRIEF.md](docs/BRIEF.md), the current plan in [docs/PLAN.md](docs/PLAN.md), and every choice the brief left open is in [DECISIONS.md](DECISIONS.md).

## Status

| Phase | Scope | State |
| --- | --- | --- |
| 1 | Schema, row level security, seed data | Done |
| 2 | Auth (phone OTP) and roles, backend | Done |
| 2b | App shells: both apps, shared UI, sign-in and profile | Done |
| 3 | Driver KYC and trip creation (Routo Partner, admin approval) | Done, ready to try |
| 4 | Search, seat map, seat holds (Routo) | |
| 5 | Payments, cancellations, refunds | |
| 6 | Manifest, live tracking, SOS | |
| 7 | Admin dashboard | |
| 8 | Payouts and polish, store listings | |

Which app each phase touches is in [docs/PLAN.md](docs/PLAN.md#phases).

## Repository

```
apps/passenger     Routo: Expo + Expo Router passenger app (phase 2b on)
apps/driver        Routo Partner: Expo + Expo Router driver app (phase 2b on)
apps/admin         Next.js operations dashboard: staff sign-in and KYC review (phase 3 on)
packages/shared    Platform-free TypeScript: database types, zod schemas, fare / cancellation /
                   commission maths, which screen to show, KYC checklists, the trip form, Indian
                   time. Also used by admin and Edge Functions
packages/ui        React Native UI only: theme, components and screens both apps share
packages/mobile    React Native clients both apps share: Supabase (phase 2b), Routo Partner's
                   KYC, vehicle and trip calls (phase 3), maps (phase 4), payments (phase 5)
apps/app-configs.test.ts   What each app asks Android for (Routo: never background location)
apps/admin/lib/*.test.ts   The dashboard's formatting and review rules
e2e/               End-to-end tests against the local Supabase stack
supabase/
  migrations/      The schema, in order: foundation, geography, drivers and vehicles,
                   trips, bookings and payments, payouts, safety, row level security, auth,
                   KYC files and review, create_trip(), an audit log without personal data
  seed.sql         Haldwani ↔ Delhi cities, hubs and routes
  tests/           Database tests: business rules, access rules, seat races
scripts/           create-staff-user.mjs (pnpm staff:create), make-placeholder-icons.mjs
                   (pnpm icons), with tests
docs/BRIEF.md      The brief and the answers to the plan's questions
docs/PLAN.md       The current plan: the two apps, shared packages, phases
```

## Prerequisites

- Node.js 22 or newer
- pnpm 10 (`corepack enable`, or `npm install -g pnpm`)
- Docker Desktop, only to run the local Supabase stack. The tests do not need it.

## Setup

```bash
pnpm install
cp .env.example .env        # read by pnpm staff:create, both apps and the admin dashboard
```

## Run the tests

```bash
pnpm test           # everything below, no Docker needed (about 2 minutes)
pnpm test:shared    # fare, cancellation and commission maths, forms, which screen to show
pnpm test:mobile    # session storage, config and error messages of packages/mobile
pnpm test:db        # database tests (about 30 s)
pnpm test:scripts   # the guards in scripts/ (localhost only, hidden password, no key in output)
pnpm test:apps      # both apps' permissions, IDs and names, and the dashboard's helpers (about 40 s)
pnpm typecheck
```

With the local Supabase stack running (see below), two more suites run against the real thing:

```bash
pnpm test:db:supabase   # the database tests on Supabase; run `pnpm db:reset` afterwards
pnpm test:e2e           # sign-in, KYC and trips end to end over HTTP, like the apps (folder e2e/)
```

`pnpm test:e2e` covers:

- [phone-otp.test.ts](e2e/phone-otp.test.ts): a test number signs in with 123456 and becomes a passenger, a wrong code is refused, signing in again makes no second account, and other numbers are refused.
- [mobile-auth.test.ts](e2e/mobile-auth.test.ts): the sign-in and profile code both apps run (`packages/mobile`): sign in, complete the profile, which screen each app then shows, and sign out.
- [staff-user.test.ts](e2e/staff-user.test.ts): `pnpm staff:create` makes an admin who signs in with email and password, re-runs change nothing, and public email sign-up stays closed.
- [partner-flow.test.ts](e2e/partner-flow.test.ts): Phase 3 from both sides, with the code the apps run. A driver starts KYC in Routo Partner, uploads files to Storage and sends them for review; an admin, through the dashboard's code, opens the files and approves them; the driver adds a vehicle, it is approved, and the driver creates, publishes and deletes trips, which passengers can then see.

It can be run repeatedly. Most files delete the users they create. Accounts that have acted appear in `audit_log`, which is append-only and keeps them, so `partner-flow` instead reuses +91 99999 00006 and `partner-flow-admin@routo.test` and clears what its last run left.

`pnpm test:db` needs no Docker and no running Supabase. It downloads nothing at run time. Each run:

1. starts a throwaway Postgres 17 in your temp folder;
2. applies a small stand-in for Supabase's `auth` and `storage` schemas and default grants;
3. applies every migration, then the seed twice, to prove the seed can be re-run;
4. runs the tests and deletes the database.

What the tests prove, by file:

- [schema.test.ts](supabase/tests/schema.test.ts): RLS is on for every table, clients have no write access to money tables, the enums match `packages/shared`, the default settings, and the seed.
- [rules.test.ts](supabase/tests/rules.test.ts): each business rule the database enforces, including with every trigger switched off for the six-seat cap.
- [rls.test.ts](supabase/tests/rls.test.ts): what visitors, passengers, drivers and admins can and cannot read or change, acting exactly as the apps will through the API.
- [seat-race.test.ts](supabase/tests/seat-race.test.ts): concurrent transactions competing for one seat; exactly one wins.
- [kyc.test.ts](supabase/tests/kyc.test.ts): who may upload, read and delete KYC files; what a driver must upload before sending KYC for review; the audit trail of every review, which holds no personal data.
- [create-trip.test.ts](supabase/tests/create-trip.test.ts): `create_trip()` and `publish_trip()`: stops, seat prices, drafts, and the reason given for each refusal.

The test Postgres is created in UTF-8, like Supabase, whatever the computer's code page.

## Run the local Supabase stack

Once Docker Desktop is running:

```bash
pnpm db:start       # first run downloads the Supabase images (a few minutes)
pnpm db:reset       # applies supabase/migrations and supabase/seed.sql
```

`pnpm db:start` prints the local URLs and keys. Copy the anon key into `SUPABASE_ANON_KEY` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`, and the service role key into `SUPABASE_SERVICE_ROLE_KEY`. Studio (the database UI) runs at http://127.0.0.1:54323.

To apply new migrations without wiping your local accounts, run `pnpm exec supabase migration up`. `pnpm db:reset` rebuilds the database from scratch and deletes everything in it.

`pnpm db:types` writes the generated database types to `packages/shared/src/database.types.ts`.

### Phone sign-in locally

No SMS is sent locally and no SMS account is needed. Sign in with a test number and the code `123456`:

| Number | Code |
| --- | --- |
| +91 99999 00001 to +91 99999 00006 | 123456 |

Any other number is refused with "No SMS provider is set up here". The end-to-end tests use +91 99999 00004 to 00006 and clear those accounts, so use 00001 to 00003 for trying the apps. After editing `supabase/config.toml`, run `pnpm db:stop` and `pnpm db:start` so the auth service picks it up.

Real SMS (MSG91) goes through Supabase's Send SMS hook; see D38 in [DECISIONS.md](DECISIONS.md).

## Try the apps on a phone

Both apps run in **Expo Go**, the free Expo app from the Play Store, on an Android phone on the same Wi-Fi as this computer. Nothing needs building.

1. Start the local stack (`pnpm db:start`).
2. In `.env`, point the apps at this computer. A phone cannot use `127.0.0.1`, which means the phone itself:
   ```
   EXPO_PUBLIC_SUPABASE_URL=http://<this computer's Wi-Fi address>:54321
   EXPO_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY from `pnpm exec supabase status`>
   ```
   `ipconfig` shows the Wi-Fi address (IPv4). On the Android emulator, use `http://10.0.2.2:54321` instead. If Windows asks whether to let Docker through the firewall, allow it on private networks.
3. Run `pnpm passenger` for Routo or `pnpm driver` for Routo Partner, and scan the QR code with Expo Go. After changing `.env`, restart with `pnpm passenger --clear` (or `pnpm driver --clear`) to clear the cache.
4. Sign in with +91 99999 00001 and the code `123456`.

What to expect:

- **Both apps:** phone sign-in, then a one-time profile (name, gender, optional emergency contact), then the tabs. Profile shows your details, lets you edit them, and signs out.
- **Routo:** tabs Home, My Rides, Messages and Profile; the first three show "coming soon" until search and booking are built.
- **Routo Partner** (Phase 3), with the same number:
  1. "Become a Routo Partner", then **Start verification**.
  2. The Trips tab says what to do next. Upload the driving licence, police verification and your photo (camera or gallery; any photo works for a try), then **Send for review**.
  3. Add a vehicle while you wait: registration number, seats, and photos of its RC, permit and insurance.
  4. Approve the driver and the vehicle in the admin dashboard (next section).
  5. Back in the app, **Create a trip**: route, vehicle, day and time, pickups and drops, seat price, and optional front-seat and third-row prices. Before you publish, it shows each stop's time and what you earn per seat. **Save as draft** keeps it hidden from passengers.

## Review drivers in the admin dashboard

1. Create an admin once with `pnpm staff:create --email you@example.com --role admin` (next section).
2. Fill `SUPABASE_ANON_KEY` in `.env` (the anon key from `pnpm exec supabase status`). The dashboard reads only the URL and this key; it never uses the service role key.
3. Run `pnpm admin` and open http://localhost:3000. Sign in with the staff email and password.
4. **KYC review** lists drivers and vehicles waiting, oldest first. Open one to see each document's photo, number and expiry. Approve or reject each document (a rejection needs a reason, which the driver sees), then approve the driver or vehicle, or send it back with a reason.

A driver or vehicle can be approved only once all three of its documents are. Every decision is recorded in `audit_log` and shown in the page's history. Links to the files work for five minutes.
- In Expo Go, the apps show Expo Go's icon and name. Their own names, icons and permissions appear in a development build (`pnpm --filter @routo/passenger exec expo run:android`, which needs Android Studio). Background location needs that build too; it is used from Phase 6.

## Create a staff user (admin)

No screen grants the admin role. Admins are staff accounts: they sign in to the admin dashboard with an email and password, and are separate from the phone accounts passengers and drivers use. Create one with:

```bash
pnpm staff:create --email ops@example.com --role admin
```

- It reads `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from `.env` and nowhere else. For the local stack, `pnpm exec supabase status` shows the service role key. The key is never printed.
- It asks for the password at a hidden prompt, twice; it must be at least 12 characters. There is no `--password` option, so the password never lands in your terminal history.
- It is safe to run again. An existing staff user is not recreated and keeps its password; only a missing role is added. If nothing is missing, it changes nothing.
- It works on the local stack only. To use it on a hosted project, set that project's values in `.env`, add `--allow-remote`, and type the project ref when asked.
- Each change is recorded in `audit_log` (action `staff.create` or `role.grant`, with no actor, since it comes from the command line). The entry holds the user's ID and role, never the email: the log can never be erased (D62).

The script refuses an email that belongs to a non-staff account. Supabase refuses public email sign-ups, so staff accounts can only be made this way.

## Before launch

- **Confirm the client's domain, then the package IDs, before the first Play Store upload.** Both apps use the working IDs `in.routo.app` (Routo) and `in.routo.partner` (Routo Partner), which assume the client owns `routo.in`. A package ID can never change once uploaded. They are set in each app's `app.config.ts`.
- Point the Send SMS hook at the real SMS provider (MSG91) on the hosted project. The Twilio placeholders in `supabase/config.toml` are for the local stack only and must never be used on the hosted project (D38).
- Replace the placeholder icons and splash images (`pnpm icons` draws them) with the real artwork.
- Review the extra Android permissions Expo adds by default (`SYSTEM_ALERT_WINDOW`, storage), and block the ones the release builds do not need. `pnpm test:apps` lists what each app holds.
- Check every hub pin on a map. The seed coordinates are approximate.
- Build the account deletion flow and set the retention period for bookings, payments and payouts (D62), with legal advice on how long each must be kept.
- Serve the admin dashboard over HTTPS only, on a domain that is not indexed. Its pages already send `no-store`, `noindex` and `no-referrer`.
- Decide who at Routo reviews KYC and how they check each document (for example against the Parivahan and state police portals). The dashboard shows the documents; the checks are people's work.
- Set each route's reference fare in the admin dashboard. Until it is set, no trip on that route can be a return deal.
- Confirm the GST rate with a CA (`platform_settings.gst_rate_bps`, default 5%).
