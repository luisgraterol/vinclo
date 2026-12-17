import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/lib/admin/session';
import { acknowledgeAlert } from '@/lib/admin/monitor';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  // Same-origin JSON only: a cross-site form cannot send this content type or this Origin.
  const origin = req.headers.get('origin');
  if (req.headers.get('content-type') !== 'application/json' || (origin && origin !== req.nextUrl.origin)) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as { sk?: unknown } | null;
  if (!body || typeof body.sk !== 'string' || body.sk.length > 300) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  try {
    await acknowledgeAlert(body.sk, session.email);
  } catch (err) {
    const name = err instanceof Error ? err.name : 'unknown';
    if (name === 'ConditionalCheckFailedException') return NextResponse.json({ error: 'not_found' }, { status: 404 });
    console.error('[admin] acknowledge failed', name);
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
