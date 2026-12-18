import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from './session';
import type { Session } from './auth';

/** Admin API guard: a valid session and same-origin JSON only. Returns the session or the response to send. */
export async function guard(req: NextRequest): Promise<Session | NextResponse> {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const origin = req.headers.get('origin');
  if (req.headers.get('content-type') !== 'application/json' || (origin && origin !== req.nextUrl.origin)) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  return session;
}
