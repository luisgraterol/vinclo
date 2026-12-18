import { NextResponse, type NextRequest } from 'next/server';
import { guard } from '@/lib/admin/guard';
import { getProperty, setRoutine } from '@/lib/admin/ops';
import { isRoutineKey, routineId } from '@/lib/admin/routines';

export const dynamic = 'force-dynamic';

/** Marks a routine done (or not done) for one period and, for per-property routines, one property. */
export async function POST(req: NextRequest) {
  const session = await guard(req, { blockInDemo: true });
  if (session instanceof NextResponse) return session;
  const b = (await req.json().catch(() => null)) as { key?: unknown; period?: unknown; propertyId?: unknown; done?: unknown } | null;
  if (!b || typeof b.key !== 'string' || !isRoutineKey(b.key) || typeof b.period !== 'string' || !/^\d{4}-\d{2}(-\d{2})?$/.test(b.period) || typeof b.done !== 'boolean'
    || (b.propertyId !== undefined && (typeof b.propertyId !== 'string' || b.propertyId.length > 40))) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  try {
    if (b.propertyId && !(await getProperty(b.propertyId))) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    const id = routineId(b.key, b.period, b.propertyId as string | undefined);
    await setRoutine(id, b.done, session.email);
    return NextResponse.json({ id, done: b.done });
  } catch (err) {
    console.error('[admin] set routine failed', err instanceof Error ? err.name : 'unknown');
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
}
