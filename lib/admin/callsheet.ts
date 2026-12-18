import type { CallSheet } from './types';

// The counts crm-sync records each time it publishes the call sheet to Google Sheets
// (`record_publication` in srv/src/tasks/crm_sync/main.py). Counts only: no names, no phones.

export const CALLSHEET_STATS_KEY = 'exports/callsheet/published-stats.json';

interface Publication {
  published_at: string;
  owners: number;
  units: number;
}

const isPublication = (v: unknown): v is Publication => {
  const p = v as Publication | null;
  return (
    !!p && typeof p.published_at === 'string' && !Number.isNaN(Date.parse(p.published_at)) &&
    typeof p.owners === 'number' && typeof p.units === 'number'
  );
};

/** Newest publication and its change in leads against the one before; null when there is none. */
export function parseCallSheet(json: string): CallSheet | null {
  const history = (JSON.parse(json) as { history?: unknown }).history;
  const all = Array.isArray(history) ? history.filter(isPublication) : [];
  const last = all.at(-1);
  if (!last) return null;
  const before = all.at(-2);
  return {
    publishedAt: last.published_at,
    leads: last.owners,
    units: last.units,
    change: before ? last.owners - before.owners : null,
  };
}
