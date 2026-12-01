import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_MAX, isValidAccent, knownBadges, linkHost, normalizeAccent, normalizeActivity, normalizeLinkUrl,
  parseStoredLinks, safeAccent, validateLinkDrafts,
} from './profileLinks';

describe('accent colour', () => {
  it('validates #rrggbb only', () => {
    expect(isValidAccent('#2ee6d0')).toBe(true);
    expect(isValidAccent('#2EE6D0')).toBe(true);
    for (const bad of ['2ee6d0', '#2ee6d', '#2ee6d0f', '#gggggg', '', null, 12]) expect(isValidAccent(bad)).toBe(false);
  });
  it('normalises user input', () => {
    expect(normalizeAccent(' 2EE6D0 ')).toBe('#2ee6d0');
    expect(normalizeAccent('#ABCDEF')).toBe('#abcdef');
    expect(normalizeAccent('#abc')).toBeNull();
    expect(normalizeAccent('')).toBeNull();
    expect(safeAccent('red')).toBeNull();
  });
});

describe('normalizeLinkUrl', () => {
  it('adds https and canonicalises', () => {
    expect(normalizeLinkUrl('example.com/me')).toBe('https://example.com/me');
    expect(normalizeLinkUrl(' https://Example.com ')).toBe('https://example.com/');
    expect(normalizeLinkUrl('example.com:8443/x')).toBe('https://example.com:8443/x');
  });
  it('refuses unsafe or malformed addresses', () => {
    for (const bad of [
      'http://example.com', 'javascript:alert(1)', 'data:text/html,hi', 'ftp://example.com', 'mailto:a@b.co',
      'https://user:pw@example.com', 'localhost', 'https://localhost', 'not a url', '', 'https://', `https://example.com/${'a'.repeat(300)}`,
    ]) expect(normalizeLinkUrl(bad)).toBeNull();
  });
});

describe('validateLinkDrafts', () => {
  it('drops empty rows, defaults the label to the host and trims labels', () => {
    const r = validateLinkDrafts([{ label: '', url: '' }, { label: '  My   site ', url: 'example.com' }, { label: '', url: 'https://www.twitch.tv/me' }]);
    expect(r.error).toBeNull();
    expect(r.links).toEqual([{ label: 'My site', url: 'https://example.com/' }, { label: 'twitch.tv', url: 'https://www.twitch.tv/me' }]);
  });
  it('reports the first bad row and caps at 4', () => {
    expect(validateLinkDrafts([{ label: 'x', url: 'http://a.com' }]).error).toMatch(/Link 1/);
    const five = Array.from({ length: 5 }, (_, i) => ({ label: `l${i}`, url: `a${i}.com` }));
    expect(validateLinkDrafts(five).error).toMatch(/up to 4/);
  });
  it('truncates long labels to 32', () => {
    expect(validateLinkDrafts([{ label: 'x'.repeat(50), url: 'a.com' }]).links[0].label).toHaveLength(32);
  });
});

describe('parseStoredLinks / linkHost', () => {
  it('ignores malformed entries and non-https urls', () => {
    const out = parseStoredLinks([{ label: 'ok', url: 'https://a.com' }, { label: 'bad', url: 'javascript:1' }, null, 'x', { url: 5 }]);
    expect(out).toEqual([{ label: 'ok', url: 'https://a.com/' }]);
    expect(parseStoredLinks('nope')).toEqual([]);
    expect(parseStoredLinks(Array.from({ length: 9 }, (_, i) => ({ label: 'l', url: `https://a${i}.com` })))).toHaveLength(4);
  });
  it('strips www from host', () => expect(linkHost('https://www.a.com/x')).toBe('a.com'));
});

describe('normalizeActivity', () => {
  it('trims, collapses and caps', () => {
    expect(normalizeActivity('  Playing   Valorant ')).toBe('Playing Valorant');
    expect(normalizeActivity('   ')).toBeNull();
    expect(normalizeActivity(null)).toBeNull();
    expect(normalizeActivity('a'.repeat(100))).toHaveLength(ACTIVITY_MAX);
    expect(normalizeActivity('a\u0000b\nc')).toBe('a b c');
  });
});

describe('knownBadges', () => {
  it('keeps known keys, ignores unknown, dedupes, stable order', () => {
    expect(knownBadges(['pro', 'wat', 'founder', 'pro', 3])).toEqual(['founder', 'pro']);
    expect(knownBadges(null)).toEqual([]);
  });
});
