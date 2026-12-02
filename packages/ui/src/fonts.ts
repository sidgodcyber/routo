/**
 * Doorway's two typefaces (D90): Manrope for headings, Inter for body text.
 * Each app calls useBrandFonts() in its root layout and keeps the splash
 * screen up until they load, so no screen ever shows the system font first.
 *
 * Each weight is imported from its own file: the packages' main entry would
 * bundle every weight and italic (about 6 MB) instead of these five.
 */
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { useFonts } from 'expo-font';

/** True once the fonts are ready (or failed: then the system font is used and the app still works). */
export function useBrandFonts(): boolean {
  const [loaded, error] = useFonts({ Manrope_600SemiBold, Manrope_700Bold, Inter_400Regular, Inter_500Medium, Inter_600SemiBold });
  return loaded || error !== null;
}
