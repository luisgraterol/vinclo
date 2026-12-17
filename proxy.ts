import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, authConfig, verifySession } from '@/lib/admin/auth';

// Guards everything under /admin. The login, callback and logout handlers stay public.
const PUBLIC = new Set(['/admin/login', '/admin/callback', '/admin/logout']);

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.has(pathname)) return NextResponse.next();

  if (!authConfig()) {
    return new NextResponse('Admin is not configured.', { status: 503 });
  }
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    const isApi = pathname.startsWith('/api/');
    return isApi
      ? NextResponse.json({ error: 'unauthorized' }, { status: 401 })
      : NextResponse.redirect(new URL('/admin/login', req.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ['/admin/:path*', '/api/admin/:path*'] };
