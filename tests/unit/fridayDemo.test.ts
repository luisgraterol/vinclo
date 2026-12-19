import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { demoFridays } from '@/lib/admin/demo';
import { parseFriday } from '@/lib/admin/friday';
import { buildFridayPdf } from '@/lib/admin/friday/pdf';

describe('demo friday files', () => {
  it('are valid, and the complete one prints', async () => {
    const [ready, draft] = demoFridays('2026-12-17');
    expect(ready.status).toBe('ready');
    expect(draft.status).toBe('draft');
    for (const f of [ready, draft]) expect(parseFriday(f.data).ok).toBe(true);
    const bytes = await buildFridayPdf(ready.data, { owner: 'Carla M.', property: '1010 Washington Ave, 5C', week: 'Fri, Dec 11 to Thu, Dec 17', fileNo: '003', approvalLimit: 400 });
    if (process.env.FRIDAY_OUT) writeFileSync(process.env.FRIDAY_OUT, bytes);
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
  });
});
