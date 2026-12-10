import { BRAND } from '@routo/shared';
import type { ReactNode } from 'react';
import { NavLink } from '../../components/nav-link.tsx';
import { RouteMark } from '../../components/route-mark.tsx';
import { fetchOverview } from '../../lib/overview.ts';
import { requireAdmin } from '../../lib/session.ts';
import { signOut } from '../sign-in/actions.ts';
import './ops.css';

function Count({ n, label, alert = false }: { n: number; label: string; alert?: boolean }) {
  if (n === 0) return null;
  return (
    <span className={alert ? 'nav-count alert' : 'nav-count'} aria-label={`${n} ${label}`}>
      {n}
    </span>
  );
}

/** The tinted frame: the brand's mark and scope, the work grouped by when it is done, and who is signed in. */
export default async function OpsLayout({ children }: { children: ReactNode }) {
  const { client, email } = await requireAdmin();
  const o = await fetchOverview(client);

  return (
    <div className="app">
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <RouteMark />
          <div>
            <div className="brand-name">{BRAND.name}</div>
            <div className="brand-scope">Operations</div>
          </div>
        </div>
        <div className="nav-list">
          <NavLink href="/" match="/" exact>
            <span>Overview</span>
          </NavLink>
          <NavLink href="/sos" match="/sos">
            <span>SOS</span>
            <Count n={o.sos_open} label="open" alert />
          </NavLink>
          <NavLink href="/complaints" match="/complaints">
            <span>Complaints</span>
            <Count n={o.complaints_open} label="open" alert={o.complaints_overdue > 0} />
          </NavLink>
          <NavLink href="/kyc" match="/kyc">
            <span>KYC review</span>
            <Count n={o.kyc_drivers + o.kyc_vehicles} label="waiting" />
          </NavLink>

          <div className="nav-group" aria-hidden="true">
            Look up
          </div>
          <NavLink href="/bookings" match="/bookings">
            <span>Bookings</span>
          </NavLink>
          <NavLink href="/trips" match="/trips">
            <span>Trips</span>
            <Count n={o.running_now} label="on the road" />
          </NavLink>
          <NavLink href="/payments" match="/payments">
            <span>Payments</span>
            <Count n={o.refunds_to_send} label="refunds to send" />
          </NavLink>
          <NavLink href="/payouts" match="/payouts">
            <span>Payouts</span>
            <Count n={o.payouts_to_send} label="payouts to send" />
          </NavLink>

          <div className="nav-group" aria-hidden="true">
            Set up
          </div>
          <NavLink href="/network" match="/network">
            <span>Routes and hubs</span>
          </NavLink>
          <NavLink href="/settings" match="/settings">
            <span>Settings</span>
            {!o.oncall_set && (
              <span className="nav-count alert" aria-label="no on-call number">
                !
              </span>
            )}
          </NavLink>
        </div>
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
