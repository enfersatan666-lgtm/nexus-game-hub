import { describe, expect, it } from 'vitest';
import { cssUrl, safeAttachmentUrl, safeMediaUrl, safeHttpsUrl, safeRedirectPath } from './safeUrl';

describe('safeHttpsUrl', () => {
  it('accepts plain https URLs', () => {
    expect(safeHttpsUrl('https://example.com/a.png?x=1')).toBe('https://example.com/a.png?x=1');
  });
  it.each([
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'data:image/svg+xml,<svg onload=alert(1)>', 'http://example.com/a.png',
    'file:///etc/passwd', 'blob:https://example.com/uuid', '//example.com/a.png', '/relative.png', 'https://user:pw@example.com/', 'https://exa mple.com',
    'https://example.com/\n', '', 'x'.repeat(5000),
  ])('refuses %j', raw => {
    expect(safeHttpsUrl(raw)).toBeNull();
  });
  it('refuses non-strings', () => {
    expect(safeHttpsUrl(null)).toBeNull();
    expect(safeHttpsUrl({ toString: () => 'https://a.com' })).toBeNull();
  });
});

describe('safeAttachmentUrl', () => {
  const origin = 'https://abc.supabase.co';
  const ok = `${origin}/storage/v1/object/public/attachments/u1/ab12-file.pdf`;
  it('accepts a URL of our public attachments bucket', () => {
    expect(safeAttachmentUrl(ok, origin)).toBe(ok);
  });
  it.each([
    'javascript:alert(document.domain)',
    'https://evil.example/storage/v1/object/public/attachments/u1/a.png',
    `${origin}/storage/v1/object/public/avatars/u1/a.png`,
    `${origin}/storage/v1/object/public/attachments/../../../auth/v1/user`,
    'https://abc.supabase.co.evil.example/storage/v1/object/public/attachments/a.png',
    `https://user:pw@abc.supabase.co/storage/v1/object/public/attachments/a.png`,
    'data:text/html,<script>alert(1)</script>',
    'http://abc.supabase.co/storage/v1/object/public/attachments/a.png',
  ])('refuses %j', raw => {
    expect(safeAttachmentUrl(raw, origin)).toBeNull();
  });
  it('requires https when no origin is configured', () => {
    expect(safeAttachmentUrl('http://x.test/storage/v1/object/public/attachments/a.png', null)).toBeNull();
    expect(safeAttachmentUrl('https://x.test/storage/v1/object/public/attachments/a.png', null)).not.toBeNull();
  });
  it('allows the http origin of a local / mocked project', () => {
    expect(safeAttachmentUrl('http://127.0.0.1:54321/storage/v1/object/public/attachments/a.png', 'http://127.0.0.1:54321')).not.toBeNull();
  });
});

describe('cssUrl', () => {
  it('quotes a valid https URL', () => {
    expect(cssUrl('https://example.com/b.png')).toBe('url("https://example.com/b.png")');
  });
  it('cannot be used to break out of url()', () => {
    const v = cssUrl('https://example.com/a.png");position:fixed;inset:0;background:url("https://evil.example/x.png');
    // the quote and parentheses are percent-encoded: the whole value stays ONE quoted url()
    expect(v).toBe('url("https://example.com/a.png%22%29;position:fixed;inset:0;background:url%28%22https://evil.example/x.png")');
    const w = cssUrl("https://example.com/a'b(c)d.png");
    expect(w).toBe('url("https://example.com/a%27b%28c%29d.png")');
  });
  it('refuses other schemes', () => {
    expect(cssUrl('javascript:alert(1)')).toBeNull();
    expect(cssUrl(undefined)).toBeNull();
  });
});

describe('safeRedirectPath', () => {
  it('keeps same-origin paths', () => {
    expect(safeRedirectPath('/channels?x=1#m')).toBe('/channels?x=1#m');
    expect(safeRedirectPath('/invite/abc')).toBe('/invite/abc');
  });
  it.each([
    'https://evil.example', '//evil.example', '/\\evil.example', '\\\\evil.example', 'javascript:alert(1)', '/\t/evil.example', 'channels', '',
  ])('falls back for %j', raw => {
    expect(safeRedirectPath(raw)).toBe('/channels');
  });
  it('falls back for over-long paths', () => {
    expect(safeRedirectPath(`/${'a'.repeat(600)}`)).toBe('/channels');
  });
  it('falls back for non-strings and honours a custom fallback', () => {
    expect(safeRedirectPath(undefined)).toBe('/channels');
    expect(safeRedirectPath({}, '/login')).toBe('/login');
  });
});

describe('safeMediaUrl', () => {
  it('accepts https and our own (possibly http, local) project only', () => {
    expect(safeMediaUrl('https://cdn.example/e.png', null)).not.toBeNull();
    expect(safeMediaUrl('http://127.0.0.1:54321/storage/v1/object/public/avatars/e.png', 'http://127.0.0.1:54321')).not.toBeNull();
    expect(safeMediaUrl('http://evil.example/e.png', 'http://127.0.0.1:54321')).toBeNull();
    expect(safeMediaUrl('javascript:alert(1)', 'http://127.0.0.1:54321')).toBeNull();
    expect(safeMediaUrl('data:image/svg+xml,<svg/>', null)).toBeNull();
  });
});
