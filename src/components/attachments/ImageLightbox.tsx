import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, ExternalLink, X, ZoomIn, ZoomOut } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

export interface LightboxImage { url: string; name: string; width?: number | null; height?: number | null }

/**
 * Full-size viewer for the images of one message. Esc closes (Radix), Left / Right move between images,
 * clicking the image or the zoom button toggles zoom.
 */
export const ImageLightbox: React.FC<{
  images: readonly LightboxImage[];
  index: number;
  open: boolean;
  onIndexChange: (i: number) => void;
  onOpenChange: (open: boolean) => void;
}> = ({ images, index, open, onIndexChange, onOpenChange }) => {
  const [zoomed, setZoomed] = useState(false);
  const count = images.length;
  const image = images[Math.min(Math.max(index, 0), Math.max(count - 1, 0))];

  useEffect(() => { setZoomed(false); }, [index, open]);

  const go = useCallback((delta: number) => {
    if (count < 2) return;
    onIndexChange((index + delta + count) % count);
  }, [count, index, onIndexChange]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, go]);

  if (!image) return null;

  const linkClass = 'inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground transition-colors hover:border-primary/60 hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary';
  const iconButton = 'rounded-md border border-border bg-card p-1.5 text-foreground transition-colors hover:border-primary/60 hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex h-[92vh] w-[96vw] max-w-[96vw] flex-col gap-3 border-border bg-background/95 p-3 sm:max-w-[96vw] sm:rounded-lg [&>button.absolute]:hidden"
      >
        <DialogTitle className="sr-only">{image.name}</DialogTitle>
        <DialogDescription className="sr-only">
          Image {Math.min(index, count - 1) + 1} of {count}. Use the arrow keys to switch image, Escape to close.
        </DialogDescription>

        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-sm text-foreground" title={image.name}>
            {image.name}
            {count > 1 && <span className="ml-2 text-xs text-muted-foreground tabular-nums">{Math.min(index, count - 1) + 1} / {count}</span>}
          </p>
          <button type="button" className={iconButton} onClick={() => setZoomed(z => !z)} aria-label={zoomed ? 'Zoom out' : 'Zoom in'} title={zoomed ? 'Zoom out' : 'Zoom in'}>
            {zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
          </button>
          <a className={linkClass} href={image.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Open original
          </a>
          <a className={linkClass} href={image.url} download={image.name} target="_blank" rel="noopener noreferrer">
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download
          </a>
          <button type="button" className={iconButton} onClick={() => onOpenChange(false)} aria-label="Close" title="Close (Esc)">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={`relative min-h-0 flex-1 ${zoomed ? 'overflow-auto' : 'overflow-hidden'}`}>
          <div className={`flex min-h-full min-w-full items-center justify-center ${zoomed ? 'w-max' : 'h-full'}`}>
            <img
              key={image.url}
              src={image.url}
              alt={image.name}
              width={image.width ?? undefined}
              height={image.height ?? undefined}
              onClick={() => setZoomed(z => !z)}
              className={zoomed
                ? 'max-w-none cursor-zoom-out'
                : 'max-h-full max-w-full cursor-zoom-in object-contain'}
              draggable={false}
            />
          </div>
          {count > 1 && (
            <>
              <button
                type="button"
                onClick={() => go(-1)}
                aria-label="Previous image"
                className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full border border-border bg-card/90 p-2 text-foreground transition-colors hover:border-primary/60 hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => go(1)}
                aria-label="Next image"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full border border-border bg-card/90 p-2 text-foreground transition-colors hover:border-primary/60 hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
