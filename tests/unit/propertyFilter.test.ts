import { describe, expect, it } from 'vitest';
import type { Owner, Property } from '@/lib/admin/model';
import type { Onboarding } from '@/lib/admin/onboarding';
import { NO_FILTERS, filterRows, stageOf, unitTypeOf, type Row } from '@/lib/admin/propertyFilter';

const owner = (id: string, name: string): Owner => ({ id, firstName: name, lastName: 'X', name: `${name} X`, lang: 'en', founder: false, createdAt: '', version: 0 });
const prop = (id: string, ownerId: string, over: Partial<Property>): Property => ({ id, ownerId, address: '1 Main St', city: 'Miami', state: 'FL', zip: '33139', market: 'miami', createdAt: '', version: 0, ...over });
const ob = (m: Record<string, string>) => ({ milestones: m }) as unknown as Onboarding;

const rows: Row[] = [
  { property: prop('a', 'o1', { address: '1010 Washington Ave', unit: '5C', neighborhood: 'South Beach', bedrooms: 2 }), owner: owner('o1', 'Carla'), onboarding: ob({ slotOpened: '2026-11-01', live: '2026-11-10' }) },
  { property: prop('b', 'o2', { address: '22 Music Row', city: 'Nashville', market: 'nashville', bedrooms: 0 }), owner: owner('o2', 'José'), onboarding: ob({ slotOpened: '2026-12-10' }) },
  { property: prop('c', 'o1', { address: '9 Ocean Dr', bedrooms: 5 }), owner: owner('o1', 'Carla'), onboarding: ob({}) },
];
const ids = (f: Partial<typeof NO_FILTERS>) => filterRows(rows, { ...NO_FILTERS, ...f }).map((r) => r.property.id);

describe('property filters', () => {
  it('knows the stage and unit type', () => {
    expect(rows.map((r) => stageOf(r.onboarding))).toEqual(['live', 'onboarding', 'waiting']);
    expect([0, 1, 4, 5, undefined].map((bedrooms) => unitTypeOf({ bedrooms }))).toEqual(['Studio', '1 bd', '4+ bd', '4+ bd', 'Not set']);
  });
  it('filters by stage, market, owner and unit type, together', () => {
    expect(ids({})).toEqual(['a', 'b', 'c']);
    expect(ids({ stage: 'live' })).toEqual(['a']);
    expect(ids({ market: 'nashville' })).toEqual(['b']);
    expect(ids({ owner: 'o1' })).toEqual(['a', 'c']);
    expect(ids({ unit: 'Studio' })).toEqual(['b']);
    expect(ids({ owner: 'o1', stage: 'waiting' })).toEqual(['c']);
    expect(ids({ owner: 'o2', stage: 'live' })).toEqual([]);
  });
  it('searches address, area, city, owner and ignores accents and case', () => {
    expect(ids({ q: 'washington' })).toEqual(['a']);
    expect(ids({ q: 'south beach' })).toEqual(['a']);
    expect(ids({ q: 'jose' })).toEqual(['b']);
    expect(ids({ q: 'nashville music' })).toEqual(['b']);
    expect(ids({ q: 'CARLA 5c' })).toEqual(['a']);
    expect(ids({ q: 'zzz' })).toEqual([]);
  });
});
