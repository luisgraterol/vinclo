import { describe, expect, it } from 'vitest';
import {
  buildExecutionInput,
  normalizePhone,
  parseListing,
  pickLang,
  validateSubmission,
} from '@/lib/earningsGap';

describe('parseListing', () => {
  it('parses rooms links with any tld, subdomain and query', () => {
    const r = parseListing('https://es.airbnb.com.mx/rooms/912345678?adults=2&check_in=2026-01-01');
    expect(r).toEqual({
      kind: 'rooms',
      id: '912345678',
      url: 'https://www.airbnb.com/rooms/912345678',
      input: 'https://es.airbnb.com.mx/rooms/912345678?adults=2&check_in=2026-01-01',
    });
  });
  it('accepts links without scheme and rooms/plus', () => {
    expect(parseListing('airbnb.com/rooms/912345678')?.id).toBe('912345678');
    expect(parseListing('www.airbnb.co.uk/rooms/plus/123456')?.url).toBe(
      'https://www.airbnb.com/rooms/plus/123456',
    );
  });
  it('parses /h/ slugs and abnb.me short links', () => {
    expect(parseListing('https://www.airbnb.com/h/sunny-loft')).toMatchObject({ kind: 'h', id: 'sunny-loft' });
    expect(parseListing('https://abnb.me/aB3dE')).toMatchObject({
      kind: 'short',
      id: 'aB3dE',
      url: 'https://abnb.me/aB3dE',
    });
  });
  it('accepts a listing name and rejects short or foreign input', () => {
    expect(parseListing('Sunny loft in Brickell')).toMatchObject({ kind: 'name', id: null, url: null });
    expect(parseListing('abc')).toBeNull();
    expect(parseListing('')).toBeNull();
    expect(parseListing('https://example.com/rooms/123456')).toBeNull();
    expect(parseListing('https://www.airbnb.com/users/show/1')).toBeNull();
    expect(parseListing('https://notairbnb.com/rooms/123456')).toBeNull();
  });
});

describe('normalizePhone', () => {
  it('normalizes US numbers', () => {
    expect(normalizePhone('+1', '(305) 555-0142')).toBe('+13055550142');
    expect(normalizePhone('+1', '1 305 555 0142')).toBe('+13055550142');
    expect(normalizePhone('+1', '555-0142')).toBeNull();
  });
  it('validates other countries by length', () => {
    expect(normalizePhone('+57', '300 123 4567')).toBe('+573001234567');
    expect(normalizePhone('+52', '12345')).toBeNull();
    expect(normalizePhone('+99', '3001234567')).toBeNull();
  });
});

const base = {
  lang: 'en',
  ref: '48213907',
  listing: 'https://www.airbnb.com/rooms/912345678',
  countryCode: '+1',
  phone: '305 555 0142',
  name: ' María Torres ',
  consent: true,
};

describe('validateSubmission', () => {
  it('accepts a valid submission with ref and drops the address', () => {
    const r = validateSubmission({ ...base, address: 'ignored' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.phone).toBe('+13055550142');
      expect(r.value.name).toBe('María Torres');
      expect(r.value.address).toBeNull();
    }
  });
  it('requires address only without a valid ref', () => {
    const noRef = validateSubmission({ ...base, ref: 'abc' });
    expect(noRef).toEqual({ ok: false, errors: { address: 'required' } });
    expect(validateSubmission({ ...base, ref: undefined, address: '1 Main St, Miami' }).ok).toBe(true);
  });
  it('reports field errors', () => {
    const r = validateSubmission({ lang: 'es', listing: '', phone: '1', name: 'x'.repeat(81), consent: false });
    expect(r).toEqual({
      ok: false,
      errors: { listing: 'required', phone: 'invalid', name: 'too_long', address: 'required', consent: 'required' },
    });
  });
  it('rejects non-object bodies', () => {
    expect(validateSubmission(null).ok).toBe(false);
  });
});

describe('buildExecutionInput', () => {
  it('matches the state machine contract', () => {
    const v = validateSubmission({ ...base, lang: 'es', contactPreference: 'sms' });
    if (!v.ok) throw new Error('expected valid');
    const out = buildExecutionInput(v.value, {
      requestId: '11111111-1111-4111-8111-111111111111',
      now: new Date('2026-12-16T15:42:10.000Z'),
    });
    expect(out).toEqual({
      requestId: '11111111-1111-4111-8111-111111111111',
      submittedAt: '2026-12-16T15:42:10.000Z',
      lang: 'es',
      ref: '48213907',
      listing: {
        input: 'https://www.airbnb.com/rooms/912345678',
        kind: 'rooms',
        id: '912345678',
        url: 'https://www.airbnb.com/rooms/912345678',
      },
      phone: '+13055550142',
      contactPreference: 'sms',
      name: 'María Torres',
      address: null,
      consent: {
        accepted: true,
        version: 'v1',
        text: 'Acepto que Vinclo Management me contacte sobre mi anuncio por llamada, mensaje de texto o WhatsApp a este número.',
      },
    });
  });
});

describe('name requirement', () => {
  it('is required without a ref', () => {
    const r = validateSubmission({ ...base, ref: undefined, address: '1 Main St', name: '  ' });
    expect(r).toEqual({ ok: false, errors: { name: 'required' } });
  });
  it('is optional with a ref', () => {
    const r = validateSubmission({ ...base, name: '' });
    expect(r.ok && r.value.name).toBeNull();
  });
});

describe('contactPreference', () => {
  it.each(['whatsapp', 'sms', 'call'])('accepts %s', p => {
    const r = validateSubmission({ ...base, contactPreference: p });
    expect(r.ok && r.value.contactPreference).toBe(p);
  });
  it.each([undefined, 'fax', 5, ''])('maps %s to null', p => {
    const r = validateSubmission({ ...base, contactPreference: p });
    expect(r.ok).toBe(true);
    expect(r.ok && r.value.contactPreference).toBeNull();
  });
});

describe('pickLang', () => {
  it('prefers param, then Accept-Language', () => {
    expect(pickLang('es', 'en-US')).toBe('es');
    expect(pickLang(undefined, 'es-MX,es;q=0.9')).toBe('es');
    expect(pickLang('xx', null)).toBe('en');
  });
});
