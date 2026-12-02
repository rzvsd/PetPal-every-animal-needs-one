import { friendlyError } from './errors';

// What the animal-photos bucket accepts (see storage.buckets).
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export const photoNotAllowed = file => !PHOTO_TYPES.includes(file?.type) || file.size > PHOTO_MAX_BYTES;

export function photoFailureMessage(failure, t) {
  return failure?.code === 'IMAGE_UNREADABLE' ? t('fx.photoUnreadable') : friendlyError(failure, t);
}

// Re-encode through a canvas before upload: this resizes for mobile bandwidth
// and drops EXIF metadata such as the GPS location where the photo was taken.
export async function prepareImageForUpload(file, maxSize = 1200) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch (cause) {
    // A damaged file, or one that is not really an image despite its name.
    const error = new Error('Image could not be read.');
    error.code = 'IMAGE_UNREADABLE';
    error.cause = cause;
    throw error;
  }
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  if (!blob) throw new Error('Image could not be prepared for upload.');
  return new File([blob], `${crypto.randomUUID()}.jpg`, { type: 'image/jpeg' });
}
