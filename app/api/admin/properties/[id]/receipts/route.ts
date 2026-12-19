import { NextResponse, type NextRequest } from 'next/server';
import { guard } from '@/lib/admin/guard';
import { getProperty } from '@/lib/admin/ops';
import { isJpeg, MAX_RECEIPT_BYTES } from '@/lib/admin/receiptFile';
import { putReceipt } from '@/lib/admin/receipts';

export const dynamic = 'force-dynamic';

/** Uploads one receipt photo (raw JPEG body) and returns its file name. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await guard(req, { blockInDemo: true, raw: true });
  if (session instanceof NextResponse) return session;
  const { id } = await ctx.params;
  if (id.length > 40 || req.headers.get('content-type') !== 'image/jpeg') return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  if (Number(req.headers.get('content-length') ?? 0) > MAX_RECEIPT_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_RECEIPT_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  if (!isJpeg(bytes)) return NextResponse.json({ error: 'bad_image' }, { status: 400 });
  try {
    const property = await getProperty(id);
    if (!property) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({ receipt: await putReceipt(property.ownerId, id, bytes) }, { status: 201 });
  } catch (err) {
    console.error('[admin] upload receipt failed', err instanceof Error ? err.name : 'unknown');
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
}
