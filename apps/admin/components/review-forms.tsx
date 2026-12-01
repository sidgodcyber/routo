'use client';

import { useActionState } from 'react';
import type { ReviewState } from '../app/(ops)/kyc/actions.ts';

type Action = (previous: ReviewState, form: FormData) => Promise<ReviewState>;

/**
 * Approve, or reject with a reason the driver will read. Rejecting always
 * asks for the reason first, so no one is sent back without knowing why.
 */
export function ReviewButtons({
  action,
  id,
  approveLabel,
  rejectLabel,
  reasonLabel,
  canApprove = true,
  blockedReason,
  primary = false,
}: {
  action: Action;
  id: string;
  approveLabel: string;
  rejectLabel: string;
  reasonLabel: string;
  canApprove?: boolean;
  blockedReason?: string | undefined;
  /** The screen's one primary action: the decision on the driver or vehicle. */
  primary?: boolean;
}) {
  const [state, formAction, pending] = useActionState<ReviewState, FormData>(action, { error: null });
  const errorId = `review-error-${id}`;
  const blockedId = `review-blocked-${id}`;

  return (
    <>
      <form action={formAction}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value="approved" />
        <button
          type="submit"
          className={primary ? 'btn primary' : 'btn'}
          disabled={pending || !canApprove}
          aria-describedby={!canApprove && blockedReason !== undefined ? blockedId : undefined}
        >
          {approveLabel}
        </button>
      </form>
      <details className="reject">
        <summary className="btn danger">{rejectLabel}</summary>
        <form action={formAction} className="reject-form">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="decision" value="rejected" />
          <label className="field">
            <span>{reasonLabel}</span>
            <textarea
              name="note"
              className="textarea"
              required
              minLength={5}
              maxLength={300}
              placeholder="For example: the photo is blurred, retake it in daylight"
              aria-describedby={state.error === null ? undefined : errorId}
            />
          </label>
          <div className="reject-actions">
            <button type="submit" className="btn danger" disabled={pending}>
              {rejectLabel}
            </button>
          </div>
        </form>
      </details>
      {!canApprove && blockedReason !== undefined && (
        <p id={blockedId} className="muted" style={{ flexBasis: '100%' }}>
          {blockedReason}
        </p>
      )}
      {state.error !== null && (
        <p id={errorId} className="form-error" role="alert" style={{ flexBasis: '100%' }}>
          {state.error}
        </p>
      )}
    </>
  );
}
