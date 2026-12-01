'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { decideDriver, decideVehicle, parseDecision, reviewDocument, reviewErrorMessage } from '../../../lib/kyc-review.ts';
import { requireAdmin } from '../../../lib/session.ts';

export interface ReviewState {
  error: string | null;
}

const idSchema = z.uuid();

/** Reads the target and the decision from the form; every action checks the admin again first. */
async function prepare(form: FormData) {
  const staff = await requireAdmin();
  const id = idSchema.safeParse(form.get('id'));
  const decision = parseDecision(String(form.get('decision') ?? ''), String(form.get('note') ?? ''));
  if (!id.success) return { error: 'This item could not be found. Reload the page.' } as const;
  if ('error' in decision) return { error: decision.error } as const;
  return { staff, id: id.data, decision } as const;
}

export async function reviewDocumentAction(_previous: ReviewState, form: FormData): Promise<ReviewState> {
  const ready = await prepare(form);
  if ('error' in ready) return { error: ready.error };
  try {
    await reviewDocument(ready.staff.client, ready.id, ready.decision);
  } catch (error) {
    return { error: reviewErrorMessage(error) };
  }
  revalidatePath('/kyc', 'layout');
  return { error: null };
}

/** After a decision on a driver, back to the queue for the next one. */
export async function decideDriverAction(_previous: ReviewState, form: FormData): Promise<ReviewState> {
  const ready = await prepare(form);
  if ('error' in ready) return { error: ready.error };
  try {
    await decideDriver(ready.staff.client, ready.id, ready.decision);
  } catch (error) {
    return { error: reviewErrorMessage(error) };
  }
  revalidatePath('/kyc', 'layout');
  redirect('/kyc');
}

export async function decideVehicleAction(_previous: ReviewState, form: FormData): Promise<ReviewState> {
  const ready = await prepare(form);
  if ('error' in ready) return { error: ready.error };
  try {
    await decideVehicle(ready.staff.client, ready.id, ready.decision);
  } catch (error) {
    return { error: reviewErrorMessage(error) };
  }
  revalidatePath('/kyc', 'layout');
  redirect('/kyc?tab=vehicles');
}
