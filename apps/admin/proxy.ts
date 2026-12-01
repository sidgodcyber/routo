import { createServerClient } from '@supabase/ssr';
import { type NextRequest, NextResponse } from 'next/server';
import { supabaseEnv } from './lib/env.ts';

/**
 * Keeps the staff session's cookies fresh, and sends anyone without a session
 * to the sign-in page. This is only the quick check: every page and action
 * asks Supabase who is signed in and whether they are an admin (lib/session.ts).
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const env = supabaseEnv();
  if (!env.ok) return response;

  const supabase = createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });
  const { data } = await supabase.auth.getClaims();

  if (data?.claims == null && request.nextUrl.pathname !== '/sign-in') {
    const url = request.nextUrl.clone();
    url.pathname = '/sign-in';
    url.search = '';
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  // /track is the public family page (D80): no session, the link's token is the key.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|track/).*)'],
};
