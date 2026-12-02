import { BRAND } from '@routo/shared';
import type { Metadata } from 'next';
import { RouteMark } from '../../components/route-mark.tsx';
import { SignInForm } from './sign-in-form.tsx';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignIn({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams;
  return (
    <main className="signin">
      <div className="signin-card">
        <div className="brand" style={{ padding: 0 }}>
          <RouteMark />
          <div>
            <div className="brand-name">{BRAND.name}</div>
            <div className="brand-scope">Operations</div>
          </div>
        </div>
        <div>
          <h1>Sign in to review drivers</h1>
          <p className="muted">Staff accounts only. Ask an admin for one; drivers and passengers use the apps.</p>
        </div>
        <SignInForm notice={reason === 'not-admin' ? `This account is not a ${BRAND.name} admin.` : null} />
      </div>
    </main>
  );
}
