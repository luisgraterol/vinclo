import { MAX_RECEIPT_BYTES } from './receiptFile';

const MAX_SIDE = 1600;

/** Shrinks a photo to a JPEG of at most 1600 px on its long side, so phone photos upload fast. */
export async function shrinkImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Use a photo (JPEG, PNG or HEIC).');
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('Could not read that photo. Try another one.'); }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not read that photo. Try another one.');
  ctx.fillStyle = '#fff'; // PNG transparency would turn black in a JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.82));
  if (!blob) throw new Error('Could not read that photo. Try another one.');
  if (blob.size > MAX_RECEIPT_BYTES) throw new Error('The photo is too large.');
  return blob;
}

/** Uploads a receipt photo and returns its file name. In demo mode nothing is sent. */
export async function uploadReceipt(demo: boolean, propertyId: string, file: File): Promise<string> {
  const blob = await shrinkImage(file);
  if (demo) return 'demo';
  const res = await fetch(`/api/admin/properties/${propertyId}/receipts`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob }).catch(() => null);
  if (res?.ok) return (await res.json()).receipt as string;
  const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
  throw new Error(code === 'too_large' ? 'The photo is too large.' : code === 'bad_image' ? 'Use a photo (JPEG, PNG or HEIC).' : 'Could not upload the receipt. Try again.');
}
