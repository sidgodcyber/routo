/**
 * Routo's look, from the brief: white cards on a light grey background, deep
 * green primary buttons, teal-green accents, rounded corners. Both apps use
 * these values and nothing else, so they look like one product.
 */
export const colors = {
  primary: '#0B4D3F',
  primaryPressed: '#083A30',
  onPrimary: '#FFFFFF',
  accent: '#14A38B',
  accentSoft: '#E2F4EF',
  background: '#F2F4F3',
  card: '#FFFFFF',
  text: '#14201C',
  textMuted: '#5B6B66',
  border: '#DCE3E0',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  /** Waiting for someone else, such as a review. */
  waiting: '#8A5A00',
  waitingSoft: '#FFF4DB',
  /** Seats kept for women beside a woman who asked for it (D65). */
  women: '#B4306A',
  womenSoft: '#FCE8F1',
  /** Routo Partner's darker surface, so the two apps are told apart at a glance. */
  partnerSurface: '#10201C',
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

export const type = {
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  small: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '400' },
} as const;

/** Big enough to tap reliably with a thumb (48 dp is Android's minimum). */
export const MIN_TOUCH = 52;

export type TypeVariant = keyof typeof type;
export type ColorName = keyof typeof colors;
