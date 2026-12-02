'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/** A sidebar item; the grey pill marks the section the current page belongs to. */
export function NavLink({ href, match, exact = false, children }: { href: string; match: string; exact?: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const current = exact ? pathname === match : pathname === match || pathname.startsWith(`${match}/`);
  return (
    <Link href={href} className="nav-item" aria-current={current ? 'page' : undefined}>
      {children}
    </Link>
  );
}
