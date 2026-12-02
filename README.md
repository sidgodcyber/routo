# Doorway

Seat booking for intercity shared taxis in India. *Your journey, connected.*
Launch corridor: Haldwani ↔ Delhi.

Two Android apps and a web dashboard:

- **Doorway** (`apps/passenger`): search, seat map, booking, payment, tracking, bookings, profile.
- **Doorway Partner** (`apps/driver`): KYC, vehicles, trips, manifest, start and end with selfie, live location, earnings.
- **Doorway Operations** (`apps/admin`), the dashboard for staff.

The product was called Routo until 2 Dec 2026. "Doorway" is provisional until the client's trademark filing: every name and store title is in [packages/shared/src/brand.json](packages/shared/src/brand.json), and one edit there renames everything (D89). Code names (`@routo/*`, package IDs) stay as they are.

**Design system:** Doorway UI/UX v1.0, as tokens in [packages/ui/src/theme.ts](packages/ui/src/theme.ts) (colours, Manrope and Inter, spacing, radius, sizes) and mirrored in the dashboard's CSS. The brief's mockup, logo and every placeholder picture are in [design/](design/README.md). Choices are D89 to D95.

One phone number is one account in both apps. The brief is in [docs/BRIEF.md](docs/BRIEF.md), the current plan in [docs/PLAN.md](docs/PLAN.md), and every choice the brief left open is in [DECISIONS.md](DECISIONS.md).

## Status

| Phase | Scope | State |
| --- | --- | --- |
| 1 | Schema, row level security, seed data | Done |
| 2 | Auth (phone OTP) and roles, backend | Done |
| 2b | App shells: both apps, shared UI, sign-in and profile | Done |
| 3 | Driver KYC and trip creation (Doorway Partner, admin approval) | Done, ready to try |
| 4 | Search, seat map, seat holds (Doorway) | Done, ready to try |
| 5 | Payments, cancellations, refunds | Done, ready to try with Razorpay test keys |
| 6 | Manifest, live tracking, SOS | Done, ready to try (Doorway Partner needs its development build) |
| 7 | Admin dashboard, with SOS text alerts | Done, ready to try in a browser |
| Design | The Doorway design pass: brand, design system, every screen | Done, ready to try on a phone ([docs/phone-check-design.md](docs/phone-check-design.md)) |
| 8 | Payouts and polish, store listings | |
| 9 | Connected multi-leg journeys (screens designed as static previews) | |
| 10 | Professional operators with several vehicles and hired drivers | |

Which app each phase touches is in [docs/PLAN.md](docs/PLAN.md#phases). To try Phases 3 and 4 on a phone, follow [docs/phone-test-phases-3-4.md](docs/phone-test-phases-3-4.md); Phases 5 and 6, [docs/phone-test-phases-5-6.md](docs/phone-test-phases-5-6.md); the dashboard of Phase 7, [docs/dashboard-test-phase-7.md](docs/dashboard-test-phase-7.md).

Everything built but not yet tried on a real phone or against the real Razorpay API is listed in [docs/untested.md](docs/untested.md).

## Repository

```
apps/passenger     Doorway: Expo + Expo Router passenger app (phase 2b on)
apps/driver        Doorway Partner: Expo + Expo Router driver app (phase 2b on)
apps/admin         Next.js operations dashboard: overview, SOS, complaints, KYC review,
                   bookings and trips, payments, routes and hubs, settings; and the
                   public family tracking page
packages/shared    Platform-free TypeScript: database types, zod schemas, fare / cancellation /
                   commission maths, which screen to show, KYC checklists, the trip form, Indian
                   time, search filters, the seat map and holds. Also used by admin and Edge
                   Functions
packages/ui        React Native UI only: theme, components and screens both apps share, the
                   seat map
packages/mobile    React Native clients both apps share: Supabase (phase 2b), Doorway Partner's
                   KYC, vehicle and trip calls (phase 3), Doorway's search and seat holds
                   (phase 4), payments (phase 5), the map (phase 6)
apps/app-configs.test.ts   What each app asks Android for (Doorway: never background location)
apps/admin/lib/*.test.ts   The dashboard's formatting, review, settings and overview rules
e2e/               End-to-end tests against the local Supabase stack
supabase/
  migrations/      The schema, in order: foundation, geography, drivers and vehicles,
                   trips, bookings and payments, payouts, safety, row level security, auth,
                   KYC files and review, create_trip(), an audit log without personal data,
                   search and seat holds
  seed.sql         Haldwani ↔ Delhi cities, hubs and routes
  tests/           Database tests: business rules, access rules, seat races
scripts/           create-staff-user.mjs (pnpm staff:create), with tests
design/            The Doorway mockup and logo, the redrawn mark, and every placeholder picture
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
pnpm test:functions # the Edge Functions' code: Razorpay signatures, keys, API calls; SOS texts and the SMS hook
pnpm typecheck
```

With the local Supabase stack running (see below), two more suites run against the real thing:

```bash
pnpm test:db:supabase   # the database tests on Supabase; run `pnpm db:reset` afterwards
pnpm test:e2e           # sign-in, KYC, trips, search, holds, payments and the dashboard end to end (folder e2e/)
```

`pnpm test:e2e` covers:

- [phone-otp.test.ts](e2e/phone-otp.test.ts): a test number signs in with 123456 and becomes a passenger, a wrong code is refused, signing in again makes no second account, and other numbers are refused.
- [mobile-auth.test.ts](e2e/mobile-auth.test.ts): the sign-in and profile code both apps run (`packages/mobile`): sign in, complete the profile, which screen each app then shows, and sign out.
- [staff-user.test.ts](e2e/staff-user.test.ts): `pnpm staff:create` makes an admin who signs in with email and password, re-runs change nothing, and public email sign-up stays closed.
- [partner-flow.test.ts](e2e/partner-flow.test.ts): Phase 3 from both sides, with the code the apps run. A driver starts KYC in Doorway Partner, uploads files to Storage and sends them for review; an admin, through the dashboard's code, opens the files and approves them; the driver adds a vehicle, it is approved, and the driver creates, publishes and deletes trips, which passengers can then see.

- [passenger-flow.test.ts](e2e/passenger-flow.test.ts): Phase 4 with the code Doorway runs. Two passengers (+91 99999 00007 and 00008) sign in, search, open the seat map and go for the same seat at the same moment: exactly one gets it. Then a hold, the other passenger seeing the seats taken, letting a hold go, and women-only neighbours.

- [trips-flow.test.ts](e2e/trips-flow.test.ts): Phase 6 with the apps' code: bookings closing, the passenger list, a selfie uploaded to Storage, the trip started, location shared, the passenger and the family page following it, an SOS, and the trip ended with the driver's earnings in the ledger. The ledger cannot be edited, so each run leaves its new accounts behind.
- [payments-flow.test.ts](e2e/payments-flow.test.ts): Phase 5. The payments Edge Function's handling runs against the local stack with a stand-in for Razorpay: paying, a forged signature, a failed payment, a payment that arrives after the seats went to someone else, the webhook arriving twice, cancelling with a refund, a refund Razorpay does not take, and a driver cancelling a trip. It also calls the deployed function with a real sign-in.
- [admin-flow.test.ts](e2e/admin-flow.test.ts): Phase 7 with the dashboard's code, signed in as `admin-flow-admin@routo.test`: an SOS texted to a test on-call number through `pg_net` and the running `send-sms` function (recorded as not sent, since no SMS provider exists), a staff refund through the payments function (Razorpay faked) and one recorded as sent by hand, a complaint written down, taken and closed, and the lookups. It puts the on-call contacts back as they were.

It can be run repeatedly. Most files delete the users they create. Accounts that have acted appear in `audit_log`, which is append-only and keeps them, so `partner-flow` instead reuses +91 99999 00006 and `partner-flow-admin@routo.test` and clears what its last run left. `passenger-flow` reuses 00007 and 00008 and clears their bookings.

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
- [search.test.ts](supabase/tests/search.test.ts): `search_trips()`: hubs, the Indian date of the pickup, "anywhere in Delhi", direction, closed and full trips, and seats freed by a lapsed hold.
- [trips-live.test.ts](supabase/tests/trips-live.test.ts): bookings closing and the frozen passenger list, starting with a selfie, location while the trip runs, family links, SOS, and ending a trip with the ledger entries of D8.
- [payments.test.ts](supabase/tests/payments.test.ts): paying (orders, the payment window, confirming once, late and duplicate payments), cancelling under rule 8 with the fee maths matching `packages/shared`, a driver cancelling a trip, the hold limits of D67, the staff reports, and that only the server can call the payment functions.
- [admin.test.ts](supabase/tests/admin.test.ts): Phase 7: SOS texts to the on-call number and the backup after the wait, retries and who may read them; the on-call contacts; the overview; complaints, including ones staff write down; hubs, routes and stops, and closed hubs refusing new trips; looking up bookings and trips; refunds sent by hand or decided by staff; the settings history.
- [holds.test.ts](supabase/tests/holds.test.ts): `hold_seats()`: all or none, expiry, letting go, replacing a hold, every refusal, women-only neighbours by layout, races of 8 passengers for one seat and of overlapping groups, hidden registration numbers, and the fare split matching `packages/shared`.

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
| +91 99999 00001 to +91 99999 00008 | 123456 |

Any other number is refused with "No SMS provider is set up here". The end-to-end tests use +91 99999 00004 to 00008 and clear those accounts, so use 00001 to 00003 for trying the apps. After editing `supabase/config.toml`, run `pnpm db:stop` and `pnpm db:start` so the auth service picks it up.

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
3. Run `pnpm passenger` for Doorway or `pnpm driver` for Doorway Partner, and scan the QR code with Expo Go. They use ports 8081 and 8082, so both can run at once in two terminals; Expo Go lists both under "Recently opened". After changing `.env`, restart with `pnpm passenger --clear` (or `pnpm driver --clear`) to clear the cache.
4. Sign in with +91 99999 00001 and the code `123456`.

What to expect:

- **Both apps:** phone sign-in, then a one-time profile (name, gender, optional emergency contact), then the tabs. Profile shows your details, lets you edit them, and signs out.
- **Doorway** (Phase 4): Home searches by from, to, day and passengers. Results can be sorted and filtered by pickup time, AC and return deals. A trip shows where to get on and off and the seat map; choosing seats and giving each passenger's name holds them for 8 minutes, with a countdown. Payment comes in Phase 5, so for now a hold can only run out or be let go. My Rides lists holds and bookings; Messages is a placeholder.
- **Doorway Partner** (Phase 3), with the same number:
  1. "Become a Doorway Partner", then **Start verification**.
  2. The Trips tab says what to do next. Upload the driving licence (with its number and expiry), the police verification (with the date it was issued) and your photo (front camera only), then **Send for review**. Any picture works for a try.
  3. Add a vehicle while you wait: registration number, seats, and photos of its RC, permit and insurance.
  4. Approve the driver and the vehicle in the admin dashboard (next section).
  5. Back in the app, **Create a trip**: route, vehicle, day and time, pickups and drops, seat price, and optional front-seat and third-row prices. Before you publish, it shows each stop's time and what you earn per seat. **Save as draft** keeps it hidden from passengers.

In Expo Go, the apps show Expo Go's icon and name. Their own names, icons and permissions appear in a development build (`pnpm --filter @routo/passenger exec expo run:android`, which needs Android Studio). Background location and the map need that build too; they are used from Phase 6.

## Install Doorway Partner's development build (Phase 6)

Starting a trip shares the driver's location in the background, which Expo Go cannot do. Doorway Partner therefore needs its own app on the phone, built once with EAS Build (D76). Doorway itself stays in Expo Go.

1. Create a free account at https://expo.dev (Sign up). No payment details are needed for development builds.
2. In a terminal:
   ```bash
   cd apps/driver
   npx eas-cli@latest login            # your Expo account
   npx eas-cli@latest init             # creates the project "routo-partner" in your account
   ```
   `init` prints a project ID and says it cannot write it into `app.config.ts`. Paste the ID into `EAS_PROJECT_ID` at the top of `apps/driver/app.config.ts`.
3. Build:
   ```bash
   npx eas-cli@latest build --profile development --platform android
   ```
   Answer **Yes** when asked to generate a new Android keystore. The build runs on Expo's servers; on the free plan it can wait in a queue, usually 10 to 30 minutes. It ends with a link and a QR code.
4. On the phone, open the link (or scan the QR code), download the APK and install it. Android asks to allow installing apps from the browser: allow it for this install.
5. On the laptop, run `pnpm driver` as before. Open **Doorway Partner** (the newly installed app, not Expo Go). It finds the laptop on the same Wi-Fi; if not, scan the QR code in the terminal with the phone's camera.

Rebuild only when native libraries change (`npx eas-cli build` again). Code changes reach the app straight from `pnpm driver`, as with Expo Go.

## Try payments (Razorpay test mode)

Payments need Razorpay **test** keys; no real money moves. Without them, Doorway says "Payments are not set up on this server yet." when you tap Pay.

1. Create a Razorpay account and switch the dashboard to **Test mode**. Under Account & Settings > API Keys, generate a test key.
2. Copy `supabase/functions/.env.example` to `supabase/functions/.env` and fill in `RAZORPAY_KEY_ID` (starts with `rzp_test_`) and `RAZORPAY_KEY_SECRET`. This file is git-ignored; the apps never see these keys.
3. Restart the local stack (`pnpm db:stop`, then `pnpm db:start`) so the Edge Functions read them.
4. In Doorway, hold seats and tap **Pay**. Razorpay Checkout opens in test mode: choose netbanking and **Success**, or UPI with the ID `success@razorpay`. The booking is confirmed and shows the car's registration number.

Razorpay's webhook cannot reach a laptop, so locally the app's own report confirms each payment. On a hosted project, add a webhook in the Razorpay dashboard (test mode) to `https://<project>.supabase.co/functions/v1/razorpay-webhook` for `payment.captured`, `payment.failed`, `refund.processed` and `refund.failed`, and set its secret as `RAZORPAY_WEBHOOK_SECRET`. The steps to try on a phone are in [docs/phone-test-phases-5-6.md](docs/phone-test-phases-5-6.md).

## The admin dashboard

1. Create an admin once with `pnpm staff:create --email you@example.com --role admin` (see "Create a staff user" below).
2. Fill `SUPABASE_ANON_KEY` in `.env` (the anon key from `pnpm exec supabase status`). The dashboard reads only the URL and this key; it never uses the service role key.
3. Run `pnpm admin` and open http://localhost:3000. Sign in with the staff email and password.

The sidebar groups the work:

- **Overview**: what needs a person now (open SOS, late complaints, refunds to send by hand, KYC waiting, SOS texts that did not go), and today's trips.
- **SOS**: open alerts first, with numbers to call, a map link, and whether the on-call and backup were texted.
- **Complaints**: open ones by deadline; take one, add notes, close it with what was decided. **Write down a complaint** records one that came by phone.
- **KYC review**: drivers and vehicles waiting (next section).
- **Bookings**: find one by booking code, phone number or number plate; its seats, payments, refunds, and a form to give a refund.
- **Trips**: a day's trips, how full they are, and whether their position is coming in; each trip with its passengers, stops, start selfie and last position.
- **Payments**: refunds Razorpay did not take (record each as sent by hand, with the bank reference) and accounts holding seats without paying.
- **Routes and hubs**: add and edit hubs, cities and routes; put hubs on routes, in order, with their times; close a hub to new trips; set each route's reference fare.
- **Settings**: who is texted about an SOS, every rule with its limits, and the history of changes.

### SOS text alerts (D82)

A new SOS texts the on-call number set in **Settings**, and the backup if nobody taps "I'm on it" within 2 minutes. The database queues each text in `sms_messages` and asks the `send-sms` Edge Function to deliver it. **No SMS provider is built yet** (MSG91 comes before launch), so for now each text is recorded as not sent, and the SOS page says so. Locally this works as soon as the stack is running: `supabase/seed.sql` tells the database where `send-sms` is. If the stack was started before `send-sms` existed, restart it once (`pnpm db:stop`, `pnpm db:start`).

On a hosted project:

1. Deploy the function: `supabase functions deploy send-sms --no-verify-jwt` (it checks its callers itself, D82).
2. Tell the database where it is, once, in the SQL editor:
   ```sql
   insert into private.sms_dispatch (id, url) values (true, 'https://<project-ref>.supabase.co/functions/v1/send-sms')
   on conflict (id) do update set url = excluded.url;
   ```
3. Once MSG91 is built: set `SMS_PROVIDER` and its keys with `supabase secrets set`, point the Send SMS hook (Auth > Hooks) at the same function, and set the hook's secret as `SEND_SMS_HOOK_SECRET`. Sign-in codes and SOS texts then both go out through MSG91.

### Review drivers

**KYC review** lists drivers and vehicles waiting, oldest first. Open one to see each document's photo, number and expiry. Approve or reject each document (a rejection needs a reason, which the driver sees), then approve the driver or vehicle, or send it back with a reason.

A driver or vehicle can be approved only once all three of its documents are. Every decision is recorded in `audit_log` and shown in the page's history. Links to the files work for five minutes.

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

- **Update the package IDs to Doorway's domain** (`in.routo.app` and `in.routo.partner` today, in each `app.config.ts`), and the link schemes with them. A package ID can never change after the first Play Store upload.
- **Clear the Doorway trademark** before the store listings use it; until then the name stays provisional in `brand.json` (D89).
- Replace the placeholder pictures (the home road photograph and the two vehicle pictures) and the redrawn icon and wordmark with the designer's files ([design/README.md](design/README.md), D94).
- **Masked calling (D96):** choose the provider (such as Exotel), then build calling behind a provider interface like SMS's. A passenger with a confirmed booking can call the driver, and the driver can call booked passengers, from 2 hours before departure until the trip ends; neither sees the other's real number.
- **Razorpay IP allowlisting for live keys.** Hosted Supabase Edge Functions have no stable outbound IPs (Supabase's own guidance is to route through a fixed-IP proxy). Razorpay requires an allowlist only for its RazorpayX payout APIs; for payment-gateway calls it is optional. So either (a) generate the live keys without an IP allowlist and rely on the secret key, the payment signature and the webhook signature checks, as the test keys do, or (b) route Razorpay calls through a fixed-IP outbound proxy and allowlist that. Phase 8's payouts, if they use RazorpayX, need (b).
- **Confirm the client's domain, then the package IDs, before the first Play Store upload.** Both apps use the working IDs `in.routo.app` (Doorway) and `in.routo.partner` (Doorway Partner), which assume the client owns `routo.in`. A package ID can never change once uploaded. They are set in each app's `app.config.ts`.
- Point the Send SMS hook at the `send-sms` Edge Function, with MSG91 behind it, on the hosted project. The Twilio placeholders in `supabase/config.toml` are for the local stack only and must never be used on the hosted project (D38).
- Replace the app icons and splash images (rendered from `design/doorway-mark.svg`, D94) with the designer's artwork.
- Review the extra Android permissions Expo adds by default (`SYSTEM_ALERT_WINDOW`, storage), and block the ones the release builds do not need. `pnpm test:apps` lists what each app holds.
- Check every hub pin on a map. The seed coordinates are approximate.
- Build the account deletion flow and set the retention period for bookings, payments and payouts (D62), with legal advice on how long each must be kept.
- Serve the admin dashboard over HTTPS only, on a domain that is not indexed. Its pages already send `no-store`, `noindex` and `no-referrer`.
- Choose the map tile provider (Ola Maps, Mappls or MapTiler) for Doorway's map and the family page; OpenStreetMap's own tiles are not for production (D79).
- Name the on-call staff and the backup who receive SOS text messages, and enter them under Settings (D81, D82).
- Decide the policy for refunds marked **Driver at fault**, which come out of the driver's earnings (D87, built in Phase 8).
- Build the MSG91 provider in `supabase/functions/_shared/sms.ts`, deploy `send-sms`, set the database's `send-sms` address, and send one real test SOS (README, "SOS text alerts").
- Serve the family tracking page (/track) on its own public domain, apart from the staff dashboard, and set `EXPO_PUBLIC_TRACKING_URL` (D80).
- Decide who at Doorway reviews KYC and how they check each document (for example against the Parivahan and state police portals). The dashboard shows the documents; the checks are people's work.
- Set each route's reference fare in the admin dashboard. Until it is set, no trip on that route can be a return deal.
- Confirm the GST rate with a CA (`platform_settings.gst_rate_bps`, default 5%).
