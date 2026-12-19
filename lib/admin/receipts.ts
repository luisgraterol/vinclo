import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { randomBytes } from 'node:crypto';
import { s3 } from './aws';
import { receiptKey } from './receiptFile';

// Receipt photos live in a private bucket. The web role can only put and get under receipts/, never delete.
const BUCKET = process.env.RECEIPTS_BUCKET_NAME || 'vinclo-ops-receipts';

/** Stores a JPEG and returns its file name (the property id is the folder). */
export async function putReceipt(propertyId: string, bytes: Uint8Array): Promise<string> {
  const name = `${randomBytes(16).toString('hex')}.jpg`;
  await s3().send(new PutObjectCommand({ Bucket: BUCKET, Key: receiptKey(propertyId, name), Body: bytes, ContentType: 'image/jpeg', ServerSideEncryption: 'AES256' }));
  return name;
}

/** The receipt's bytes, or null when it does not exist. */
export async function getReceipt(propertyId: string, name: string): Promise<Uint8Array | null> {
  try {
    const out = await s3().send(new GetObjectCommand({ Bucket: BUCKET, Key: receiptKey(propertyId, name) }));
    return out.Body ? await out.Body.transformToByteArray() : null;
  } catch (err) {
    if (err instanceof Error && (err.name === 'NoSuchKey' || err.name === 'AccessDenied')) return null;
    throw err;
  }
}
