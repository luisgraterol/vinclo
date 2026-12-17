import { NextResponse, type NextRequest } from 'next/server';
import {
  OAUTH_COOKIE,
  SESSION_COOKIE,
  authConfig,
  cookieOptions,
  exchangeCode,
  verifySession,
} from '@/lib/admin/auth';

export const dynamic = 'force-dynamic';

function failed(status: number) {
  const html =
    '<!doctype html><meta charset="utf-8"><title>Sign-in failed</title>' +
    '<body style="font:14px system-ui;padding:48px"><p>Sign-in failed.</p>' +
    '<p><a href="/admin/login">Try again</a></p></body>';
  return new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

export async function GET(req: NextRequest) {
  const cfg = authConfig();
  if (!cfg) return new NextResponse('Admin is not configured.', { status: 503 });

  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  let saved: { state?: string; verifier?: string } = {};
  try {
    saved = JSON.parse(req.cookies.get(OAUTH_COOKIE)?.value ?? '{}');
  } catch {
    /* handled below */
  }
  if (!code || !state || state !== saved.state || !saved.verifier) return failed(400);

  try {
    const token = await exchangeCode(cfg, {
      code,
      verifier: saved.verifier,
      redirectUri: `${req.nextUrl.origin}/admin/callback`,
    });
    const session = await verifySession(token);
    if (!session) return failed(401);

    const res = NextResponse.redirect(new URL('/admin', req.url));
    const maxAge = Math.max(60, session.expiresAt - Math.floor(Date.now() / 1000));
    res.cookies.set(SESSION_COOKIE, token, cookieOptions(maxAge));
    res.cookies.set(OAUTH_COOKIE, '', cookieOptions(0, '/admin'));
    return res;
  } catch (err) {
    console.error('[admin] sign-in failed', err instanceof Error ? err.message : 'unknown');
    return failed(502);
  }
}
