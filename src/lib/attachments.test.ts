import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_PLACEHOLDER, MAX_ATTACHMENTS, MAX_FILE_NAME, attachmentKind, buildStoragePath, contentForSend,
  displayFileName, fitWithin, formatBytes, isPlaceholderContent, normalizeMime, sanitizeFileName,
  storagePathFromUrl, stripPlaceholder, validateFile, validateSelection,
} from './attachments';

const file = (name: string, type: string, size = 1000) => ({ name, type, size });
const MB = 1024 * 1024;

describe('normalizeMime', () => {
  it('lower-cases, drops parameters and resolves aliases', () => {
    expect(normalizeMime(file('a.png', 'IMAGE/PNG'))).toBe('image/png');
    expect(normalizeMime(file('a.txt', 'text/plain; charset=utf-8'))).toBe('text/plain');
    expect(normalizeMime(file('a.zip', 'application/x-zip-compressed'))).toBe('application/zip');
    expect(normalizeMime(file('a.wav', 'audio/x-wav'))).toBe('audio/wav');
    expect(normalizeMime(file('a.jpg', 'image/jpg'))).toBe('image/jpeg');
  });
  it('falls back to the extension when the type is empty', () => {
    expect(normalizeMime(file('archive.ZIP', ''))).toBe('application/zip');
    expect(normalizeMime(file('x.unknown', ''))).toBe('');
  });
});

describe('attachmentKind', () => {
  it('classifies', () => {
    expect(attachmentKind('image/gif')).toBe('image');
    expect(attachmentKind('video/webm')).toBe('video');
    expect(attachmentKind('audio/ogg')).toBe('audio');
    expect(attachmentKind('application/pdf')).toBe('file');
    expect(attachmentKind('application/x-whatever')).toBe('file');
  });
});

describe('validateFile', () => {
  it('accepts the allowlist within the size limit', () => {
    expect(validateFile(file('a.png', 'image/png', 5 * MB), 10)).toBeNull();
    expect(validateFile(file('a.pdf', 'application/pdf', 10 * MB), 10)).toBeNull();
  });
  it('rejects unsupported types with a friendly message', () => {
    expect(validateFile(file('virus.exe', 'application/x-msdownload'), 10)).toMatch(/isn't supported/);
    expect(validateFile(file('page.html', 'text/html'), 10)).toMatch(/isn't supported/);
    expect(validateFile(file('logo.svg', 'image/svg+xml'), 10)).toMatch(/isn't supported/);
  });
  it('rejects files over the tier limit and empty files', () => {
    expect(validateFile(file('big.mp4', 'video/mp4', 10 * MB + 1), 10)).toMatch(/too large.*10 MB/);
    expect(validateFile(file('big.mp4', 'video/mp4', 40 * MB), 50)).toBeNull();
    expect(validateFile(file('e.txt', 'text/plain', 0), 10)).toMatch(/empty/);
  });
});

describe('validateSelection', () => {
  it('caps the total at MAX_ATTACHMENTS and reports skipped files', () => {
    const files = Array.from({ length: 12 }, (_, i) => file(`f${i}.png`, 'image/png'));
    const r = validateSelection(0, files, 10);
    expect(r.accepted).toHaveLength(MAX_ATTACHMENTS);
    expect(r.errors.join(' ')).toMatch(/2 files were not added/);
  });
  it('counts files already pending', () => {
    const r = validateSelection(9, [file('a.png', 'image/png'), file('b.png', 'image/png')], 10);
    expect(r.accepted).toHaveLength(1);
    expect(r.errors[0]).toMatch(/1 file was not added/);
  });
  it('keeps valid files when others are rejected', () => {
    const r = validateSelection(0, [file('a.png', 'image/png'), file('b.exe', 'application/x-msdownload')], 10);
    expect(r.accepted.map(f => f.name)).toEqual(['a.png']);
    expect(r.errors).toHaveLength(1);
  });
});

describe('file names', () => {
  it('strips path separators and unsafe characters', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('C:\\Users\\me\\my photo (1).PNG')).toBe('my_photo_1_.PNG');
    expect(sanitizeFileName('crème brûlée.jpg')).toBe('creme_brulee.jpg');
    expect(sanitizeFileName('')).toBe('file');
    expect(sanitizeFileName('...')).toBe('file');
    expect(sanitizeFileName('.htaccess')).toBe('htaccess');
  });
  it('limits the length and keeps the extension', () => {
    const out = sanitizeFileName(`${'a'.repeat(300)}.png`);
    expect(out.length).toBe(MAX_FILE_NAME);
    expect(out.endsWith('.png')).toBe(true);
  });
  it('builds a path inside the uploader folder', () => {
    const path = buildStoragePath('user-1', 'a b/c.png', 'abc123');
    expect(path).toBe('user-1/abc123-c.png');
    expect(path.split('/')).toHaveLength(2);
  });
  it('display name drops path parts and control / bidi characters', () => {
    expect(displayFileName('dir/sub\\Résumé\u202Egpj.exe')).toBe('Résumégpj.exe');
    expect(displayFileName('a\u0000b.txt')).toBe('ab.txt');
    expect(displayFileName('x'.repeat(250)).length).toBe(MAX_FILE_NAME);
  });
});

describe('storagePathFromUrl', () => {
  const base = 'https://abc.supabase.co/storage/v1/object/public/attachments';
  it('extracts and decodes the object path', () => {
    expect(storagePathFromUrl(`${base}/u1/abc-photo.png`)).toBe('u1/abc-photo.png');
    expect(storagePathFromUrl(`${base}/u1/a%20b.png?x=1`)).toBe('u1/a b.png');
  });
  it('rejects foreign urls and traversal', () => {
    expect(storagePathFromUrl('https://evil.com/x.png')).toBeNull();
    expect(storagePathFromUrl(`${base}/u1/..%2F..%2Fx`)).toBeNull();
  });
});

describe('placeholder content', () => {
  it('uses the zero-width space for attachment-only messages', () => {
    expect(contentForSend('   ', 2)).toBe(ATTACHMENT_PLACEHOLDER);
    expect(contentForSend('', 0)).toBe('');
    expect(contentForSend(' hi ', 1)).toBe('hi');
  });
  it('hides it when rendering', () => {
    expect(isPlaceholderContent(ATTACHMENT_PLACEHOLDER)).toBe(true);
    expect(stripPlaceholder(ATTACHMENT_PLACEHOLDER)).toBe('');
    expect(stripPlaceholder('hello')).toBe('hello');
    expect(isPlaceholderContent('')).toBe(false);
    expect(ATTACHMENT_PLACEHOLDER.length).toBeGreaterThanOrEqual(1); // satisfies char_length >= 1
  });
});

describe('formatBytes / fitWithin', () => {
  it('formats sizes', () => {
    expect(formatBytes(12)).toBe('12 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(10 * MB)).toBe('10 MB');
    expect(formatBytes(-1)).toBe('0 B');
  });
  it('never upscales', () => {
    expect(fitWithin(100, 50, 360, 300)).toEqual({ width: 100, height: 50 });
    expect(fitWithin(720, 600, 360, 300)).toEqual({ width: 360, height: 300 });
    expect(fitWithin(1000, 100, 360, 300)).toEqual({ width: 360, height: 36 });
  });
});
