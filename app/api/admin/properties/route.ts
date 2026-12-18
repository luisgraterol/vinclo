import { NextResponse, type NextRequest } from 'next/server';
import { guard } from '@/lib/admin/guard';
import { createProperty } from '@/lib/admin/ops';
import { normalizePhone } from '@/lib/admin/phone';

export const dynamic = 'force-dynamic';

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined);
const count = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max && v * 2 === Math.round(v * 2) ? v : undefined);
const money = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1_000_000 ? v : undefined);

export async function POST(req: NextRequest) {
  const session = await guard(req);
  if (session instanceof NextResponse) return session;

  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const address = str(b?.address, 200);
  const ownerFirstName = str(b?.ownerFirstName, 60);
  const ownerLastName = str(b?.ownerLastName, 60);
  const ownerName = ownerFirstName && ownerLastName ? `${ownerFirstName} ${ownerLastName}` : undefined;
  const city = str(b?.city, 80);
  const state = str(b?.state, 2)?.toUpperCase();
  const zip = typeof b?.zip === 'string' && /^\d{5}(-\d{4})?$/.test(b.zip.trim()) ? b.zip.trim() : undefined;
  const phone = typeof b?.ownerPhone === 'string' && b.ownerPhone.trim() ? normalizePhone(b.ownerPhone) : undefined;
  const phoneBad = typeof b?.ownerPhone === 'string' && b.ownerPhone.trim() !== '' && !phone;
  if (!b || !address || !ownerName || !city || !state || !/^[A-Z]{2}$/.test(state) || !zip || phoneBad || (b.market !== 'miami' && b.market !== 'nashville') || (b.lang !== 'en' && b.lang !== 'es')) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  try {
    const p = await createProperty(
      {
        address,
        unit: str(b.unit, 40),
        city,
        state,
        zip,
        neighborhood: str(b.neighborhood, 80),
        bedrooms: count(b.bedrooms, 20),
        bathrooms: count(b.bathrooms, 20),
        market: b.market,
        ownerName,
        ownerFirstName,
        ownerLastName,
        ownerEmail: str(b.ownerEmail, 200),
        ownerPhone: phone ?? undefined,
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
