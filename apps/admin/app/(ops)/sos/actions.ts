'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { acknowledgeSos, resolveSos } from '../../../lib/sos.ts';
import { requireAdmin } from '../../../lib/session.ts';

export type SosState = { error: string | null };

const idSchema = z.uuid();

export async function acknowledgeSosAction(_previous: SosState, form: FormData): Promise<SosState> {
  const staff = await requireAdmin();
  const id = idSchema.safeParse(form.get('id'));
  if (!id.success) return { error: 'This alert could not be found. Reload the page.' };
  try {
    await acknowledgeSos(staff.client, id.data, staff.account.user_id);
  } catch {
    return { error: 'That did not save. Reload the page and try again.' };
  }
  revalidatePath('/', 'layout');
  return { error: null };
}

export async function resolveSosAction(_previous: SosState, form: FormData): Promise<SosState> {
  const staff = await requireAdmin();
  const id = idSchema.safeParse(form.get('id'));
  const note = String(form.get('note') ?? '').trim();
  if (!id.success) return { error: 'This alert could not be found. Reload the page.' };
  if (note.length < 5) return { error: 'Say what happened and what was done (at least 5 characters).' };
  if (note.length > 1000) return { error: 'Keep the note under 1,000 characters.' };
  try {
    await resolveSos(staff.client, id.data, staff.account.user_id, note);
  } catch {
    return { error: 'That did not save. Reload the page and try again.' };
  }
  revalidatePath('/', 'layout');
  return { error: null };
}
