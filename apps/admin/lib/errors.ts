/**
 * What staff read when something did not work. The database's own refusals
 * (SQLSTATE RT001) are written for people and shown as they are (D56);
 * anything else becomes a plain sentence, never server text.
 */
export function staffMessage(error: unknown, fallback = 'That did not save. Reload the page and try again.'): string {
  const e = (typeof error === 'object' && error !== null ? error : {}) as { code?: unknown; message?: unknown };
  if (e.code === 'RT001' && typeof e.message === 'string' && e.message !== '') return e.message;
  if (e.code === '42501') return 'Your account is not allowed to do that.';
  return fallback;
}

/** The answer every form action gives back to its form. */
export interface FormState {
  error: string | null;
  /** A short confirmation, shown where the form was. */
  done?: string | null;
}

export const EMPTY_FORM: FormState = { error: null, done: null };
