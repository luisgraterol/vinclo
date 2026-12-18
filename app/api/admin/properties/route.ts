import { NextResponse, type NextRequest } from 'next/server';
import { guard } from '@/lib/admin/guard';
import { createProperty } from '@/lib/admin/ops';
import { parseNewProperty } from '@/lib/admin/parse';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const session = await guard(req, { blockInDemo: true });
  if (session instanceof NextResponse) return session;

  const parsed = parseNewProperty(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const res = await createProperty(parsed.value, session.email);
    if (res === 'owner_not_found') return NextResponse.json({ error: 'owner_not_found' }, { status: 400 });
    return NextResponse.json({ id: res.propertyId }, { status: 201 });
  } catch (err) {
    console.error('[admin] create property failed', err instanceof Error ? err.name : 'unknown');
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
}
