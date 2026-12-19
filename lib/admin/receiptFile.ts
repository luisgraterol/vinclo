// Receipt photos: file naming and checks shared by the browser and the API. Pure, no I/O.

/** A stored receipt is a random 32-hex name; the owner and property ids are the folders, never trusted from the entry. */
export const RECEIPT_RE = /^[a-f0-9]{32}\.jpg$/;
/** Vercel functions accept bodies up to 4.5 MB; the browser shrinks photos far below this. */
export const MAX_RECEIPT_BYTES = 3_500_000;

/** receipts/<owner>/<property>/<file>: one prefix holds everything of an owner. */
export const receiptKey = (ownerId: string, propertyId: string, name: string) => `receipts/${ownerId}/${propertyId}/${name}`;
export const receiptUrl = (propertyId: string, name: string) => `/api/admin/properties/${propertyId}/receipts/${name}`;

/** JPEG files start with FF D8 FF. */
export const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
