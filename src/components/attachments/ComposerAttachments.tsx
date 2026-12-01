import React, { useRef } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Paperclip, X } from 'lucide-react';
import { ACCEPT_ATTR, MAX_ATTACHMENTS, formatBytes } from '@/lib/attachments';
import { FileTypeIcon } from './FileTypeIcon';
import type { ComposerAttachments, PendingFile } from './useComposerAttachments';

/** Paperclip button + hidden multi-file input. */
export const AttachButton: React.FC<{
  controller: ComposerAttachments;
  disabled?: boolean;
  onDone?: () => void;
}> = ({ controller, disabled, onDone }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const full = controller.count >= MAX_ATTACHMENTS;
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTR}
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={e => {
          controller.addFiles(Array.from(e.target.files ?? []));
          e.target.value = ''; // picking the same file again must fire onChange
          onDone?.();
        }}
      />
      <button
        type="button"
        disabled={disabled || controller.uploading || full}
        onClick={() => inputRef.current?.click()}
        aria-label="Attach files"
        title={full ? `Up to ${MAX_ATTACHMENTS} files per message` : `Attach files (up to ${controller.maxUploadMb} MB each)`}
        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
      >
        <Paperclip className="h-5 w-5" />
      </button>
    </>
  );
};

const PendingTile: React.FC<{ item: PendingFile; onRemove: () => void; locked: boolean }> = ({ item, onRemove, locked }) => {
  const percent = Math.round(item.progress * 100);
  return (
    <li
      className={`group relative flex h-[84px] w-[132px] flex-shrink-0 flex-col overflow-hidden rounded-md border bg-nexus-light/40 ${item.status === 'error' ? 'border-destructive/70' : 'border-border'}`}
    >
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-nexus-darkest/60">
        {item.previewUrl ? (
          <img src={item.previewUrl} alt="" className="h-full w-full object-cover" draggable={false} />
        ) : (
          <FileTypeIcon mime={item.mime} className="h-7 w-7 text-primary" />
        )}
        {item.status === 'uploading' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-background/70" role="status" aria-label={`Uploading ${item.name}, ${percent}%`}>
            <Loader2 className="h-4 w-4 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
            <span className="text-[10px] tabular-nums text-foreground">{percent}%</span>
          </div>
        )}
        {item.status === 'done' && <CheckCircle2 className="absolute bottom-1 right-1 h-4 w-4 text-nexus-green" aria-label="Uploaded" />}
        {item.status === 'error' && <AlertCircle className="absolute bottom-1 right-1 h-4 w-4 text-destructive" aria-label="Upload failed" />}
        {item.status === 'uploading' && (
          <div className="absolute inset-x-0 bottom-0 h-0.5 bg-border">
            <div className="h-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
          </div>
        )}
      </div>
      <div className="px-1.5 py-1">
        <p className="truncate text-[11px] leading-tight text-foreground" title={item.name}>{item.name}</p>
        <p className={`truncate text-[10px] leading-tight ${item.status === 'error' ? 'text-destructive' : 'text-muted-foreground'}`} title={item.error ?? undefined}>
          {item.status === 'error' ? (item.error ?? 'Upload failed') : formatBytes(item.file.size)}
        </p>
      </div>
      {!locked && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${item.name}`}
          title="Remove"
          className="absolute right-1 top-1 rounded-full bg-background/80 p-0.5 text-muted-foreground opacity-100 transition-opacity hover:text-destructive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  );
};

/** Row of previews above the composer bar (thumbnail for images, icon + name + size for the rest). */
export const PendingAttachments: React.FC<{ controller: ComposerAttachments; attachedToReply?: boolean }> = ({ controller, attachedToReply }) => {
  if (controller.count === 0) return null;
  return (
    <ul
      aria-label={`${controller.count} attached file${controller.count === 1 ? '' : 's'}`}
      className={`flex gap-2 overflow-x-auto border border-b-0 border-border bg-nexus-darkest px-3 py-2 ${attachedToReply ? '' : 'rounded-t-lg'}`}
    >
      {controller.items.map(item => (
        <PendingTile key={item.id} item={item} locked={controller.uploading} onRemove={() => controller.remove(item.id)} />
      ))}
    </ul>
  );
};
