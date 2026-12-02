# Phone test: Phases 5 and 6

Payments, cancellations and refunds (Phase 5), then a whole trip (Phase 6): bookings close, the passenger list, starting with a selfie, live tracking with a family link, SOS, and ending the trip. It takes about 90 minutes, including a short walk. If something differs, note the step number and take a screenshot.

## What runs where

| App | How | Why |
| --- | --- | --- |
| **Doorway Partner** (driver) | The **development build**, installed once from EAS (README, "Install Doorway Partner's development build") | Sharing location in the background needs it; Expo Go cannot |
| **Doorway** (passenger) | **Expo Go**, as before | Nothing in it needs a build |
| **Dashboard** | Browser on the laptop, `pnpm admin` | Payments, SOS |
| **Family page** | Any browser on the same Wi-Fi | Opened from the link a passenger shares |

**Two phones (best):** phone A runs Doorway Partner as the driver (00001); phone B runs Doorway in Expo Go as the passenger (00002, Neha). Walk with phone A and watch the car move on phone B.

**One phone:** install the development build *and* keep Expo Go. Run Doorway Partner as the driver and Doorway in Expo Go as the passenger, switching between them; location keeps being shared in the background while you are in Doorway. Walking with the one phone moves "the car". For the two-passengers steps (P7), use the one-phone method in [phone-test-phases-3-4.md](phone-test-phases-3-4.md) (sign out and in as Ravi, 00003).

**Accounts** (code `123456`): driver +91 99999 00001 · Neha +91 99999 00002 · Ravi +91 99999 00003 · your staff email for the dashboard.

## Before you start

1. **Doorway Partner development build** installed on the driver's phone (README).
2. **Razorpay test keys** in `supabase/functions/.env` (README, "Try payments"), then `pnpm db:stop` and `pnpm db:start`.
3. On the laptop, three terminals: `pnpm driver --clear`, `pnpm passenger --clear`, `pnpm admin`. If Windows asks whether Node.js may use the network, allow it on private networks: family links open the dashboard on this laptop.
4. A **published trip leaving tomorrow** with free seats (Part C of the earlier test). Parts P and C use it.
5. **Shorter waits for the trip in Part T.** Bookings normally close 60 minutes before departure. To test in minutes rather than an hour, open Supabase Studio at http://127.0.0.1:54323, choose **SQL Editor**, and run:
   ```sql
   update public.platform_settings set booking_cutoff_minutes = 5;
   ```
   Put it back afterwards (step T13).

**Paying in test mode:** in Checkout choose **Netbanking**, any bank, then **Success** or **Failure**; or **UPI** with `success@razorpay` / `failure@razorpay`.

## P. Paying (Doorway, Neha)

| Step | Do | Expect |
| --- | --- | --- |
| P1 | Hold **2A** and **2B** on tomorrow's trip, then **Pay ₹1,300** (or the total for your trip). | Razorpay Checkout opens over Doorway, in test mode. The hold countdown now shows about 10 minutes. |
| P2 | Netbanking **Failure**. | A red note: the payment did not go through, the seats are still held. |
| P3 | Netbanking **Success**. | **Your seats** shows **Confirmed** and a **Your car** card with the registration number. My Rides: "Confirmed". |
| P4 | Ravi (second phone, or sign out and in): open the trip. | 2A and 2B are grey. |
| P5 | Neha holds **3A** and opens Checkout, but waits out her hold (watch the countdown on Your seats). Ravi then holds 3A. Neha pays. | Neha: "The seats were taken", and a full refund. Ravi keeps 3A. Razorpay's test dashboard shows the refund. |
| P6 | As Ravi: hold a seat and **Let these seats go**, three times on one trip; then hold again. | "You have held seats on this trip 3 times without paying. You can hold seats on it again after HH:MM." |
| P7 | Dashboard → **Payments**. | Ravi under "Holding seats without paying". "Refunds to send by hand" is empty. |

## C. Cancelling (Neha; the driver)

| Step | Do | Expect |
| --- | --- | --- |
| C1 | Open the confirmed booking from P3 → **Cancel booking**. | "Cancelling now is free." and the full amount back. **Keep my booking** changes nothing. |
| C2 | **Cancel booking** → **Cancel and get … back**. | "You cancelled this booking", the refund on its way to the way you paid. The seats are free again. |
| C3 | Book and pay one seat on tomorrow's trip again. Then in **Doorway Partner** open that trip → **Cancel trip**, reason "The vehicle broke down", confirm. | "Trip cancelled. 1 booking is being refunded in full." |
| C4 | In Doorway, open that booking. | "The driver cancelled this trip", the reason, the full refund. The trip is gone from search. |

## T. A whole trip

| Step | Do | Expect |
| --- | --- | --- |
| T1 | **Doorway Partner:** create and publish a trip leaving in **20 minutes** (Haldwani → Delhi, pickups Haldwani Bus Stand and Rudrapur). | Published. (With the usual 60-minute cutoff the form would refuse this; step 5 above shortened it.) |
| T2 | **Doorway, Neha:** find it, hold **2A**, pay with Netbanking **Success**. | Confirmed. |
| T3 | **Doorway Partner:** open the trip → **Passenger list**. | Neha, seat 2A, Haldwani Bus Stand with her time, and "Not final until bookings close at HH:MM". |
| T4 | Wait until bookings close (5 minutes before departure), then go back and open the list again. | "Final list". The trip in Doorway Partner shows **Bookings closed**; in Doorway the trip no longer appears in search. |
| T5 | **Save or share as PDF**. | The share sheet with a one-page PDF: route, date, vehicle, Neha's row. Save it or send it to yourself. |
| T6 | **Start trip** → **Take a selfie**. | The **front** camera opens. The photo shows on the screen. |
| T7 | **Start trip**. Android asks for location: allow, then on the next screen choose **Allow all the time**. | Back on the trip: **On the way**, "Sharing your location with passengers", and an Android notification "Sharing your location". If you refuse "all the time", the trip does not start and says why. |
| T8 | **Doorway, Neha:** open the booking → **Track your ride**. | A map with the two stops, and the car once its first position arrives (within about 15 seconds). |
| T9 | **Move the car** (see "Moving without driving" below) for 3 to 5 minutes. | In Doorway the car moves and leaves a green trail, updating every 10 seconds. Lock the driver's phone or switch apps: it keeps moving (the notification stays). |
| T10 | **Send a tracking link** → share it to yourself (WhatsApp, or copy). Open it on the laptop, or on another phone on the same Wi-Fi. | The **family page**: the car on the map, its registration, the driver's name, Neha's stops and times. No sign-in. It updates by itself every 15 seconds. |
| T11 | **Doorway, Neha:** **SOS** → **Send SOS now**, allow location. | "Doorway's safety team has been alerted", with the numbers 112, 1091, 108 and 100 to tap. Tapping one opens the dialler (you do not have to call). |
| T12 | **Dashboard → SOS** (refreshes every 10 seconds). | The alert in red: Neha, her number, a map link to where she was, the trip, the car and the driver's number; a red count in the sidebar. **I'm on it**, then **Resolve** with a note: it disappears from the list (**Show resolved too** brings it back). |
| T13 | **Doorway Partner:** **End trip** → confirm. | The trip shows **Completed**; the notification goes away. Doorway: the booking shows "Completed" and the map "This trip has ended". The family page says the trip ended, and stops working two hours later. Then put the cutoff back in Studio: `update public.platform_settings set booking_cutoff_minutes = 60;` |

## Moving without driving

Any one of these works; Doorway Partner sends a point every 15 seconds or 25 metres.

- **A short walk (simplest):** walk around the block with the driver's phone for 3 to 5 minutes. The trail in Doorway follows you.
- **Mock location (sitting down):** on the driver's phone, turn on Developer options (Settings → About phone → tap **Build number** 7 times). Install a mock-location app from the Play Store, such as "Fake GPS Location". In Developer options → **Select mock location app**, choose it. Set a point near Haldwani, start it, then move the point every minute or two towards Rudrapur. Turn mock location off afterwards.
- The two can be combined: start the trip at home with a mocked position near Haldwani, then move it.

The map shows wherever the phone is, so a walk in your own city puts the car there, not near Haldwani; that is expected.

## Afterwards

- Each test trip stays in the database: trips with ledger entries can never be deleted (D29).
- `pnpm db:stop` frees the laptop's memory.
