import { IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { supabaseEnv } from '../lib/env.ts';
import './globals.css';

const sans = IBM_Plex_Sans({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-sans' });
// One job: registration and document numbers.
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-mono' });

export const metadata: Metadata = {
  title: { default: 'Routo operations', template: '%s · Routo operations' },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const env = supabaseEnv();
  return (
    <html lang="en-IN" className={`${sans.variable} ${mono.variable}`}>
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
