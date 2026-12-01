import React, { useRef, useState } from 'react';
import { Loader2, Trash2, Upload } from 'lucide-react';
import { useEmojis } from '@/hooks/useEmojis';
import { useServerPermissions } from '@/hooks/usePermissions';
import { PERM } from '@/lib/permissionBits';
import { EMOJI_MAX_BYTES, isValidEmojiName, type CustomEmoji } from '@/lib/emoji';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

/** Server settings section "Emojis": grid of custom emojis, upload (MANAGE_EMOJIS) and delete with confirmation. */
export const EmojiSettings: React.FC<{ serverId: string }> = ({ serverId }) => {
  const { emojis, loading, uploading, uploadEmoji, deleteEmoji } = useEmojis(serverId);
  const { can } = useServerPermissions(serverId);
  const canManage = can(PERM.MANAGE_EMOJIS);

  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<CustomEmoji | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const nameValid = isValidEmojiName(name);
  const nameTaken = emojis.some(e => e.name === name);

  const reset = () => {
    if (preview) URL.revokeObjectURL(preview);
    setFile(null); setPreview(null); setName('');
    if (fileRef.current) fileRef.current.value = '';
  };

  const onPickFile = (f: File | undefined) => {
    if (preview) URL.revokeObjectURL(preview);
    setFile(f ?? null);
    setPreview(f ? URL.createObjectURL(f) : null);
    // Suggest a name from the file name
    if (f && !name) {
      const guess = f.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
      if (isValidEmojiName(guess)) setName(guess);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !nameValid || nameTaken || uploading) return;
    const created = await uploadEmoji(name, file);
    if (created) reset();
  };

  return (
    <section aria-labelledby="emoji-settings-title" className="space-y-5">
      <header>
        <h2 id="emoji-settings-title" className="text-lg font-bold text-foreground">Emojis</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Custom emojis can be used in messages as <code className="rounded bg-nexus-darkest px-1 font-mono text-xs text-primary">:name:</code> and as reactions.
          PNG, JPEG, WebP or GIF, square, up to {EMOJI_MAX_BYTES / 1024} KB.
        </p>
      </header>

      {canManage ? (
        <form onSubmit={submit} className="space-y-3 rounded-lg border border-border bg-nexus-darkest p-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex h-16 w-16 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-border bg-background">
              {preview ? <img src={preview} alt="Emoji preview" className="h-full w-full object-contain" /> : <Upload className="h-5 w-5 text-muted-foreground" aria-hidden="true" />}
            </div>
            <div className="min-w-[12rem] flex-1 space-y-2">
              <div>
                <label htmlFor="emoji-name" className="mb-1 block text-xs font-medium text-muted-foreground">Emoji name</label>
                <div className="flex items-center rounded-md border border-border bg-background px-2 focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/40">
                  <span className="text-muted-foreground">:</span>
                  <input
                    id="emoji-name"
                    value={name}
                    onChange={e => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 32))}
                    placeholder="blob_wave"
                    maxLength={32}
                    autoComplete="off"
                    aria-invalid={!!name && (!nameValid || nameTaken)}
                    aria-describedby="emoji-name-hint"
                    className="w-full bg-transparent px-1 py-1.5 font-mono text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
                  />
                  <span className="text-muted-foreground">:</span>
                </div>
                <p id="emoji-name-hint" className={`mt-1 text-[11px] ${name && (!nameValid || nameTaken) ? 'text-destructive' : 'text-muted-foreground'}`}>
                  {nameTaken ? 'This name is already used on this server.' : '2 to 32 characters: a-z, 0-9 and underscore.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileRef}
                  id="emoji-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={e => onPickFile(e.target.files?.[0])}
                  className="sr-only"
                />
                <label
                  htmlFor="emoji-file"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-nexus-light focus-within:ring-1 focus-within:ring-primary"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" /> {file ? 'Change image' : 'Choose image'}
                </label>
                {file && <span className="max-w-[14rem] truncate text-xs text-muted-foreground">{file.name}</span>}
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            {(file || name) && (
              <button type="button" onClick={reset} className="rounded-md px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">Clear</button>
            )}
            <button
              type="submit"
              disabled={!file || !nameValid || nameTaken || uploading}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity disabled:opacity-40"
            >
              {uploading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              Upload emoji
            </button>
          </div>
        </form>
      ) : (
        <p role="note" className="rounded-md border border-border bg-nexus-darkest px-3 py-2 text-sm text-muted-foreground">
          You need the "Manage emojis" permission to upload or delete emojis.
        </p>
      )}

      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Server emojis{emojis.length ? ` (${emojis.length})` : ''}
        </h3>
        {loading && emojis.length === 0 ? (
          <p className="text-sm text-muted-foreground">Loading emojis...</p>
        ) : emojis.length === 0 ? (
          <p className="text-sm text-muted-foreground">No custom emojis yet.</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2">
            {emojis.map(em => (
              <li key={em.id} className="group flex items-center gap-2 rounded-md border border-border bg-nexus-darkest p-2">
                <img src={em.image_url} alt={`:${em.name}:`} loading="lazy" className="h-8 w-8 flex-shrink-0 object-contain" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground" title={`:${em.name}:`}>:{em.name}:</span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setToDelete(em)}
                    aria-label={`Delete :${em.name}:`}
                    title="Delete emoji"
                    className="rounded p-1 text-muted-foreground opacity-60 transition hover:bg-destructive/10 hover:text-destructive hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <AlertDialog open={!!toDelete} onOpenChange={o => { if (!o) setToDelete(null); }}>
        <AlertDialogContent className="border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete :{toDelete?.name}:?</AlertDialogTitle>
            <AlertDialogDescription>
              Messages that use this emoji will show the plain text, and its reactions will disappear. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {toDelete && <img src={toDelete.image_url} alt="" className="mx-auto h-16 w-16 object-contain" />}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (toDelete) void deleteEmoji(toDelete); setToDelete(null); }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};

export default EmojiSettings;
