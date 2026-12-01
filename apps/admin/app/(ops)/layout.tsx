import type { ReactNode } from 'react';
import { RouteMark } from '../../components/route-mark.tsx';
import { NavLink } from '../../components/nav-link.tsx';
import { fetchReviewQueue } from '../../lib/kyc-review.ts';
import { countOpenSos } from '../../lib/sos.ts';
import { requireAdmin } from '../../lib/session.ts';
import { signOut } from '../sign-in/actions.ts';

/** The tinted frame: Routo's mark and scope, the queue, and who is signed in. */
export default async function OpsLayout({ children }: { children: ReactNode }) {
  const { client, email } = await requireAdmin();
  const [queue, openSos] = await Promise.all([fetchReviewQueue(client), countOpenSos(client)]);
  const waiting = queue.drivers.length + queue.vehicles.length;

  return (
    <div className="app">
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <RouteMark />
          <div>
            <div className="brand-name">Routo</div>
            <div className="brand-scope">Operations</div>
          </div>
        </div>
        <NavLink href="/kyc" match="/kyc">
          <span>KYC review</span>
          {waiting > 0 && (
            <span className="nav-count" aria-label={`${waiting} waiting`}>
              {waiting}
            </span>
          )}
        </NavLink>
        <NavLink href="/sos" match="/sos">
          <span>SOS</span>
          {openSos > 0 && (
            <span className="nav-count alert" aria-label={`${openSos} open`}>
              {openSos}
            </span>
          )}
        </NavLink>
        <NavLink href="/payments" match="/payments">
          <span>Payments</span>
        </NavLink>
        <div className="sidebar-foot">
          <span className="who" title={email}>
            {email}
          </span>
          <form action={signOut}>
            <button type="submit" className="btn quiet">
              Sign out
            </button>
          </form>
        </div>
      </nav>
      <main className="sheet">{children}</main>
    </div>
  );
}
