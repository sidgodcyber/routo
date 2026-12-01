'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect } from 'react';
import type { SosState } from '../app/(ops)/sos/actions.ts';

type Action = (previous: SosState, form: FormData) => Promise<SosState>;

/** "On it" and "Resolved, with what happened" for one alert. */
export function SosButtons({ id, canAcknowledge, acknowledge, resolve }: { id: string; canAcknowledge: boolean; acknowledge: Action; resolve: Action }) {
  const [ackState, ackAction, ackPending] = useActionState<SosState, FormData>(acknowledge, { error: null });
  const [resState, resAction, resPending] = useActionState<SosState, FormData>(resolve, { error: null });
  const error = ackState.error ?? resState.error;
  return (
    <div className="sos-actions">
      {canAcknowledge && (
        <form action={ackAction}>
          <input type="hidden" name="id" value={id} />
          <button type="submit" className="btn primary" disabled={ackPending}>
            I&rsquo;m on it
          </button>
        </form>
      )}
      <details className="reject">
        <summary className="btn">Resolve</summary>
        <form action={resAction} className="reject-form">
          <input type="hidden" name="id" value={id} />
          <label className="field">
            <span>What happened, and what was done?</span>
            <textarea name="note" className="textarea" required minLength={5} maxLength={1000} placeholder="For example: called the passenger, false alarm, all well." />
          </label>
          <div className="reject-actions">
            <button type="submit" className="btn" disabled={resPending}>
              Mark resolved
            </button>
          </div>
        </form>
      </details>
      {error !== null && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Reads the page again every few seconds, so a new SOS appears without anyone reloading. */
export function AutoRefresh({ everyMs }: { everyMs: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), everyMs);
    return () => clearInterval(timer);
  }, [router, everyMs]);
  return null;
}
