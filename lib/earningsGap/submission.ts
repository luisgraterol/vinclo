import { consentText, CONSENT_VERSION, isLang, type FieldName, type Lang, type ErrorCode } from './i18n';
import { parseListing, type ParsedListing } from './listing';
import { normalizePhone } from './phone';

export type ContactPreference = 'whatsapp' | 'sms' | 'call';
export const CONTACT_PREFERENCES: ContactPreference[] = ['whatsapp', 'sms', 'call'];

export const NAME_MAX = 80;
export const ADDRESS_MAX = 200;

export interface SubmissionInput {
  lang?: unknown;
  ref?: unknown;
  listing?: unknown;
  countryCode?: unknown;
  phone?: unknown;
  contactPreference?: unknown;
  name?: unknown;
  address?: unknown;
  consent?: unknown;
}

export interface ValidSubmission {
  lang: Lang;
  ref: string | null;
  listing: ParsedListing;
  phone: string;
  contactPreference: ContactPreference | null;
  name: string | null;
  address: string | null;
  consent: true;
}

export type ValidationResult =
  | { ok: true; value: ValidSubmission }
  | { ok: false; errors: Partial<Record<FieldName, ErrorCode>> };

export function sanitizeRef(ref: unknown): string | null {
  if (typeof ref === 'number' && Number.isSafeInteger(ref) && ref >= 0) ref = String(ref);
  if (typeof ref !== 'string') return null;
  const trimmed = ref.trim();
  return /^\d{1,20}$/.test(trimmed) ? trimmed : null;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Shared by the form (client) and the API route (server). */
export function validateSubmission(body: unknown): ValidationResult {
  const b = (body && typeof body === 'object' ? body : {}) as SubmissionInput;
  const errors: Partial<Record<FieldName, ErrorCode>> = {};
  const lang: Lang = isLang(b.lang) ? b.lang : 'en';
  const ref = sanitizeRef(b.ref);

  const listingRaw = str(b.listing);
  const listing = parseListing(listingRaw);
  if (!listingRaw) errors.listing = 'required';
  else if (!listing) errors.listing = 'invalid';

  const phoneRaw = str(b.phone);
  const phone = normalizePhone(str(b.countryCode) || '+1', phoneRaw);
  if (!phoneRaw) errors.phone = 'required';
  else if (!phone) errors.phone = 'invalid';

  const contactPreference = CONTACT_PREFERENCES.find(p => p === b.contactPreference) ?? null;

  const name = str(b.name);
  if (!ref && !name) errors.name = 'required';
  else if (name.length > NAME_MAX) errors.name = 'too_long';

  const address = str(b.address);
  if (!ref && !address) errors.address = 'required';
  else if (address.length > ADDRESS_MAX) errors.address = 'too_long';

  if (b.consent !== true) errors.consent = 'required';

  if (Object.keys(errors).length > 0 || !listing || !phone) return { ok: false, errors };

  return {
    ok: true,
    value: {
      lang,
      ref,
      listing,
      phone,
      contactPreference,
      name: name || null,
      address: !ref && address ? address : null,
      consent: true,
    },
  };
}

export interface ExecutionInput {
  requestId: string;
  submittedAt: string;
  lang: Lang;
  ref: string | null;
  listing: { input: string; kind: ParsedListing['kind']; id: string | null; url: string | null };
  phone: string;
  contactPreference: ContactPreference | null;
  name: string | null;
  address: string | null;
  consent: { accepted: true; version: string; text: string };
}

export function buildExecutionInput(
  value: ValidSubmission,
  meta: { requestId: string; now?: Date },
): ExecutionInput {
  return {
    requestId: meta.requestId,
    submittedAt: (meta.now ?? new Date()).toISOString(),
    lang: value.lang,
    ref: value.ref,
    listing: {
      input: value.listing.input,
      kind: value.listing.kind,
      id: value.listing.id,
      url: value.listing.url,
    },
    phone: value.phone,
    contactPreference: value.contactPreference,
    name: value.name,
    address: value.address,
    consent: { accepted: true, version: CONSENT_VERSION, text: consentText(value.lang) },
  };
}
