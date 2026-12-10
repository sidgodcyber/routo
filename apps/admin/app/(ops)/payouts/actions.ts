'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type FormState, staffMessage } from '../../../lib/errors.ts';
import { markPayoutPaid, preparePayouts, releasePayout } from '../../../lib/payouts.ts';
import { requireAdmin } from '../../../lib/session.ts';

const idSchema = z.uuid();

/** Makes last week's payouts (D99). Pressing it twice changes nothing. */
export async function preparePayoutsAction(_previous: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireAdmin();
  let made: number;
  try {
    made = await preparePayouts(staff.client);
  } catch (error) {
    return { error: staffMessage(error) };
  }
  revalidatePath('/', 'layout');
  return {
    error: null,
    done: made === 0 ? 'Nobody is owed anything for last week.' : `${made === 1 ? '1 payout' : `${made} payouts`} ready to send.`,
  };
}

export async function markPayoutPaidAction(_previous: FormState, form: FormData): Promise<FormState> {
  const staff = await requireAdmin();
  const id = idSchema.safeParse(form.get('payoutId'));
  const reference = String(form.get('reference') ?? '').trim();
  if (!id.success) return { error: 'This payout could not be found. Reload the page.' };
  if (reference.length < 6 || reference.length > 40) return { error: 'Give the bank or UPI reference of the transfer (6 to 40 characters).' };
  try {
    await markPayoutPaid(staff.client, id.data, reference);
  } catch (error) {
    return { error: staffMessage(error) };
  }
  revalidatePath('/', 'layout');
  return { error: null, done: 'Recorded as paid. The driver sees it in Earnings.' };
}

export async function releasePayoutAction(_previous: FormState, form: FormData): Promise<FormState> {
  const staff = await requireAdmin();
  const id = idSchema.safeParse(form.get('payoutId'));
  const failed = form.get('outcome') === 'failed';
  const note = String(form.get('note') ?? '').trim();
  if (!id.success) return { error: 'This payout could not be found. Reload the page.' };
  if (note.length < 5 || note.length > 300) return { error: 'Say why this payout is not sent (5 to 300 characters).' };
  try {
    await releasePayout(staff.client, id.data, failed, note);
  } catch (error) {
    return { error: staffMessage(error) };
  }
  revalidatePath('/', 'layout');
  return { error: null, done: 'Stopped. What it held goes into next week’s payout.' };
}
