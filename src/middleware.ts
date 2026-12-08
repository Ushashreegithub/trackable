
import { NextRequest, NextResponse } from 'next/server';

// Public pages and assets do not require a session cookie.
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (
    pathname === '/privacy-policy' ||
    pathname === '/privacy-policy/' ||
    pathname === '/calderys-logo.png'
  ) {
    return NextResponse.next();
  }

  if (req.cookies.get('tk_refresh')) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!login|privacy-policy/?$|calderys-logo\\.png$|auth/|bff/|_next/|favicon.ico|icon.svg|robots.txt).*)'],
};
