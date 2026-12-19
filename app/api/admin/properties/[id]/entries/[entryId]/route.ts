import { NextResponse, type NextRequest } from 'next/server';
import { EntryError } from '@/lib/admin/entries';
import { RECEIPT_RE } from '@/lib/admin/receiptFile';
import { guard } from '@/lib/admin/guard';
import { updateEntry } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string; entryId: string }> }) {
  const session = await guard(req, { blockInDemo: true });
  if (session instanceof NextResponse) return session;
  const { id, entryId } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { op?: unknown; receipt?: unknown } | null;
  const op = body?.op;
  const receipt = typeof body?.receipt === 'string' ? body.receipt : undefined;
  if ((op !== 'resolve' && op !== 'reopen' && op !== 'claim' && op !== 'receipt') || id.length > 40 || entryId.length > 40 || (op === 'receipt' && !(receipt && RECEIPT_RE.test(receipt)))) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  try {
    const entry = await updateEntry(id, entryId, op, receipt);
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
