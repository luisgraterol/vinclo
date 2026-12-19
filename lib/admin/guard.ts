import { NextResponse, type NextRequest } from 'next/server';
import { getSession, isDemo } from './session';
import type { Session } from './auth';

/**
 * Admin API guard: a valid session and same-origin requests. JSON bodies only, unless `raw` is set: receipt photos
 * are uploaded as image/jpeg and served by GET, which has no body. Returns the session or the response to send.
 */
export async function guard(req: NextRequest, opts: { blockInDemo?: boolean; raw?: boolean } = {}): Promise<Session | NextResponse> {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const origin = req.headers.get('origin');
  if ((!opts.raw && req.headers.get('content-type') !== 'application/json') || (origin && origin !== req.nextUrl.origin)) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  // Demo mode must never write real data, even if a request slips past the UI.
  if (opts.blockInDemo && (await isDemo())) return NextResponse.json({ error: 'demo_mode' }, { status: 403 });
  return session;
}
