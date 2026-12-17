import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, authConfig, cookieOptions, logoutUrl } from '@/lib/admin/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const cfg = authConfig();
  const target = cfg
    ? logoutUrl(cfg, `${req.nextUrl.origin}/admin/login`)
    : new URL('/', req.url).toString();
  const res = NextResponse.redirect(target);
  res.cookies.set(SESSION_COOKIE, '', cookieOptions(0));
  return res;
}
