export const MAX_IMAGES_PER_POST = 6;
export const MAX_SOURCE_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const MAX_IMAGE_DIMENSION = 1600;
const WEBP_QUALITY = 0.82;

function loadDrawable(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file, { imageOrientation: 'from-image' }).then((bitmap) => ({
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => bitmap.close(),
    }));
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      resolve({
        source: image,
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('We could not read that photo. Try a different one.'));
    };
    image.src = url;
  });
}

/**
 * Resizes a photo so its longest edge is at most 1600px and re-encodes it as
 * WebP. This keeps uploads fast on mobile connections. The server validates
 * file bytes again and never relies on this step for security.
 */
export async function compressImage(file: File): Promise<File> {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type as (typeof ACCEPTED_IMAGE_TYPES)[number])) {
    throw new Error('Please choose a JPEG, PNG, or WebP photo.');
  }
  if (file.size > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error('Each photo must be 8 MB or smaller.');
  }
  if (file.size === 0) {
    throw new Error('That photo file is empty. Try another one.');
  }

  const drawable = await loadDrawable(file);
  try {
    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(drawable.width, drawable.height));
    const width = Math.max(1, Math.round(drawable.width * scale));
    const height = Math.max(1, Math.round(drawable.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your browser could not prepare that photo.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(drawable.source, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', WEBP_QUALITY));
    if (!blob) throw new Error('We could not prepare that photo. Try another one.');
    if (blob.size > MAX_UPLOAD_BYTES) throw new Error('That photo is still larger than 8 MB after resizing.');

    const type = blob.type === 'image/png' ? 'image/png' : 'image/webp';
    const extension = type === 'image/png' ? 'png' : 'webp';
    const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'photo';
    return new File([blob], `${baseName}.${extension}`, { type, lastModified: Date.now() });
  } finally {
    drawable.cleanup();
  }
}
