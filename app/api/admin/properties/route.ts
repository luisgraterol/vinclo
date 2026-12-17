import { NextResponse, type NextRequest } from 'next/server';
import { guard } from '@/lib/admin/guard';
import { createProperty } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined);
const money = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1_000_000 ? v : undefined);

export async function POST(req: NextRequest) {
  const session = await guard(req);
  if (session instanceof NextResponse) return session;

  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const address = str(b?.address, 200);
  const ownerName = str(b?.ownerName, 120);
  if (!b || !address || !ownerName || (b.market !== 'miami' && b.market !== 'nashville') || (b.lang !== 'en' && b.lang !== 'es')) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  try {
    const p = await createProperty(
      {
        address,
        unit: str(b.unit, 40),
        market: b.market,
        ownerName,
        ownerEmail: str(b.ownerEmail, 200),
        ownerPhone: str(b.ownerPhone, 40),
        lang: b.lang,
        founder: b.founder === true,
        express: b.express === true,
        approvalLimit: money(b.approvalLimit),
        priceFloor: money(b.priceFloor),
      },
      session.email,
    );
    return NextResponse.json({ id: p.id }, { status: 201 });
  } catch (err) {
    console.error('[admin] create property failed', err instanceof Error ? err.name : 'unknown');
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
}
