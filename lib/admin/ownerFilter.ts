// The owners list: each owner with their properties, and the search and filters on it. Pure functions, no I/O.
import { MARKETS, type Lang, type Market, type Owner, type Property } from './model';
import type { Onboarding } from './onboarding';
import { stageOf, type Stage } from './propertyFilter';

export interface OwnerRow {
  owner: Owner;
  properties: Property[];
  live: number;
  onboarding: number; // in onboarding or signed and waiting for Day 0
}

export function ownerRows(owners: Owner[], properties: Property[], onboardings: Onboarding[]): OwnerRow[] {
  const stage = new Map<string, Stage>(onboardings.map((o) => [o.propertyId, stageOf(o)]));
  return owners
    .map((owner) => {
      const mine = properties.filter((p) => p.ownerId === owner.id);
      const live = mine.filter((p) => stage.get(p.id) === 'live').length;
      return { owner, properties: mine, live, onboarding: mine.length - live };
    })
    .sort((a, b) => a.owner.name.localeCompare(b.owner.name));
}

export interface OwnerFilters { q: string; market: Market | ''; lang: Lang | ''; founder: '' | 'yes' | 'no'; withProps: '' | 'none' }
export const NO_OWNER_FILTERS: OwnerFilters = { q: '', market: '', lang: '', founder: '', withProps: '' };
export const isFilteringOwners = (f: OwnerFilters) => Object.values(f).some((v) => v !== '');

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const digits = (s: string) => s.replace(/\D/g, '');

/** The search looks at name, email, phone (digits only) and the addresses of their properties. */
export function filterOwners(rows: OwnerRow[], f: OwnerFilters): OwnerRow[] {
  const words = norm(f.q).split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (f.lang && r.owner.lang !== f.lang) return false;
    if (f.founder === 'yes' && !r.owner.founder) return false;
    if (f.founder === 'no' && r.owner.founder) return false;
    if (f.market && !r.properties.some((p) => p.market === f.market)) return false;
    if (f.withProps === 'none' && r.properties.length > 0) return false;
    if (!words.length) return true;
    const text = norm([r.owner.name, r.owner.email, ...r.properties.flatMap((p) => [p.address, p.unit, p.neighborhood, p.city, MARKETS[p.market].city])].filter(Boolean).join(' '));
    const phone = digits(r.owner.phone ?? '');
    return words.every((w) => text.includes(w) || (digits(w).length >= 3 && phone.includes(digits(w))));
  });
}
