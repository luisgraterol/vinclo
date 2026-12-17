export interface CountryCode {
  code: string; // dial code with +
  label: string;
  labelEs?: string; // Spanish label when it differs
}

export const COUNTRY_CODES: CountryCode[] = [
  { code: '+1', label: 'US +1', labelEs: 'EE. UU. +1' },
  { code: '+52', label: 'MX +52' },
  { code: '+57', label: 'CO +57' },
  { code: '+58', label: 'VE +58' },
  { code: '+34', label: 'ES +34' },
  { code: '+54', label: 'AR +54' },
  { code: '+56', label: 'CL +56' },
  { code: '+51', label: 'PE +51' },
  { code: '+593', label: 'EC +593' },
  { code: '+44', label: 'UK +44' },
];

export const DEFAULT_COUNTRY_CODE = '+1';

/** Returns an E.164 number, or null when the input is not a plausible phone. */
export function normalizePhone(countryCode: string, national: string): string | null {
  if (!COUNTRY_CODES.some(c => c.code === countryCode)) return null;
  let digits = (national ?? '').replace(/\D/g, '');
  if (countryCode === '+1') {
    if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
    if (digits.length !== 10) return null;
    return `+1${digits}`;
  }
  if (digits.startsWith('0')) digits = digits.replace(/^0+/, '');
  if (digits.length < 7 || digits.length > 12) return null;
  return `${countryCode}${digits}`;
}
