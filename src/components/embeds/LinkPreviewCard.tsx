import React, { useState } from 'react';
import { ExternalLink, Play, X } from 'lucide-react';
import { useLinkPreview } from '@/hooks/useLinkPreview';
import type { Embed } from './embedUtils';

const HideButton: React.FC<{ onHide: () => void; label: string }> = ({ onHide, label }) => (
  <button
    type="button"
    onClick={onHide}
    aria-label={label}
    title="Hide embed"
    className="absolute right-1.5 top-1.5 z-10 rounded-full bg-background/85 p-1 text-muted-foreground opacity-100 shadow transition-opacity hover:text-destructive focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
  >
    <X className="h-3.5 w-3.5" />
  </button>
);

const hostOf = (url: string): string => {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
};

const cardShell = 'group relative w-full max-w-[420px] overflow-hidden rounded-lg border border-border border-l-4 border-l-primary bg-nexus-light/40';

/** Compact card for a web page (site, title, description, 16:9 image). Renders nothing when there is no metadata. */
export const LinkPreviewCard: React.FC<{ url: string; onHide: () => void }> = ({ url, onHide }) => {
  const { preview, loading } = useLinkPreview(url);
  const [imageBroken, setImageBroken] = useState(false);
  if (loading || !preview) return null;
  const title = preview.title ?? hostOf(url);
  return (
    <div className={cardShell}>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="block p-3 pr-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label={`${title}, ${preview.site_name ?? hostOf(url)} (opens in a new tab)`}
      >
        <span className="block truncate text-[11px] text-muted-foreground">{preview.site_name ?? hostOf(url)}</span>
        <span className="mt-0.5 line-clamp-2 block text-sm font-semibold text-primary group-hover:underline">{title}</span>
        {preview.description && <span className="mt-1 line-clamp-3 block text-xs text-foreground/80">{preview.description}</span>}
        {preview.image_url && !imageBroken && (
          <img
            src={preview.image_url}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImageBroken(true)}
            className="mt-2 aspect-video w-full rounded-md border border-border object-cover"
          />
        )}
      </a>
      <HideButton onHide={onHide} label={`Hide preview of ${hostOf(url)}`} />
    </div>
  );
};

/** YouTube link: thumbnail card (no iframe, nothing is loaded from YouTube until the user clicks the link). */
export const YouTubeCard: React.FC<{ embed: Extract<Embed, { type: 'youtube' }>; onHide: () => void }> = ({ embed, onHide }) => {
  const [broken, setBroken] = useState(false);
  return (
    <div className={cardShell}>
      <a
        href={embed.url}
        target="_blank"
        rel="noopener noreferrer"
        className="block p-3 pr-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label="YouTube video (opens in a new tab)"
      >
        <span className="block text-[11px] text-muted-foreground">YouTube</span>
        <span className="mt-0.5 inline-flex items-center gap-1 text-sm font-semibold text-primary group-hover:underline">
          Watch on YouTube <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </span>
        {!broken && (
          <span className="relative mt-2 block aspect-video w-full overflow-hidden rounded-md border border-border bg-nexus-darkest">
            <img
              src={embed.thumbnail}
              alt="YouTube video thumbnail"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setBroken(true)}
              className="h-full w-full object-cover"
            />
            <span className="absolute inset-0 flex items-center justify-center bg-black/25">
              <span className="rounded-full bg-black/70 p-3 text-white"><Play className="h-5 w-5 fill-current" aria-hidden="true" /></span>
            </span>
          </span>
        )}
      </a>
      <HideButton onHide={onHide} label="Hide YouTube embed" />
    </div>
  );
};

/** Direct image / GIF link rendered inline. Falls back to nothing when the image cannot load. */
export const InlineImageEmbed: React.FC<{ embed: Extract<Embed, { type: 'image' }>; onHide: () => void }> = ({ embed, onHide }) => {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <div className="group relative w-fit max-w-full">
      <a
        href={embed.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="block overflow-hidden rounded-lg border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label={`Open ${hostOf(embed.url)} image in a new tab`}
      >
        <img
          src={embed.src}
          alt={embed.animated ? 'Animated GIF' : `Image from ${hostOf(embed.url)}`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          draggable={false}
          className="block max-h-[300px] max-w-full object-contain sm:max-w-[360px]"
        />
      </a>
      <HideButton onHide={onHide} label="Hide image embed" />
    </div>
  );
};
