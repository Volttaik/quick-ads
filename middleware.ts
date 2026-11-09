import { NextResponse, type NextRequest } from 'next/server';

/**
 * Repairs advertisement links that were damaged in transit.
 *
 * Mobile networks sometimes deliver the old "/@handle/ad/slug" SMS link with
 * "@" replaced by "¡" (shown as %C2%A1 in the browser), which used to 404.
 * Any non-alphanumeric prefix on the handle is stripped and the visitor is
 * redirected to the canonical /ad/<handle>/<slug> page. New links never
 * contain "@", so this only affects messages that were already sent.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const match = pathname.match(/^\/([^/]+)\/ad\/([^/]+)\/?$/);
  if (!match) return NextResponse.next();

  let handle = '';
  let slug = '';
  try {
    handle = decodeURIComponent(match[1]).toLowerCase();
    slug = decodeURIComponent(match[2]).toLowerCase();
  } catch {
    return NextResponse.next();
  }

  const normalized = handle.replace(/^[^a-z0-9]+/, '');
  if (!normalized || normalized === handle) return NextResponse.next();
  if (!/^[a-z0-9-]{1,30}$/.test(normalized) || !/^[a-z0-9-]{1,80}$/.test(slug)) {
    return NextResponse.next();
  }

  const url = request.nextUrl.clone();
  url.pathname = `/ad/${normalized}/${slug}`;
  return NextResponse.redirect(url, 308);
}

export const config = {
  // Runs for public pages only; API routes and static assets are untouched.
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
