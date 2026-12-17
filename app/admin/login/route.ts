import { NextResponse, type NextRequest } from 'next/server';
import { OAUTH_COOKIE, authConfig, authorizeUrl, cookieOptions, createPkce } from '@/lib/admin/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const cfg = authConfig();
  if (!cfg) return new NextResponse('Admin is not configured.', { status: 503 });

  const { verifier, challenge, state } = createPkce();
  const redirectUri = `${req.nextUrl.origin}/admin/callback`;
  const res = NextResponse.redirect(authorizeUrl(cfg, { redirectUri, state, challenge }));
  res.cookies.set(OAUTH_COOKIE, JSON.stringify({ state, verifier }), cookieOptions(600, '/admin'));
  return res;
}
