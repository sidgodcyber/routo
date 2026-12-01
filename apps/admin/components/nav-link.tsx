'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/** A sidebar item; the grey pill marks the section the current page belongs to. */
export function NavLink({ href, match, children }: { href: string; match: string; children: ReactNode }) {
  const pathname = usePathname();
  const current = pathname === match || pathname.startsWith(`${match}/`);
  return (
    <Link href={href} className="nav-item" aria-current={current ? 'page' : undefined}>
      {children}
    </Link>
  );
}
