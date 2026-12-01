import { describe, it, expect } from 'vitest';
import {
  coverScale, clampZoom, clampView, cropRect, panView, zoomView, rotateViewClockwise,
  fitWithin, fitAspect, initialView, isUpscaled, croppedFileName, OUTPUT_PRESETS, MAX_ZOOM, MIN_ZOOM,
} from './imageCrop';

const vp = { w: 300, h: 300 };

describe('coverScale / initial view', () => {
  it('covers the box using the smallest side', () => {
    expect(coverScale({ w: 600, h: 300 }, vp)).toBe(1); // height limits
    expect(coverScale({ w: 1200, h: 1200 }, vp)).toBe(0.25);
    expect(coverScale({ w: 100, h: 100 }, vp)).toBe(3);
  });
  it('initial crop of a landscape image is a centred square of its height', () => {
    const img = { w: 600, h: 300 };
    expect(cropRect(initialView(img), img, vp)).toEqual({ x: 150, y: 0, w: 300, h: 300 });
  });
  it('banner box 3:1 on a square image keeps the full width', () => {
    const img = { w: 900, h: 900 };
    const r = cropRect(initialView(img), img, { w: 600, h: 200 });
    expect(r.x).toBeCloseTo(0); expect(r.w).toBeCloseTo(900); expect(r.h).toBeCloseTo(300); expect(r.y).toBeCloseTo(300);
  });
});

describe('clamping', () => {
  it('clamps zoom to [MIN, MAX] and survives NaN', () => {
    expect(clampZoom(0.2)).toBe(MIN_ZOOM);
    expect(clampZoom(99)).toBe(MAX_ZOOM);
    expect(clampZoom(NaN)).toBe(MIN_ZOOM);
  });
  it('never lets the crop leave the image', () => {
    const img = { w: 600, h: 300 };
    const r = cropRect({ zoom: 2, cx: -500, cy: 9999 }, img, vp);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y + r.h).toBeLessThanOrEqual(300 + 1e-9);
    const r2 = cropRect({ zoom: 1, cx: 9999, cy: 0 }, img, vp);
    expect(r2.x + r2.w).toBeLessThanOrEqual(600 + 1e-9);
  });
  it('at zoom 1 only the free axis can move', () => {
    const img = { w: 600, h: 300 };
    const v = clampView({ zoom: 1, cx: 10, cy: 10 }, img, vp);
    expect(v.cy).toBe(150);
    expect(v.cx).toBe(150);
  });
});

describe('pan', () => {
  const img = { w: 600, h: 300 };
  it('dragging right moves the visible area left', () => {
    const v = panView({ zoom: 1, cx: 300, cy: 150 }, 50, 0, img, vp);
    expect(v.cx).toBe(250);
  });
  it('is clamped at the image edge', () => {
    const v = panView({ zoom: 1, cx: 300, cy: 150 }, 100000, 0, img, vp);
    expect(v.cx).toBe(150);
  });
  it('is scaled by the zoom', () => {
    const v = panView({ zoom: 2, cx: 300, cy: 150 }, 100, 0, img, vp);
    expect(v.cx).toBe(250); // scale 2 -> 100 px = 50 source px
  });
});

describe('zoom', () => {
  const img = { w: 1000, h: 1000 };
  it('keeps the anchor point fixed', () => {
    const start = { zoom: 1, cx: 500, cy: 500 };
    const anchor = { x: 250, y: 100 };
    const sOld = coverScale(img, vp);
    const srcBefore = { x: start.cx + (anchor.x - 150) / sOld, y: start.cy + (anchor.y - 150) / sOld };
    const next = zoomView(start, 3, img, vp, anchor);
    const sNew = sOld * 3;
    const srcAfter = { x: next.cx + (anchor.x - 150) / sNew, y: next.cy + (anchor.y - 150) / sNew };
    expect(srcAfter.x).toBeCloseTo(srcBefore.x, 6);
    expect(srcAfter.y).toBeCloseTo(srcBefore.y, 6);
  });
  it('zooming out to 1 recentres inside the image', () => {
    const z = zoomView({ zoom: 4, cx: 100, cy: 100 }, 1, img, vp);
    const r = cropRect(z, img, vp);
    expect(r.x).toBeGreaterThanOrEqual(-1e-9);
    expect(r.w).toBeCloseTo(1000);
  });
});

describe('rotate', () => {
  it('swaps image dimensions and rotates the centre clockwise', () => {
    const img = { w: 600, h: 300 };
    const out = rotateViewClockwise({ zoom: 1, cx: 150, cy: 150 }, img, vp);
    expect(out.img).toEqual({ w: 300, h: 600 });
    expect(out.view.cx).toBe(150);
    expect(out.view.cy).toBe(150);
  });
  it('four turns restore the original geometry', () => {
    let img = { w: 800, h: 500 };
    let view = clampView({ zoom: 2, cx: 300, cy: 200 }, img, vp);
    const orig = { ...view };
    for (let i = 0; i < 4; i++) { const r = rotateViewClockwise(view, img, vp); img = r.img; view = r.view; }
    expect(img).toEqual({ w: 800, h: 500 });
    expect(view.cx).toBeCloseTo(orig.cx, 6);
    expect(view.cy).toBeCloseTo(orig.cy, 6);
  });
});

describe('sizing helpers', () => {
  it('fitWithin only downsizes', () => {
    expect(fitWithin({ w: 8000, h: 4000 }, 4000)).toEqual({ w: 4000, h: 2000 });
    expect(fitWithin({ w: 800, h: 600 }, 4000)).toEqual({ w: 800, h: 600 });
  });
  it('fitAspect fits a 3:1 box', () => {
    expect(fitAspect(3, 600, 400)).toEqual({ w: 600, h: 200 });
    expect(fitAspect(1, 600, 400)).toEqual({ w: 400, h: 400 });
  });
  it('presets match the spec', () => {
    expect(OUTPUT_PRESETS.avatar).toEqual({ w: 512, h: 512 });
    expect(OUTPUT_PRESETS.serverIcon).toEqual({ w: 512, h: 512 });
    expect(OUTPUT_PRESETS.banner).toEqual({ w: 1500, h: 500 });
  });
  it('flags upscaled output', () => {
    expect(isUpscaled({ x: 0, y: 0, w: 200, h: 200 }, { w: 512, h: 512 })).toBe(true);
    expect(isUpscaled({ x: 0, y: 0, w: 900, h: 900 }, { w: 512, h: 512 })).toBe(false);
  });
  it('builds a file name from the real output type', () => {
    expect(croppedFileName('my.photo.JPG', 'image/webp', 'avatar')).toBe('my.photo-avatar.webp');
    expect(croppedFileName('noext', 'image/png')).toBe('noext-cropped.png');
    expect(croppedFileName('.hidden', 'image/png')).toBe('.hidden-cropped.png');
  });
});
