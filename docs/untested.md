# Not yet tested for real

Everything built but **not yet tried on a real phone, or against the real Razorpay API, or with a real SMS provider**. Automated tests cover the logic of each item (database, Edge Functions, end-to-end against the local stack); this list is what only a real device or a real service can confirm.

Tick an item when it has been tried and works; if it fails, note the date and what happened under it, and leave it open. Add new items as each phase is built.

Last updated 3 Dec 2026, at the end of Phase 8 (payouts, Driver at fault, ratings, complaints in the apps). The remaining Phase 5 and 6 steps are checked together with everything else in one final phone test.

## Phases 3 and 4: fixes after the first phone test (1 Dec)

These were fixed after you ran [phone-test-phases-3-4.md](phone-test-phases-3-4.md) and have not been tried on a phone since. KYC for +91 99999 00001 was reset so it can be done again from the start (Part A of that script).

- [ ] KYC photos and PDFs upload whole from the phone (the 14-byte file bug), and the dashboard shows them.
- [ ] **Your photo** opens the front camera only, with no gallery choice.
- [ ] The driving licence number is required.
- [ ] The police verification **Issued on** date is required, and a certificate older than 6 months is flagged on the review page.
- [ ] Dashboard: a file that is not a real photo or PDF cannot be approved, and shows "Couldn't load this document" with a retry link (D70).
- [ ] Dashboard: **Decided recently** follows the Drivers / Vehicles tab.
- [ ] Doorway: a driver searching sees their own trips labelled **Your trip**, with seats that cannot be chosen.

## Phase 5: payments, cancellations, refunds

Script: [phone-test-phases-5-6.md](phone-test-phases-5-6.md), parts P and C. Needs the Razorpay **test** keys in `supabase/functions/.env`.

- [ ] Razorpay Checkout opens inside Doorway and a test payment confirms the booking (P1 to P3).
- [ ] A failed payment keeps the seats held (P2).
- [ ] A payment made after the hold lapsed and the seats went to someone else is refunded in full, and the refund appears in Razorpay's test dashboard (P5).
- [ ] The hold limits stop an account letting holds lapse again and again (P6), and it shows on the Payments page (P7).
- [ ] Cancelling a booking shows the refund first, then refunds it through Razorpay (C1, C2).
- [ ] A driver cancelling a trip refunds every passenger in full (C3, C4).
- [ ] **Hosted project only:** Razorpay's webhook confirms a payment when the phone could not report it (D72). Cannot be tried locally: Razorpay cannot reach a laptop.

## Phase 6: the trip itself

Script: [phone-test-phases-5-6.md](phone-test-phases-5-6.md), part T. Needs Doorway Partner's development build from EAS (README).

- [ ] The development build installs and loads the app from the laptop.
- [ ] The passenger list, marked "not final" before bookings close and "Final list" after (T3, T4).
- [ ] The passenger list as a PDF, saved or shared (T5).
- [ ] Start with a selfie from the front camera (T6).
- [ ] Location "Allow all the time"; refusing it stops the trip starting, with the reason (T7).
- [ ] Location keeps going with the phone locked or in another app, with Android's notification showing (T9).
- [ ] The car moves on Doorway's map and leaves a trail (T8, T9).
- [ ] **No signal:** with airplane mode on for a minute during the walk, Doorway Partner says how many positions are waiting, and the gap in the trail fills in once the signal returns (D79).
- [ ] The family link opens on another device on the same Wi-Fi, without signing in, and follows the car (T10).
- [ ] SOS from Doorway with the phone's location, and the emergency numbers open the dialler (T11).
- [ ] Ending the trip completes the booking and stops location (T13).
- [ ] **Not built yet, by design:** face matching of the start selfie; every selfie stays "not compared" (D78).

## Phase 7: the admin dashboard

Checked in a desktop browser on the laptop, on the local stack, with every form used once (2 Dec). The SOS text was followed from the database through `pg_net` to the running `send-sms` function and back. Script for you: [dashboard-test-phase-7.md](dashboard-test-phase-7.md).

- [ ] **A real SOS text.** No SMS provider is built (D82), so no text has ever been sent; each is recorded as "not sent". Needs MSG91 in `supabase/functions/_shared/sms.ts`, then a real SOS to a real on-call phone, and the backup texted after 2 minutes when nobody taps "I'm on it".
- [ ] **Sign-in codes through `send-sms`.** The Send SMS hook's signature check is tested only with signatures the tests make themselves; it needs Supabase Auth's real hook on the hosted project, with MSG91.
- [ ] **Hosted project:** the database reaching `send-sms` through `pg_net`, and the 15-second job (README, "SOS text alerts"). Locally both work.
- [ ] **A staff refund through the real Razorpay test API.** The dashboard → payments function → database path works; locally there were no Razorpay keys, so it went to "Refunds to send by hand", as designed. With the test keys in place, give ₹1 back on a paid booking and check Razorpay's test dashboard.
- [ ] The dashboard in a phone's browser. The layout was checked at phone width in a desktop browser only.
- [ ] Doorway Partner's trip form no longer offers a hub closed in the dashboard (Routes and hubs → Hubs → Change → **Close for new trips**), and offers it again once reopened.

## Design pass: Doorway (2 Dec)

Both apps were restyled with no change to what they do. Nothing of it has been seen on a phone yet; it was checked only by typechecking and building the Android bundles. Script: [phone-check-design.md](phone-check-design.md).

- [ ] Manrope (headings) and Inter (text) load on Android in Expo Go and in Doorway Partner's development build, with no flash of the system font.
  - 2 Dec, from your screenshots: both fonts show in **Doorway** in Expo Go (Home, Select seats, Bookings, Live journey, Profile). Doorway Partner's build not yet seen.
- [ ] The new icons and splash screens. Expo Go shows its own icon, so the app icon is seen only once the apps are built.
- [ ] Every screen fits a small phone (about 360 points wide): the home search card, the ride cards, the seat map, and the bars at the foot of the screen above the keyboard.
- [ ] The seat map's states are told apart at a glance in daylight: available, selected, taken, women only, driver.
  - 2 Dec: the **Taken** swatch in the legend was almost invisible (a pale dashed edge on white). Now a dashed slate edge; check again.
- [ ] The placeholder pictures (home road, vehicles) look acceptable until they are replaced.
- [ ] Doorway Partner keeps working as before (sign-in, KYC, trips, start, manifest) in its new look.

## Fixes after the design-pass phone test (2 Dec)

None of these has been on a phone yet. All of them are JavaScript only, so Expo Go picks them up for Doorway, and Doorway Partner's existing development build picks them up from the laptop: **no new build is needed**.

- [ ] **Keyboard (both apps):** on every screen with typing (sign-in, profile, passenger names, documents upload, add a vehicle, new trip, trip detail), the field being typed in scrolls up above the keyboard, and the screen's main button can still be reached: a bar at the foot of the screen rides on top of the keyboard, and a button at the end of a form can be scrolled to.
- [ ] **Live journey bar (Doorway and the family page):** one unbroken track; the filled part ends at the current dot; the three dots are the same size on one line; the three labels sit on one line, centred under their dots, the current one bolder but no bigger. Seen broken on 2 Dec (screenshot): the track had a break and "Pickup" sat lower than the others.
- [ ] **Dates (Doorway Partner upload: Issued on, Valid until):** the number pad opens; typing 09092030 shows 09/09/2030; backspace deletes a slash together with the digit before it; the calendar button opens a calendar, the month and year can be changed, and tapping a day fills the field.
- [ ] **Vehicle model (Doorway Partner, Add a vehicle):** a list of common outstation vehicles, and **Other** shows the Make and Model boxes. Skipping it says "Choose the model, or Other".
- [ ] **Doorway Partner Profile:** Driver verification (Your documents, with its status, or **Expires soon** when an approved document lapses within 30 days), then Your vehicles (plate, model, seats and status per vehicle, each opening its papers and expiry dates; **Add a vehicle**; "Add your first vehicle to start listing trips." when there is none), then Sign out.
- [ ] **A registration already on Doorway:** adding a vehicle whose number another account has says "This vehicle is already registered on Doorway. Contact support if it's yours." The database refuses it whatever the app does (tested); the phone check is only the message.

## Phase 8: payouts, Driver at fault, ratings, complaints (3 Dec)

Tested in the database and end to end on the laptop; not yet tried on a phone or by a person on the dashboard. JavaScript only: **no new Doorway Partner build**.

- [ ] **Doorway Partner, Earnings tab:** shows what the next weekly payout will pay (₹0 for a new driver), "Paid to you so far", and "Your fares appear here when you end a trip." After ending a trip: the trip with its route and date, Fares, Commission and "You earn".
- [ ] **Bank or UPI details (Earnings → Where we pay you):** a wrong IFSC, a short account number, two account numbers that differ, or a UPI ID without "@" each say what is wrong; saving goes back to Earnings with the IFSC and "•••• last four" shown. Changing them later keeps working.
- [ ] **Dashboard, Payouts page:** with a trip ended last week (Monday to Sunday), *Prepare last week's payouts* makes one payout for that driver with the amount and where to send it; pressing it again makes nothing new. *Record it as paid* with a UTR moves it to the history, and Doorway Partner's Earnings shows it as Paid with the reference. *Not sent this week* with a reason: the driver sees the reason, and the amount waits for the next week.
- [ ] **Bank details changed just before a payout:** the Payouts page shows the warning to call the driver.
- [ ] **Driver at fault:** on a booking's page, a refund with the box ticked is marked "Taken from the driver's earnings"; the driver sees "Refund taken from your earnings" and the reason under that trip in Earnings, and the amount comes off the next payout.
- [ ] **Overview:** "Payouts to send" with the count and total.

- [ ] **Ratings, Doorway:** after the driver ends the trip, the booking shows "Rate your driver"; Send rating stays disabled until a star is chosen; once sent, the stars and "A rating cannot be changed once sent." stay. Rides list: "New on Doorway" until a driver has 3 ratings, then the average and count.
- [ ] **Ratings, Doorway Partner:** on an ended trip, each booking can be rated; Profile shows "Your rating" (or "Shown to passengers after 3 ratings. You have N.").
- [ ] **Dashboard, booking page:** the Ratings row shows both ratings for that booking and the passenger's average.
- [ ] **Complaints, Doorway:** "Report a problem" on a booking opens the form; choosing Safety shows the SOS notice and button; sending lands on Your complaints (Profile → Your complaints) with "Received" and the reply-by time. A second complaint on the same booking while the first is open is refused with a clear message.
- [ ] **Complaints, Doorway Partner:** "Report a problem with this passenger" on an ended trip; the complaint shows under Profile → Your complaints.
- [ ] **Complaint closed by staff:** the decision staff wrote appears in the app; staff notes never do.
- [ ] **Keyboard on the complaint and bank-details forms:** the text box and the bottom button stay visible while typing.

## Before launch (not testable until then)

- [ ] Razorpay **live** keys: one real payment and one real refund, then the webhook on the hosted project.
- [ ] MSG91 for sign-in codes on a number that is not a test number.
- [ ] The tile provider chosen for maps (Ola Maps, Mappls or MapTiler), on Doorway's map and the family page (D79).
- [ ] The Doorway name cleared as a trademark, the real logo files, and the package IDs moved to the final domain (D89, D94).
