import { NextResponse, type NextRequest } from 'next/server';
import { demoData } from '@/lib/admin/demo';
import { guard } from '@/lib/admin/guard';
import { isMonth, monthLabel, parseMonthly } from '@/lib/admin/monthly';
import { buildMonthlyPdf } from '@/lib/admin/monthly/pdf';
import { propertyShort } from '@/lib/admin/friday';
import type { Owner, Property } from '@/lib/admin/model';
import { getOwner, getProperty, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

/** Builds the report PDF from the draft the browser sends, so the preview shows what is on screen, saved or not. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await guard(req);
  if (session instanceof NextResponse) return session;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { month?: unknown; lang?: unknown; data?: unknown } | null;
  if (id.length > 40 || typeof body?.month !== 'string' || !isMonth(body.month) || (body.lang !== 'en' && body.lang !== 'es')) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const parsed = parseMonthly(body.data, body.month);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    let property: Property | null | undefined;
    let owner: Owner | null | undefined;
    if (await isDemo()) {
      const d = demoData(todayET());
      property = d.properties.find((p) => p.id === id);
      owner = d.owners.find((o) => o.id === property?.ownerId);
    } else {
      property = await getProperty(id);
      owner = property ? await getOwner(property.ownerId) : null;
    }
    if (!property || !owner) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    const bytes = await buildMonthlyPdf(parsed.value, { lang: body.lang, owner: `${owner.firstName} ${owner.lastName}`.trim(), property: propertyShort(property), month: monthLabel(body.month, body.lang) });
    const name = `Monthly-Owner-Report-${property.address.replace(/[^A-Za-z0-9]+/g, '-')}-${body.month}.pdf`;
    return new Response(Buffer.from(bytes), { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${name}"`, 'cache-control': 'no-store' } });
  } catch (err) {
    console.error('[admin] monthly pdf failed', err instanceof Error ? err.name : 'unknown');
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
}
