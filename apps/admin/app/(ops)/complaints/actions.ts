'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { CATEGORY_LABEL, type ComplaintCategory, addComplaintNote, closeComplaint, logComplaint, takeComplaint } from '../../../lib/complaints.ts';
import { type FormState, staffMessage } from '../../../lib/errors.ts';
import { requireAdmin } from '../../../lib/session.ts';

const idSchema = z.uuid();

function text(form: FormData, name: string): string {
  return String(form.get(name) ?? '').trim();
}

export async function takeComplaintAction(_previous: FormState, form: FormData): Promise<FormState> {
  const staff = await requireAdmin();
  const id = idSchema.safeParse(form.get('id'));
  if (!id.success) return { error: 'This complaint could not be found. Reload the page.' };
  try {
    await takeComplaint(staff.client, id.data, staff.account.user_id);
  } catch (error) {
    return { error: staffMessage(error) };
  }
  revalidatePath('/', 'layout');
  return { error: null, done: 'It is yours now.' };
}

export async function noteComplaintAction(_previous: FormState, form: FormData): Promise<FormState> {
  const staff = await requireAdmin();
  const id = idSchema.safeParse(form.get('id'));
  const note = text(form, 'note');
  if (!id.success) return { error: 'This complaint could not be found. Reload the page.' };
  if (note.length < 3 || note.length > 1000) return { error: 'Write the note in 3 to 1,000 characters.' };
  try {
    await addComplaintNote(staff.client, id.data, staff.account.user_id, note);
  } catch (error) {
    return { error: staffMessage(error) };
  }
  revalidatePath(`/complaints/${id.data}`);
  return { error: null, done: 'Note added.' };
}

export async function closeComplaintAction(_previous: FormState, form: FormData): Promise<FormState> {
  const staff = await requireAdmin();
  const id = idSchema.safeParse(form.get('id'));
  const outcome = form.get('outcome') === 'rejected' ? 'rejected' : 'resolved';
  const resolution = text(form, 'resolution');
  if (!id.success) return { error: 'This complaint could not be found. Reload the page.' };
  if (resolution.length < 10 || resolution.length > 2000) {
    return { error: 'Say what was decided, in 10 to 2,000 characters.' };
  }
  try {
    await closeComplaint(staff.client, id.data, staff.account.user_id, outcome, resolution);
  } catch (error) {
    return { error: staffMessage(error) };
  }
  revalidatePath('/', 'layout');
  return { error: null, done: outcome === 'resolved' ? 'Resolved.' : 'Closed.' };
}

export async function logComplaintAction(_previous: FormState, form: FormData): Promise<FormState> {
  const staff = await requireAdmin();
  const category = text(form, 'category');
  const description = text(form, 'description');
  const phone = text(form, 'phone');
  if (phone === '') return { error: 'Give the phone number of the person who complained.' };
  if (!(category in CATEGORY_LABEL)) return { error: 'Choose what the complaint is about.' };
  if (description.length < 10 || description.length > 4000) return { error: 'Describe the complaint in 10 to 4,000 characters.' };
  let id: string;
  try {
    id = await logComplaint(staff.client, { phone, bookingCode: text(form, 'bookingCode'), category: category as ComplaintCategory, description });
  } catch (error) {
    return { error: staffMessage(error) };
  }
  revalidatePath('/', 'layout');
  redirect(`/complaints/${id}`);
}
