export type ListingKind = 'rooms' | 'h' | 'short' | 'name';

export interface ParsedListing {
  kind: ListingKind;
  id: string | null;
  url: string | null;
  input: string;
}

const MIN_NAME_LENGTH = 4;
const MAX_INPUT_LENGTH = 300;

const AIRBNB_HOST = /^(?:[a-z0-9-]+\.)*airbnb\.[a-z]{2,3}(?:\.[a-z]{2})?$/i;
const SHORT_HOST = /^(?:[a-z0-9-]+\.)*abnb\.me$/i;
const DOMAIN_LIKE = /^(?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:[/?#:]|$)/i;

/** Parses an Airbnb link, short link or free-text listing name. Null when invalid. */
export function parseListing(raw: string): ParsedListing | null {
  const input = (raw ?? '').trim();
  if (!input || input.length > MAX_INPUT_LENGTH) return null;

  const looksLikeUrl = !/\s/.test(input) && DOMAIN_LIKE.test(input);
  if (!looksLikeUrl) {
    return input.length >= MIN_NAME_LENGTH ? { kind: 'name', id: null, url: null, input } : null;
  }

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split('/').filter(Boolean);

  if (SHORT_HOST.test(host)) {
    const code = segments[0];
    if (!code || !/^[A-Za-z0-9_-]{3,40}$/.test(code)) return null;
    return { kind: 'short', id: code, url: `https://abnb.me/${code}`, input };
  }

  if (!AIRBNB_HOST.test(host)) return null;

  // Optional locale prefix such as /es/rooms/123.
  if (segments.length > 1 && /^[a-z]{2}(?:-[a-z]{2})?$/i.test(segments[0]) && ['rooms', 'h'].includes(segments[1])) {
    segments.shift();
  }

  if (segments[0] === 'rooms') {
    const idSegment = segments[1] === 'plus' ? segments[2] : segments[1];
    if (idSegment && /^\d{4,20}$/.test(idSegment)) {
      const path = segments[1] === 'plus' ? `rooms/plus/${idSegment}` : `rooms/${idSegment}`;
      return { kind: 'rooms', id: idSegment, url: `https://www.airbnb.com/${path}`, input };
    }
    return null;
  }

  if (segments[0] === 'h' && segments[1] && /^[A-Za-z0-9_-]{2,100}$/.test(segments[1])) {
    return { kind: 'h', id: segments[1], url: `https://www.airbnb.com/h/${segments[1]}`, input };
  }

  return null;
}
