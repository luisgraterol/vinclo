import { NextResponse } from 'next/server';
import { getSession } from '@/lib/admin/session';
import { getSnapshot } from '@/lib/admin/monitor';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await getSession())) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return NextResponse.json(await getSnapshot(), { headers: { 'Cache-Control': 'no-store' } });
}
