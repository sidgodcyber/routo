'use client';

import { type ReactNode, useActionState } from 'react';
import type { FormState } from '../lib/errors.ts';

type Action = (previous: FormState, form: FormData) => Promise<FormState>;

/**
 * A form wired to a server action: the fields, a submit button that waits
 * while it saves, and the answer (an error, or a short confirmation) where
 * the form is. Hidden fields go in `hidden`.
 */
export function ActionForm({
  action,
  hidden = {},
  submit,
  submitLabel,
  disabled = false,
  tone = 'default',
  className = 'action-form',
  children,
}: {
  action: Action;
  hidden?: Record<string, string>;
  submit: string;
  /** What a screen reader says for the button, when its text is a symbol. */
  submitLabel?: string;
  disabled?: boolean;
  tone?: 'default' | 'primary' | 'danger';
  className?: string;
  children?: ReactNode;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, { error: null, done: null });
  return (
    <form action={formAction} className={className}>
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      <div className="form-foot">
        <button type="submit" className={tone === 'default' ? 'btn' : `btn ${tone}`} disabled={pending || disabled} aria-label={submitLabel}>
          {pending && submitLabel === undefined ? 'Saving…' : submit}
        </button>
        {state.error !== null && (
          <p className="form-error" role="alert">
            {state.error}
          </p>
        )}
        {state.error === null && state.done != null && (
          <p className="form-done" role="status">
            {state.done}
          </p>
        )}
      </div>
    </form>
  );
}
