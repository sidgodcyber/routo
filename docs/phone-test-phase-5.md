# Phone test: Phase 5 (payments, cancellations, refunds)

Run this after [phone-test-phases-3-4.md](phone-test-phases-3-4.md). It uses the same accounts and the same published trip. It takes about 25 minutes. If something differs, note the step number and take a screenshot.

## Before you start

1. **Razorpay test keys.** Follow "Try payments" in the [README](../README.md#try-payments-razorpay-test-mode): put `RAZORPAY_KEY_ID` (`rzp_test_…`) and `RAZORPAY_KEY_SECRET` in `supabase/functions/.env`, then `pnpm db:stop` and `pnpm db:start`. Test mode moves no real money.
2. Restart both apps with `--clear` (`pnpm passenger --clear`, `pnpm driver --clear`): Routo has a new library for Checkout.
3. Keep `pnpm admin` running and open http://localhost:3000.
4. A published trip leaving more than a day from now, with free seats (Part C of the earlier test). For P8 you also need one leaving in about 3 hours.

**Paying in test mode.** In Checkout, choose **Netbanking**, any bank, then **Success** (or **Failure**) on Razorpay's test page. With **UPI**, the ID `success@razorpay` succeeds and `failure@razorpay` fails.

## Paying (Routo, Neha, 00002)

| Step | Do | Expect |
| --- | --- | --- |
| P1 | Without keys (skip if you already set them): hold a seat and tap **Pay**. | "Payments are not set up on this server yet." with **Try again** and **Back to your seats**. |
| P2 | Hold **2A** and **2B** (as in D1 to D8 of the earlier test), then tap **Pay ₹1,300**. | Razorpay Checkout opens over a Routo screen, showing ₹1,300 and "Booking RT…". The countdown on the seats screen now has about 10 minutes. |
| P3 | Pay with Netbanking, **Failure**. | A red note: the payment did not go through, your seats are still held. Checkout lets you try again. |
| P4 | Pay with Netbanking, **Success**. | Back on **Your seats**: **Confirmed**, and a **Your car** card with the registration number (such as UK 04 TA 1234), the model and the driver's name. My Rides shows "Confirmed". |
| P5 | Close Checkout without paying (on another hold). | Back on the seats screen; the hold still counts down. |

## Two passengers, one seat (Ravi, 00003)

| Step | Do | Expect |
| --- | --- | --- |
| P6 | As Ravi, open the trip. | 2A and 2B are grey ("Taken"). |
| P7 | Neha holds **3A** and opens Checkout but waits. Wait out her hold (shown on her seats screen). Ravi then holds 3A. Neha now pays. | Neha sees "The seats were taken": her payment arrived after the hold ended, and she is refunded in full. Ravi keeps 3A. In Razorpay's test dashboard, the payment shows a refund. |

## Cancelling (Neha)

| Step | Do | Expect |
| --- | --- | --- |
| P8 | Open the confirmed booking from P4 and tap **Cancel booking**. | "Cancelling now is free." and "You get back ₹1,300". Tap **Keep my booking**: nothing changes. |
| P9 | Tap **Cancel booking** again, then **Cancel and get ₹1,300 back**. | "You cancelled this booking" and "₹1,300 is refunded to the way you paid…". The seats turn free for others at once. |
| P10 | On the trip leaving in about 3 hours, book and pay for one seat, then cancel. | It says 10% of each seat (at most ₹100) is kept: fee ₹65, back ₹585 for a ₹650 seat. |

## The driver cancels a trip (Routo Partner, 00001)

| Step | Do | Expect |
| --- | --- | --- |
| P11 | As a passenger, book and pay for a seat on a trip. Then in Routo Partner, open that trip and tap **Cancel trip**. | A reason field. "Cancel trip" stays unavailable until the reason has 5 characters. |
| P12 | Enter "The vehicle broke down", tap **Cancel trip** and confirm. | "Trip cancelled. 1 booking is being refunded in full." The trip shows as cancelled. |
| P13 | In Routo, open that booking. | "The driver cancelled this trip", the reason, and the full refund. The trip no longer appears in search. |

## Holding without paying (D67)

| Step | Do | Expect |
| --- | --- | --- |
| P14 | As Ravi, on one trip: hold a seat and tap **Let these seats go**, three times. Then hold again. | Refused: "You have held seats on this trip 3 times without paying. You can hold seats on it again after HH:MM." Other trips still work. |
| P15 | As Neha, hold 4 seats on one trip, then try 3 more on another. | Refused: "You can hold up to 6 seats at a time, and you already hold 4 on other trips…" |
| P16 | In the dashboard, open **Payments**. | Ravi is listed under "Holding seats without paying" with 3 unpaid holds. "Refunds to send by hand" is empty when Razorpay took every refund. |

## Afterwards

Refunds in test mode show in Razorpay's dashboard under Transactions > Refunds. Nothing needs cleaning up; holds run out by themselves.
