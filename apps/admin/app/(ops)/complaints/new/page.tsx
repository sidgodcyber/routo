import { BRAND } from '@routo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { CATEGORY_LABEL } from '../../../../lib/complaints.ts';
import { requireAdmin } from '../../../../lib/session.ts';
import { logComplaintAction } from '../actions.ts';

export const metadata: Metadata = { title: 'Write down a complaint' };

/**
 * A complaint that came by phone, WhatsApp or email, written down on the
 * person's behalf (D84). It is theirs, with the same deadline as one from
 * the app.
 */
export default async function NewComplaintPage() {
  await requireAdmin();
  return (
    <>
      <div className="crumbs">
        <Link href="/complaints">Complaints</Link>
        <span className="muted" aria-hidden="true">
          /
        </span>
        <h1>Write down a complaint</h1>
      </div>
      <p className="facts" style={{ marginBottom: 20 }}>
        <span>For a complaint that came by phone or message. The deadline starts now.</span>
      </p>

      <ActionForm action={logComplaintAction} submit="Save the complaint" tone="primary" className="form-sheet">
        <label className="field">
          <span>Their phone number</span>
          <input name="phone" className="input" inputMode="tel" autoComplete="off" required placeholder="98765 43210" />
          <span className="muted">The number of their {BRAND.name} account.</span>
        </label>
        <label className="field">
          <span>Booking code (if it is about a booking)</span>
          <input name="bookingCode" className="input mono" autoComplete="off" placeholder="RTAB12CD" maxLength={12} />
        </label>
        <label className="field">
          <span>What it is about</span>
          <select name="category" className="input" required defaultValue="">
            <option value="" disabled>
              Choose
            </option>
            {Object.entries(CATEGORY_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>What they said</span>
          <textarea name="description" className="textarea tall" required minLength={10} maxLength={4000} placeholder="In their words, with times and places." />
        </label>
      </ActionForm>
    </>
  );
}
