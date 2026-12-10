# Play Store listings: drafts

Drafts for the two listings on Google Play, to paste into the Play Console when the apps are published. **Not final:** the name Doorway is waiting for trademark clearance (D89), and the client approves the wording. Each limit noted is Google Play's.

The titles come from [brand.json](../packages/shared/src/brand.json), so if the name changes, change it there and here.

## Doorway (passengers)

| Field | Text | Limit |
| --- | --- | --- |
| App name | Doorway: Intercity Rides | 30 characters (24) |
| Short description | Book a seat in a verified shared car between hill towns and Delhi. | 80 characters (66) |
| Category | Travel & Local | |

**Full description** (under 4,000 characters):

> Doorway is the easy way to travel between the hills and the plains. Book a single seat, or a few, in a shared car on your route: Haldwani, Kathgodam, Nainital, Delhi and more.
>
> **Choose your seat.** See the car's real seat map and pick the seat you want: front, middle row or third row, each with its own price. A woman can ask for women-only neighbours, and the seats beside her are then offered to women only.
>
> **Verified drivers only.** Every driver's licence, police verification and vehicle papers are checked by our team before they can list a trip. Only commercial (yellow-plate) vehicles are allowed.
>
> **Clear prices.** The price you see includes GST. Cancel free until 24 hours before you leave; after that the fee is shown before you confirm.
>
> **Pickup at known stops.** Get on and off at named pickup points such as bus stands, with times for each stop.
>
> **Safe on the road.** Follow your car on the map, send a live link to your family so they can follow it too, and press SOS to reach our safety team with your location.
>
> **Pay securely** with UPI, cards or net banking through Razorpay.
>
> Rate your driver after the ride and report a problem from your booking: our team replies within 48 hours.

**Screenshots to take** (phone, portrait, 1080 × 2400 or similar; at least 2, up to 8): Home with the search card; Available rides; the seat map with a seat chosen; the booking confirmation with the car; Live journey with the map; SOS. Use test data with plausible names, never a real passenger's.

**Feature graphic** (1024 × 500): the designer's, once the logo files are final (D94).

## Doorway Partner (drivers)

| Field | Text | Limit |
| --- | --- | --- |
| App name | Doorway Partner | 30 characters (15) |
| Short description | List your outstation trips, fill every seat, and get paid every week. | 80 characters (69) |
| Category | Business | |

**Full description:**

> Doorway Partner is for drivers of commercial (yellow-plate) cars and SUVs who run outstation trips between the hills and Delhi.
>
> **Fill your empty seats.** List your trip with its route, pickup stops, time and price per seat. Passengers book seat by seat and pay in the app, so you leave with a full car.
>
> **Get verified once.** Upload your driving licence, police verification and photo, and your vehicle's RC, permit and insurance. Our team checks them, and the app tells you before a paper expires.
>
> **Know who is coming.** See the passenger list with names and pickup stops once bookings close, and download it as a PDF.
>
> **Start and end with a tap.** Start the trip with a selfie, and the app shares your location with your passengers while the trip runs. It stops when you end the trip.
>
> **Paid every week.** See every fare, the commission and your weekly payout in Earnings, paid to your bank account or UPI ID.

**Screenshots to take:** Trips with a listed trip; New trip; the passenger list; Start trip; Earnings; Profile with documents and vehicles.

## Data safety forms (to fill in the Play Console)

What each app collects, why, and who else receives it. The client's privacy policy must say the same; it is linked from each listing (a separate policy for each app, as Google asks).

| Data | Doorway | Doorway Partner | Why | Shared with |
| --- | --- | --- | --- | --- |
| Phone number | Yes | Yes | Sign-in by SMS code; SOS texts to staff | The SMS provider (MSG91 is planned; not connected yet), to send the code |
| Name, gender | Yes | Yes | Shown to the driver or passengers on the trip; women-only seating | Nobody outside Doorway |
| Emergency contact | Yes (optional) | Yes (optional) | Shown to the safety team after an SOS | Nobody outside Doorway |
| Precise location | Only when SOS is pressed | **During a trip, also in the background** | SOS; live tracking for passengers and family | The family link the passenger chooses to share |
| Photos | No | Yes | Documents and start-of-trip selfie for verification | Nobody outside Doorway (a face-matching provider later, if chosen) |
| Government ID numbers | No | Yes (licence number) | Verification | Nobody outside Doorway |
| Financial info | Purchase history | Bank account or UPI ID, earnings | Bookings and refunds; weekly payouts | Razorpay (payments and refunds); the bank, for transfers |
| Payment card or UPI details | **Not collected by the app**: entered on Razorpay's own checkout | No | | Razorpay handles them |

- **Encrypted in transit:** yes (HTTPS throughout).
- **Deletion:** a person can ask for their account to be deleted; records the law requires (bookings, payments, payouts) are kept, anonymised (D62). The listing must give a way to ask, such as an email address or a web form: **the client provides it**.
- **Background location (Doorway Partner only):** Google requires a declaration and a short video showing the trip-tracking feature and the in-app explanation before the permission is asked. Film it from the Start trip screen to the notification that location is being shared.
- **Doorway declares no background location** (a test checks the app's config refuses it).

## Content rating

Both apps answer the IARC questionnaire as: no violence, no sexual content, no gambling, no user-generated content shared publicly (ratings and complaints are seen only by staff and the people involved), location shared with chosen people. Expected rating: **Everyone** / **3+**.

## Before submitting

- Package IDs on the client's final domain (permanent after the first upload, D89).
- The final icon, feature graphic and screenshots.
- Privacy policy pages for each app, and the deletion request link.
- Target API level as Google requires at the time.
