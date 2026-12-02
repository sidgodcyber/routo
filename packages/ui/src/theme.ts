/**
 * Doorway's design tokens (Doorway UI/UX design system v1.0, D90). Both apps
 * use these values and nothing else; the admin dashboard mirrors them in CSS.
 *
 * The brand's five colours, plus two derived for legibility (D90):
 * - Teal Ink, a darker step of Deep Teal for small teal text, because Deep
 *   Teal on white is 4.1:1, under the 4.5:1 body-text floor;
 * - Slate 70, a lighter step of Slate for captions and meta text, so there is
 *   a quieter tier than Slate (12:1) without a new hue.
 * Primary actions are Midnight Navy (white on Deep Teal is also 4.1:1).
 * No orange, no purple (brief). theme.test.ts checks every text pairing.
 */
export const palette = {
  navy: '#10264A',
  navyPressed: '#0A1A35',
  teal: '#168C88',
  tealInk: '#0F6E6B',
  mint: '#72C9BC',
  mist: '#EAF4F3',
  slate: '#26364C',
  slate70: '#55606F',
  white: '#FFFFFF',
  /** Card and control edges: about 1.25:1 on white. */
  line: '#D7E3E1',
  /** Errors and SOS only. */
  red: '#B42318',
  redSoft: '#FDECEA',
} as const;

/** Roles. Older names are kept as aliases, so every screen reads one set of tokens. */
export const colors = {
  primary: palette.navy,
  primaryPressed: palette.navyPressed,
  onPrimary: palette.white,
  accent: palette.teal,
  accentInk: palette.tealInk,
  accentSoft: palette.mist,
  mint: palette.mint,
  background: palette.white,
  soft: palette.mist,
  card: palette.white,
  text: palette.navy,
  textSecondary: palette.slate,
  textMuted: palette.slate70,
  border: palette.line,
  danger: palette.red,
  dangerSoft: palette.redSoft,
  /** Waiting for someone else (a review, a hold): Navy on Mist, never amber. */
  waiting: palette.navy,
  waitingSoft: palette.mist,
  /** Women-only seats are marked by a symbol and an outline in Slate, not by a hue (D91). */
  women: palette.slate,
  womenSoft: palette.white,
} as const;

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 } as const;

/** Component sizes, decided once. */
export const size = {
  button: 52,
  input: 52,
  chip: 40,
  tabBar: 64,
  seat: 64,
  icon: { sm: 16, md: 20, lg: 24 },
  avatar: 48,
  thumb: { width: 96, height: 64 },
} as const;

/** Big enough to tap reliably with a thumb (48 dp is Android's minimum). */
export const MIN_TOUCH = 48;

/** The font files each app loads at start (see fonts.ts); names are expo-google-fonts'. */
export const fontFamily = {
  headingBold: 'Manrope_700Bold',
  headingSemi: 'Manrope_600SemiBold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemi: 'Inter_600SemiBold',
} as const;

/**
 * Manrope for headings, Inter for everything else. fontWeight is left out on
 * purpose: Android picks the weight from the font file named here.
 */
export const type = {
  display: { fontFamily: fontFamily.headingBold, fontSize: 30, lineHeight: 36, letterSpacing: -0.4 },
  title: { fontFamily: fontFamily.headingBold, fontSize: 24, lineHeight: 30, letterSpacing: -0.2 },
  heading: { fontFamily: fontFamily.headingSemi, fontSize: 18, lineHeight: 24 },
  body: { fontFamily: fontFamily.body, fontSize: 16, lineHeight: 24 },
  label: { fontFamily: fontFamily.bodySemi, fontSize: 14, lineHeight: 20 },
  small: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 16 },
  /** Money: Manrope, with digits that line up. */
  price: { fontFamily: fontFamily.headingBold, fontSize: 20, lineHeight: 26, fontVariant: ['tabular-nums'] as const },
} as const;

export type TypeVariant = keyof typeof type;
export type ColorName = keyof typeof colors;
