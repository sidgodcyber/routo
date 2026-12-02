# Phone check: the Doorway design pass

Every screen in its new look. Nothing about what the apps do has changed, so this is about how each screen looks and reads. About 30 minutes. For each screen, note anything that is cut off, overlaps, is hard to read, or doesn't match the mockup in a way not explained in D93 (no arrival estimate, no Call button, no made-up ratings, tempo travellers whole-vehicle only).

## Before you start

- Restart Metro for both apps with a clean cache: `pnpm passenger --clear` and `pnpm driver --clear`. The new fonts and pictures are bundled then.
- **Doorway** opens in Expo Go as before. **Doorway Partner** opens in its development build. No new build is needed: the fonts are plain files. The app icon and splash on the home screen change only with a new build, so Expo Go and the old build keep their old icons.
- Accounts are as in the earlier scripts (code `123456`): Neha +91 99999 00002 for Doorway, +91 99999 00001 for Doorway Partner.
- A published trip with free seats (from the Phase 5 and 6 test) makes the booking screens fuller.

## Doorway (passenger)

| # | Screen | How to get there | Look for |
| --- | --- | --- | --- |
| 1 | **Sign-in** | Sign out (Profile → Sign out) | The Doorway wordmark, "Your journey, connected.", Manrope titles, Navy button |
| 2 | **Home** | Sign in | "Where are you going?", the road picture, the white search card over it, the swap button between From and To, day chips, passengers, **Search rides** |
| 3 | **Place picker** | Tap From | Full-screen list, pin icons, the chosen place ticked |
| 4 | **Available rides** | Search Haldwani → Delhi on the trip's day | Route header; chips All, Cars, **Tempo travellers**, Filters; each card has the vehicle picture, model, price per seat, Verified driver, "New on Doorway", the journey strip with times, seats left and **Select seats** |
| 5 | **Tempo travellers** | Tap that chip | The note that they are booked as a whole vehicle; no rides listed |
| 6 | **Filters** | Tap Filters | Sort, pickup time, AC and return deals in a Mist panel |
| 7 | **Select seats** | Open a ride | The vehicle card, Get on / Get off chips, the top-down car with Front, Driver and seats; tapping a seat turns it Mint with a tick; the bar at the bottom with seats chosen, the total and **Continue** |
| 8 | **Who is travelling** | Continue | Names and gender per seat; the bottom bar with the total and **Hold this seat** |
| 9 | **Your booking, held** | Hold | The countdown in a Mist card, the journey line, seats and total, the bottom bar with **Pay** and "Let these seats go" |
| 10 | **Pay** | Pay | The header with the booking code, the amount and "Paid securely through Razorpay" above Checkout |
| 11 | **Confirmation** | Pay with Success | The tick, "You're booked", the booking reference, the car with its number plate, **Track your ride**, SOS, the journey line, the total, "Cancel booking" |
| 12 | **Cancel** | Cancel booking | The refund shown first, the red cancel button, "Keep my booking" |
| 13 | **Live journey** | Track your ride (on a started trip if you have one) | The map, the status card with the three-step progress, the driver card (initials, Verified, car and plate, **Share** and **SOS**), the journey line |
| 14 | **SOS** | SOS (you don't have to send it) | The warning icon, red **Send SOS now**, the emergency numbers with call icons |
| 15 | **Bookings** | Bookings tab | Upcoming and Past chips, booking cards with status, seats and total |
| 16 | **Messages** | Messages tab | The placeholder in a Mist card |
| 17 | **Profile** | Profile tab | Initials avatar, name and number, gender and emergency contact rows, **Edit profile**, the Bookings row |
| 18 | **Edit profile** | Edit profile | "Changes apply to Doorway and Doorway Partner" |
| 19 | **Connected journey preview** (Phase 9) | Profile → Design preview: connected journey | The two-ride itinerary with the change at Haldwani Bus Stand, each leg's price, the total and **Book journey** (it only opens the next preview); then **Your journey is booked** |

## Doorway Partner (driver)

| # | Screen | How to get there | Look for |
| --- | --- | --- | --- |
| 20 | **Sign-in** | Sign out | The wordmark with the **Partner** tag |
| 21 | **Your trips** | Sign in | The wordmark with Partner, **Create a trip**, trip cards with route, date, time, vehicle and status |
| 22 | **Trip** | Open a trip | Title, status, the stops on the journey line, seats and prices, Passenger list / Start trip / Cancel trip |
| 23 | **New trip** | Create a trip | The form in the new style (fields, chips, steppers) |
| 24 | **Start trip** | Start trip on a closed trip | The selfie step |
| 25 | **Passenger list** | Passenger list | The list and the PDF button |
| 26 | **Documents and upload** | Profile → Your documents | The checklist and the upload screen |
| 27 | **Vehicle** | Profile → a vehicle; Add a vehicle | Vehicle details and the add form |
| 28 | **Earnings** | Earnings tab | The "Coming with weekly payouts" placeholder |
| 29 | **Profile** | Profile tab | Initials avatar, rows with icons, documents and vehicles with their status |

## Afterwards

Send back the screen numbers with notes or screenshots. Tick the "Design pass" lines in [untested.md](untested.md) that look right.
