// Searching and filtering the properties list. Pure functions, no I/O.
import { MARKETS, type Market, type Owner, type Property } from './model';
import type { Onboarding } from './onboarding';

export type Stage = 'waiting' | 'onboarding' | 'live';
export const STAGES: { key: Stage; label: string }[] = [
  { key: 'onboarding', label: 'Onboarding' },
  { key: 'live', label: 'Live' },
  { key: 'waiting', label: 'Signed, clock not started' },
];

/** Where a property is: live and operating, in its 14-day onboarding, or signed with Day 0 not set yet. */
export function stageOf(ob: Pick<Onboarding, 'milestones'>): Stage {
  if (ob.milestones.live) return 'live';
  return ob.milestones.slotOpened ? 'onboarding' : 'waiting';
}

/** The kind of unit, from its bedrooms (the model has no apartment/house field). */
export function unitTypeOf(p: Pick<Property, 'bedrooms'>): string {
  if (p.bedrooms === undefined) return 'Not set';
  if (p.bedrooms === 0) return 'Studio';
  return p.bedrooms >= 4 ? '4+ bd' : `${p.bedrooms} bd`;
}
export const UNIT_TYPES = ['Studio', '1 bd', '2 bd', '3 bd', '4+ bd', 'Not set'];

export interface Filters { q: string; stage: Stage | ''; market: Market | ''; owner: string; unit: string }
export const NO_FILTERS: Filters = { q: '', stage: '', market: '', owner: '', unit: '' };
export const isFiltering = (f: Filters) => Object.values(f).some((v) => v !== '');

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export interface Row { property: Property; owner?: Owner; onboarding: Onboarding }

/** Rows that match every filter; the text search looks at address, unit, area, city, zip and owner. */
export function filterRows(rows: Row[], f: Filters): Row[] {
  const words = norm(f.q).split(/\s+/).filter(Boolean);
  return rows.filter(({ property: p, owner, onboarding }) => {
    if (f.stage && stageOf(onboarding) !== f.stage) return false;
    if (f.market && p.market !== f.market) return false;
    if (f.owner && p.ownerId !== f.owner) return false;
    if (f.unit && unitTypeOf(p) !== f.unit) return false;
    if (!words.length) return true;
    const hay = norm([p.address, p.unit, p.neighborhood, p.city, p.state, p.zip, MARKETS[p.market].city, owner?.name, owner?.email].filter(Boolean).join(' '));
    return words.every((w) => hay.includes(w));
  });
}
