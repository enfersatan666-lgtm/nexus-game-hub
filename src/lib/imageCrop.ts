/**
 * Pure math for the image cropper (no DOM access, fully unit-tested).
 *
 * Model: the image is shown behind a fixed "crop box" (the viewport).
 *  - `zoom` is a multiplier on top of the "cover" scale, so zoom = 1 means the image
 *    exactly covers the crop box (never any empty area) and zoom > 1 magnifies it.
 *  - `cx`/`cy` is the point of the SOURCE image (in source pixels) that sits at the
 *    centre of the crop box.
 */

export interface Size { w: number; h: number }
export interface Rect { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }
export interface CropView { zoom: number; cx: number; cy: number }

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;
/** Longest side allowed for the working copy of the source image (memory guard). */
export const MAX_SOURCE_DIMENSION = 3072;

export type CropPreset = 'avatar' | 'serverIcon' | 'banner';

/** Fixed output sizes (pixels) of the cropped images. */
export const OUTPUT_PRESETS: Record<CropPreset, Size> = {
  avatar: { w: 512, h: 512 },
  serverIcon: { w: 512, h: 512 },
  banner: { w: 1500, h: 500 },
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Scale (viewport px per source px) at which the image just covers the crop box. */
export function coverScale(img: Size, vp: Size): number {
  if (img.w <= 0 || img.h <= 0) return 1;
  return Math.max(vp.w / img.w, vp.h / img.h);
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_ZOOM;
  return clamp(zoom, MIN_ZOOM, MAX_ZOOM);
}

/** Effective scale (viewport px per source px) for a given zoom. */
export function viewScale(img: Size, vp: Size, zoom: number): number {
  return coverScale(img, vp) * clampZoom(zoom);
}

/** Centered, fully covering view. */
export function initialView(img: Size): CropView {
  return { zoom: MIN_ZOOM, cx: img.w / 2, cy: img.h / 2 };
}

/** Clamps zoom and centre so the crop box never shows an empty area. */
export function clampView(view: CropView, img: Size, vp: Size): CropView {
  const zoom = clampZoom(view.zoom);
  const s = viewScale(img, vp, zoom);
  const halfW = vp.w / (2 * s);
  const halfH = vp.h / (2 * s);
  const axis = (c: number, half: number, total: number) => {
    const lo = half;
    const hi = total - half;
    if (lo > hi) return total / 2; // float tolerance / degenerate input
    return clamp(Number.isFinite(c) ? c : total / 2, lo, hi);
  };
  return { zoom, cx: axis(view.cx, halfW, img.w), cy: axis(view.cy, halfH, img.h) };
}

/** Rectangle of the SOURCE image (source px) visible in the crop box. */
export function cropRect(view: CropView, img: Size, vp: Size): Rect {
  const v = clampView(view, img, vp);
  const s = viewScale(img, vp, v.zoom);
  const w = vp.w / s;
  const h = vp.h / s;
  return { x: v.cx - w / 2, y: v.cy - h / 2, w, h };
}

/** Drag by (dx, dy) viewport pixels: the image follows the pointer. */
export function panView(view: CropView, dx: number, dy: number, img: Size, vp: Size): CropView {
  const v = clampView(view, img, vp);
  const s = viewScale(img, vp, v.zoom);
  return clampView({ ...v, cx: v.cx - dx / s, cy: v.cy - dy / s }, img, vp);
}

/**
 * Change the zoom keeping the source point under `anchor` (viewport px, origin top-left)
 * fixed. Without anchor the centre of the crop box is used.
 */
export function zoomView(view: CropView, nextZoom: number, img: Size, vp: Size, anchor?: Point): CropView {
  const v = clampView(view, img, vp);
  const z = clampZoom(nextZoom);
  const a = anchor ?? { x: vp.w / 2, y: vp.h / 2 };
  const sOld = viewScale(img, vp, v.zoom);
  const sNew = viewScale(img, vp, z);
  const srcX = v.cx + (a.x - vp.w / 2) / sOld;
  const srcY = v.cy + (a.y - vp.h / 2) / sOld;
  return clampView({ zoom: z, cx: srcX - (a.x - vp.w / 2) / sNew, cy: srcY - (a.y - vp.h / 2) / sNew }, img, vp);
}

/** Quarter turn clockwise: returns the new image size and the matching view. */
export function rotateViewClockwise(view: CropView, img: Size, vp: Size): { img: Size; view: CropView } {
  const nextImg = { w: img.h, h: img.w };
  // A source point (x, y) lands on (img.h - y, x) after a clockwise quarter turn.
  const next = clampView({ zoom: view.zoom, cx: img.h - view.cy, cy: view.cx }, nextImg, vp);
  return { img: nextImg, view: next };
}

/** Shrinks `size` so its longest side is at most `maxDim` (never upscales). */
export function fitWithin(size: Size, maxDim: number): Size {
  const longest = Math.max(size.w, size.h);
  if (longest <= maxDim || longest <= 0) return { w: size.w, h: size.h };
  const f = maxDim / longest;
  return { w: Math.max(1, Math.round(size.w * f)), h: Math.max(1, Math.round(size.h * f)) };
}

/** Largest box with the given aspect ratio (w / h) that fits in maxW x maxH. */
export function fitAspect(aspect: number, maxW: number, maxH: number): Size {
  if (!(aspect > 0)) return { w: maxW, h: maxH };
  const w = Math.min(maxW, maxH * aspect);
  return { w, h: w / aspect };
}

/** True when the visible source area is smaller than the output (result will be upscaled). */
export function isUpscaled(rect: Rect, out: Size): boolean {
  return rect.w < out.w - 0.5 || rect.h < out.h - 0.5;
}

const MIME_EXT: Record<string, string> = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' };

/** "holiday.photo.JPG" + image/webp + "avatar" -> "holiday.photo-avatar.webp". */
export function croppedFileName(original: string, mime: string, suffix = 'cropped'): string {
  const ext = MIME_EXT[mime] ?? 'png';
  const dot = original.lastIndexOf('.');
  const base = (dot > 0 ? original.slice(0, dot) : original).trim() || 'image';
  return `${base}-${suffix}.${ext}`;
}
