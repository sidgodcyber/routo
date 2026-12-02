import { BRAND } from '@routo/shared';
import { IBM_Plex_Mono, Inter, Manrope } from 'next/font/google';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { supabaseEnv } from '../lib/env.ts';
import './globals.css';

// Doorway's two faces (D90): Inter for text, Manrope for headings.
const sans = Inter({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-sans' });
const heading = Manrope({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-heading' });
// One job: registration and document numbers.
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-mono' });

export const metadata: Metadata = {
  title: { default: BRAND.opsName, template: `%s · ${BRAND.opsName}` },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const env = supabaseEnv();
  return (
    <html lang="en-IN" className={`${sans.variable} ${heading.variable} ${mono.variable}`}>
      <body>
        {env.ok ? (
          children
        ) : (
          <main className="signin">
            <div className="signin-card" role="alert">
              <h1>The dashboard is not set up</h1>
              <p>{env.problem}</p>
            </div>
          </main>
        )}
      </body>
    </html>
  );
}
