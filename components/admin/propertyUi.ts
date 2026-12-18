import type { Clock } from '@/lib/admin/onboarding';

/** Pill class and label for the 14-day clock state. */
export function clockPill(c: Clock, status: string): { cls: 'ok' | 'warn' | 'crit' | 'run' | 'mute'; label: string } {
  if (status === 'ended') return { cls: 'mute', label: 'Ended' };
  switch (c.state) {
    case 'waiting': return { cls: 'mute', label: 'Waiting for Day 0' };
    case 'ok': return { cls: 'run', label: `Day ${c.day} of 14` };
    case 'tight': return { cls: 'warn', label: `Day ${c.day} of 14` };
    case 'late': return { cls: 'crit', label: `Day ${c.day}, past 14` };
    case 'met': return { cls: 'ok', label: `Live in ${c.day} days` };
    case 'missed': return { cls: 'crit', label: `Live in ${c.day} days, missed` };
  }
}
