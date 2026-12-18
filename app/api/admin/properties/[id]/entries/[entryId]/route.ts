import { NextResponse, type NextRequest } from 'next/server';
import { EntryError } from '@/lib/admin/entries';
import { guard } from '@/lib/admin/guard';
import { updateEntry } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string; entryId: string }> }) {
  const session = await guard(req, { blockInDemo: true });
  if (session instanceof NextResponse) return session;
  const { id, entryId } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { op?: unknown } | null;
  const op = body?.op;
  if ((op !== 'resolve' && op !== 'reopen' && op !== 'claim') || id.length > 40 || entryId.length > 40) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  try {
    const entry = await updateEntry(id, entryId, op);
    if (!entry) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({ entry });
  } catch (err) {
    if (err instanceof EntryError) return NextResponse.json({ error: err.message }, { status: 422 });
    const name = err instanceof Error ? err.name : 'unknown';
    if (name === 'ConditionalCheckFailedException') return NextResponse.json({ error: 'conflict' }, { status: 409 });
    console.error('[admin] update entry failed', name);
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
}
