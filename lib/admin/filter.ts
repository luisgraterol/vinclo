import type { Market, Owner, Property } from './model';

/** Filters for the Today view. Empty means no filter. */
export interface TodayFilter { market?: Market; owner?: string; property?: string }

export const hasFilter = (f: TodayFilter) => !!(f.market || f.owner || f.property);

export function propertyMatches(p: Property, f: TodayFilter): boolean {
  return (!f.market || p.market === f.market) && (!f.owner || p.ownerId === f.owner) && (!f.property || p.id === f.property);
}

/** Reads the filter from URL params, ignoring anything that is not a known value. */
export function parseFilter(q: { market?: string; owner?: string; property?: string }, owners: Owner[], properties: Property[]): TodayFilter {
  const f: TodayFilter = {};
  if (q.market === 'miami' || q.market === 'nashville') f.market = q.market;
  if (q.owner && owners.some((o) => o.id === q.owner)) f.owner = q.owner;
  if (q.property && properties.some((p) => p.id === q.property)) f.property = q.property;
  return f;
}
