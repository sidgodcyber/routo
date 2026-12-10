# Decisions

Choices made while building Doorway (called Routo until the rebrand of 2 Dec, D89) that the brief did not specify. Each entry says what was decided, why, and where it lives, so it can be changed deliberately. Your answers to the plan's questions are recorded in [docs/BRIEF.md](docs/BRIEF.md#answers-to-the-plans-questions-17-nov-2026).

Entries marked **Confirm** are ones I'd like you to look at before the phase that depends on them.

## Money

**D1. Money is whole paise; rates are basis points.** ₹650 is stored as `65000`, and 12% as `1200`. No floating point touches money, so the app, the admin dashboard and the database always agree to the paisa. See [money.ts](packages/shared/src/money.ts).

**D2. GST is split out per seat, rounded to the nearest paisa (halves up).** A booking's totals are the sum of its seats, so cancelling one seat out of three removes exactly that seat's share. The ₹650 example from the plan comes out as fare ₹619.05, GST ₹30.95, commission ₹74.29 and driver ₹544.76. See [fare.ts](packages/shared/src/fare.ts).

**D3. Commission is charged on the fare without GST.** You confirmed that commission comes from the driver's share; I chose to calculate it on the GST-exclusive fare, so the platform never takes a cut of tax.

**D4. The default GST rate is 5%.** It is a placeholder: confirm the rate with a CA and change `platform_settings.gst_rate_bps`.

**D5. The database checks the money identities.** On every booking, leg and seat, `total = fare + gst` and `driver_net = fare − commission` are CHECK constraints. Commission recorded on a booking can never be above 20%, even if settings were somehow bypassed.

**D6. The rates in force are copied onto each booking.** Changing the commission or GST rate later does not rewrite past bookings.

## Cancellations

**D7. The fee applies from 24 hours before departure until bookings close.** Before the window: free. Inside it: 10% per seat, at most ₹100 per seat. After bookings close: no refund (setting `refund_after_booking_close`, default off). Driver cancels: full refund. See [cancellation.ts](packages/shared/src/cancellation.ts).

**D8. Who keeps money that is not refunded.** *Decided 27 Nov 2026.* A seat cancelled after bookings close, or a no-show, is settled as if the passenger had travelled: the driver earns the fare less the normal commission. The fee for cancelling earlier, inside the 24-hour window, stays with the platform. Ledger postings follow this from Phase 5.

## Seats, layouts and trips

**D9. Four seat layouts ship with the schema.** `sedan_4` (front + 3 rear), `suv_6_bench` (front + 3 middle + 2 third row), `suv_6_captain` (front + 2 captain + 3 third row), and `tempo_12` (whole vehicle only, no individual seats). Seats are named by row and position seen from above: `1A` is the front passenger seat. Admins can add layouts; the database refuses a seventh seat or individual seats on a layout of more than 6.

**D10. The six-seat cap is enforced three times.** A CHECK constraint on seat numbers, a unique key per trip, and triggers that only create seats from the vehicle's layout. A test switches every trigger off and shows the CHECK alone still refuses a seventh seat.

**D11. Seat prices are stored per seat.** Seats start at the base price. The driver adjusts individual seats, for example the front seat at +₹50 and the third row at −₹100. Changing the base price later moves every unsold seat by the same amount, so the adjustments are kept. Sold seats keep the price the passenger paid.

**D12. Once any seat is held or booked, a trip's route, vehicle, time and prices are locked.** Starting, ending and cancelling a trip will go through server functions (Phases 5–6) so refunds and the selfie check cannot be skipped. Clients can only move a trip between draft and scheduled.

**D13. A trip's stops are copies of its route's hubs, chosen by the driver.** A stop must be a hub an admin attached to that route, in the same role (pickup or drop). A booking's pickup and drop must be stops of that very trip. All three are foreign keys, so there is no column anywhere that could hold a free-text location.

**D14. Bookings close 60 minutes before departure, and a seat hold lasts 8 minutes.** These are accepted defaults, both settings. `trips.booking_closes_at` is computed by the database; any value a client sends is ignored. A trip cannot be published if its bookings would already be closed.

**D15. Return deals are compared with the route's reference fare.** The trip copies the reference fare at the time it is listed, so later changes to the route do not alter the comparison shown for existing trips. A deal must be cheaper than that fare. The seed leaves the reference fare empty, so no trip can be a deal until an admin sets a real number. The shared `returnDealSaving()` returns the saving and the compared price together, never one without the other.

**D16. A booking has legs.** The MVP always writes one leg; connected trips add more later. `booking_seats` carries the trip ID so the database can prove the seat, the leg and the stops belong to the same trip.

## Double booking (rule 5)

**D17. Two barriers, built in two phases.** Phase 1 adds the last line of defence: a unique index that allows one active booking per seat, whatever the code above it does. The tests race 8 transactions for one seat, 5 times over, and exactly one wins each time; a group booking that overlaps a taken seat fails as a whole. Phase 4 adds the hold function that passengers actually go through. It locks the seat rows in a fixed order, holds all requested seats or none, and lets unpaid holds expire. It gets its own race tests.

## Drivers, KYC and roles

**D18. Starting KYC makes the user a driver.** One account can be both passenger and driver. What a driver can do stays gated by `kyc_status`.

**D19. KYC documents are split by what they describe.** The driver needs a driving licence, police verification and a photo. Each vehicle needs an RC, a permit and insurance. Approving a driver or a vehicle is refused until every required document is approved. Listing a trip is refused if a document expires before the travel date.

**D20. Clients can only submit KYC; approval is admin-only.** A driver's app can move KYC from draft or rejected to submitted, and nothing else. Uploaded documents always arrive as pending. Changing a vehicle's registration number or layout sends it back for review.

**D21. Admins are created by hand.** No screen grants the admin role. Admins are staff accounts that sign in with email and password, separate from passenger and driver phone accounts. They are created with `pnpm staff:create` (see the README), which uses the service role key from `.env`, works on the local stack unless told otherwise, and records each change in `audit_log`. Further admins can also be granted by an existing admin.

**D22. A driver sees a booking on their trip only once it is paid.** Unpaid holds are invisible to drivers.

## Safety

**D23. The manifest is a frozen snapshot.** It is written once, when bookings close, and the database refuses any later change to it. The PDF is rendered from the snapshot.

**D24. A complaint's response deadline is 48 hours.** It is a setting (`complaint_response_hours`), fixed when the complaint is raised. Every status change is logged automatically.

**D25. An SOS always arrives as open.** Whatever a client sends, the alert is stored as a fresh open alert, so no field can stop it reaching the dashboard.

**D26. Family tracking links are long random tokens with an expiry.** The public page will be served by a server function, never by direct table access.

**D27. The face-match result columns already exist.** `trip_selfies` has them; Phase 6 adds the stub interface that fills them.

**D28. The "women only next to me" preference is self-declared.** It can only be set for a female passenger (CHECK constraint). Seat adjacency is worked out in Phase 4.

## Payouts

**D29. The ledger is append-only.** The database refuses edits and deletes. Each entry type has a fixed sign, and a correction is a new `adjustment` entry with a required note.

**D30. Payouts are manual transfers, recorded with the bank reference.** `payouts.method` names the provider (`manual_bank_transfer` for now), and a paid payout must carry the bank reference (UTR). `payout_items` records which ledger entries each payout settled, and an entry can be settled only once.

## Data and access

**D31. Every table has row level security.** A test fails if a new table is added without it. App clients have no write access at all to bookings, payments, refunds, the ledger, payouts or manifests; those are written by server code only.

**D32. Guards inside triggers stop clients setting protected fields.** Clients are allowed to update some tables, such as their profile, their driver record or their trip, but a trigger resets or refuses changes to fields they must not set, such as phone number, KYC status, ratings or trip status beyond draft and scheduled. Server code with the service role is not restricted by these guards.

**D33. What others can see about a vehicle.** *Decided 27 Nov 2026.* The model, colour and seat layout stay public, so search results can show them. The registration number is shown only to passengers with a confirmed booking on that trip, from confirmation onwards, so they can find the car at pickup. In Phase 1 the whole approved vehicle row is still readable by anyone; Phase 4 closes this before search is built, and adds tests for it.

**D34. Hub coordinates in the seed are approximate.** Each pin needs checking on a map before launch. Kashmere Gate ISBT is added as a second Delhi hub.

**D35. Tests run on a throwaway Postgres 17, without Docker.** `pnpm test` starts its own Postgres through `embedded-postgres`, with a small stand-in for the parts of Supabase's `auth` schema the migrations use ([auth-shim.sql](supabase/tests/support/auth-shim.sql)). It also reproduces Supabase's default grants, to prove the migrations remove them. The real Supabase stack still has to apply the same migrations (`pnpm db:reset`) once Docker is installed.

## Apps

*Decided 30 Nov 2026: two apps instead of one with two modes, with the changes below approved the same day. The plan is in [docs/PLAN.md](docs/PLAN.md).*

**D39. Two Expo apps: Routo for passengers, Routo Partner for drivers.** `apps/passenger` and `apps/driver` replace the planned `apps/mobile`. Each is published separately on the Play Store with its own name, icon, package ID and permissions, so the passenger app never carries the driver app's background location permission.

**D40. Package IDs are `in.routo.app` and `in.routo.partner`, as working IDs.** The same IDs are used for Android and iOS. They assume the client owns `routo.in`. The client's domain is confirmed before the first Play Store upload, because a package ID can never change after it; this is on the pre-release checklist in the README. The deep link schemes are `routo://` (already in the auth redirect list) and `routopartner://`, which Phase 2b adds.

**D41. One account works in both apps.** Both apps use the same Supabase project and phone sign-in, so a phone number is one account and one profile. Everyone is a passenger; starting KYC in Routo Partner adds the driver role (D18), and until then Routo Partner shows only onboarding. The apps keep separate sessions, so a person signs in once in each. The single app's `availableModes()` was replaced by `isDriver()` and by `signInStep()` and `partnerStep()` in [app-gate.ts](packages/shared/src/app-gate.ts), which decide the screen each app shows.

**D42. Only Routo Partner uses background location.** Routo asks for location only in the foreground, at the moment it is needed (SOS, nearest hub), and its config explicitly blocks the background location permissions so no library can add them. Routo Partner asks for background location when the driver starts a trip and stops tracking when the trip ends, with the visible notification Android requires. A test reads both app configs and fails if Routo ever declares background location.

**D43. Three shared packages: `shared` (platform-free), `ui` (UI only) and `mobile` (clients).** The admin dashboard (Next.js) and Edge Functions (Deno) import `packages/shared`, so React Native or Expo there would break them; a test enforces this. `packages/ui` holds only UI: the theme, components and the screens both apps show, which take their data and actions as props. `packages/mobile` holds the React Native clients both apps use: Supabase with the session kept in the phone's secure storage (Phase 2b), the map (Phase 4) and Razorpay checkout (Phase 5). Each app wires `ui` to `mobile` in its own screens.

**D44. Placeholder icons until the artwork arrives.** Phase 2b generates simple icons and splash screens: Routo on deep green (#0B4D3F), Routo Partner with the same mark on a dark background with a teal accent, so the two are easy to tell apart on a phone. They are replaced when you supply the real icons.

**D45. Routo Partner's tabs are Trips, Earnings and Profile.** The brief's tab bar (Home, My Rides, Messages, Profile) is the passenger app's, with Messages as a placeholder. Routo Partner has no Messages tab for now. Trips holds creating trips, the manifest and start/end.

**D46. A new Phase 2b builds the two app shells before Phase 3.** Both apps, `packages/ui`, sign-in and profile, and the config tests, as their own stop, so they can be tried on a phone before Phase 3 adds KYC and trips to Routo Partner. The phase numbers after it are unchanged.

## Driver KYC and trips (Phase 3)

**D52. KYC files are in a private Storage bucket, one folder per driver.** The bucket `kyc-documents` takes JPEG, PNG, WebP and PDF up to 10 MB. A driver may upload only into the folder named after their own user ID, and only after starting KYC; they read their own files, admins read everyone's, and nobody else reads any. A file is never overwritten: a new photo is a new file. A driver may delete an upload only if no document row points at it, which lets the app remove a file whose document failed to save. A document row must point at a file in its own driver's folder, and two rows cannot share a file. These are database rules ([20261201000100_kyc_files_and_review.sql](supabase/migrations/20261201000100_kyc_files_and_review.sql)), tested in [kyc.test.ts](supabase/tests/kyc.test.ts).

**D53. Sending KYC for review needs the licence, police verification and photo uploaded.** Each must have an upload that is waiting for review or approved and has not expired; a rejected one does not count. The licence, the permit and the insurance must carry their expiry date, and an expired document is refused at upload, because the trip check compares these dates with the travel date (D19).

**D54. Every change of review status is written to `audit_log` by the database.** Drivers, vehicles and documents each log their status changes, with the person who made them (`kyc.driver.approved`, `kyc.document.rejected` and so on). The entry holds only IDs and statuses; a reviewer's reason is kept in `review_notes`, linked to the entry (D62). Because the database writes the entry, no screen or script can make a decision without leaving a trace. The dashboard shows this history on each driver and vehicle.

**D55. A trip is created in one call, `create_trip()`, which runs as the driver.** It writes the trip, the chosen stops and the seat prices, and publishes it unless asked to save a draft, in one transaction: a failure leaves nothing behind. It is `SECURITY INVOKER`, so every row level security policy and guard trigger still applies and it gives the driver no new power. Stop times follow the route's typical offsets, counted from the first pickup the driver chose. `publish_trip()` publishes a draft later. Both say why they refuse in words a driver can act on: not verified, vehicle not approved, a document that lapses before the travel date, bookings already closed, no reference fare for a return deal.

**D56. Messages raised with SQLSTATE `RT001` are written for people.** This extends D50. The apps show them as they are; every other database error still becomes a plain sentence chosen by the app. The document labels in these messages are kept in step with the apps' by a test.

**D57. The app sets seat prices by row; the database prices each seat.** A driver enters the seat price (for the middle row), an amount the front seat costs more and an amount the third row costs less, the two examples rule 6 gives. `create_trip()` takes an adjustment per seat, so per-seat prices can be added to the app later without a database change. Before publishing, the app shows each seat's price and what the driver earns from it after GST and commission (D2, D3), using the live settings.

**D58. Tempo travellers can be registered but not listed yet.** Rule 2 makes them whole-vehicle only, and the MVP has no whole-vehicle booking (answer 6 of 17 Nov), so `create_trip()` refuses them with a reason and the app offers only vehicles with up to six seats.

**D59. Dates and times are entered and shown in Indian time.** A departure typed as 06:30 means 06:30 in India whatever the phone or server is set to; expiry dates are compared with today's date in India. The helpers are in [india-time.ts](packages/shared/src/india-time.ts).

**D60. A driver can add vehicles while their own KYC is in review.** It saves a round trip: both reviews can happen together. A vehicle that was sent back returns to review by itself when the driver uploads a new paper for it, because vehicles have no "send for review" step of their own.

**D61. The admin dashboard runs as the signed-in admin, never with the service role key.** It reads only `SUPABASE_URL` and `SUPABASE_ANON_KEY`; staff sign in with email and password (D21), and every page and action checks with Supabase that the person is an admin. Row level security decides what each query may do, exactly as for the apps. Pages are never cached or indexed and send no referrer, and links to KYC files work for five minutes. Phase 3 builds only sign-in and the KYC review; the rest of the dashboard is Phase 7. Its look is the `framed-sheet` app style of the `design-taste-frontend` skill (seed 1408558097), on Routo's colours, as agreed on 27 Nov.

**D62. A deletion request is met by anonymising the account; the audit log stays append-only and holds no personal data.** Agreed 1 Dec. India's data protection law (DPDP Act, 2023) lets people ask for their data to be erased, while `audit_log` can never change (Phase 1) and refers to the people who acted. So:

- **The audit log holds only IDs, statuses and roles,** never a name, phone number, email or document detail. The database refuses any other key in an entry's `before` or `after` (`audit_log_no_personal_data`, [20261201000300_audit_log_ids_only.sql](supabase/migrations/20261201000300_audit_log_ids_only.sql)). A reviewer's free-text reason can mention any of these, so it is kept in `review_notes`, linked to its audit entry and to the driver it is about, and the dashboard's history reads it from there. `pnpm staff:create` records the new user's ID and role, not their email. Entries written before this change on the local stack (staff emails and reasons) stay, because the log cannot be edited; the constraint checks every new entry.
- **On a deletion request** the person's profile keeps its ID but loses its personal fields (gender, emergency contact, phone number and the like), and its name becomes "Deleted user". Their KYC files, photos and document details are deleted, and so are the `review_notes` about them.
- **Records the law requires are kept,** linked to the anonymous ID: bookings, payments, refunds, trips and payouts. How long they are kept is a platform setting, not a constant, so it can follow legal advice (GST records, for example, must be kept for about six years); after that they are removed or fully anonymised.
- **Not built yet.** The deletion flow, the retention setting and the clean-up job come later. Until then the end-to-end tests reuse their accounts rather than delete them.

## Search and seat holds (Phase 4)

**D63. Passengers see drivers and vehicles only through search; the registration number only after paying.** This closes D33. The public read policies on `drivers` and `vehicles` are gone: a driver reads their own rows and admins read all. Passengers get what search needs from three functions, `search_trips()`, `trip_listing()` and `trip_seat_map()`: the vehicle's make, model, colour, seat layout and air conditioning, and the driver's display name and rating. `trip_listing()` adds the registration number only for a passenger with a paid (confirmed or completed) booking on that trip, so it appears from Phase 5. Which booking holds a seat (`trip_seats.booking_id`) is hidden from app clients. Tested in [holds.test.ts](supabase/tests/holds.test.ts) and [schema.test.ts](supabase/tests/schema.test.ts).

**D64. Seats are taken only through `hold_seats()`.** It holds every chosen seat or none, for `seat_hold_minutes` (8, D14), and writes the booking, its leg and its seats in one transaction, priced with the same fare split as `packages/shared` (a test compares the two to the paisa). It is `SECURITY DEFINER` because clients have no write access to bookings (D31); it checks the caller itself. Every hold on a trip locks that trip's seats (at most six) in seat order, so holds on one trip queue rather than deadlock, and the unique index from D17 stays as the last barrier. The race tests run 8 passengers at one seat and overlapping group holds, five rounds each.
- A hold that has lapsed frees its seats at once: search and the seat map count only paid bookings and holds still in time. The next hold on that trip marks it expired; `release_expired_holds()` is there for a scheduled job in Phase 5. Until that job runs, a lapsed hold still counts for the Phase 1 rule that locks a trip's time and prices once seats are held (D12). No screen edits a published trip yet, so nothing notices; since Phase 5 the job runs every minute (D75).
- One hold per passenger per trip: choosing again replaces the earlier hold. A passenger can let a hold go (`release_hold()`); it is then shown as "Seats released", not as a cancelled booking.
- Names and genders are asked before the hold, not after, because the women-only rule (D65) depends on who sits where, and the manifest (rule 4) needs a name per seat. The first seat starts with the account holder's own details.
- Search finds trips by the Indian date of the passenger's pickup, which can differ from the trip's first stop. A driver sees their own trips in search, labelled "Your trip" (D69), and cannot hold seats on them. The seat map is read again every 10 seconds while open, so seats others take turn grey.

**D65. "Women passengers only next to me" uses a list of which seats are side by side.** Seat codes cannot tell: 2A and 2C of a captain-seat SUV have an aisle between them, while 3A and 3C of a bench SUV sit together. `seat_layout_neighbours` lists the pairs for each layout. A woman who asks for it is refused a seat beside anyone who is not a woman, and nobody but a woman can take a seat beside her; the seat map marks those seats "Women". It applies between different bookings only: a woman may sit beside the people she books with. It ends when her hold lapses or is released. *Agreed 1 Dec:* the front seat counts as having no neighbour, because the person beside it is the driver, who is not a passenger. The seat map labels it "Next to the driver", and so does the passenger form, so passengers know before choosing it.

**D66. The map moves to Phase 6, with live tracking.** *Agreed 1 Dec.* The plan put MapLibre in Phase 4, but it needs a development build and cannot run in Expo Go, which is how the apps are tried on a phone, and nothing in search needs a map. Places are picked from a list by city, with "Anywhere in Delhi" for cities with several hubs. The map arrives with tracking, which needs a development build anyway for background location.

**D67. Limits on holding seats without paying.** *Approved 1 Dec, built in Phase 5 (D75).* One account can hold up to six seats on a trip for 8 minutes, let them lapse and hold them again, without ever paying; phone sign-in makes this slower but does not stop it. So:
- After 3 unpaid holds on the same trip in a day, a passenger cannot hold seats on that trip for 6 hours.
- An account can hold at most a set number of seats across all trips at the same time: a new setting, `max_held_seats_per_account`, default 6. A hold that would go over it is refused with a reason.
- The dashboard shows accounts that do this often.
Until Phase 5, the only limits are one hold per passenger per trip (D64) and six seats per hold.

## From the first phone test (1 Dec)

**D68. KYC photos are read with `expo-file-system` and checked before upload; documents ask for more.**
- *The bug:* every document uploaded from a phone was the 14 bytes of text `File not found`, labelled as a JPEG. Routo Partner read the picked photo with `fetch()` of its local file address, which in Expo Go answered "File not found", and the answer was not checked. Storage accepted it because it checks only the type a file claims to be. Photos are now read with `expo-file-system`, and both the app and `uploadKycDocument()` check the first bytes of the file (`sniffKycFileType()`). Anything that is not a real JPEG, PNG, WebP or PDF is refused with "That photo could not be read. Take it again." before it reaches Storage. The end-to-end test now uploads a real image and checks that every link the review page shows returns that image.
- *The review page* shows "Couldn't load this document" with **Try again** (which reloads the page and makes fresh links) instead of the browser's broken-image icon, and tells the reviewer to reject a file that still fails.
- *Your photo* is taken there and then with the front camera; the gallery is not offered for it. The server cannot tell how a photo was taken, so the reviewer still compares it with the licence. Some Android phones open the back camera even when asked for the front one.
- *The driving licence number is required*, in the app (which also checks it looks like a licence number: two letters, then 8 to 20 letters and digits, spaces and dashes allowed) and in the database.
- *Police verification asks for the date it was issued*, required and not in the future, in the app and in the database. The review page shows its age and flags a certificate older than `platform_settings.police_verification_max_age_months` (6 to start with) with "Check the date". It is flagged, not refused: the reviewer decides.

**D69. Drivers see their own trips in Routo's search, labelled "Your trip".** Hiding them looked like "No rides" to a driver checking their listing. The result is labelled "Your trip", the trip shows its seat map as passengers see it but nothing can be chosen, and a note says "You can't book seats on your own trip." `hold_seats()` still refuses such a hold.

**D70. A document whose file is not a real photo or PDF cannot be approved.** Agreed 1 Dec, after three damaged files were approved in the first phone test. When the review page opens, the server reads the first 16 bytes of each file through its short-lived link ([file-check.ts](apps/admin/lib/file-check.ts)). A file that is missing, empty or not a JPEG, PNG, WebP or PDF is shown as "This file is not a readable photo or PDF" instead of the picture, and its **Approve** button is disabled with a note to reject it and ask the driver for a new upload. `reviewDocument()` makes the same check before every approval, so the server refuses even if the button is bypassed. A file that cannot be checked at that moment (Storage not answering) is treated as not readable. Tested in [file-check.test.ts](apps/admin/lib/file-check.test.ts) and end to end in [partner-flow.test.ts](e2e/partner-flow.test.ts) with a damaged file put straight into Storage.

## Payments, cancellations and refunds (Phase 5)

**D71. Razorpay is reached only from two Edge Functions, in test mode, and Checkout runs in a WebView.** `payments` (signed-in users) creates orders, checks payments, and cancels bookings and trips; `razorpay-webhook` takes Razorpay's notifications ([supabase/functions](supabase/functions)). The key secret and webhook secret live only in the functions' secrets (`supabase/functions/.env` locally, `supabase secrets set` on a hosted project); the apps never see them, and the key ID reaches the app with each order. Live keys (`rzp_live_`) are refused unless `ROUTO_ALLOW_LIVE_PAYMENTS=true`. Routo opens Razorpay Standard Checkout in a WebView, because the native Razorpay SDK needs a development build and Expo Go has none; links to UPI apps are handed to the phone. The functions' request handling is plain TypeScript that the tests run in Node against the local stack, with a stand-in for Razorpay; the database decides everything about money.

**D72. A booking is confirmed only by a payment Razorpay vouches for, once.** The app reports Checkout's result; the function checks its signature with the key secret, asks Razorpay for the payment, captures it if only authorised, then `payment_confirm()` books the seats. The webhook does the same for a payment the app never reported (the phone went offline), and each webhook delivery is recorded once by its event id. Confirming twice changes nothing.
- Starting to pay extends the hold once, to `payment_window_minutes` (10) from then, so a passenger is not cut off mid-payment. Retrying reuses the same order.
- A payment that arrives after the hold ended still gets the seats if nobody else has taken them. If they were taken, or the trip was cancelled meanwhile, the payment is refunded in full at once (reason `paid_after_hold_expired`), and the passenger is told so.
- A second payment for a booking already paid for is refunded in full (new reason `duplicate_payment`).
- A failed payment leaves the hold in place, so the passenger can try again within the time left.

**D73. Refunds go back automatically; the ones Razorpay does not take are listed for staff.** Each refund is a row in `refunds`, sent to Razorpay straight away and marked processed, pending or failed. One that fails (Razorpay down, or not set up) is kept with the reason, the passenger is told Routo will send it, and the dashboard's new **Payments** page lists it with the Razorpay payment ID, as it does refunds still pending after a day. Recording a refund sent by hand from the dashboard comes with the rest of the dashboard in Phase 7.

**D74. Cancelling follows rule 8 seat by seat, in the database.** `private.seat_cancellation()` is the database's copy of `quoteSeatCancellation()` in `packages/shared`, and a test compares the two across prices and times. The passenger sees what comes back before confirming: free until 24 hours before departure, then 10% of each seat, at most ₹100, and nothing once bookings have closed (D7). A driver can cancel a trip that has not started, with a reason the passengers see: every paid passenger gets a full refund and holds on it are let go. Starting and ending trips are Phase 6. Ledger entries for drivers are written when the trip ends (D78); Phase 5 records each seat's fee and refund for them.

**D75. The limits of D67 are in `hold_seats()`, and lapsed holds are tidied every minute.** Three new settings: `max_held_seats_per_account` (6 seats held at once across all trips), `unpaid_holds_per_trip_limit` (3) and `unpaid_hold_block_hours` (6). An unpaid hold is one that ran out or that the passenger let go, in the last 24 hours; choosing other seats on the same trip replaces a hold and does not count. The refusals say how long to wait ("You can hold seats on it again after 16:40."). The dashboard's Payments page lists accounts with 3 or more unpaid holds in the last 7 days. Where `pg_cron` is available (on Supabase, not in the test database) `release_expired_holds()` runs every minute, which also ends the trip lock of D64.

## The trip itself (Phase 6)

**D76. Routo Partner runs as a development build, made with EAS Build; Routo stays in Expo Go.** Background location cannot run in Expo Go, so Routo Partner needs its own build. A local Android build was not possible on the development PC: it has no JDK or Android SDK, and they and a build need about 10 GB, more than its drives have free. `apps/driver/eas.json` has a `development` profile that makes an installable APK on Expo's servers (a free Expo account is enough). The build contains no keys and no server address: like Expo Go, it loads the app's code from `pnpm driver` on the laptop. Routo needs nothing Expo Go lacks (its map is a WebView, D79; SOS uses foreground location only), so it stays in Expo Go until store builds.

**D77. Bookings close by themselves, and the passenger list is frozen then.** Every minute (`pg_cron`), trips whose `booking_closes_at` has passed move to `booking_closed`; unpaid holds on them are let go and the list of paid seats is written to `trip_manifests`, which cannot be changed afterwards (D23). Opening the list or starting the trip does the same at once, so nothing waits for the job. Until then the driver sees a preview marked "not final". The list has each passenger's seat, name, stops and times, and booking reference, but no phone numbers. Routo Partner turns it into a PDF on the phone to save or share; no PDF is stored on the server (`trip_manifests.pdf_path` stays empty).

**D78. A trip starts with a selfie taken then, and runs until the driver ends it.** The driver can start from 30 minutes before departure (setting `trip_start_window_minutes`), and never before bookings close; one trip at a time. The selfie (front camera only) goes to a private `trip-selfies` bucket, one folder per driver, readable by the driver and admins. Face matching is the stub interface the brief asks for ([face-match.ts](supabase/functions/_shared/face-match.ts)); every selfie stays `not_checked` until a provider is chosen. Ending the trip completes its bookings and writes the driver's ledger entries (D8, D74): fare and commission for each paid seat and for each seat cancelled after bookings closed; fees for cancelling earlier stay with the platform.

**D79. Live tracking: the phone sends its position every 15 seconds or 25 metres; the map is Leaflet with OpenStreetMap tiles.** Routo Partner sends positions from a background task while the trip runs, with Android's notification showing. *Changed 1 Dec:* positions that cannot be sent (no signal) wait in a queue in a file on the phone, up to about three days of them, and go up oldest first, in batches, when the signal returns, when the app opens, and when the trip ends, so each trip's route history is complete ([location-queue.ts](packages/mobile/src/location-queue.ts)). The server accepts a driver's points while the trip runs and for a day after it ends, but only points recorded between its start and its end; points it refuses for good are dropped from the queue rather than retried. The live map still shows only the latest position. Passengers who paid see the car on a map in Routo, read again every 10 seconds. The map is Leaflet in a WebView, not MapLibre (D66): it runs in Expo Go, needs no key, and is the same map as the family page. **Before launch:** OpenStreetMap's own tile servers are not for production apps. The tile address is kept in one place in Routo's map and one on the family page, so the provider can be swapped; you will choose between Ola Maps, Mappls and MapTiler before launch.

**D80. Family links: a public page at `/track/<token>`, served by the dashboard app.** A passenger with a paid seat makes a link (64 random characters) and sends it from the phone's share sheet. It works until a day after departure, or two hours after the trip ends, and the passenger can turn it off. The page shows the car (make, model, colour and registration, so family can recognise it), the driver's name, the passenger's own stops and times, and the car's position, updated every 15 seconds; nothing about other passengers. It needs no account: `share_link_view()` returns only what the token allows. It is served by the Next.js app because Supabase Edge Functions cannot serve web pages; the sign-in check skips `/track`. Pages are not indexed and send no referrer. Locally the link points at the dashboard on the laptop (port 3000); set `EXPO_PUBLIC_TRACKING_URL` for a hosted address. *Agreed 1 Dec:* before launch the family page moves to its own public domain, apart from the staff dashboard.

**D81. SOS goes to the dashboard at once, with the passenger's position, trip and car, and shows emergency numbers.** Routo asks for location only when SOS is pressed (D42) and waits at most 8 seconds for it; an SOS without a position is still sent. The alert is always stored as open (D25). The dashboard's SOS page lists open alerts first, with the passenger's and driver's numbers to call and a map link, refreshes every 10 seconds, and shows a count in the sidebar; staff mark "I'm on it", then resolve with a note. *Decided 1 Dec, built in Phase 7 (D82):* a new SOS sends an SMS at once to an on-call number (a setting), through the same Send SMS hook as sign-in codes (D38); if nobody taps "I'm on it" within 2 minutes (a setting), a second SMS goes to a backup number (a setting). **The client must name the on-call staff and the backup** before launch: who carries each phone, and at what hours.

## The admin dashboard (Phase 7)

The brief gives staff four jobs: approve drivers (Phase 3), manage pickup hubs, handle complaints, and handle refunds and payouts. Phase 7 adds the overview, the SOS text alerts of D81, complaints, hubs and routes, looking up bookings and trips, refunds staff send or decide on, and the settings. Payouts stay in Phase 8, with ratings and the complaint and rating screens in the apps (D84). Everything still runs as the signed-in admin, never with the service role (D61).

**D82. SOS texts: the database decides who is texted; the `send-sms` Edge Function delivers.** A new SOS queues a text to the on-call number at once (a trigger on `sos_alerts`; a failure there can never stop the alert itself, D25). Every 15 seconds `pg_cron` texts the backup number for alerts still open (nobody tapped "I'm on it") after `sos_backup_after_minutes` (default 2, between 1 and 30), and only for alerts under an hour old. Each text is a row in `sms_messages`, at most one per alert and purpose, with its status: queued, sent, failed (after 3 tries, 20 and 40 seconds apart) or not sent with the reason (no number set, no SMS provider). The SOS page shows these under each alert, so staff see when nobody was texted. The text says who, their number, the trip, car and driver, the time and a map link, in under 320 characters.

- **Who:** names and numbers are in `alert_contacts`, one row only admins can read: `platform_settings` is readable by anyone, and these are staff's personal numbers. Changes are logged with IDs only (D62). With no on-call number set, the overview, the SOS page and the sidebar say so.
- **How the text leaves:** the database calls `send-sms` through `pg_net` as soon as a text is queued, and again from the 15-second job for retries. The function sends only rows it claims from `sms_messages`, each once, so a stranger calling it can at most make delivery happen sooner; it therefore runs without a JWT (`verify_jwt = false`). Its address is a row in `private.sms_dispatch`, set by `supabase/seed.sql` locally and by one line of SQL on a hosted project (README).
- **The same switch as sign-in codes (D38):** `send-sms` also answers Supabase Auth's Send SMS hook, checking the hook's Standard Webhooks signature (`SEND_SMS_HOOK_SECRET`). The provider is chosen by its `SMS_PROVIDER` secret. **None is built yet:** MSG91 goes in [sms.ts](supabase/functions/_shared/sms.ts) before launch, and then both sign-in codes and SOS texts go out through it once the hosted project's hook points at `send-sms`. Until then, codes get the same refusal as the database hook and every SOS text is recorded as not sent.
- **Before launch:** the client names the on-call staff and the backup (D81), and someone sends a real test SOS once MSG91 is in.

**D83. The dashboard opens on an overview of what needs a person now.** Open SOS, complaints past or near their deadline, refunds to send by hand, KYC waiting and SOS texts that did not go out, most urgent first, each with a count and a link; items with nothing waiting stay, showing zero, so staff can see they were checked. Beside it, today's trips by state and the paid seats on them. One database call (`ops_overview()`) feeds the page and the sidebar's counts. Signing in now lands here instead of on KYC review.

**D84. Complaints: staff take one, add notes, and close it with what was decided.** The queue lists open complaints by deadline (48 hours, D24), late ones in red, with who raised it, the booking and who is handling it. "Take it" assigns it and records the first response; notes are for staff only; closing needs the decision in words, as resolved or not upheld. Every step is in the complaint's history, written by the database. Staff can also **write down a complaint that came by phone or message** (`complaint_log()`): it belongs to the person whose Routo number it is, the booking code must be theirs or one they drove, and the deadline starts then. *Agreed 2 Dec:* the apps get their own complaint and rating screens in Phase 8, where people will also see the decision. Until then staff tell them by phone, and the page says so.

**D85. Hubs and routes are edited in the dashboard; a closed hub takes no new trips.** Staff add cities, hubs (name, city, address, where exactly to wait, and the pin copied from a map, which must fall inside India), routes (one direction each), and put hubs on a route as pickups or drops in travel order, with the minutes after the first pickup that new trips use to suggest times. Stops move up and down; a stop that trips have used cannot be removed, because bookings point at it: the hub is closed instead. A closed hub is refused for new trips by the database (rule 3), hidden from Routo Partner's trip form and Routo's search, and kept on trips already listed. The reference fare for return deals (rule 7) is set per route here. Every change is in the audit log, IDs only.

**D86. Support looks up bookings by code, phone or number plate, and trips by day.** A booking's page shows its seats, every payment and refund with Razorpay's IDs, the money split (fare, GST, commission, fee kept), and any complaint or SOS. A trip's page shows driver and car, the passengers, the stops with times, the start selfie (a link that lasts a minute), the last position and how many were sent. The day's list marks a trip on the road whose position has not come in for 10 minutes.

**D87. Refunds staff send by hand, or decide on.** A refund Razorpay did not take (D73) is sent from the bank and recorded with the transfer's bank or UPI reference, which takes it off the list. Staff can also give a refund on a paid booking (a complaint, a goodwill gesture) of any amount up to what was paid and not yet refunded, with a reason; the payments Edge Function checks the person is an admin and sends it to Razorpay like any other. **By default it comes out of Routo's share: the driver's ledger is not changed.** *Decided 2 Dec, built with Phase 8's payouts:* giving a refund gets a **Driver at fault** option, which deducts the refund from the driver's earnings instead, as a ledger entry with a reason the driver sees in Routo Partner's Earnings. **The client decides the policy for when staff may use it.** A note Razorpay's answer adds to a refund is now appended instead of replacing the note already there, so the reason staff gave is kept.

**D88. Every setting is editable within the database's limits, and every change is kept.** The settings page shows each rule in the unit people use (per cent, rupees, minutes), with its limits beside it; the form refuses what the database would (commission above 20%, rule 9). Changes apply to new bookings and trips. The last 30 changes are listed with who made them. A change made by server code used to be credited to whoever had last changed the settings; it is now credited to nobody ("System").

## The Doorway design pass (2 Dec, before Phase 8)

The client's new brand and design system ("Doorway UI/UX design system v1.0", with a mockup sheet in [design/](design/)) were applied to both apps and the dashboard. Logic, data and rules did not change; the earlier tests pass with only their wording updated.

**D89. The brand is Doorway, kept in one file because the name is provisional.**
- The passenger app is **Doorway**, the driver app **Doorway Partner**, the dashboard **Doorway Operations**. The working store title is "Doorway: Intercity Rides".
- Every name, the tagline ("Your journey, connected.") and the team names live in [brand.json](packages/shared/src/brand.json). One edit there renames the apps (both `app.config.ts` read it), the store titles, and every user-facing mention in the apps, `packages/mobile` and the dashboard. A test ([brand.test.ts](apps/brand.test.ts)) fails if "Routo" reappears in text a person reads.
- The database and the Edge Functions cannot read that file, so their messages no longer name a brand: "Only staff can do this.", "No account has this phone number.", SOS texts start "SOS alert.", and the sign-in code text reads "123456 is your sign-in code." The SMS sender ID will carry the brand. These are wording changes only ([20261207000100_brand_neutral_messages.sql](supabase/migrations/20261207000100_brand_neutral_messages.sql)).
- **Unchanged:** package IDs (`in.routo.app`, `in.routo.partner`), link schemes, the Expo slugs, the `@routo/*` workspace names and the database. Package IDs move to Doorway's domain before the first Play Store upload (README, Before launch).

**D90. The design system is tokens in `packages/ui`, mirrored in the dashboard's CSS.**
- **Colours, as specified:** Midnight Navy `#10264A` (primary), Deep Teal `#168C88` (accent), Mint `#72C9BC`, Mist `#EAF4F3` (soft background), Slate `#26364C` (secondary text), white. No orange and no purple, which [theme.test.ts](apps/theme.test.ts) checks.
- **Two derived colours, for legibility only:**
  - **Teal Ink `#0F6E6B`**, a darker Deep Teal for small teal text. Deep Teal on white is 4.1:1, under the 4.5:1 body-text minimum. For the same reason, primary buttons are Midnight Navy, not teal, as in the mockup.
  - **Slate 70 `#55606F`** for captions and meta text, because Slate is nearly as dark as Navy and a quieter tier was needed.
  - The test checks every text colour on every surface. Red `#B42318` is kept for errors and SOS only. "Waiting" states are Navy on Mist (they were amber).
- **Type:** Manrope for headings, Inter for body text. Both are loaded at start from `@expo-google-fonts` (JavaScript and font files only, so Doorway Partner's development build does not need rebuilding); the splash stays up until they are ready.
- **Spacing, radius and component sizes are tokens:**
  - spacing 4 to 48; radius 8, 12, 16, 24 and pill;
  - buttons and inputs 52 tall, chips 40, seats 76, touch targets at least 48.
- **Shapes and surfaces:** buttons are pills, cards are white with a 1px edge and no shadow.
- **Icons:** one line set, Ionicons outline icons (already in the apps).
- **Dashboard:** the same colours and faces; the frame is Mist.

**D91. Women-only seats are marked by a symbol, not a colour.** They were pink. Pink sits next to purple, which the brief excludes, and colour alone is weak for people who see colour differently. A seat next to a woman who asked for women-only neighbours has a dashed Slate outline and a woman symbol, and the legend explains it.

**D92. The journey line is the design's one signature element.** Every ride is drawn as its stops on one teal rail: on the rides list (a short strip), the seat screen, the booking and its confirmation, tracking, and the driver's trip. It comes from the brand's connection loop. Phase 9's connected journeys are the same rail with more legs and transfer points, so single rides already look like what connected journeys will be.

**D93. Where the mockup shows what Routo does not have, the screens show what is true.**
- **No arrival estimate ("8 min away"):** none is computed. Tracking shows the scheduled times and a three-step progress bar (Pickup, On the road, Arrived) driven by the trip's real state.
- **No made-up rating ("4.8 (2.4k)"):** until ratings exist (Phase 8) a driver shows "New on Doorway".
- **"Verified driver"** is shown because it is true: only KYC-approved drivers can list trips.
- **No Call button on the driver card:** passengers are not given the driver's number. The card has Share (the family link) and SOS. *Decided 2 Dec:* masked calling is added before launch (D96).
- **No people's photos:** drivers appear as initials, because the only photo of a driver is their private KYC photo.
- **Seat by seat only up to 6 passenger seats (rules 1 and 2).** The mockup prices a minibus per seat. The rides list instead has a **Tempo travellers** chip that explains they are booked as a whole vehicle, which is not offered yet, and lists no fake results.
- **The tabs stay Home, Bookings, Messages, Profile.** "My Rides" is renamed Bookings, as in the mockup. The mockup's "Explore" tab had no content. Messages remains the brief's placeholder.
- **Not shown:** "Save" amounts (a return deal always shows the fare it is compared with, rule 7), wallet, referrals and round trips. No gradients, fades or decorative shapes: the home picture ends on a flat edge, under the search card.

**D94. The pictures are placeholders taken from the mockup.** Listed in [design/README.md](design/README.md):
- the home road photograph and the two vehicle pictures are low-resolution crops of the mockup sheet. They show a kind of vehicle, never the driver's own car, and are **replaced before launch**.
- the app icon and mark were redrawn as a vector ([design/doorway-mark.svg](design/doorway-mark.svg)), because the mockup's icon is about 130 pixels, too small for a 1024-pixel app icon. The wordmark is cut from the logo file. Both are replaced by the designer's master files when they exist.

**D95. Phase 9's connected journey has static design screens now, with no booking logic.** In development builds only, Profile has "Design preview: connected journey". It shows an itinerary of two rides with a change at Haldwani Bus Stand, the wait between them, each leg's price and the total, then the confirmation. The data is fixed sample data in [preview-data.ts](packages/ui/src/preview-data.ts), and the total is computed from the legs. What happens when a connection is missed is decided in Phase 9.
**D96. Passengers and drivers call each other through masked numbers, before launch; not built yet.** A passenger with a confirmed booking can call the driver, and the driver can call the trip's booked passengers, from 2 hours before departure until the trip ends. A masking provider such as Exotel connects the call, so neither side ever sees the other's real number. The provider sits behind an interface, like the SMS provider (D38, D82): one place to plug it in, and the apps never hold a number. **The client chooses the provider.** Until it is built, the driver card shows Share and SOS only (D93).

**D97. The keyboard is handled in JavaScript, by every Screen, and no native setting changes.** Expo SDK 58 apps draw edge to edge on Android, and then `softwareKeyboardLayoutMode: 'resize'` (Expo's default, which neither app overrides) no longer shrinks the window: the keyboard simply covers the bottom of the screen. Changing that setting would be a native change and need a new Doorway Partner build, and would not fix it. Instead [keyboard.tsx](packages/ui/src/keyboard.tsx) measures how far the keyboard reaches into each Screen and gives that room back at the bottom, so the BottomBar with the main action rides on the keyboard, and every TextField asks its Screen to scroll it into view when focused. One shared place, no new dependency, no new build.

**D98. Typed dates use one DateField with a calendar drawn in JavaScript; vehicles are picked from a list.** [DateField](packages/ui/src/date-field.tsx) opens the number pad, puts the slashes in (09092030 → 09/09/2030; backspace takes a slash with the digit before it) and keeps the DD/MM/YYYY text the forms already validate. Its calendar is plain React Native rather than `@react-native-community/datetimepicker`, which would need a new Doorway Partner build. Add a vehicle picks the model from [the common outstation vehicles](packages/shared/src/vehicle-models.ts), with **Other** for free text, after "Innova crusta" reached a passenger's screen. A registration number belongs to one vehicle record across all accounts: the database's unique constraint already enforced it, and a second account now reads "This vehicle is already registered on Doorway. Contact support if it's yours."

## Phase 8: payouts, ratings, complaints in the apps

**D99. Drivers are paid weekly, from the ledger, by staff who record each transfer.** Rule 9's week runs Monday to Sunday, India time. On Monday staff open the dashboard's new **Payouts** page and press *Prepare last week's payouts*: `payouts_prepare()` makes one pending payout per driver for every ledger entry not yet in a payout and made before Sunday midnight (earlier weeks' leftovers included), and links those entries to it (`payout_items`), so no entry is ever paid twice. A balance of zero or less makes no payout: deductions wait for later fares and nothing is taken from the driver's bank. Pressing it twice changes nothing. Staff send each payout by bank transfer or UPI to the details the page shows, then **record the reference (UTR)**; that adds a `payout` entry to the ledger, so the balance comes down by exactly what was sent (D30). A payout that cannot go (the bank returned it, or staff hold it) is stopped with a reason the driver sees; its entries are released and go into the next week's payout. Every step is in the audit log.
- **Bank details:** the driver adds a bank account (number typed twice, with its IFSC) or a UPI ID, or both, in Doorway Partner's Earnings. The database checks their shape. Because changed bank details are how a stolen account would steal a payout, every change is logged, and the Payouts page warns staff and asks them to call the driver when details changed in the 7 days before a payout.
- **Earnings tab:** what the next weekly payout will pay (or what will come off later fares), payouts on their way and paid with their reference, and each trip's fares, commission and any deduction with its reason.
- **Not automatic yet:** preparing is a button, not a scheduled job, so a person checks the week before money moves. It can become a Monday `pg_cron` job later. Sending stays manual until RazorpayX (which needs a fixed outgoing IP, see the README's Before launch).
- **The client decides** who on their team sends payouts, and on which day.

**D100. A refund staff give can be taken from the driver when the driver was at fault.** The refund form on a booking has a **Driver at fault** checkbox (D87). Ticked, `refund_by_staff()` also writes a `refund_reversal` ledger entry for the full refunded amount on the trip's driver, linked to the refund (one entry per refund) and carrying "Driver at fault: " and the reason staff wrote. The driver sees it in Earnings under that trip, and it comes off their next payout. Unticked, as before, it comes out of Doorway's share. The booking page marks such refunds. The full amount is deducted, including the GST part the passenger paid; **the client decides the policy** for when staff may tick it, and whether part of it should stay with Doorway.

**D101. Ratings go both ways, once each, for 14 days after the ride.** When a trip ends, the passenger rates the driver from the booking, and the driver rates each booking from the trip page: 1 to 5 stars and an optional comment of up to 500 characters. `rate_ride()` checks the caller rode or drove that booking, that the ride has ended, and that it is within 14 days; a rating cannot be changed or deleted. A driver's average and count are kept on `drivers` by a trigger. Passengers see a driver's average only once the driver has 3 ratings (`MIN_RATINGS_SHOWN`); before that, "New on Doorway". Ratings of passengers are seen by staff only, on the booking page, with the passenger's average; they are not shown to drivers, so a low rating cannot follow a passenger from trip to trip. **The client decides** whether 3 is the right threshold and whether a passenger's rating should ever be shown to drivers.

**D102. Complaints are raised and followed in both apps, and staff notes stay with staff.** A passenger reports a problem from a booking (booked, completed or cancelled), a driver from a passenger on their trip, through `complaint_raise()`; the trip is taken from the booking. One open complaint per person per booking, so a second tap does not file it twice. Both apps list the person's complaints with where each stands ("Received", "Being looked into", "Resolved", "Closed"), the 48-hour reply time (D24), and the decision staff wrote once it is closed (`my_complaints()`). Two Phase 1 gaps were closed: the person who complained could read staff's notes on it (now staff only), and a complaint could name any trip (now only one the person rode or drove). A passenger does not see complaints about them. Choosing the safety category points to SOS and 112, because a complaint is not read at once.

## Tooling

**D36. Package versions are the latest stable at install time.** That is TypeScript 7.0, Vitest 5.1, Zod 4, the Supabase CLI 3.2 and Postgres 17, matching the local Supabase stack. Exact versions are in `pnpm-lock.yaml`.

**D37. `packages/shared` is consumed as TypeScript source, with no build step.** The Expo and Next.js apps compile it directly. The same goes for `packages/ui` and `packages/mobile`.

**D47. The apps are on Expo SDK 58 (React Native 0.88, React 19.3) and TypeScript 6.0.** `expo install` picked the versions SDK 58 supports, including TypeScript 6.0 for the apps; the rest of the repo stays on 7.0. The pnpm workspace keeps its default isolated `node_modules`: both apps bundle with it, and every package resolves the same single copy of React and React Native.

**D48. The session lives in the phone's secure storage, in chunks.** Supabase keeps the signed-in session in `expo-secure-store` (Android Keystore, iOS Keychain), not in plain app storage. A session is larger than one secure entry should hold, so [secure-storage.ts](packages/mobile/src/secure-storage.ts) splits it into chunks of 1,800 characters and treats a value with a missing chunk as signed out, never as half a session.

**D49. Signing out signs out only this app on this phone.** Each app keeps its own session (D41), so signing out of Routo leaves Routo Partner signed in, and other phones are not affected.

**D50. Errors are shown as plain sentences, never as server text.** [auth.ts](packages/mobile/src/auth.ts) turns each error into something a person can act on: a wrong code, waiting before asking again, no connection. The one exception is the SMS hook's own message, which is written for people. When the app points at a Supabase on this computer, a connection error also explains that a phone cannot use `127.0.0.1`.

**D51. Phase 2b is tried in Expo Go.** Sign-in, profile and the tabs need nothing Expo Go lacks, so no Android build is needed yet. A development build becomes necessary in Phase 6, for background location.

**D38. The SMS provider sits behind Supabase's Send SMS hook.** Supabase Auth sends every OTP through the hook set in `[auth.hook.send_sms]` (in `supabase/config.toml` locally, under Auth Hooks in the dashboard for a hosted project). Locally the hook is the database function `public.send_sms_without_provider`, which sends nothing: the test numbers +91 99999 00001 to 00005 accept the fixed code 123456 without reaching the hook, and any other number gets a clear error. MSG91 is not one of Supabase's built-in providers, so it will be an Edge Function the hook points at, with its keys in that function's secrets. Nothing in the repo is a real credential. The Supabase CLI only turns phone sign-in on when a built-in provider is enabled, and does not count the hook, so the Twilio section is enabled with placeholder values; while the hook is enabled, Supabase Auth never calls Twilio. **The placeholder Twilio config is for the local stack only and must never be used for the hosted project.** The hosted project gets its SMS settings in the dashboard: the Send SMS hook pointing at the MSG91 Edge Function, and no Twilio.
