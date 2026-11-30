# Routo MVP brief

The original brief, kept verbatim so later phases can be checked against it.
Answers to the plan's questions are recorded at the end and in [DECISIONS.md](../DECISIONS.md).

---

You are building the MVP of Routo, an Indian app for booking individual seats
in outstation (long-distance) shared taxis. Think redBus/AbhiBus, but for cars.
Tagline: "Ride Together. Split the Fare." Launch corridor: Haldwani <-> Delhi.

Before writing any code, read this whole brief, then give me a plan: folder
structure, database schema, and a phase list. Wait for my approval, then build
one phase at a time and stop after each phase so I can test it.

STACK
- TypeScript everywhere, strict mode. Use the latest stable versions.
- Monorepo (pnpm workspaces): apps/mobile, apps/admin, packages/shared, supabase/.
- apps/mobile: React Native with Expo and Expo Router. One app with two modes:
  passenger and driver.
- apps/admin: Next.js (App Router) operations dashboard.
- Backend: Supabase (Postgres, Auth with phone OTP, Realtime, Storage,
  Edge Functions). Row Level Security on every table.
- Payments: Razorpay (UPI first). Verify payments server-side via webhook.
- Maps: put the map provider behind a small interface so it can be swapped.
- packages/shared: types, zod schemas, fare and cancellation logic.

USERS
- Passenger: searches trips, picks seats, pays, tracks the ride.
- Driver/operator: completes KYC, lists trips, sees the passenger list,
  starts and ends trips, receives payouts.
- Admin: approves drivers, manages pickup hubs, handles complaints, refunds
  and payouts.

BUSINESS RULES (these come from legal and cost research; do not relax them)
1. Only commercial (yellow-plate) vehicles. A vehicle can never have more than
   6 bookable passenger seats. Enforce this in the database, not just the UI.
2. Vehicles with more than 6 passenger seats (tempo travellers) can only be
   booked as a whole vehicle by one customer, never seat by seat.
3. Pickups and drops happen only at admin-defined hubs (e.g. Haldwani bus
   stand, Kathgodam, Rudrapur, Anand Vihar). No free-form or roadside pickups.
4. Every trip auto-generates a passenger manifest (names, seats, hubs) that the
   driver can show or download as a PDF. Bookings close before departure so
   the manifest is final.
5. Seats are first-come-first-served. Selecting seats places a hold of a few
   minutes; payment confirms it; an unpaid hold expires. Two people must never
   be able to book the same seat: do this in a Postgres transaction and write
   tests for the race.
6. Seat-level pricing: the driver sets a base seat price, with per-seat
   adjustments (front seat premium, third row discount).
7. Trips can be tagged "return trip deal" for discounted return legs. Never
   show a "you save" amount without the comparison it is based on.
8. Prepaid only. Passenger cancellation fee is 10% of the fare, capped at
   Rs 100, inside a configurable window before departure; free before that.
   If the driver cancels, the passenger gets a full refund.
9. Platform commission is a config value, default 12%, hard maximum 20%.
   Drivers are paid weekly; build a payout ledger.
10. GST: store fare, GST and commission as separate fields on every booking so
    the tax treatment can be adjusted later.

SAFETY
- Driver KYC: licence, vehicle registration, permit, insurance, police
  verification document, photo. A driver cannot list trips until an admin
  approves.
- Selfie check when the driver starts a trip (store the photo; leave face
  matching as a stub interface).
- Live trip tracking using background location from the driver's phone,
  with a shareable public link for family.
- SOS button for passengers that alerts the admin dashboard and shows
  emergency numbers.
- Ratings both ways, and a complaint flow with a status and a response deadline.
- Optional "women passengers only next to me" seat preference.

SCREENS (mobile)
Passenger: home search (from hub, to hub, date, passengers), available rides
list with filters, seat map, booking summary and payment, booking confirmed,
live tracking, my rides, profile.
Driver: KYC onboarding, create trip (route, hubs, time, vehicle, prices),
my trips, passenger manifest, start/end trip, earnings.

DESIGN
Clean and modern: white cards on a light grey background, deep green primary
buttons (around #0B4D3F), teal-green accents for selected seats and badges,
rounded corners, bottom tab bar (Home, My Rides, Messages, Profile). Seat map
is a top-down car view with available / booked / driver seat states. I will
supply mockup images; match them.

OUT OF SCOPE FOR NOW
Private-car carpooling, surge pricing, parcels, wallet, in-app chat (leave the
Messages tab as a placeholder), and multi-leg relay trips. But model a booking
as one or more trip legs so connected trips can be added later without a
schema rewrite.

HOW TO WORK
- Phases: (1) schema, RLS, seed data for Haldwani-Delhi hubs; (2) auth and
  roles; (3) driver KYC and trip creation; (4) search, seat map, holds;
  (5) payments, cancellations, refunds; (6) manifest, live tracking, SOS;
  (7) admin dashboard; (8) payouts and polish.
- Write tests for seat holds, fare and cancellation maths, and commission.
- Use Razorpay test mode and a mock OTP in development. Keep secrets in env
  files and give me a .env.example.
- Keep a README with setup steps and a DECISIONS.md where you note any choice
  you made that I did not specify.
- Ask me when a rule in this brief is ambiguous instead of guessing.

---

## Answers to the plan's questions (17 Nov 2026)

1. The listed seat price is what the passenger pays. GST is backed out of it and commission comes from the driver's share. The GST rate is a setting.
2. The cancellation fee is per seat.
3. The free-cancellation window is 24 hours before departure.
4. No refund after bookings close or for a no-show. This is a setting.
5. A return deal is compared with an admin-set reference fare per route.
6. Tempo travellers: model and enforce the whole-vehicle rule only; no booking flow in the MVP.
7. Payouts are manual bank transfers with the bank reference recorded, behind an interface.
8. Docker Desktop will be installed for the local Supabase stack.

The defaults listed in the plan were accepted.

## Answers after Phase 1 (27 Nov 2026)

- After bookings close, or for a no-show, the driver is paid for the seat (minus normal commission). The fee for an earlier cancellation stays with the platform.
- Show the registration number to passengers with a confirmed booking, from confirmation onwards. Model, colour and seat layout stay public. The `design-taste-frontend` skill is used for the admin dashboard and the public tracking page; the mobile app follows the supplied mockups.

## Changes after Phase 2 (30 Nov 2026)

- Phone OTP must work on local Supabase with the test numbers and the fixed code 123456, with no real SMS provider and no real credentials in the repo. The SMS provider stays behind config so MSG91 can be plugged in later.
- `apps/mobile` is split into two Expo apps:
  - `apps/passenger`, named "Routo": search, seat map, booking, payment, tracking, my rides, profile. It must not request background location.
  - `apps/driver`, named "Routo Partner": KYC, vehicles, create trip, manifest, start/end trip with selfie, live location sharing, earnings. It requests background location.
- Shared components, the theme and the Supabase, maps and payments clients live in `packages/ui` and `packages/shared`, so nothing is duplicated.
- Each app has its own app ID, icon and name, so both can be published on the Play Store.
- One account can still use both apps: a user can be a passenger and a driver.

The updated plan is in [PLAN.md](PLAN.md).

Plan approved the same day, with these changes:

1. `in.routo.app` and `in.routo.partner` are working IDs. The client's domain is confirmed before the first Play Store upload (pre-release checklist in the README).
2. A separate `packages/mobile` holds the Supabase, maps and payments clients; `packages/ui` is UI only.
3. Placeholder icons are fine.
4. Routo Partner's tabs are Trips, Earnings and Profile, with no Messages tab for now.
5. Phase 2b is approved.
6. The placeholder Twilio config is local only and must never be used for the hosted project.
