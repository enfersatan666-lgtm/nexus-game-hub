import { describe, it, expect, beforeEach } from 'vitest';
import {
  DIAGNOSTICS_CAPACITY, buildReport, clearEvents, getEvents, pathOfUrl, recordEvent, safePath, scrub,
} from './diagnostics';

describe('scrub', () => {
  it('masks emails', () => {
    expect(scrub('contact john.doe+x@mail.example.com now')).toBe('contact [redacted-email] now');
  });

  it('masks JWT-like tokens', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abcDEF123_-xyz';
    expect(scrub(`token=${jwt}`)).toBe('token=[redacted-token]');
    expect(scrub('aaaaaaaaaaaa.bbbbbbbbbbbb.cccccccccccc')).toBe('[redacted-token]');
  });

  it('masks key prefixes and Bearer credentials', () => {
    expect(scrub('key sb_publishable_AbC123-x')).toBe('key [redacted-key]');
    expect(scrub('sk_live_abcdef123 and sk_test_zzz and sk_zzz9')).toBe('[redacted-key] and [redacted-key] and [redacted-key]');
    expect(scrub('whsec_abc123XYZ')).toBe('[redacted-key]');
    expect(scrub('Authorization: Bearer abc.def-ghi_123')).toBe('Authorization: Bearer [redacted]');
  });

  it('keeps uuids and ordinary text', () => {
    const text = 'channel 3f2504e0-4f89-11d3-9a0c-0305e82c3301 failed at index.js:12';
    expect(scrub(text)).toBe(text);
  });
});

describe('paths', () => {
  it('drops query, hash and invite codes', () => {
    expect(safePath('/channels?x=1#h')).toBe('/channels');
    expect(safePath('/invite/SECRET123')).toBe('/invite/[code]');
    expect(pathOfUrl('https://x.supabase.co/rest/v1/messages?select=*&channel_id=eq.1#z')).toBe('/rest/v1/messages');
    expect(pathOfUrl('/rest/v1/profiles?id=eq.9')).toBe('/rest/v1/profiles');
  });
});

describe('ring buffer', () => {
  beforeEach(() => clearEvents());

  it('keeps the last 100 events in order', () => {
    for (let i = 0; i < DIAGNOSTICS_CAPACITY + 25; i++) recordEvent('console', `event ${i}`, i);
    const events = getEvents();
    expect(events).toHaveLength(DIAGNOSTICS_CAPACITY);
    expect(events[0].message).toBe('event 25');
    expect(events[events.length - 1].message).toBe(`event ${DIAGNOSTICS_CAPACITY + 24}`);
  });

  it('scrubs and truncates messages when recording', () => {
    recordEvent('error', 'failed for a@b.co ' + 'x'.repeat(2000));
    const [ev] = getEvents();
    expect(ev.message).not.toContain('a@b.co');
    expect(ev.message.length).toBeLessThanOrEqual(500);
  });

  it('returns a copy, not the live buffer', () => {
    recordEvent('error', 'one');
    (getEvents() as unknown[]).length = 0;
    expect(getEvents()).toHaveLength(1);
  });
});

describe('buildReport', () => {
  beforeEach(() => clearEvents());

  it('contains the context and scrubs everything', () => {
    recordEvent('request', 'GET /rest/v1/messages -> 500', Date.UTC(2026, 0, 1));
    const report = buildReport({
      userAgent: 'UA/1.0 (mail me bob@example.com)',
      viewport: '1300x850',
      online: false,
      locale: 'en-US',
      path: '/invite/CODE9?token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.sig12345678',
      now: new Date(Date.UTC(2026, 0, 2)),
    });
    expect(report).toContain('App version:');
    expect(report).toContain('Viewport: 1300x850');
    expect(report).toContain('Online: no');
    expect(report).toContain('Locale: en-US');
    expect(report).toContain('Route: /invite/[code]');
    expect(report).toContain('[request] GET /rest/v1/messages -> 500');
    expect(report).not.toContain('bob@example.com');
    expect(report).not.toContain('eyJ');
    expect(report).not.toContain('CODE9');
  });

  it('says so when there are no events', () => {
    expect(buildReport({ now: new Date(0) })).toContain('(none)');
  });
});
