import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, RotateCw, RotateCcw, ZoomIn, ZoomOut, AlertCircle, Info } from 'lucide-react';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  type CropView, type Size, MAX_ZOOM, MIN_ZOOM,
  clampView, cropRect, initialView, isUpscaled, panView, rotateViewClockwise, zoomView,
} from '@/lib/imageCrop';
import { IMAGE_MAX_BYTES, validateImageFile } from '@/lib/errors';
import { canvasToBlob, loadImageToCanvas, rotateCanvasClockwise } from './loadImage';

export interface ImageCropDialogProps {
  file: File;
  /** width / height of the crop box (1 for avatars and icons, 3 for banners). */
  aspect: number;
  outputWidth: number;
  outputHeight: number;
  shape: 'round' | 'rect';
  /** Receives the cropped image (WebP, PNG fallback) and an object URL for a preview. The caller owns (and should revoke) that URL. */
  onConfirm: (blob: Blob, previewUrl: string) => void;
  onCancel: () => void;
  title?: string;
}

const KEY_PAN = 12;
const KEY_PAN_BIG = 48;
const KEY_ZOOM = 0.15;

const ImageCropDialog: React.FC<ImageCropDialogProps> = ({
  file, aspect, outputWidth, outputHeight, shape, onConfirm, onCancel, title = 'Crop image',
}) => {
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [view, setView] = useState<CropView>({ zoom: MIN_ZOOM, cx: 0, cy: 0 });
  const [vp, setVp] = useState<Size>({ w: 0, h: 0 });

  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const originalRef = useRef<HTMLCanvasElement | null>(null);
  const mounted = useRef(true);
  const geo = useRef({ img: { w: 0, h: 0 } as Size, vp: { w: 0, h: 0 } as Size });

  const isGif = file.type === 'image/gif';
  const img: Size = useMemo(() => (source ? { w: source.width, h: source.height } : { w: 0, h: 0 }), [source]);
  geo.current = { img, vp };
  const ready = !!source && vp.w > 0 && vp.h > 0;

  // ---- load the file (EXIF-aware, downscaled); abort cleanly on unmount
  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    setSource(null); setLoadError(null); setApplyError(null);
    const problem = validateImageFile(file);
    if (problem) { setLoadError(problem); return; }
    loadImageToCanvas(file)
      .then(canvas => {
        if (cancelled) return;
        originalRef.current = canvas;
        setSource(canvas);
        setView(initialView({ w: canvas.width, h: canvas.height }));
      })
      .catch(e => { if (!cancelled) setLoadError(e instanceof Error ? e.message : 'We could not read this image.'); });
    return () => { cancelled = true; mounted.current = false; originalRef.current = null; };
  }, [file]);

  // ---- measure the crop box
  const measure = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setVp(prev => (Math.abs(prev.w - r.width) < 0.5 && Math.abs(prev.h - r.height) < 0.5 ? prev : { w: r.width, h: r.height }));
  }, []);
  const setViewportNode = useCallback((el: HTMLDivElement | null) => {
    viewportRef.current = el;
    if (el) measure();
  }, [measure]);
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, loadError]);

  // keep the view valid when the box is resized
  useEffect(() => {
    if (ready) setView(v => clampView(v, img, vp));
  }, [ready, img, vp]);

  // ---- draw main canvas + live preview
  useEffect(() => {
    if (!ready || !source) return;
    const rect = cropRect(view, img, vp);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const main = canvasRef.current;
    if (main) {
      const w = Math.round(vp.w * dpr); const h = Math.round(vp.h * dpr);
      if (main.width !== w || main.height !== h) { main.width = w; main.height = h; }
      const ctx = main.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, w, h);
      }
    }
    const prev = previewRef.current;
    if (prev) {
      const ctx = prev.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, prev.width, prev.height);
        ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, prev.width, prev.height);
      }
    }
  }, [ready, source, view, img, vp]);

  const update = useCallback((fn: (v: CropView, g: typeof geo.current) => CropView) => {
    setView(v => fn(v, geo.current));
  }, []);

  // ---- wheel zoom (non-passive so the page does not scroll)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!geo.current.img.w) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const anchor = { x: e.clientX - r.left, y: e.clientY - r.top };
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
      update((v, g) => zoomView(v, v.zoom * factor, g.img, g.vp, anchor));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [update, ready]);

  // ---- pointer gestures: 1 pointer pans, 2 pointers pinch-zoom
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!ready) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: view.zoom };
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const r = e.currentTarget.getBoundingClientRect();
      const mid = { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
      const base = pinch.current;
      update((v, g) => zoomView(v, base.zoom * (dist / base.dist), g.img, g.vp, mid));
    } else if (pointers.current.size === 1) {
      const dx = next.x - prev.x; const dy = next.y - prev.y;
      update((v, g) => panView(v, dx, dy, g.img, g.vp));
    }
  };
  const endPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    pinch.current = null; // a remaining finger keeps panning from where it is
  };

  // ---- keyboard: arrows pan, +/- zoom, R rotate
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!ready) return;
    const step = e.shiftKey ? KEY_PAN_BIG : KEY_PAN;
    switch (e.key) {
      case 'ArrowLeft': update((v, g) => panView(v, step, 0, g.img, g.vp)); break;
      case 'ArrowRight': update((v, g) => panView(v, -step, 0, g.img, g.vp)); break;
      case 'ArrowUp': update((v, g) => panView(v, 0, step, g.img, g.vp)); break;
      case 'ArrowDown': update((v, g) => panView(v, 0, -step, g.img, g.vp)); break;
      case '+': case '=': update((v, g) => zoomView(v, v.zoom + KEY_ZOOM, g.img, g.vp)); break;
      case '-': case '_': update((v, g) => zoomView(v, v.zoom - KEY_ZOOM, g.img, g.vp)); break;
      default: return;
    }
    e.preventDefault();
  };

  const setZoom = (z: number) => update((v, g) => zoomView(v, z, g.img, g.vp));

  const rotate = (clockwise: boolean) => {
    if (!source || !ready) return;
    // Counter-clockwise = three clockwise quarter turns.
    const turns = clockwise ? 1 : 3;
    let canvas = source;
    let v = view;
    let size = img;
    for (let i = 0; i < turns; i++) {
      canvas = rotateCanvasClockwise(canvas);
      const r = rotateViewClockwise(v, size, vp);
      v = r.view; size = r.img;
    }
    setSource(canvas);
    setView(v);
  };

  const reset = () => {
    const original = originalRef.current;
    if (!original) return;
    setSource(original);
    setView(initialView({ w: original.width, h: original.height }));
    setApplyError(null);
  };

  const apply = async () => {
    if (!source || !ready || applying) return;
    setApplying(true); setApplyError(null);
    try {
      const rect = cropRect(view, img, vp);
      const out = document.createElement('canvas');
      out.width = outputWidth; out.height = outputHeight;
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('Your browser could not process this image.');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, outputWidth, outputHeight);
      const blob = await canvasToBlob(out);
      if (blob.size > IMAGE_MAX_BYTES) throw new Error('The cropped image is larger than 5 MB. Try zooming in or choose a simpler picture.');
      if (!mounted.current) return;
      onConfirm(blob, URL.createObjectURL(blob));
    } catch (e) {
      if (mounted.current) setApplyError(e instanceof Error ? e.message : 'Could not crop this image.');
    } finally {
      if (mounted.current) setApplying(false);
    }
  };

  const upscaled = ready && source ? isUpscaled(cropRect(view, img, vp), { w: outputWidth, h: outputHeight }) : false;
  const round = shape === 'round';
  const previewW = aspect >= 2 ? 180 : 72;
  const previewH = Math.round(previewW / aspect);

  return (
    <Dialog open onOpenChange={open => { if (!open && !applying) onCancel(); }}>
      <DialogContent
        className="z-[70] max-w-xl w-[calc(100vw-1rem)] max-h-[96dvh] overflow-y-auto p-4 sm:p-6 bg-nexus-darker border-border"
        onOpenAutoFocus={e => { e.preventDefault(); viewportRef.current?.focus(); }}
        onInteractOutside={e => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="text-foreground">{title}</DialogTitle>
          <DialogDescription>
            Drag to reposition, pinch or use the slider to zoom. Keyboard: arrow keys move, + and - zoom.
          </DialogDescription>
        </DialogHeader>

        {isGif && (
          <p className="flex items-start gap-2 rounded-md border border-nexus-yellow/40 bg-nexus-yellow/10 px-3 py-2 text-xs text-nexus-yellow" role="note">
            <Info className="w-4 h-4 flex-shrink-0 mt-px" />
            <span>Only the first frame of a GIF is kept. Animated avatars will be a premium feature later.</span>
          </p>
        )}

        {loadError ? (
          <div role="alert" className="flex items-start gap-2 rounded-md border border-nexus-red/40 bg-nexus-red/10 p-3 text-sm text-nexus-red">
            <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <span>{loadError}</span>
          </div>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row gap-4 items-center sm:items-start">
              <div
                ref={setViewportNode}
                tabIndex={0}
                role="application"
                aria-label={`Crop area. Use arrow keys to move the image, plus and minus to zoom.`}
                onKeyDown={onKeyDown}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={endPointer}
                onPointerCancel={endPointer}
                style={{ aspectRatio: String(aspect), touchAction: 'none' }}
                className={`relative w-full ${aspect >= 2 ? 'max-w-[520px]' : 'max-w-[320px]'} flex-shrink-0 select-none overflow-hidden rounded-md bg-nexus-darkest border border-border cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
              >
                <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" aria-hidden />
                {/* Mask: dim everything outside the circle (avatar) or draw the frame (banner) */}
                {ready && (round ? (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-0"
                    style={{ background: 'radial-gradient(circle at center, transparent 0, transparent calc(50% - 1px), hsl(var(--background) / 0.7) calc(50% + 0.5px))' }}
                  />
                ) : (
                  <div aria-hidden className="pointer-events-none absolute inset-0 border-2 border-primary/70 shadow-[inset_0_0_0_1px_hsl(var(--background)/0.5)]" />
                ))}
                {round && ready && <div aria-hidden className="pointer-events-none absolute inset-0 rounded-full border border-primary/70" />}
                {!ready && (
                  <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading image...
                  </div>
                )}
              </div>

              <div className="flex flex-col items-center gap-1.5 flex-shrink-0" aria-hidden>
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Preview</span>
                <canvas
                  ref={previewRef}
                  width={previewW * 2}
                  height={previewH * 2}
                  style={{ width: previewW, height: previewH }}
                  className={`bg-nexus-darkest border border-border ${round ? 'rounded-full' : 'rounded-md'}`}
                />
                <span className="text-[10px] text-muted-foreground tabular-nums">{outputWidth} x {outputHeight}</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setZoom(view.zoom - KEY_ZOOM)} disabled={!ready} aria-label="Zoom out"
                className="w-9 h-9 rounded-md border border-border flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                <ZoomOut className="w-4 h-4" />
              </button>
              <input
                type="range"
                aria-label="Zoom"
                min={MIN_ZOOM} max={MAX_ZOOM} step={0.01}
                value={view.zoom}
                disabled={!ready}
                onChange={e => setZoom(Number(e.target.value))}
                className="flex-1 min-w-0 h-9 accent-[hsl(var(--primary))] disabled:opacity-40"
              />
              <button type="button" onClick={() => setZoom(view.zoom + KEY_ZOOM)} disabled={!ready} aria-label="Zoom in"
                className="w-9 h-9 rounded-md border border-border flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => rotate(false)} disabled={!ready} aria-label="Rotate 90 degrees counter-clockwise"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium border border-border text-muted-foreground hover:text-foreground disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                <RotateCcw className="w-3.5 h-3.5" /> Rotate left
              </button>
              <button type="button" onClick={() => rotate(true)} disabled={!ready} aria-label="Rotate 90 degrees clockwise"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium border border-border text-muted-foreground hover:text-foreground disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                <RotateCw className="w-3.5 h-3.5" /> Rotate right
              </button>
              <button type="button" onClick={reset} disabled={!ready}
                className="px-3 py-2 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                Reset
              </button>
            </div>

            {upscaled && (
              <p className="text-[11px] text-nexus-yellow" role="status">This area is small for the output size; the result may look blurry. Zoom out or pick a larger image.</p>
            )}
            {applyError && (
              <p role="alert" className="flex items-start gap-1.5 text-xs text-nexus-red">
                <AlertCircle className="w-4 h-4 flex-shrink-0" /> {applyError}
              </p>
            )}
          </>
        )}

        <DialogFooter className="gap-2 sm:gap-2 sm:space-x-0">
          <button type="button" onClick={onCancel} disabled={applying}
            className="px-4 py-2 rounded-md text-sm text-muted-foreground hover:text-foreground disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            Cancel
          </button>
          {!loadError && (
            <button type="button" onClick={apply} disabled={!ready || applying}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 shadow-[0_0_16px_hsl(var(--primary)/0.35)] disabled:opacity-40 disabled:shadow-none disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {applying && <Loader2 className="w-4 h-4 animate-spin" />}
              Apply
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ImageCropDialog;
