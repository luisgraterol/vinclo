import { NextResponse, type NextRequest } from 'next/server';
import { guard } from '@/lib/admin/guard';
import { acknowledgeRun } from '@/lib/admin/monitor';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const session = await guard(req);
  if (session instanceof NextResponse) return session;

  const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
  // Step Functions execution names: up to 80 characters; ours only use these.
  if (!body || typeof body.name !== 'string' || !/^[\w.-]{1,80}$/.test(body.name)) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  try {
    if (!(await acknowledgeRun(body.name, session.email))) {
      return NextResponse.json({ error: 'not_failed' }, { status: 409 });
    }
  } catch (err) {
    const name = err instanceof Error ? err.name : 'unknown';
    if (name === 'ExecutionDoesNotExist') return NextResponse.json({ error: 'not_found' }, { status: 404 });
    console.error('[admin] acknowledge run failed', name);
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
