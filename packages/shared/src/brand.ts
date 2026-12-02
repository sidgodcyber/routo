/**
 * The brand, in one place (D89). "Doorway" is provisional until the client's
 * trademark filing: changing brand.json renames the apps, their store titles
 * and every user-facing mention, in the apps, packages/mobile and the
 * dashboard. app.config.ts files read brand.json directly.
 *
 * Not branded, on purpose: package IDs (in.routo.*), link schemes, the Expo
 * slug, the @routo/* workspace names and the database. The database and Edge
 * Functions word their messages without a brand name.
 */
import brandJson from './brand.json';

export interface Brand {
  /** The passenger app, and the brand in sentences: "Doorway". */
  name: string;
  /** The driver app. */
  partnerName: string;
  /** The staff dashboard. */
  opsName: string;
  /** Working Play Store titles. */
  storeTitle: string;
  partnerStoreTitle: string;
  tagline: string;
  partnerTagline: string;
  safetyTeam: string;
  verificationTeam: string;
}

export const BRAND: Brand = brandJson;
