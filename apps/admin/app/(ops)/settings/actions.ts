'use server';

import { revalidatePath } from 'next/cache';
import { type FormState, staffMessage } from '../../../lib/errors.ts';
import { contactsFromForm, saveAlertContacts, saveSettings, settingsFromForm } from '../../../lib/settings.ts';
import { requireAdmin } from '../../../lib/session.ts';

export async function saveSettingsAction(_previous: FormState, form: FormData): Promise<FormState> {
  const { client } = await requireAdmin();
  const parsed = settingsFromForm(form);
  if (!parsed.ok) return { error: parsed.error };
  try {
    await saveSettings(client, parsed.settings);
  } catch (error) {
    return { error: staffMessage(error, 'The settings did not save. A value may be outside its limits; reload and try again.') };
  }
  revalidatePath('/settings');
  return { error: null, done: 'Saved. New bookings use these values from now.' };
}

export async function saveContactsAction(_previous: FormState, form: FormData): Promise<FormState> {
  const { client } = await requireAdmin();
  const parsed = contactsFromForm(form);
  if (!parsed.ok) return { error: parsed.error };
  try {
    await saveAlertContacts(client, parsed.oncall, parsed.backup);
  } catch (error) {
    return { error: staffMessage(error) };
  }
  revalidatePath('/', 'layout');
  return {
    error: null,
    done: parsed.oncall.phone === null ? 'Saved. With no on-call number, an SOS texts nobody.' : 'Saved. The next SOS texts these numbers.',
  };
}
