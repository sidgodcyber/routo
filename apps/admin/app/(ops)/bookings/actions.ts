'use server';

import { formatINR } from '@routo/shared';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type FormState, staffMessage } from '../../../lib/errors.ts';
import { parseRupees } from '../../../lib/format.ts';
import { markRefundSent, requestStaffRefund } from '../../../lib/lookup.ts';
import { requireAdmin } from '../../../lib/session.ts';

const idSchema = z.uuid();

/** A refund staff decide on (D87): recorded, then sent to Razorpay by the payments function. */
export async function staffRefundAction(_previous: FormState, form: FormData): Promise<FormState> {
  const staff = await requireAdmin();
  const bookingId = idSchema.safeParse(form.get('bookingId'));
  const amountPaise = parseRupees(String(form.get('amount') ?? ''));
  const note = String(form.get('note') ?? '').trim();
  // Driver at fault (D100): the refund comes out of the driver's earnings instead of Doorway's share.
  const driverAtFault = form.get('driverAtFault') === 'on';
  if (!bookingId.success) return { error: 'This booking could not be found. Reload the page.' };
  if (amountPaise === null || amountPaise <= 0) return { error: 'Give the amount in rupees, like 150 or 150.50.' };
  if (note.length < 5 || note.length > 300) return { error: 'Say why this refund is given (5 to 300 characters).' };

  let status: 'processed' | 'pending' | 'failed';
  try {
    ({ refundStatus: status } = await requestStaffRefund(staff.client, { bookingId: bookingId.data, amountPaise, note, driverAtFault }));
  } catch (error) {
    return { error: staffMessage(error, 'The refund could not be made. Reload the page and try again.') };
  }
  revalidatePath(`/bookings/${bookingId.data}`);
  revalidatePath('/', 'layout');
  const amount = formatINR(amountPaise);
  const fromDriver = driverAtFault ? " It is taken from the driver's earnings." : '';
  return {
    error: null,
    done:
      (status === 'failed'
        ? `${amount} recorded, but Razorpay did not take it. It is on the Payments page to send by hand.`
        : `${amount} sent to Razorpay. It reaches the passenger in 5 to 7 working days.`) + fromDriver,
  };
}

/** A refund Razorpay did not take, sent from the bank: recorded with the transfer's reference. */
export async function markRefundSentAction(_previous: FormState, form: FormData): Promise<FormState> {
  const staff = await requireAdmin();
  const refundId = idSchema.safeParse(form.get('refundId'));
  const reference = String(form.get('reference') ?? '').trim();
  if (!refundId.success) return { error: 'This refund could not be found. Reload the page.' };
  if (reference.length < 4 || reference.length > 80) return { error: 'Give the bank or UPI reference of the transfer.' };
  try {
    await markRefundSent(staff.client, refundId.data, reference);
  } catch (error) {
    return { error: staffMessage(error) };
  }
  revalidatePath('/', 'layout');
  return { error: null, done: 'Recorded as sent.' };
}
