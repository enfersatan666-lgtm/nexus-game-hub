import { fitWithin, MAX_SOURCE_DIMENSION } from '@/lib/imageCrop';

export class ImageLoadError extends Error {}

const UNREADABLE = 'We could not read this image. It may be corrupted or in an unsupported format.';
const TOO_BIG = 'This image is too large to process. Try a smaller picture.';

type Drawable = ImageBitmap | HTMLImageElement;

async function decode(file: File): Promise<{ source: Drawable; w: number; h: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      // 'from-image' applies the EXIF orientation (phone photos).
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall back to <img> below */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode(); // modern browsers also honour EXIF orientation here
    return { source: img, w: img.naturalWidth, h: img.naturalHeight, close: () => undefined };
  } catch {
    throw new ImageLoadError(UNREADABLE);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Decodes a picked file into a canvas (EXIF-aware, first frame for GIFs) whose longest
 * side is capped to MAX_SOURCE_DIMENSION, so panning/zooming stays cheap on huge photos.
 */
export async function loadImageToCanvas(file: File): Promise<HTMLCanvasElement> {
  const { source, w, h, close } = await decode(file);
  try {
    if (!w || !h) throw new ImageLoadError(UNREADABLE);
    const size = fitWithin({ w, h }, MAX_SOURCE_DIMENSION);
    const canvas = document.createElement('canvas');
    canvas.width = size.w;
    canvas.height = size.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ImageLoadError(TOO_BIG);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, size.w, size.h);
    return canvas;
  } finally {
    close();
  }
}

/** Returns a new canvas rotated a quarter turn clockwise. */
export function rotateCanvasClockwise(src: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.height;
  out.height = src.width;
  const ctx = out.getContext('2d');
  if (!ctx) return src;
  ctx.translate(out.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(src, 0, 0);
  return out;
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    // WebP first; browsers without WebP encoding silently return PNG (blob.type tells which).
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('Could not export the cropped image.'))),
      'image/webp',
      0.9,
    );
  });
}
