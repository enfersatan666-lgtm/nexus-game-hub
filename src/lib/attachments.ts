/**
 * Message attachments: pure helpers (validation, naming, formatting). No React, no network.
 * Contract: docs/schema-0004.md (table message_attachments, storage bucket "attachments").
 */

/** Bucket created by migration 0004 (public read, writes limited to the `${uid}/` folder). */
import { safeAttachmentUrl } from '@/lib/safeUrl';

export const ATTACHMENTS_BUCKET = 'attachments';
/** The database trigger refuses an 11th attachment. */
export const MAX_ATTACHMENTS = 10;
/** Longest file name kept (storage path AND stored `file_name`). */
export const MAX_FILE_NAME = 100;

/**
 * The database requires `messages.content` to hold 1..4000 characters. An attachment-only message stores this
 * zero-width space; every renderer treats it as empty text.
 */
export const ATTACHMENT_PLACEHOLDER = '\u200b';

const IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
const VIDEO_MIMES = ['video/mp4', 'video/webm'] as const;
const AUDIO_MIMES = ['audio/mpeg', 'audio/ogg', 'audio/wav'] as const;
const OTHER_MIMES = ['application/pdf', 'text/plain', 'application/zip'] as const;

export const ALLOWED_MIMES: readonly string[] = [...IMAGE_MIMES, ...VIDEO_MIMES, ...AUDIO_MIMES, ...OTHER_MIMES];

/** Value for `<input type="file" accept>`. */
export const ACCEPT_ATTR = ALLOWED_MIMES.join(',');

/** Mime types browsers report under another name, mapped to the canonical allowlist entry. */
const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'application/x-zip-compressed': 'application/zip',
  'application/x-zip': 'application/zip',
};

/** Used when the browser leaves `File.type` empty (common for .zip / .ogg / .webm on some systems). */
const EXTENSION_MIMES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav',
  pdf: 'application/pdf', txt: 'text/plain', zip: 'application/zip',
};

export type AttachmentKind = 'image' | 'video' | 'audio' | 'file';

export interface FileLike { name: string; type: string; size: number }

/** One attachment row as stored in `message_attachments`. */
export interface MessageAttachment {
  id: string;
  message_id: string;
  channel_id: string;
  user_id: string;
  url: string;
  file_name: string;
  mime: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  created_at: string;
}

const asId = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 80 ? v : null);
const asDim = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 20000 ? Math.round(v) : null);

/**
 * Untrusted row of message_attachments -> row safe to render, or null. Any member can insert arbitrary text in these
 * columns, so: the URL must be one of OUR public attachment URLs (no javascript:, no third-party tracker), the file
 * name loses bidi / control characters (extension spoofing), an unknown mime becomes a plain download card,
 * dimensions and size are bounded numbers.
 */
export function sanitizeAttachmentRow(raw: unknown, origin?: string | null): MessageAttachment | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const id = asId(r.id);
  const messageId = asId(r.message_id);
  const url = origin === undefined ? safeAttachmentUrl(r.url) : safeAttachmentUrl(r.url, origin);
  if (!id || !messageId || !url) return null;
  const mime = typeof r.mime === 'string' ? (MIME_ALIASES[r.mime.toLowerCase()] ?? r.mime.toLowerCase()) : '';
  const size = typeof r.size_bytes === 'number' && Number.isFinite(r.size_bytes) && r.size_bytes >= 0 ? r.size_bytes : 0;
  return {
    id, message_id: messageId, url,
    channel_id: typeof r.channel_id === 'string' ? r.channel_id : '',
    user_id: typeof r.user_id === 'string' ? r.user_id : '',
    file_name: displayFileName(typeof r.file_name === 'string' ? r.file_name : 'file'),
    mime: isAllowedMime(mime) ? mime : 'application/octet-stream',
    size_bytes: size,
    width: asDim(r.width), height: asDim(r.height),
    created_at: typeof r.created_at === 'string' ? r.created_at : '',
  };
}

/** An uploaded file waiting for its message row (everything but ids that only exist after the insert). */
export interface NewAttachment {
  url: string;
  file_name: string;
  mime: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
}

function extensionOf(name: string): string {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(name);
  return m ? m[1].toLowerCase() : '';
}

/** Canonical mime type of a file: lower-cased, aliases resolved, extension fallback when the type is empty. */
export function normalizeMime(file: Pick<FileLike, 'name' | 'type'>): string {
  const raw = (file.type || '').split(';')[0].trim().toLowerCase();
  if (raw) return MIME_ALIASES[raw] ?? raw;
  return EXTENSION_MIMES[extensionOf(file.name)] ?? '';
}

export function isAllowedMime(mime: string): boolean {
  return ALLOWED_MIMES.includes(mime);
}

export function attachmentKind(mime: string): AttachmentKind {
  const m = (MIME_ALIASES[mime] ?? mime).toLowerCase();
  if ((IMAGE_MIMES as readonly string[]).includes(m)) return 'image';
  if ((VIDEO_MIMES as readonly string[]).includes(m)) return 'video';
  if ((AUDIO_MIMES as readonly string[]).includes(m)) return 'audio';
  return 'file';
}

export function isGifMime(mime: string): boolean {
  return mime.toLowerCase() === 'image/gif';
}

/** "1.4 MB", "820 KB", "12 B". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i += 1; }
  const text = value >= 100 || Number.isInteger(value) ? String(Math.round(value)) : value.toFixed(1);
  return `${text} ${units[i]}`;
}

function cap(name: string, max: number): string {
  if (name.length <= max) return name;
  const ext = extensionOf(name);
  if (!ext || ext.length + 1 >= max) return name.slice(0, max);
  return `${name.slice(0, max - ext.length - 1)}.${ext}`;
}

/**
 * Name shown to people (stored in `file_name`): path separators and control characters removed,
 * whitespace collapsed, at most MAX_FILE_NAME characters (extension kept).
 */
export function displayFileName(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cap(base.replace(/^\.+/, '') || 'file', MAX_FILE_NAME);
}

/** Name used inside the storage path: ASCII letters, digits, dot, dash and underscore only, <= MAX_FILE_NAME. */
export function sanitizeFileName(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^[._-]+/, '')
    .replace(/\.{2,}/g, '.');
  return cap(base || 'file', MAX_FILE_NAME);
}

/** Random, URL-safe id (storage path prefix). */
export function randomId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.getRandomValues) {
    const bytes = new Uint8Array(8);
    c.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }
  return Math.random().toString(16).slice(2, 10) + Date.now().toString(16);
}

/** `${userId}/${randomId}-${safeName}`: the first folder must be the uploader (storage policy). */
export function buildStoragePath(userId: string, fileName: string, id: string = randomId()): string {
  return `${userId}/${id}-${sanitizeFileName(fileName)}`;
}

/** Storage object path of a public attachment URL, or null when the URL is not one of ours. */
export function storagePathFromUrl(url: string): string | null {
  const marker = `/storage/v1/object/public/${ATTACHMENTS_BUCKET}/`;
  const i = url.indexOf(marker);
  if (i < 0) return null;
  const rest = url.slice(i + marker.length).split(/[?#]/)[0];
  try {
    const path = decodeURIComponent(rest);
    return path && !path.includes('..') ? path : null;
  } catch {
    return null;
  }
}

/** Friendly English error for one file, or null when it can be uploaded. */
export function validateFile(file: FileLike, maxMb: number): string | null {
  const name = displayFileName(file.name);
  const mime = normalizeMime(file);
  if (!isAllowedMime(mime)) {
    return `"${name}" can't be uploaded: this file type isn't supported. Allowed: images, MP4/WebM video, MP3/OGG/WAV audio, PDF, TXT and ZIP.`;
  }
  if (file.size <= 0) return `"${name}" is empty.`;
  if (file.size > maxMb * 1024 * 1024) {
    return `"${name}" is too large (${formatBytes(file.size)}). The limit is ${maxMb} MB per file.`;
  }
  return null;
}

export interface SelectionResult<T extends FileLike> { accepted: T[]; errors: string[] }

/**
 * Filters a batch of picked / dropped / pasted files against the type, size and count limits.
 * `existing` is the number of files already waiting in the composer.
 */
export function validateSelection<T extends FileLike>(existing: number, incoming: readonly T[], maxMb: number): SelectionResult<T> {
  const accepted: T[] = [];
  const errors: string[] = [];
  let skipped = 0;
  for (const file of incoming) {
    if (existing + accepted.length >= MAX_ATTACHMENTS) { skipped += 1; continue; }
    const err = validateFile(file, maxMb);
    if (err) errors.push(err); else accepted.push(file);
  }
  if (skipped > 0) errors.push(`You can attach up to ${MAX_ATTACHMENTS} files per message. ${skipped} file${skipped === 1 ? ' was' : 's were'} not added.`);
  return { accepted, errors };
}

/** True for the content of an attachment-only message (the placeholder, possibly with stray whitespace). */
export function isPlaceholderContent(content: string): boolean {
  return content.length > 0 && content.replace(/[\s\u200b]/g, '') === '';
}

/** Content hidden from the reader: the placeholder becomes ''. Other text is returned unchanged. */
export function stripPlaceholder(content: string): string {
  return isPlaceholderContent(content) ? '' : content;
}

/** Content to store: the text, or the placeholder when there is only attachments. */
export function contentForSend(text: string, attachmentCount: number): string {
  const t = text.trim();
  if (t) return t;
  return attachmentCount > 0 ? ATTACHMENT_PLACEHOLDER : '';
}

/** Scales a size down to fit a box, never up. */
export function fitWithin(width: number, height: number, maxW: number, maxH: number): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: maxW, height: maxH };
  const ratio = Math.min(1, maxW / width, maxH / height);
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}
