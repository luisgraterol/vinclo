import { NextResponse, type NextRequest } from 'next/server';
import { guard } from '@/lib/admin/guard';
import { updateDetails } from '@/lib/admin/ops';
import { parseEdit } from '@/lib/admin/parse';

export const dynamic = 'force-dynamic';

export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await guard(req, { blockInDemo: true });
  if (session instanceof NextResponse) return session;
  const { id } = await ctx.params;
  const parsed = parseEdit(await req.json().catch(() => null));
  if (!parsed.ok || id.length > 40) return NextResponse.json({ error: parsed.ok ? 'bad_request' : parsed.error }, { status: 400 });
  try {
    if ((await updateDetails(id, parsed.value)) === 'not_found') return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const name = err instanceof Error ? err.name : 'unknown';
    if (name === 'TransactionCanceledException') return NextResponse.json({ error: 'conflict' }, { status: 409 });
    console.error('[admin] edit property failed', name);
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
}
