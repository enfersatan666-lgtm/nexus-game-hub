import { describe, expect, it } from 'vitest';
import { classifyEmbed, extractUrls, selectEmbeds, stripCode } from './embedUtils';

describe('stripCode', () => {
  it('removes fenced and inline code', () => {
    expect(stripCode('a ```js\nhttps://x.com\n``` b `https://y.com` c')).not.toMatch(/https/);
    expect(stripCode('before ```unterminated https://x.com')).not.toMatch(/https/);
    expect(stripCode('keep https://z.com')).toContain('https://z.com');
  });
});

describe('extractUrls', () => {
  it('finds urls in order without duplicates', () => {
    expect(extractUrls('see https://a.com/x and http://b.org then https://a.com/x again')).toEqual(['https://a.com/x', 'http://b.org']);
  });
  it('ignores urls inside code', () => {
    expect(extractUrls('`https://a.com` and ```\nhttps://b.com\n``` then https://c.com')).toEqual(['https://c.com']);
  });
  it('ignores <angle bracketed> urls (explicit "no embed")', () => {
    expect(extractUrls('<https://a.com/x> https://b.com')).toEqual(['https://b.com']);
  });
  it('trims trailing punctuation and unbalanced brackets', () => {
    expect(extractUrls('Look: https://a.com/x.')).toEqual(['https://a.com/x']);
    expect(extractUrls('(https://a.com/x)')).toEqual(['https://a.com/x']);
    expect(extractUrls('[doc](https://a.com/x)')).toEqual(['https://a.com/x']);
    expect(extractUrls('https://en.wikipedia.org/wiki/Foo_(bar)')).toEqual(['https://en.wikipedia.org/wiki/Foo_(bar)']);
    expect(extractUrls('wow https://a.com/x!!!')).toEqual(['https://a.com/x']);
  });
  it('only accepts http(s)', () => {
    expect(extractUrls('ftp://a.com javascript:alert(1) mailto:a@b.c')).toEqual([]);
  });
  it('is not fooled by markup-ish text', () => {
    expect(extractUrls('')).toEqual([]);
    expect(extractUrls('no links here')).toEqual([]);
  });
});

describe('classifyEmbed', () => {
  it('direct images and gifs render inline (https only)', () => {
    expect(classifyEmbed('https://x.com/a.PNG?w=1')).toMatchObject({ type: 'image', animated: false });
    expect(classifyEmbed('https://x.com/a.jpeg')).toMatchObject({ type: 'image' });
    expect(classifyEmbed('https://x.com/a.webp')).toMatchObject({ type: 'image' });
    expect(classifyEmbed('https://media.tenor.com/abc/cat.gif')).toMatchObject({ type: 'image', animated: true });
    expect(classifyEmbed('http://x.com/a.png')).toEqual({ type: 'link', url: 'http://x.com/a.png' });
    expect(classifyEmbed('https://x.com/a.png.html')).toEqual({ type: 'link', url: 'https://x.com/a.png.html' });
  });
  it('giphy page links become the direct gif', () => {
    expect(classifyEmbed('https://giphy.com/gifs/funny-cat-3o7TKSjRrfIPjeiVyM')).toMatchObject({
      type: 'image', animated: true, src: 'https://media.giphy.com/media/3o7TKSjRrfIPjeiVyM/giphy.gif',
    });
    expect(classifyEmbed('https://giphy.com/gifs/3o7TKSjRrfIPjeiVyM')).toMatchObject({ src: 'https://media.giphy.com/media/3o7TKSjRrfIPjeiVyM/giphy.gif' });
    expect(classifyEmbed('https://giphy.com/search/cats')).toEqual({ type: 'link', url: 'https://giphy.com/search/cats' });
    expect(classifyEmbed('https://notgiphy.com/gifs/abc12345')).toMatchObject({ type: 'link' });
  });
  it('youtube links become thumbnail cards', () => {
    for (const u of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10', 'https://youtu.be/dQw4w9WgXcQ?si=x', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ',
    ]) {
      expect(classifyEmbed(u), u).toMatchObject({ type: 'youtube', id: 'dQw4w9WgXcQ', thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' });
    }
    expect(classifyEmbed('https://www.youtube.com/watch?v=short')).toMatchObject({ type: 'link' });
    expect(classifyEmbed('https://www.youtube.com/@channel')).toMatchObject({ type: 'link' });
    expect(classifyEmbed('https://evilyoutube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({ type: 'link' });
  });
  it('other pages are link cards; junk is rejected', () => {
    expect(classifyEmbed('https://example.com/article')).toEqual({ type: 'link', url: 'https://example.com/article' });
    expect(classifyEmbed('not a url')).toBeNull();
    expect(classifyEmbed('javascript:alert(1)')).toBeNull();
    expect(classifyEmbed('https://user:pw@example.com/')).toBeNull();
  });
});

describe('selectEmbeds', () => {
  it('keeps at most two, in order', () => {
    const embeds = selectEmbeds('https://a.com https://b.com https://c.com');
    expect(embeds.map(e => e.url)).toEqual(['https://a.com', 'https://b.com']);
  });
  it('skips the message own attachment urls (also with a different query string)', () => {
    const att = ['https://p.supabase.co/storage/v1/object/public/attachments/u/1-a.png'];
    expect(selectEmbeds(`${att[0]}?t=1 https://b.com`, att).map(e => e.url)).toEqual(['https://b.com']);
  });
  it('skips code and can drop link cards only', () => {
    expect(selectEmbeds('`https://a.com`')).toEqual([]);
    expect(selectEmbeds('https://a.com https://x.com/i.png', [], 2, true).map(e => e.type)).toEqual(['image']);
  });
});
