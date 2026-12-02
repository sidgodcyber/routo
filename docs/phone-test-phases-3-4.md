# Phone test: Phases 3 and 4

One run through both phases: a driver gets verified in Doorway Partner, an admin approves them in the dashboard, the driver publishes a trip, and two passengers find it in Doorway and go for the same seats.

It takes about 40 minutes. Each step says what you should see. If something differs, note the step number (for example "D4") and take a screenshot.

## Before you start

**Accounts.** All use the code `123456`.

| Who | Number | App | Profile to enter |
| --- | --- | --- | --- |
| Driver | +91 99999 00001 | Doorway Partner | Your own name, any gender |
| Passenger A, "Neha" | +91 99999 00002 | Doorway | Neha Joshi, Female |
| Passenger B, "Ravi" | +91 99999 00003 | Doorway | Ravi Kumar, Male |
| Admin | your staff email | Dashboard, in the laptop's browser | |

The driver and the passengers must be different numbers: nobody can book seats on their own trip.

**Two passengers at once.** The real test of "two people, one seat" needs two phones, each with Expo Go, on the same Wi-Fi. Any Android phone or iPhone will do as the second. With one phone you can still do everything except tapping Hold at the same moment (Part E shows both ways). The exact simultaneous race also runs automatically in `pnpm test:e2e`.

**Set up the laptop once:**

1. Docker Desktop running, then `pnpm db:start`. The Phase 3 and 4 database changes are already applied to your local stack.
2. In `.env`, using the values from `pnpm exec supabase status`:
   - `EXPO_PUBLIC_SUPABASE_URL=http://<laptop's Wi-Fi IPv4 from ipconfig>:54321`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon key>`
   - `SUPABASE_ANON_KEY=<the same anon key>` (the dashboard needs it)
3. If you have no admin yet: `pnpm staff:create --email you@example.com --role admin`.
4. Three terminals:
   - `pnpm driver`: Doorway Partner, port 8082
   - `pnpm passenger`: Doorway, port 8081
   - `pnpm admin`: the dashboard at http://localhost:3000

   If you changed `.env`, add `--clear` the first time (`pnpm driver --clear`, `pnpm passenger --clear`).
5. On the phone, scan each QR code once with Expo Go. Afterwards, switch between the two apps from Expo Go's "Recently opened" list. Each app keeps its own sign-in.

## A. The driver gets verified (Doorway Partner, 00001)

| Step | Do | Expect |
| --- | --- | --- |
| A1 | Open Doorway Partner and sign in with 00001. | "Become a Doorway Partner" (as in Phase 2b). |
| A2 | Tap **Start verification**. | The Trips tab, asking for documents. |
| A3 | Open Documents and upload the **driving licence**: take a photo of anything, and leave the licence number and expiry empty. | Refused: "Enter the licence number" and "Enter the expiry date". |
| A4 | Enter the number `12345` and an expiry date in the past. | Refused: the number is not as printed, and the licence has expired. |
| A5 | Enter `UK04 20190012345` and a future expiry, and upload. | Shown as uploaded, waiting for review. |
| A5a | Upload **police verification**: leave "Issued on" empty, then try tomorrow's date. | Refused each time. With a date about 8 months ago it uploads (this is checked in B4). |
| A5b | Open **Your photo**. | Only **Take a photo**, no gallery button. The front camera opens (on a few Android phones it may open the back one). |
| A6 | Tap **Send for review**. | The Trips tab says your documents are being reviewed. |
| A7 | Add a vehicle: registration `UK04TA1234`, Toyota Innova Crysta, white, the **6 seats: 1 front + 3 middle + 2 third row** layout, AC on. Upload its **RC**, **permit** and **insurance** (future expiry for the last two). | The vehicle shows as waiting for review. |

## B. The admin approves (dashboard, laptop)

| Step | Do | Expect |
| --- | --- | --- |
| B1 | Open http://localhost:3000 and sign in with your staff email. | **KYC review**, with your driver under Drivers and the vehicle under Vehicles. "Decided recently" shows only driver decisions on the Drivers tab and only vehicle decisions on the Vehicles tab. |
| B1a | Open the driver. | All three photos show. The licence shows its number; the police verification shows "Issued …, 8 months ago: older than the 6 months allowed" with **Check the date**. |
| B2 | Open the driver. **Reject** the photo with the reason "Face not clear", then **Send back** the driver with a reason. | Back to the queue. The driver has left it, and the send-back appears under "Decided recently". |
| B3 | On the phone, look at the Trips tab and Documents. | Your reason is shown on the photo. Upload a new photo, then **Send for review** again. |
| B4 | In the dashboard, open the driver again. Approve all three documents, then **Approve** the driver. | "Approve" stays unavailable until all three documents are approved. History lists every decision, with your reasons. |
| B5 | Open the vehicle. Approve its three documents, then the vehicle. | Both queues are empty. |

## C. The driver publishes a trip (Doorway Partner, 00001)

| Step | Do | Expect |
| --- | --- | --- |
| C1 | Pull down or reopen the Trips tab. | **Create a trip**. |
| C2 | Route **Haldwani → Delhi**, your vehicle, **tomorrow**, time **06:00**. Pickups **Haldwani Bus Stand** and **Rudrapur Bus Stand**; drops **Anand Vihar ISBT** and **Kashmere Gate ISBT**. Seat price **650**, front seat **+50**, third row **−100**. | The preview shows each stop's time (Haldwani 06:00, Rudrapur 06:55, Anand Vihar about 11:40) and what you earn per seat. |
| C3 | Tap **Publish**. | The trip is listed as published. |

## D. Neha finds the trip and holds two seats (Doorway, 00002)

| Step | Do | Expect |
| --- | --- | --- |
| D1 | Open Doorway, sign in with 00002 and complete the profile: Neha Joshi, Female. | The Home tab: **Find a ride**. |
| D2 | From **Haldwani Bus Stand**, To **Anywhere in Delhi**, day **tomorrow**, **2 passengers**. Tap **Search rides**. | Your trip: 06:00 → about 11:40, "from ₹550", "6 seats left", Toyota Innova Crysta · White · AC, the driver's name and "New on Doorway". **No registration number anywhere.** |
| D3 | Try **Cheapest**, a pickup time such as "Before 6 am" (the trip disappears, then "No rides match these filters"), then **Clear filters**. | The list changes with each filter. |
| D4 | Open the trip. | "Get on at" is preset to 06:00 Haldwani Bus Stand and "Get off at" to Anand Vihar. In the seat map, the driver sits front right and 1A front left at ₹700, labelled "Next to the driver"; 2A, 2B and 2C are ₹650, and 3A and 3C are ₹550. |
| D5 | Tap **2A** and **2B**, then tap **2C**. | 2A and 2B turn teal. 2C is refused: "You are booking 2 seats. Tap a chosen seat to free it first." The total is ₹1,300. |
| D6 | **Continue.** | Seat 2A is filled in as Neha Joshi, Female. |
| D7 | Leave seat 2B's name empty and tap **Hold these 2 seats**. | "Enter the passenger's name". |
| D8 | Enter "Asha Rawat", Female, and tap **Hold these 2 seats**. | **Your seats**: a countdown from 8:00, the stops and times, both passengers, a total of ₹1,300 including GST, a greyed **Pay ₹1,300** ("Online payment is coming soon"), and the booking reference. |
| D9 | Open **My Rides**. | Haldwani to Delhi, tomorrow 06:00, seats 2A and 2B, "Seats held". |

## E. Ravi goes for the same seats (Doorway, 00003)

**With two phones** (the real test):

| Step | Do | Expect |
| --- | --- | --- |
| E1 | On the second phone, open Doorway, sign in with 00003 and enter the profile Ravi Kumar, Male. Search as in D2 with **1 passenger** and open the trip. | 2A and 2B are grey and say "Taken"; the rest are free. The result said "4 seats left". |
| E2 | Tap the grey **2A**. | "Seat 2A is taken." |
| E3 | On **both** phones, open the trip (Neha with 1 passenger: search again, or the same trip from the results). Both choose **3C**, **Continue**, and fill in the name. Count down together and tap **Hold this seat** at the same moment. | One phone shows the countdown. The other says "Seat 3C was just taken by someone else. Choose another seat." with **Choose other seats**. Holding 3C replaces Neha's earlier hold on 2A and 2B, if she is the one who won. |
| E4 | Leave the seat map open on one phone while the other holds a free seat. | Within about 10 seconds that seat turns grey on the first phone, without a tap. |

**With one phone:**

| Step | Do | Expect |
| --- | --- | --- |
| E1 | As Neha, keep the hold from D8. In Profile, **Sign out**, then sign in with 00003 as Ravi Kumar, Male. Search as in D2 with 1 passenger and open the trip. | 2A and 2B are grey ("Taken"); "4 seats left" in the results. |
| E2 | Choose **3C**, Continue, fill in the details but do **not** tap Hold yet. | Nothing is held while you fill in names: a seat is only held when you tap Hold. |
| E3 | Tap **Hold this seat**. | Ravi's countdown starts. |

**Both ways, then:**

| Step | Do | Expect |
| --- | --- | --- |
| E5 | As whoever holds seats, open **My Rides**, then the held booking, and tap **Let these seats go**. | "Seats released"; the other passenger can take those seats at once. |
| E6 | Hold a seat and wait out the 8 minutes on its screen. | At 0:00 it says "The hold has ended" and offers **Choose seats again**; the seat is free for others. My Rides shows "Hold expired". |

## F. Women-only neighbours

Start with 3A and 3C free: let go of any hold on them first (E5).

| Step | Do | Expect |
| --- | --- | --- |
| F0 | (Optional) While Ravi holds 3C, as Neha choose 3A with **Women passengers only next to me** on, and Hold. | Refused: "Seat 3A is next to a passenger who is not a woman. Choose another seat, or turn off women-only neighbours." Then let Ravi's hold go. |
| F1 | As **Neha**, open the trip with 1 passenger, choose **3A**, Continue, and turn on **Women passengers only next to me** (it appears only for Female). Hold. | The countdown starts. |
| F2 | As **Ravi**, open the trip. | **3C** is pink and marked "Women"; a note under the map explains it. |
| F3 | As Ravi, choose 3C, Continue, and Hold as Male. | The form refuses: "Seat 3C is for women only on this trip. Choose another seat." |
| F4 | As Ravi, choose **1A** instead and Hold. | It works: 1A is not beside 3A. |

## G. Last checks

| Step | Do | Expect |
| --- | --- | --- |
| G1 | Sign in to **Doorway** with the driver's number, 00001, and search as in D2. | The trip is listed and labelled **Your trip**. Opening it shows the seat map but no seat can be chosen, with "You can't book seats on your own trip." |
| G2 | In Doorway Partner, open the trip. | It is still published; held seats are not shown to the driver (D22). |
| G3 | (Optional) Create a trip leaving in about 90 minutes, then search for it after 30 minutes. | Once bookings close, 60 minutes before departure, it no longer appears in search. |

## Afterwards

- Holds run out by themselves after 8 minutes, so there is nothing to clean up between tries.
- `pnpm db:reset` starts the local database from nothing, but it deletes every account and trip.
- `pnpm db:stop` frees the laptop's memory when you are done.
