import { NextResponse, type NextRequest } from 'next/server';
import { FridayError, isWeekEnd, parseFriday, type FridayStatus } from '@/lib/admin/friday';
import { guard } from '@/lib/admin/guard';
import { changeFridayStatus, getProperty, saveFriday } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

function fail(err: unknown) {
  if (err instanceof FridayError) return NextResponse.json({ error: err.message }, { status: 422 });
  const name = err instanceof Error ? err.name : 'unknown';
  if (name === 'ConditionalCheckFailedException') return NextResponse.json({ error: 'conflict' }, { status: 409 });
  console.error('[admin] friday file failed', name);
  return NextResponse.json({ error: 'upstream' }, { status: 502 });
}

/** Saves the draft of one week's Friday File. */
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await guard(req, { blockInDemo: true });
  if (session instanceof NextResponse) return session;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { weekEnd?: unknown; data?: unknown } | null;
  const parsed = parseFriday(body?.data);
  if (id.length > 40 || typeof body?.weekEnd !== 'string' || !isWeekEnd(body.weekEnd)) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    if (!(await getProperty(id))) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({ file: await saveFriday(id, body.weekEnd, parsed.value, session.email) });
  } catch (err) {
    return fail(err);
  }
}

/** Moves the file to ready or sent (or back to draft). */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await guard(req, { blockInDemo: true });
  if (session instanceof NextResponse) return session;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { weekEnd?: unknown; status?: unknown } | null;
  const status = body?.status;
  if (id.length > 40 || typeof body?.weekEnd !== 'string' || !isWeekEnd(body.weekEnd) || (status !== 'draft' && status !== 'ready' && status !== 'sent')) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  try {
    const file = await changeFridayStatus(id, body.weekEnd, status as FridayStatus, session.email);
    if (!file) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({ file });
  } catch (err) {
    return fail(err);
  }
}
