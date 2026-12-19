import { NextResponse, type NextRequest } from 'next/server';
import type { Owner, Property } from '@/lib/admin/model';
import { demoData } from '@/lib/admin/demo';
import { fileNo, fileNumber, isWeekEnd, ownerShort, parseFriday, propertyShort, weekLabel } from '@/lib/admin/friday';
import { buildFridayPdf } from '@/lib/admin/friday/pdf';
import { guard } from '@/lib/admin/guard';
import { getOnboarding, getOwner, getProperty, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

/** Builds the Friday File PDF from the draft the browser sends, so the preview shows what is on screen, saved or not. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await guard(req);
  if (session instanceof NextResponse) return session;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { weekEnd?: unknown; data?: unknown } | null;
  const parsed = parseFriday(body?.data);
  if (id.length > 40 || typeof body?.weekEnd !== 'string' || !isWeekEnd(body.weekEnd)) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    let property: Property | null | undefined;
    let owner: Owner | null | undefined;
    let live: string | undefined;
    if (await isDemo()) {
      const d = demoData(todayET());
      property = d.properties.find((p) => p.id === id);
      owner = d.owners.find((o) => o.id === property?.ownerId);
      live = d.onboardings.find((o) => o.propertyId === id)?.milestones.live;
    } else {
      property = await getProperty(id);
      owner = property ? await getOwner(property.ownerId) : null;
      live = (await getOnboarding(id))?.milestones.live;
    }
    if (!property || !owner) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    const bytes = await buildFridayPdf(parsed.value, {
      owner: ownerShort(owner), property: propertyShort(property), week: weekLabel(body.weekEnd),
      fileNo: fileNo(live ? fileNumber(live, body.weekEnd) : 1), approvalLimit: property.approvalLimit,
    });
    const name = `Friday-File-${property.address.replace(/[^A-Za-z0-9]+/g, '-')}-${body.weekEnd}.pdf`;
    return new Response(Buffer.from(bytes), { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${name}"`, 'cache-control': 'no-store' } });
  } catch (err) {
    console.error('[admin] friday pdf failed', err instanceof Error ? err.name : 'unknown');
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
}
