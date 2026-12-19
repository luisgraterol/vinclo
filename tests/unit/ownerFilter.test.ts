import { describe, expect, it } from 'vitest';
import type { Owner, Property } from '@/lib/admin/model';
import type { Onboarding } from '@/lib/admin/onboarding';
import { NO_OWNER_FILTERS, filterOwners, ownerRows } from '@/lib/admin/ownerFilter';

const owner = (id: string, first: string, over: Partial<Owner> = {}): Owner => ({ id, firstName: first, lastName: 'Perez', name: `${first} Perez`, lang: 'en', founder: false, createdAt: '', version: 0, ...over });
const prop = (id: string, ownerId: string, over: Partial<Property> = {}): Property => ({ id, ownerId, address: '1 Main St', city: 'Miami', state: 'FL', zip: '33139', market: 'miami', createdAt: '', version: 0, ...over });
const ob = (propertyId: string, live?: string) => ({ propertyId, milestones: live ? { slotOpened: '2026-10-01', live } : { slotOpened: '2026-10-01' } }) as unknown as Onboarding;

const owners = [owner('o2', 'José', { lang: 'es', phone: '(305) 555-0141', founder: true }), owner('o1', 'Ana', { email: 'ana@example.com' }), owner('o3', 'Zoe')];
const props = [prop('a', 'o1', { address: '10 Ocean Dr' }), prop('b', 'o1', { address: '5 Music Row', city: 'Nashville', market: 'nashville' }), prop('c', 'o2')];
const rows = ownerRows(owners, props, [ob('a', '2026-11-01'), ob('b'), ob('c', '2026-11-02')]);
const names = (f: Partial<typeof NO_OWNER_FILTERS>) => filterOwners(rows, { ...NO_OWNER_FILTERS, ...f }).map((r) => r.owner.firstName);

describe('owners list', () => {
  it('sorts by name and counts live and onboarding properties', () => {
    expect(rows.map((r) => r.owner.firstName)).toEqual(['Ana', 'José', 'Zoe']);
    expect(rows[0]).toMatchObject({ live: 1, onboarding: 1 });
    expect(rows[2].properties).toEqual([]);
  });
  it('filters by market, language, founding member and owners without properties', () => {
    expect(names({ market: 'nashville' })).toEqual(['Ana']);
    expect(names({ lang: 'es' })).toEqual(['José']);
    expect(names({ founder: 'yes' })).toEqual(['José']);
    expect(names({ founder: 'no' })).toEqual(['Ana', 'Zoe']);
    expect(names({ withProps: 'none' })).toEqual(['Zoe']);
  });
  it('searches name, email, phone digits and property addresses, ignoring accents', () => {
    expect(names({ q: 'jose' })).toEqual(['José']);
    expect(names({ q: 'ana@example' })).toEqual(['Ana']);
    expect(names({ q: '305 555' })).toEqual(['José']);
    expect(names({ q: '5550141' })).toEqual(['José']);
    expect(names({ q: '5551414' })).toEqual([]); // digits must be contiguous in the stored phone
    expect(names({ q: 'music row' })).toEqual(['Ana']);
    expect(names({ q: 'perez' })).toEqual(['Ana', 'José', 'Zoe']);
  });
});
