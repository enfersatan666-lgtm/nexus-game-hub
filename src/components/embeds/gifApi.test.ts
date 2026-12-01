import { describe, expect, it } from 'vitest';
import { buildGifUrl, getGifConfig, parseGifResponse } from './gifApi';

describe('getGifConfig', () => {
  it('is null without a key (button hidden)', () => {
    expect(getGifConfig({})).toBeNull();
    expect(getGifConfig({ VITE_GIPHY_API_KEY: '  ', VITE_TENOR_API_KEY: '' })).toBeNull();
  });
  it('picks giphy first, then tenor', () => {
    expect(getGifConfig({ VITE_GIPHY_API_KEY: 'g', VITE_TENOR_API_KEY: 't' })).toEqual({ provider: 'giphy', key: 'g' });
    expect(getGifConfig({ VITE_TENOR_API_KEY: 't' })).toEqual({ provider: 'tenor', key: 't' });
  });
});

describe('buildGifUrl', () => {
  it('uses trending / featured without a query and search with one', () => {
    expect(buildGifUrl({ provider: 'giphy', key: 'k' }, '')).toContain('/v1/gifs/trending?');
    expect(buildGifUrl({ provider: 'giphy', key: 'k' }, ' cats ')).toContain('/v1/gifs/search?');
    expect(buildGifUrl({ provider: 'giphy', key: 'k' }, ' cats ')).toContain('q=cats');
    expect(buildGifUrl({ provider: 'tenor', key: 'k' }, '')).toContain('/v2/featured?');
    expect(buildGifUrl({ provider: 'tenor', key: 'k' }, 'a&b=c')).toContain('q=a%26b%3Dc');
  });
});

describe('parseGifResponse', () => {
  it('parses giphy', () => {
    const body = { data: [{ id: 'abc', title: 'Cat', images: { original: { url: 'https://media.giphy.com/o.gif' }, fixed_width_small: { url: 'https://media.giphy.com/s.gif', width: '100', height: '80' } } }, { id: 'bad', images: {} }] };
    expect(parseGifResponse('giphy', body)).toEqual([{ id: 'abc', preview: 'https://media.giphy.com/s.gif', url: 'https://media.giphy.com/o.gif', width: 100, height: 80, title: 'Cat' }]);
  });
  it('parses tenor and drops non-https results', () => {
    const body = { results: [
      { id: '1', content_description: 'Dog', media_formats: { gif: { url: 'https://media.tenor.com/a.gif' }, tinygif: { url: 'https://media.tenor.com/b.gif', dims: [120, 90] } } },
      { id: '2', media_formats: { gif: { url: 'http://media.tenor.com/a.gif' } } },
    ] };
    expect(parseGifResponse('tenor', body)).toEqual([{ id: '1', preview: 'https://media.tenor.com/b.gif', url: 'https://media.tenor.com/a.gif', width: 120, height: 90, title: 'Dog' }]);
  });
  it('tolerates garbage', () => {
    expect(parseGifResponse('giphy', null)).toEqual([]);
    expect(parseGifResponse('tenor', { results: 'x' })).toEqual([]);
  });
});
