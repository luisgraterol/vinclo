// Phone numbers: US numbers are stored as "(954) 100-1122"; international ones as "+<digits>".

/** Formats as the user types. US numbers become (954) 100-1122; a + with a non-US code stays international. */
export function formatPhone(input: string): string {
  const raw = input.trim();
  const all = raw.replace(/\D/g, '');
  if (raw.startsWith('+') && !all.startsWith('1')) return '+' + all.slice(0, 15);
  // US: a leading 1 is the country code (area codes never start with 1).
  const d = (all.startsWith('1') ? all.slice(1) : all).slice(0, 10);
  if (d.length === 0) return '';
  if (d.length < 4) return `(${d}`;
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** A complete phone in the stored format, or null when it is incomplete or invalid. */
export function normalizePhone(input: string): string | null {
  const f = formatPhone(input);
  if (/^\(\d{3}\) \d{3}-\d{4}$/.test(f)) return f;
  if (/^\+\d{8,15}$/.test(f)) return f;
  return null;
}

/** Digits with country code for tel: and WhatsApp links, or null when the phone is not a complete number. */
export function phoneDigits(phone: string | undefined): string | null {
  if (!phone) return null;
  const d = phone.replace(/\D/g, '');
  if (phone.startsWith('+')) return d;
  return d.length === 10 ? `1${d}` : null;
}
