// Core records of the admin. Three separate things:
//   Owner       a person. May have several properties.
//   Property    the asset we operate. Belongs to one owner.
//   Onboarding  the process that takes a property from signature to live (see onboarding.ts).

export type Market = 'miami' | 'nashville';
export type Lang = 'en' | 'es';

/** What an owner reads uses the zone of their property's market, never the admin's (DISPLAY_TZ). */
export const MARKETS: Record<Market, { city: string; tz: string }> = {
  miami: { city: 'Miami', tz: 'America/New_York' },
  nashville: { city: 'Nashville', tz: 'America/Chicago' },
};

/** Today in a property's market, as YYYY-MM-DD: the day its onboarding clock and records use. */
export function todayIn(market: Market, now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: MARKETS[market].tz });
}

export interface Owner {
  id: string;
  firstName: string;
  lastName: string;
  name: string; // "First Last"
  email?: string;
  phone?: string; // stored as (954) 100-1122, or +<digits> when international
  lang: Lang;
  founder: boolean; // one of the founding members
  createdAt: string;
  version: number;
}

export interface Property {
  id: string;
  ownerId: string;
  address: string; // street
  unit?: string;
  neighborhood?: string; // e.g. Brickell
  city: string;
  state: string;
  zip: string;
  market: Market;
  bedrooms?: number;
  bathrooms?: number; // full baths
  halfBaths?: number;
  approvalLimit?: number; // USD, D03
  priceFloor?: number; // USD per night, D03
  createdAt: string;
  version: number;
}

export type NewOwner = Pick<Owner, 'firstName' | 'lastName' | 'email' | 'phone' | 'lang' | 'founder'>;
export type NewProperty = Omit<Property, 'id' | 'ownerId' | 'createdAt' | 'version'>;

export function newOwner(input: NewOwner, id: string, now = new Date()): Owner {
  return { ...input, id, name: `${input.firstName} ${input.lastName}`, createdAt: now.toISOString(), version: 0 };
}

export function newProperty(input: NewProperty, id: string, ownerId: string, now = new Date()): Property {
  return { ...input, id, ownerId, createdAt: now.toISOString(), version: 0 };
}

/** One-line address: "1285 Windsor Lane, 102, Brickell, Miami, FL 33131". */
export function addressLine(p: Pick<Property, 'address' | 'unit' | 'neighborhood' | 'city' | 'state' | 'zip'>): string {
  const place = [p.city, [p.state, p.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [p.address, p.unit, p.neighborhood, place].filter(Boolean).join(', ');
}

/** "2 bd · 2 ba · 1 half ba", leaving out what is not set. */
export function bedBathLine(p: Pick<Property, 'bedrooms' | 'bathrooms' | 'halfBaths'>): string {
  const parts: string[] = [];
  if (p.bedrooms !== undefined) parts.push(`${p.bedrooms} bd`);
  if (p.bathrooms !== undefined) parts.push(`${p.bathrooms} ba`);
  if (p.halfBaths) parts.push(`${p.halfBaths} half ba`);
  return parts.join(' · ');
}
