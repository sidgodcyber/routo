/**
 * Doorway's colours (D90) are legible where they are used: every text colour
 * on every surface it sits on reaches WCAG AA, 4.5:1 for text. This is why
 * primary buttons are Midnight Navy and small teal text uses Teal Ink: Deep
 * Teal itself is 4.1:1 on white, fine for icons, rails and fills only.
 */
import { describe, expect, it } from 'vitest';
import { colors, palette } from '../packages/ui/src/theme.ts';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("Doorway's colours (D90)", () => {
  const text = { text: colors.text, secondary: colors.textSecondary, muted: colors.textMuted, accentInk: colors.accentInk, danger: colors.danger };
  const surfaces = { white: colors.card, mist: colors.soft };

  for (const [textName, t] of Object.entries(text)) {
    for (const [surfaceName, s] of Object.entries(surfaces)) {
      it(`${textName} text on ${surfaceName} reaches 4.5:1`, () => {
        expect(contrast(t, s)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('keeps white text on Navy and Red buttons legible, and Navy text on chosen Mint seats', () => {
    expect(contrast(colors.onPrimary, colors.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.onPrimary, colors.danger)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.primary, palette.mint)).toBeGreaterThanOrEqual(4.5);
  });

  it('shows why Deep Teal is not a text or button colour', () => {
    expect(contrast(palette.teal, palette.white)).toBeLessThan(4.5);
    // ...but it is plenty for the journey rail, icons and selected outlines (3:1 for graphics).
    expect(contrast(palette.teal, palette.white)).toBeGreaterThanOrEqual(3);
  });

  it('uses no orange or purple anywhere in the palette', () => {
    for (const hex of Object.values(palette)) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const max = Math.max(r!, g!, b!);
      const min = Math.min(r!, g!, b!);
      if (max - min < 24) continue; // greys
      const hue =
        max === r! ? ((g! - b!) / (max - min)) * 60 : max === g! ? (2 + (b! - r!) / (max - min)) * 60 : (4 + (r! - g!) / (max - min)) * 60;
      const h = (hue + 360) % 360;
      expect(h > 15 && h < 50, `${hex} is orange`).toBe(false);
      expect(h > 260 && h < 320, `${hex} is purple`).toBe(false);
    }
  });
});
