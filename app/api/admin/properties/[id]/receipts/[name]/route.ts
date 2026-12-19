import { NextResponse, type NextRequest } from 'next/server';
import { guard } from '@/lib/admin/guard';
import { getProperty } from '@/lib/admin/ops';
import { RECEIPT_RE } from '@/lib/admin/receiptFile';
import { getReceipt } from '@/lib/admin/receipts';

export const dynamic = 'force-dynamic';

/** Serves a receipt photo to a signed-in admin. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string; name: string }> }) {
  const session = await guard(req, { raw: true });
  if (session instanceof NextResponse) return session;
  const { id, name } = await ctx.params;
  if (id.length > 40 || !RECEIPT_RE.test(name)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  try {
    const property = await getProperty(id);
    const bytes = property ? await getReceipt(property.ownerId, id, name) : null;
    if (!bytes) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return new Response(Buffer.from(bytes), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=300', 'content-disposition': 'inline' } });
  } catch (err) {
    console.error('[admin] read receipt failed', err instanceof Error ? err.name : 'unknown');
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
}
