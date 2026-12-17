import MonitorView from '@/components/admin/MonitorView';
import { getSnapshot } from '@/lib/admin/monitor';

export const dynamic = 'force-dynamic';

export default async function MonitorPage() {
  return <MonitorView initial={await getSnapshot()} />;
}
