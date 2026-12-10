# Doorway plan

The product was called Routo until 2 Dec 2026; it is now **Doorway**, a provisional name kept in one file (D89).

The brief ([BRIEF.md](BRIEF.md)) asked for one mobile app with a passenger mode and a driver mode. On 30 Nov 2026 that changed to **two Expo apps**, so each can be published on the Play Store with its own name, icon and permissions. This file is the current plan; choices behind it are in [DECISIONS.md](../DECISIONS.md) (D39 to D46).

## The apps

| | Passenger app | Driver app | Admin dashboard |
| --- | --- | --- | --- |
| Folder | `apps/passenger` | `apps/driver` | `apps/admin` |
| Name on the phone and in the store | **Doorway** (store title "Doorway: Intercity Rides") | **Doorway Partner** | (web) Doorway Operations |
| Android package / iOS bundle ID | `in.routo.app` (working ID) | `in.routo.partner` (working ID) | |
| Deep link scheme | `routo://` (working) | `routopartner://` (working) | |
| Who uses it | Anyone travelling | Drivers and operators | Doorway staff |
| Sign-in | Phone OTP | Phone OTP | Email and password (`pnpm staff:create`) |
| Location | Foreground only, when the person asks for it (SOS, nearest hub). **Never background.** | Foreground and background, only while a trip is in progress | None |
| Tabs | Home, My Rides, Messages (placeholder), Profile | Trips, Earnings, Profile | |

Screens, from the brief:

- **Doorway:** search (from hub, to hub, date, passengers), rides list with filters, seat map, booking summary and payment, booking confirmed, live tracking, my rides, profile, SOS.
- **Doorway Partner:** KYC onboarding, vehicles, create trip (route, hubs, time, vehicle, prices), my trips, passenger manifest, start and end trip with selfie, live location sharing, earnings.

### One account, both apps

Both apps sign in to the same Supabase project with the same phone number, so a person has one account and one profile whichever app they use. Everyone is a passenger. Starting KYC in Doorway Partner adds the driver role (D18); until then, Doorway Partner shows only onboarding. Each app keeps its own session, so someone using both signs in once in each.

## Shared code

Nothing used by both apps is written twice.

| Package | What goes in it | Who uses it |
| --- | --- | --- |
| `packages/shared` | Platform-free TypeScript only: database types, zod schemas, fare, cancellation and commission maths, phone and account helpers, and which screen a signed-in person should see. | Both apps, the admin dashboard, Edge Functions, tests |
| `packages/ui` | UI only: theme (colours, type, spacing from the mockups), components (buttons, cards, fields, OTP input; later the seat map and hub picker), and the screens both apps show, such as sign-in and profile. Screens take their data and actions as props and call no server. | Both apps |
| `packages/mobile` | The React Native clients: Supabase with the session in the phone's secure storage and the signed-in account (Phase 2b), Doorway Partner's KYC and trip calls (Phase 3), Doorway's search and seat holds (Phase 4), Razorpay checkout (Phase 5), the MapLibre map (Phase 6, D66). | Both apps |

`packages/shared` must stay free of React Native, because the admin dashboard (Next.js) and Edge Functions (Deno) import it too. A test will fail if it ever imports `react-native` or an `expo-*` package.

Each app is then mostly its own screens and navigation, wiring `ui` to `mobile`, plus its `app.config.ts`.

## Phases

Phases 1 to 8 are done: schema, RLS and seed; auth and roles on the backend; both app shells with sign-in and profile; driver KYC, vehicles and trip creation in Doorway Partner, with KYC review in the admin dashboard; search, the seat map and seat holds in Doorway; payments with Razorpay (test mode), cancellations and refunds; the trip itself: passenger list, start with a selfie, live tracking with a family link, SOS, and ending a trip; the admin dashboard: an overview, SOS text alerts to on-call staff, complaints, hubs and routes, bookings and trips to look up, refunds by hand or by decision, and the settings (D82 to D88); weekly payouts, Driver at fault refunds, ratings both ways and complaints in both apps, with drafts of the store listings (D99 to D102, [store-listings.md](store-listings.md)). What has not yet been tried on a real phone or service is in [untested.md](untested.md).

| Phase | Scope | Doorway | Doorway Partner | Admin |
| --- | --- | --- | --- | --- |
| 1 | Schema, row level security, seed data | | | |
| 2 | Auth (phone OTP) and roles, backend | | | |
| **2b** | **App shells.** Both apps created, with names, IDs, placeholder icons and splash screens; `packages/ui` with the theme and shared components; `packages/mobile` with the Supabase client; phone sign-in and profile in both; tab layouts with empty screens. Config tests: Doorway declares no background location permission, Doorway Partner does, and the IDs differ. | ✓ | ✓ | |
| **3** | **Driver KYC and trip creation.** Doorway Partner: start KYC, upload documents (camera or gallery) to private Storage, send for review, add vehicles with their papers, create trips (route, hubs, time, vehicle, per-seat prices) as drafts or published. Admin: staff sign-in, the KYC queue, document photos, approve or send back with a reason, history from the audit log. | | ✓ | ✓ (approve KYC) |
| **4** | **Search, seat map, seat holds.** Doorway: search by from, to, day and passengers, with filters; the seat map with free, taken, women-only and driver seats; passenger names, then an 8-minute hold with a countdown; My Rides. Registration numbers hidden until payment (D63). The map moves to Phase 6 (D66). | ✓ | | |
| **5** | **Payments, cancellations, refunds.** Doorway: pay with Razorpay Checkout, see the car once paid, cancel with the refund shown first. Doorway Partner: cancel a trip with a reason, refunding every passenger. Admin: refunds to send by hand and accounts holding seats without paying. Hold limits (D67, D75). | ✓ | ✓ (cancel a trip) | |
| **6** | **Manifest, live tracking, SOS.** Doorway: the car on a map, a family link, SOS with emergency numbers. Doorway Partner (development build, D76): the passenger list and its PDF, start with a selfie, background location, end trip. Dashboard: SOS alerts; the public family page. Bookings close by themselves. | ✓ (tracking, SOS) | ✓ (manifest, start/end with selfie, background location) | ✓ (SOS) |
| **7** | **Admin dashboard.** An overview of what needs a person; SOS texts to on-call staff, with a backup after 2 minutes (D81, D82); complaints, including ones written down from a call; hubs, routes and stops; bookings and trips to look up; refunds sent by hand or decided by staff; every setting with its history. Doorway Partner stops offering closed hubs. | | ✓ (closed hubs) | ✓ |
| Design | **Doorway design pass** (2 Dec): the brand, the design system in `packages/ui`, every screen restyled, Phase 9 design previews (D89 to D95) | ✓ | ✓ | ✓ |
| **8** | **Payouts, ratings, complaints, store listings.** Weekly payouts prepared and recorded on the dashboard, bank or UPI details in Doorway Partner, Earnings by trip (D99); refunds staff mark **Driver at fault**, taken from the driver's earnings (D100); ratings both ways (D101); complaints raised and followed in both apps (D102); drafts of both Play Store listings and Data safety forms. | ✓ (ratings, complaints) | ✓ (earnings, bank details, ratings, complaints) | ✓ (payouts, Driver at fault, ratings) |
| 9 | **Connected multi-leg journeys:** one booking of several legs with transfers between them, one total price, the connection time shown, and what happens when a connection is missed (rebooking or refund rules, decided then). Its screens were designed in the design pass as static previews (D95). | ✓ | ✓ | ✓ |
| 10 | **Professional operators:** an operator account with several vehicles and hired drivers, the operator listing trips and assigning a driver, and payouts to the operator. | | ✓ | ✓ |

Phase 2b is new. It is proposed as its own stop so the two shells, the shared UI and sign-in can be tested on a phone before Phase 3 adds features to Doorway Partner.

## Before publishing on the Play Store

- Two listings under one Play Console developer account, each with its own privacy policy and Data safety form.
- Doorway Partner needs Google Play's background location declaration, with a short video showing why tracking runs during a trip. Doorway needs none.
- Real SMS: MSG91 in the `send-sms` Edge Function, behind the Send SMS hook, for sign-in codes and SOS texts (D38, D82).
- Masked calling between passengers and drivers, from 2 hours before departure until the trip ends, through a provider the client chooses (such as Exotel), behind an interface (D96).
- The final icons, and the package IDs once the client's domain is confirmed (permanent after the first upload).
