import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useEntitlements } from '@/hooks/useEntitlements';
import { measureImage, uploadAttachmentFile } from '@/hooks/useAttachments';
import {
  attachmentKind, displayFileName, normalizeMime, validateSelection, type AttachmentKind, type NewAttachment,
} from '@/lib/attachments';

export interface PendingFile {
  id: string;
  file: File;
  name: string;
  mime: string;
  kind: AttachmentKind;
  /** blob: URL for image thumbnails (revoked on removal). */
  previewUrl: string | null;
  status: 'ready' | 'uploading' | 'done' | 'error';
  progress: number;
  error: string | null;
  result: NewAttachment | null;
}

let counter = 0;
const nextId = () => `pf_${Date.now().toString(36)}_${(counter += 1)}`;

/**
 * State of the files waiting in a composer: validation, previews, upload with progress and retry.
 * `uploadAll()` resolves with every uploaded file (already-uploaded ones are never re-uploaded) or null when
 * at least one failed; the files stay in the list so pressing "Send" again retries only the failed ones.
 */
export function useComposerAttachments(enabled: boolean) {
  const { user } = useAuth();
  const { limits } = useEntitlements();
  const [items, setItems] = useState<PendingFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const itemsRef = useRef<PendingFile[]>([]);
  itemsRef.current = items;
  const aborter = useRef<AbortController | null>(null);

  const patch = useCallback((id: string, change: Partial<PendingFile>) => {
    setItems(prev => prev.map(i => (i.id === id ? { ...i, ...change } : i)));
  }, []);

  const revoke = (list: PendingFile[]) => list.forEach(i => { if (i.previewUrl) URL.revokeObjectURL(i.previewUrl); });

  useEffect(() => () => {
    aborter.current?.abort();
    revoke(itemsRef.current);
  }, []);

  const addFiles = useCallback((incoming: readonly File[]) => {
    if (!enabled || incoming.length === 0) return;
    const { accepted, errors } = validateSelection(itemsRef.current.length, incoming, limits.maxUploadMb);
    errors.slice(0, 3).forEach(e => toast.error(e));
    if (errors.length > 3) toast.error(`${errors.length - 3} more files were rejected.`);
    if (accepted.length === 0) return;
    const created = accepted.map<PendingFile>(file => {
      const mime = normalizeMime(file);
      const kind = attachmentKind(mime);
      return {
        id: nextId(), file, name: displayFileName(file.name), mime, kind,
        previewUrl: kind === 'image' ? URL.createObjectURL(file) : null,
        status: 'ready', progress: 0, error: null, result: null,
      };
    });
    setItems(prev => [...prev, ...created]);
  }, [enabled, limits.maxUploadMb]);

  const remove = useCallback((id: string) => {
    setItems(prev => {
      const hit = prev.find(i => i.id === id);
      if (hit) revoke([hit]);
      return prev.filter(i => i.id !== id);
    });
  }, []);

  /** Forgets every pending file (after a successful send). Uploaded objects stay: they belong to the message now. */
  const clear = useCallback(() => {
    revoke(itemsRef.current);
    setItems([]);
  }, []);

  const uploadAll = useCallback(async (): Promise<NewAttachment[] | null> => {
    if (!user) return null;
    const list = itemsRef.current;
    if (list.length === 0) return [];
    const controller = new AbortController();
    aborter.current = controller;
    setUploading(true);
    try {
      const results = await Promise.all(list.map(async item => {
        if (item.result) return item.result;
        patch(item.id, { status: 'uploading', progress: 0, error: null });
        try {
          const dims = item.kind === 'image' ? await measureImage(item.file) : null;
          const { url } = await uploadAttachmentFile(item.file, user.id, p => patch(item.id, { progress: p }), controller.signal);
          const result: NewAttachment = {
            url, file_name: item.name, mime: item.mime, size_bytes: item.file.size,
            width: dims?.width ?? null, height: dims?.height ?? null,
          };
          patch(item.id, { status: 'done', progress: 1, result });
          return result;
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Upload failed. Please try again.';
          patch(item.id, { status: 'error', error: message });
          return null;
        }
      }));
      if (results.some(r => r === null)) {
        toast.error('Some files could not be uploaded. Your message was not sent. Press Send to retry.');
        return null;
      }
      return results as NewAttachment[];
    } finally {
      setUploading(false);
      aborter.current = null;
    }
  }, [user, patch]);

  return { items, count: items.length, uploading, maxUploadMb: limits.maxUploadMb, addFiles, remove, clear, uploadAll };
}

export type ComposerAttachments = ReturnType<typeof useComposerAttachments>;
