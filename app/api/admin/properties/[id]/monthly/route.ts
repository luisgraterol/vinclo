import { NextResponse, type NextRequest } from 'next/server';
import { guard } from '@/lib/admin/guard';
import { MonthlyError, isMonth, parseMonthly, type MonthlyStatus } from '@/lib/admin/monthly';
import { changeMonthlyStatus, getProperty, saveMonthly } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

function fail(err: unknown) {
  if (err instanceof MonthlyError) return NextResponse.json({ error: err.message }, { status: 422 });
  const name = err instanceof Error ? err.name : 'unknown';
  if (name === 'ConditionalCheckFailedException') return NextResponse.json({ error: 'conflict' }, { status: 409 });
  console.error('[admin] monthly report failed', name);
  return NextResponse.json({ error: 'upstream' }, { status: 502 });
}

/** Saves the draft of one month's report. */
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await guard(req, { blockInDemo: true });
  if (session instanceof NextResponse) return session;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { month?: unknown; lang?: unknown; data?: unknown } | null;
  if (id.length > 40 || typeof body?.month !== 'string' || !isMonth(body.month) || (body.lang !== 'en' && body.lang !== 'es')) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const parsed = parseMonthly(body.data, body.month);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    if (!(await getProperty(id))) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({ file: await saveMonthly(id, body.month, body.lang, parsed.value, session.email) });
  } catch (err) {
    return fail(err);
  }
}

/** Moves the report to ready or sent (or back to draft). */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await guard(req, { blockInDemo: true });
  if (session instanceof NextResponse) return session;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { month?: unknown; status?: unknown } | null;
  const status = body?.status;
  if (id.length > 40 || typeof body?.month !== 'string' || !isMonth(body.month) || (status !== 'draft' && status !== 'ready' && status !== 'sent')) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  try {
    const file = await changeMonthlyStatus(id, body.month, status as MonthlyStatus, session.email);
    if (!file) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({ file });
  } catch (err) {
    return fail(err);
  }
}
