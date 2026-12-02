import React, { useMemo, useState } from 'react';
import { AlertTriangle, Download, Loader2, RotateCw } from 'lucide-react';
import { retryAttachments, useFailedAttachments, useMessageAttachments } from '@/hooks/useAttachments';
import { attachmentKind, fitWithin, formatBytes, type MessageAttachment } from '@/lib/attachments';
import { FileTypeIcon } from './FileTypeIcon';
import { ImageLightbox, type LightboxImage } from './ImageLightbox';

const MAX_W = 360;
const MAX_H = 300;

const FileCard: React.FC<{ a: MessageAttachment }> = ({ a }) => (
  <a
    href={a.url}
    target="_blank"
    rel="noopener noreferrer"
    download={a.file_name}
    className="group flex w-full max-w-[360px] items-center gap-3 rounded-lg border border-border bg-nexus-light/40 px-3 py-2 transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
    aria-label={`Download ${a.file_name} (${formatBytes(a.size_bytes)})`}
  >
    <FileTypeIcon mime={a.mime} className="h-8 w-8 flex-shrink-0 text-primary" />
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm text-foreground group-hover:text-primary" title={a.file_name}>{a.file_name}</span>
      <span className="block text-xs text-muted-foreground">{formatBytes(a.size_bytes)}</span>
    </span>
    <Download className="h-4 w-4 flex-shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden="true" />
  </a>
);

const ImageThumb: React.FC<{ a: MessageAttachment; onOpen: () => void }> = ({ a, onOpen }) => {
  const [broken, setBroken] = useState(false);
  if (broken) return <FileCard a={a} />;
  const box = a.width && a.height ? fitWithin(a.width, a.height, MAX_W, MAX_H) : null;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open image ${a.file_name}`}
      className="block overflow-hidden rounded-lg border border-border bg-nexus-darkest/60 transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      style={box ? { width: box.width, height: box.height, maxWidth: '100%' } : undefined}
    >
      <img
        src={a.url}
        alt={a.file_name}
        width={a.width ?? undefined}
        height={a.height ?? undefined}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setBroken(true)}
        className={box ? 'h-full w-full object-contain' : 'block max-h-[300px] max-w-[360px] object-contain'}
      />
    </button>
  );
};

/** Attachments of a message: image thumbnails (+ lightbox), native video / audio players, file cards. */
export const MessageAttachments: React.FC<{ message: { id: string; user_id: string } }> = ({ message }) => {
  const rows = useMessageAttachments(message.id);
  const failed = useFailedAttachments(message.id);
  const [lightbox, setLightbox] = useState<number | null>(null);

  const images = useMemo(() => rows.filter(r => attachmentKind(r.mime) === 'image'), [rows]);
  const lightboxImages = useMemo<LightboxImage[]>(
    () => images.map(i => ({ url: i.url, name: i.file_name, width: i.width, height: i.height })),
    [images],
  );

  if (rows.length === 0 && !failed) return null;

  return (
    <div className="mt-1 flex flex-col items-start gap-1.5">
      {rows.length > 0 && (
        <div className="flex flex-wrap items-start gap-1.5">
          {rows.map(a => {
            switch (attachmentKind(a.mime)) {
              case 'image': {
                const at = images.findIndex(i => i.id === a.id);
                return <ImageThumb key={a.id} a={a} onOpen={() => setLightbox(at)} />;
              }
              case 'video':
                return (
                  <video
                    key={a.id}
                    src={a.url}
                    controls
                    preload="none"
                    playsInline
                    width={a.width ?? undefined}
                    height={a.height ?? undefined}
                    aria-label={a.file_name}
                    className="max-h-[300px] max-w-full rounded-lg border border-border bg-black sm:max-w-[360px]"
                  />
                );
              case 'audio':
                return (
                  <div key={a.id} className="flex w-full max-w-[360px] flex-col gap-1 rounded-lg border border-border bg-nexus-light/40 p-2">
                    <span className="truncate text-xs text-muted-foreground" title={a.file_name}>{a.file_name} · {formatBytes(a.size_bytes)}</span>
                    <audio src={a.url} controls preload="none" aria-label={a.file_name} className="w-full" />
                  </div>
                );
              default:
                return <FileCard key={a.id} a={a} />;
            }
          })}
        </div>
      )}

      {failed && (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
          <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
          <span>{failed.rows.length === 1 ? 'The attachment' : `${failed.rows.length} attachments`} could not be added to this message.</span>
          <button
            type="button"
            disabled={failed.retrying}
            onClick={() => { void retryAttachments(message.id); }}
            className="inline-flex items-center gap-1 rounded border border-destructive/50 px-1.5 py-0.5 font-medium hover:bg-destructive/20 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-destructive"
          >
            {failed.retrying ? <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RotateCw className="h-3 w-3" aria-hidden="true" />}
            Retry
          </button>
        </div>
      )}

      {lightbox !== null && lightboxImages.length > 0 && (
        <ImageLightbox
          images={lightboxImages}
          index={lightbox}
          open
          onIndexChange={setLightbox}
          onOpenChange={open => { if (!open) setLightbox(null); }}
        />
      )}
    </div>
  );
};

export default MessageAttachments;
