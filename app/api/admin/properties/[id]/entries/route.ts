import { NextResponse, type NextRequest } from 'next/server';
import { parseEntry } from '@/lib/admin/entries';
import { guard } from '@/lib/admin/guard';
import { createEntry, todayET } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await guard(req, { blockInDemo: true });
  if (session instanceof NextResponse) return session;
  const { id } = await ctx.params;
  const parsed = parseEntry(await req.json().catch(() => null), todayET());
  if (!parsed.ok || id.length > 40) return NextResponse.json({ error: parsed.ok ? 'bad_request' : parsed.error }, { status: 400 });
  try {
    const entry = await createEntry(id, parsed.value, session.email);
    if (!entry) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    console.error('[admin] create entry failed', err instanceof Error ? err.name : 'unknown');
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
}
