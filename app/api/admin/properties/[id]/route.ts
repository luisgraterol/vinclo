import { NextResponse, type NextRequest } from 'next/server';
import { guard } from '@/lib/admin/guard';
import { OpError, type Op } from '@/lib/admin/onboarding';
import { updateOnboarding } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await guard(req, { blockInDemo: true });
  if (session instanceof NextResponse) return session;
  const { id } = await ctx.params;
  const op = (await req.json().catch(() => null)) as Op | null;
  if (!op || typeof op.op !== 'string' || id.length > 40 || ['date', 'reason', 'text', 'key'].some((k) => k in op && typeof (op as Record<string, unknown>)[k] !== 'string')) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  try {
    const onboarding = await updateOnboarding(id, op, session.email);
    if (!onboarding) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({ onboarding });
  } catch (err) {
    if (err instanceof OpError) return NextResponse.json({ error: err.message }, { status: 422 });
    const name = err instanceof Error ? err.name : 'unknown';
    if (name === 'ConditionalCheckFailedException') return NextResponse.json({ error: 'conflict' }, { status: 409 });
    console.error('[admin] update property failed', name);
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }
}
