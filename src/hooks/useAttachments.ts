import { useEffect, useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabase';
import {
  ATTACHMENTS_BUCKET, buildStoragePath, normalizeMime, sanitizeAttachmentRow, storagePathFromUrl,
  type MessageAttachment, type NewAttachment,
} from '@/lib/attachments';

/** Realtime topics must be unique per hook instance: supabase-js hands back the SAME channel for a repeated topic, and removing it on unmount would silence the other instances. */
let rtCounter = 0;

/**
 * Attachments of messages, shared by every message row through a tiny external store:
 *  - rows are requested lazily; all the ids asked for within ~30 ms go out in ONE `.in('message_id', ids)` query
 *  - `useAttachmentsRealtime(channelId)` merges INSERT / DELETE events of message_attachments
 *  - optimistic messages (temp ids) show their already-uploaded files right away
 * The store is module-level so thread panels, the main list and pinned views all agree.
 */

const EMPTY: readonly MessageAttachment[] = Object.freeze([]);
const CHUNK = 100;
const FLUSH_DELAY_MS = 30;

const cache = new Map<string, readonly MessageAttachment[]>();
const queued = new Set<string>();
const inflight = new Set<string>();
const failed = new Map<string, FailedSave>();
const listeners = new Set<() => void>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** The message exists but its attachment rows could not be saved: kept so the author can retry. */
export interface FailedSave {
  message: { id: string; channel_id: string; user_id: string };
  rows: NewAttachment[];
  retrying: boolean;
}

const isTempId = (id: string) => id.startsWith('temp_');

function emit() { listeners.forEach(l => l()); }

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function merge(a: readonly MessageAttachment[] | undefined, b: readonly MessageAttachment[]): readonly MessageAttachment[] {
  const seen = new Set<string>();
  const out: MessageAttachment[] = [];
  for (const row of [...(a ?? []), ...b]) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
  }
  return out.sort((x, y) => x.created_at.localeCompare(y.created_at));
}

async function flush() {
  flushTimer = null;
  const ids = [...queued];
  queued.clear();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    chunk.forEach(id => inflight.add(id));
    try {
      const { data, error } = await supabase
        .from('message_attachments')
        .select('*')
        .in('message_id', chunk)
        .order('created_at', { ascending: true });
      if (error) continue; // table missing / transient: nothing cached, asked again when a row remounts
      const byMessage = new Map<string, MessageAttachment[]>();
      for (const raw of (data ?? []) as unknown[]) {
        const row = sanitizeAttachmentRow(raw);
        if (!row) continue; // untrusted url / malformed row: never rendered
        const list = byMessage.get(row.message_id) ?? [];
        list.push(row);
        byMessage.set(row.message_id, list);
      }
      for (const id of chunk) cache.set(id, merge(cache.get(id), byMessage.get(id) ?? []));
      emit();
    } catch { /* optional enrichment */ } finally {
      chunk.forEach(id => inflight.delete(id));
    }
  }
}

/** Forgets everything cached for the signed-in user (called on sign-out so the next account never sees it). */
export function resetAttachmentsStore() {
  cache.clear(); queued.clear(); inflight.clear(); failed.clear();
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  emit();
}

/** Asks for the attachments of a message (no-op when known, queued or optimistic). */
export function requestAttachments(messageId: string) {
  if (!messageId || isTempId(messageId) || cache.has(messageId) || queued.has(messageId) || inflight.has(messageId)) return;
  queued.add(messageId);
  if (!flushTimer) flushTimer = setTimeout(() => { void flush(); }, FLUSH_DELAY_MS);
}

/** Current cached attachments of a message (used for storage cleanup on delete). */
export function getCachedAttachments(messageId: string): readonly MessageAttachment[] {
  return cache.get(messageId) ?? EMPTY;
}

/** Shows files that are already uploaded on a message that is still being sent. */
export function setOptimisticAttachments(tempId: string, message: { channel_id: string; user_id: string }, rows: NewAttachment[]) {
  const now = new Date().toISOString();
  cache.set(tempId, rows.map((r, i) => ({
    ...r, id: `${tempId}_${i}`, message_id: tempId, channel_id: message.channel_id, user_id: message.user_id, created_at: now,
  })));
  emit();
}

export function dropAttachments(messageId: string) {
  if (!cache.delete(messageId) && !failed.delete(messageId)) return;
  failed.delete(messageId);
  emit();
}

/**
 * Inserts the message_attachments rows right after the message insert. Returns false when it failed;
 * the rows are then kept so the author gets a "Retry" button on the message.
 */
export async function saveAttachments(
  message: { id: string; channel_id: string; user_id: string },
  rows: NewAttachment[],
): Promise<boolean> {
  if (rows.length === 0) return true;
  const payload = rows.map(r => ({
    message_id: message.id, channel_id: message.channel_id, user_id: message.user_id,
    url: r.url, file_name: r.file_name, mime: r.mime, size_bytes: r.size_bytes, width: r.width, height: r.height,
  }));
  try {
    const { data, error } = await supabase.from('message_attachments').insert(payload).select('*');
    if (error) throw error;
    failed.delete(message.id);
    cache.set(message.id, merge(cache.get(message.id), (data ?? []).map(r => sanitizeAttachmentRow(r)).filter((r): r is MessageAttachment => !!r)));
    emit();
    return true;
  } catch {
    failed.set(message.id, { message, rows, retrying: false });
    emit();
    return false;
  }
}

export async function retryAttachments(messageId: string): Promise<boolean> {
  const f = failed.get(messageId);
  if (!f || f.retrying) return false;
  failed.set(messageId, { ...f, retrying: true });
  emit();
  return saveAttachments(f.message, f.rows);
}

/** Best-effort removal of storage objects (only ones in the author's own folder). */
export async function removeStorageObjects(urls: readonly string[], userId: string): Promise<void> {
  const paths = urls
    .map(storagePathFromUrl)
    .filter((p): p is string => !!p && p.startsWith(`${userId}/`));
  if (paths.length === 0) return;
  try { await supabase.storage.from(ATTACHMENTS_BUCKET).remove(paths); } catch { /* best effort */ }
}

// ── React bindings ──────────────────────────────────────────────────────────────

/** Attachments of one message (asks for them when unknown). */
export function useMessageAttachments(messageId: string): readonly MessageAttachment[] {
  useEffect(() => { requestAttachments(messageId); }, [messageId]);
  return useSyncExternalStore(subscribe, () => cache.get(messageId) ?? EMPTY, () => EMPTY);
}

/** Pending retry of a message whose attachment rows failed to save. */
export function useFailedAttachments(messageId: string): FailedSave | undefined {
  return useSyncExternalStore(subscribe, () => failed.get(messageId), () => undefined);
}

/** Realtime for the channel: new attachment rows (other people's messages, retries) and deletions. */
export function useAttachmentsRealtime(channelId: string | null) {
  useEffect(() => {
    if (!channelId) return;
    const sub = supabase
      .channel(`attachments_rt_${channelId}_${++rtCounter}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'message_attachments', filter: `channel_id=eq.${channelId}` },
        payload => {
          const row = sanitizeAttachmentRow(payload.new);
          if (!row) return;
          cache.set(row.message_id, merge(cache.get(row.message_id), [row]));
          emit();
        },
      )
      .on(
        'postgres_changes',
        // DELETE payloads only carry the primary key unless replica identity is full: no channel filter here.
        { event: 'DELETE', schema: 'public', table: 'message_attachments' },
        payload => {
          const old = payload.old as Partial<MessageAttachment>;
          if (!old.id) return;
          const owner = old.message_id ?? [...cache.entries()].find(([, rows]) => rows.some(r => r.id === old.id))?.[0];
          const rows = owner ? cache.get(owner) : undefined;
          if (!owner || !rows) return;
          cache.set(owner, rows.filter(r => r.id !== old.id));
          emit();
        },
      )
      .subscribe(status => {
        if (status === 'CHANNEL_ERROR') console.error(`[realtime] subscription error on attachments_rt_${channelId}`);
      });
    return () => { void supabase.removeChannel(sub); };
  }, [channelId]);
}

// ── Upload ──────────────────────────────────────────────────────────────────────

export interface UploadedObject { url: string; path: string }

function uploadErrorMessage(status: number): string {
  if (status === 0) return 'Network error. Check your connection and try again.';
  if (status === 401 || status === 403) return "You're not allowed to upload here. Sign in again or check your permissions.";
  if (status === 413) return 'This file is too large for your plan.';
  if (status === 415 || status === 400) return "This file type isn't accepted by the server.";
  return 'Upload failed. Please try again.';
}

/**
 * Uploads a file to `attachments/${userId}/${random}-${safeName}`. Uses XHR so the progress can be reported
 * (supabase-js has no progress callback); falls back to the SDK when XHR is unavailable.
 */
export async function uploadAttachmentFile(
  file: File,
  userId: string,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<UploadedObject> {
  const path = buildStoragePath(userId, file.name);
  const contentType = normalizeMime(file) || file.type || 'application/octet-stream';
  const publicUrl = () => supabase.storage.from(ATTACHMENTS_BUCKET).getPublicUrl(path).data.publicUrl;

  const baseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, '');
  const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;

  if (typeof XMLHttpRequest === 'undefined' || !baseUrl || !anon || !token) {
    const { error } = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(path, file, { contentType, cacheControl: '3600', upsert: false });
    if (error) throw new Error(uploadErrorMessage(400));
    onProgress(1);
    return { url: publicUrl(), path };
  }

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    xhr.open('POST', `${baseUrl}/storage/v1/object/${ATTACHMENTS_BUCKET}/${encoded}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('apikey', anon);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.setRequestHeader('Cache-Control', 'max-age=3600');
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = e => { if (e.lengthComputable && e.total > 0) onProgress(Math.min(1, e.loaded / e.total)); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { onProgress(1); resolve(); } else reject(new Error(uploadErrorMessage(xhr.status)));
    };
    xhr.onerror = () => reject(new Error(uploadErrorMessage(0)));
    xhr.ontimeout = () => reject(new Error(uploadErrorMessage(0)));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(file);
  });
  return { url: publicUrl(), path };
}

/** Natural size of an image file, or null (decoding failed / timed out). */
export function measureImage(file: File): Promise<{ width: number; height: number } | null> {
  if (typeof Image === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return Promise.resolve(null);
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    const done = (value: { width: number; height: number } | null) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 5000);
    img.onload = () => done(img.naturalWidth > 0 && img.naturalHeight > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null);
    img.onerror = () => done(null);
    img.src = url;
  });
}
