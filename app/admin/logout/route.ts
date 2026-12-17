import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, cookieOptions } from '@/lib/admin/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const res = NextResponse.redirect(new URL('/admin/login', req.url));
  res.cookies.set(SESSION_COOKIE, '', cookieOptions(0));
  return res;
}
