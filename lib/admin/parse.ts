import type { NewOwner, NewProperty } from './model';
import { normalizePhone } from './phone';

export interface NewPropertyRequest {
  owner: { id: string } | { create: NewOwner };
  property: NewProperty;
  express: boolean;
}

type Result = { ok: true; value: NewPropertyRequest } | { ok: false; error: string };

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : undefined);
const whole = (v: unknown, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : undefined);
const money = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1_000_000 ? v : undefined);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null);

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

function parseOwner(c: Record<string, unknown> | null): Parsed<NewOwner> {
  const firstName = str(c?.firstName, 60);
  const lastName = str(c?.lastName, 60);
  if (!c || !firstName || !lastName) return { ok: false, error: 'owner_name' };
  if (c.lang !== 'en' && c.lang !== 'es') return { ok: false, error: 'owner_lang' };
  const rawPhone = typeof c.phone === 'string' ? c.phone.trim() : '';
  const phone = rawPhone ? normalizePhone(rawPhone) : undefined;
  if (rawPhone && !phone) return { ok: false, error: 'owner_phone' };
  const email = str(c.email, 200);
  if (c.email && (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return { ok: false, error: 'owner_email' };
  return { ok: true, value: { firstName, lastName, email, phone: phone ?? undefined, lang: c.lang, founder: c.founder === true } };
}

function parseProperty(p: Record<string, unknown>): Parsed<NewProperty> {
  const address = str(p.address, 200);
  const city = str(p.city, 80);
  const state = str(p.state, 2)?.toUpperCase();
  const zip = typeof p.zip === 'string' && /^\d{5}(-\d{4})?$/.test(p.zip.trim()) ? p.zip.trim() : undefined;
  if (!address) return { ok: false, error: 'address' };
  if (!city) return { ok: false, error: 'city' };
  if (!state || !/^[A-Z]{2}$/.test(state)) return { ok: false, error: 'state' };
  if (!zip) return { ok: false, error: 'zip' };
  if (p.market !== 'miami' && p.market !== 'nashville') return { ok: false, error: 'market' };
  return {
    ok: true,
    value: {
      address,
      unit: str(p.unit, 40),
      neighborhood: str(p.neighborhood, 80),
      city,
      state,
      zip,
      market: p.market,
      bedrooms: whole(p.bedrooms, 20),
      bathrooms: whole(p.bathrooms, 20),
      halfBaths: whole(p.halfBaths, 10),
      approvalLimit: money(p.approvalLimit),
      priceFloor: money(p.priceFloor),
    },
  };
}

/** Validates the "new property" request body. Errors name the field so the form can say what to fix. */
export function parseNewProperty(body: unknown): Result {
  const b = obj(body);
  const o = obj(b?.owner);
  const p = obj(b?.property);
  if (!b || !o || !p) return { ok: false, error: 'bad_request' };

  let owner: NewPropertyRequest['owner'];
  if (typeof o.id === 'string' && o.id.length > 0 && o.id.length <= 40) {
    owner = { id: o.id };
  } else {
    const parsed = parseOwner(obj(o.create));
    if (!parsed.ok) return parsed;
    owner = { create: parsed.value };
  }
  const property = parseProperty(p);
  if (!property.ok) return property;
  return { ok: true, value: { owner, express: b.express === true, property: property.value } };
}

export interface EditRequest {
  property: NewProperty;
  owner: NewOwner;
}

/** Validates the "edit property" request body: the property fields and its owner's fields. */
export function parseEdit(body: unknown): Parsed<EditRequest> {
  const b = obj(body);
  const p = obj(b?.property);
  const o = obj(b?.owner);
  if (!b || !p || !o) return { ok: false, error: 'bad_request' };
  const owner = parseOwner(o);
  if (!owner.ok) return owner;
  const property = parseProperty(p);
  if (!property.ok) return property;
  return { ok: true, value: { property: property.value, owner: owner.value } };
}
