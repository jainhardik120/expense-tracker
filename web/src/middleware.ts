import { type NextRequest, NextResponse } from 'next/server';

import { getSessionCookie } from 'better-auth/cookies';

import { REQUESTED_PATH_HEADER, signInPath } from '@/lib/requested-path';

export const middleware = (request: NextRequest) => {
  const { pathname, search } = request.nextUrl;
  if (getSessionCookie(request) === null) {
    return NextResponse.redirect(new URL(signInPath(`${pathname}${search}`), request.url));
  }
  const headers = new Headers(request.headers);
  headers.set(REQUESTED_PATH_HEADER, `${pathname}${search}`);
  return NextResponse.next({ request: { headers } });
};

export const config = {
  matcher: [
    '/',
    '/account/:path*',
    '/budget/:path*',
    '/emi-calculator/:path*',
    '/emis/:path*',
    '/inbox/:path*',
    '/investments/:path*',
    '/recurring-payments/:path*',
    '/reports/:path*',
    '/salary/:path*',
    '/statements/:path*',
  ],
};
