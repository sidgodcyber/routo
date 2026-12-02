# Dashboard test: Phase 7

The admin dashboard: the overview, SOS text alerts, complaints, looking up bookings and trips, refunds, routes and hubs, and settings. About 30 minutes, mostly at the laptop; an SOS needs Doorway on a phone (Expo Go). If something differs, note the step and take a screenshot. When a step works, tick its line in [untested.md](untested.md) if it has one.

## Before you start

1. The local stack is running (`pnpm db:start`). If it was already running before Phase 7, restart it once (`pnpm db:stop`, `pnpm db:start`) so it serves the new `send-sms` function.
2. `pnpm admin`, then open http://localhost:3000 and sign in with your staff email.
3. For S1 and B3: `pnpm passenger --clear` and Doorway in Expo Go, signed in as Neha (+91 99999 00002, code `123456`).
4. Optional, for B3 to reach Razorpay: the test keys in `supabase/functions/.env` (README, "Try payments").

**No text message is sent in this phase.** No SMS provider is built yet (D82), so every SOS text is recorded as "not sent", and the dashboard says why. Use your own number as the on-call number anyway: nothing will arrive.

## O. Overview and settings

| Step | Do | Expect |
| --- | --- | --- |
| O1 | Sign in. | You land on **Overview**: "Needs someone now" with five lines (most at 0), "Today" with today's trips, and a yellow note: no on-call number is set. The sidebar's **Settings** has a red **!**. |
| O2 | **Settings → SOS text alerts:** on call "your name" and your mobile; backup a second name and another number. **Save contacts**. | "Saved. The next SOS texts these numbers." The notes on Overview and SOS are gone; so is the **!**. |
| O3 | Try the backup with the same number as on call, then with `12345`. | "The backup must be a different number." / "…must be an Indian mobile number…". Nothing saved. |
| O4 | **Rules:** set **Commission** to `25` and **Save rules**. | "Commission must be between 0 and 20%." |
| O5 | Set **Answer complaints within** to `24` and save. | "Saved." **Changes** shows "Answer complaints within: 48 h → 24 h", with your email and the time. Set it back to `48` afterwards (step C5). |

## S. SOS texts

| Step | Do | Expect |
| --- | --- | --- |
| S1 | **Doorway, Neha:** **SOS** → **Send SOS now**. Do not touch the dashboard. | Within 10 seconds, **SOS** shows the alert in red, with the line "On-call … not texted: No SMS provider is set up, so the text was not sent." |
| S2 | Wait 2 minutes without tapping anything. | A second line: "Backup … not texted: No SMS provider…". (With a provider, the backup's phone would ring now.) |
| S3 | Send a second SOS from Doorway, and this time tap **I'm on it** within a minute. Wait 3 minutes. | Only the on-call line: the backup is not texted. |
| S4 | **Resolve** both, with a note. | "No open alert." **Overview** counts the texts under "SOS texts not delivered this week". |

## C. Complaints

| Step | Do | Expect |
| --- | --- | --- |
| C1 | **Complaints → Write down a complaint:** Neha's number `99999 00002`, a booking code of hers from the earlier tests (find one under **Bookings**, step B1), **Delay or no-show**, a sentence. **Save the complaint**. | The complaint opens: "Nobody has taken this yet.", "Due in 47 h", Neha and the trip on the right. |
| C2 | Try again with a booking code that is not Neha's, or a number with no account. | "Booking … is not one this person made or drove." / "No Doorway account has this phone number." |
| C3 | **Take it**, then **Add a note for colleagues**. | "This is yours."; the note in **Steps so far**. The sidebar counts the open complaint. |
| C4 | **Close the complaint**: Resolved, with what was decided. | "Resolved". It moves to the **Closed** tab. |
| C5 | Put **Answer complaints within** back to `48` in Settings. | Saved, and listed under Changes. |

## B. Bookings, trips and refunds

| Step | Do | Expect |
| --- | --- | --- |
| B1 | **Bookings:** search `99999 00002`, then a booking code, then a car's number plate. | Neha's bookings, latest trip first; the code finds one booking; the plate finds every booking on that car's trips. |
| B2 | Open a paid booking. | Seats, the money (fare, GST, Doorway's commission), each payment with Razorpay's ID, any refunds, complaints and SOS. |
| B3 | **Give a refund:** `1`, reason "Dashboard test". | With Razorpay test keys: "₹1 sent to Razorpay…", and the refund in Razorpay's test dashboard. Without keys: "₹1 recorded, but Razorpay did not take it…". |
| B4 | Without keys only: **Payments** → the ₹1 refund → **Record it as sent by hand**, reference `TEST`. | "Every refund has gone through." |
| B5 | **Trips:** move between days with **Day before** / **Day after**; open a trip from the Phase 6 test. | Its passengers, stops with times, the start selfie, the last position with a map link. |

## R. Routes and hubs

| Step | Do | Expect |
| --- | --- | --- |
| R1 | **Routes and hubs.** | Both routes with their pickups and drops in order, and "No reference fare, so no return deals here yet". |
| R2 | On **Haldwani to Delhi**, move **Haldwani Bus Stand** up with ↑, then back down with ↓. | The order changes and changes back. The first stop's ↑ and the last's ↓ are greyed out. |
| R3 | **Hubs → Rudrapur Bus Stand → Change → Close for new trips.** | "Closed" next to it. |
| R4 | **Doorway Partner** (the approved driver, 00001): start creating a Haldwani → Delhi trip. | Rudrapur Bus Stand is not offered. |
| R5 | Back in the dashboard: **Open again**. In Doorway Partner, open the trip form again. | Rudrapur is offered again. |
| R6 | The reference fare is a business decision (rule 7): set it under **Change the route** only when Doorway has decided on it. | |

## Afterwards

- Clear the on-call and backup numbers in **Settings** if you do not want them kept, or leave them: nothing is sent until MSG91 is built.
- Optional: open http://*laptop's-IP*:3000 on a phone on the same Wi-Fi to see the dashboard at phone size (allow Node.js on private networks if Windows asks).
