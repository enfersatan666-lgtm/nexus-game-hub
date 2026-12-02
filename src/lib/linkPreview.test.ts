import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  charsetFromContentType, charsetFromHtml, checkUrl, cleanText, decodeEntities, isBlockedHostname, isBlockedIp,
  isCacheFresh, isHtmlContentType, normalizeUrl, parseHtmlMeta, parseIPv4Loose, parseIPv6, resolveRedirect,
  sha256Hex, DESCRIPTION_MAX, TITLE_MAX, PREVIEW_TTL_MS, NEGATIVE_TTL_MS,
} from './linkPreview';

describe('shared source', () => {
  it('src/lib/linkPreview.ts is a byte-identical copy of the Edge Function core', () => {
    const a = readFileSync(path.resolve(__dirname, 'linkPreview.ts'));
    const b = readFileSync(path.resolve(__dirname, '../../supabase/functions/link-preview/core.ts'));
    expect(a.equals(b)).toBe(true);
  });
  it('has no imports (runs in Deno and vitest)', () => {
    const src = readFileSync(path.resolve(__dirname, 'linkPreview.ts'), 'utf8');
    expect(/^\s*import\s/m.test(src)).toBe(false);
    expect(src.includes('Deno.')).toBe(false);
  });
});

describe('parseIPv4Loose', () => {
  it('parses dotted, decimal, hex, octal and short forms', () => {
    expect(parseIPv4Loose('127.0.0.1')).toEqual([127, 0, 0, 1]);
    expect(parseIPv4Loose('2130706433')).toEqual([127, 0, 0, 1]);
    expect(parseIPv4Loose('0x7f000001')).toEqual([127, 0, 0, 1]);
    expect(parseIPv4Loose('0177.0.0.1')).toEqual([127, 0, 0, 1]);
    expect(parseIPv4Loose('127.1')).toEqual([127, 0, 0, 1]);
    expect(parseIPv4Loose('0x7f.0x0.0x0.0x1')).toEqual([127, 0, 0, 1]);
    expect(parseIPv4Loose('1.2.3.4')).toEqual([1, 2, 3, 4]);
  });
  it('rejects garbage and overflow', () => {
    expect(parseIPv4Loose('256.1.1.1')).toBeNull();
    expect(parseIPv4Loose('4294967296')).toBeNull();
    expect(parseIPv4Loose('1.2.3.4.5')).toBeNull();
    expect(parseIPv4Loose('08.1.1.1')).toBeNull();
    expect(parseIPv4Loose('example.com')).toBeNull();
    expect(parseIPv4Loose('')).toBeNull();
  });
});

describe('parseIPv6', () => {
  it('expands compressed forms and IPv4 tails', () => {
    expect(parseIPv6('::1')).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIPv6('::')).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(parseIPv6('2001:db8::8:800:200c:417a')).toEqual([0x2001, 0xdb8, 0, 0, 8, 0x800, 0x200c, 0x417a]);
    expect(parseIPv6('::ffff:127.0.0.1')).toEqual([0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]);
  });
  it('rejects malformed input and zones', () => {
    expect(parseIPv6('1::2::3')).toBeNull();
    expect(parseIPv6('fe80::1%eth0')).toBeNull();
    expect(parseIPv6('12345::')).toBeNull();
    expect(parseIPv6('1:2:3:4:5:6:7:8:9')).toBeNull();
    expect(parseIPv6('example')).toBeNull();
  });
});

describe('isBlockedIp (DNS answers)', () => {
  const blocked = [
    '127.0.0.1', '127.255.255.254', '10.0.0.1', '10.255.255.255', '172.16.0.1', '172.31.255.255', '192.168.1.1',
    '169.254.169.254', '169.254.0.1', '100.64.0.1', '100.127.255.255', '0.0.0.0', '0.1.2.3', '224.0.0.1',
    '239.255.255.255', '255.255.255.255', '240.0.0.1', '192.0.0.1', '198.18.0.1', '::1', '::', 'fc00::1',
    'fd12:3456::1', 'fe80::1', 'febf::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1',
    '::ffff:169.254.169.254', '64:ff9b::7f00:1', '2002:7f00:1::1', '2001:db8::1', '[::1]',
  ];
  it.each(blocked)('blocks %s', ip => expect(isBlockedIp(ip)).toBe(true));

  const allowed = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.15.255.255', '172.32.0.1', '100.63.255.255', '100.128.0.1',
    '169.253.1.1', '11.0.0.1', '2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8'];
  it.each(allowed)('allows %s', ip => expect(isBlockedIp(ip)).toBe(false));

  it('treats unparseable answers as blocked', () => {
    expect(isBlockedIp('not-an-ip')).toBe(true);
    expect(isBlockedIp('')).toBe(true);
  });
});

describe('isBlockedHostname', () => {
  const blocked = [
    'localhost', 'LOCALHOST', 'localhost.', 'localhost..', 'foo.localhost', 'a.b.localhost.', 'printer.local', 'db.internal',
    'metadata.google.internal', 'metadata', 'intranet', 'router.lan', 'x.localdomain', 'host.home.arpa',
    '127.0.0.1', '127.1', '2130706433', '0x7f000001', '0177.0.0.1', '0x7f.0.0.1', '017700000001', '127.0.0.1.',
    '10.1.2.3', '192.168.0.1', '169.254.169.254', '0xa9fea9fe', '2852039166', '100.64.0.1', '0.0.0.0', '0',
    '999999999999', '1.2.3.4.5', '[::1]', '[::ffff:127.0.0.1]', '[::ffff:7f00:1]', '[fe80::1]', '[fc00::1]',
    '[0:0:0:0:0:0:0:1]', '', 'a..b.com', 'exa mple.com', 'evil.com:80',
  ];
  it.each(blocked)('blocks %j', h => expect(isBlockedHostname(h)).toBe(true));

  const allowed = ['example.com', 'www.example.co.uk', 'sub-domain.example.org', 'example.com.', 'xn--nxasmq6b.example', '8.8.8.8', '[2606:4700:4700::1111]'];
  it.each(allowed)('allows %j', h => expect(isBlockedHostname(h)).toBe(false));
});

describe('checkUrl / normalizeUrl', () => {
  it('accepts plain public http(s) urls and normalizes them', () => {
    expect(normalizeUrl('https://Example.COM/Path?q=1#frag')).toBe('https://example.com/Path?q=1');
    expect(normalizeUrl('  http://example.com  ')).toBe('http://example.com/');
    expect(normalizeUrl('https://example.com.')).toBe('https://example.com/');
    expect(normalizeUrl('https://example.com:443/x')).toBe('https://example.com/x');
    expect(normalizeUrl('http://example.com:80/x')).toBe('http://example.com/x');
    expect(normalizeUrl('https://example.com:80/x')).toContain('example.com');
  });

  it('refuses other schemes', () => {
    for (const u of ['ftp://example.com/', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,hi', 'gopher://example.com', '//example.com', 'example.com']) {
      expect(normalizeUrl(u)).toBeNull();
    }
  });

  it('refuses ports other than 80 / 443', () => {
    for (const u of ['http://example.com:8080/', 'https://example.com:8443/', 'http://example.com:22/', 'https://example.com:6379/']) {
      expect(checkUrl(u)).toEqual({ ok: false, reason: 'bad_port' });
    }
  });

  it('refuses userinfo tricks', () => {
    expect(checkUrl('http://good.com@127.0.0.1/').ok).toBe(false);
    expect(checkUrl('https://good.com@evil.com/').ok).toBe(false);
    expect(checkUrl('https://user:pw@example.com/')).toEqual({ ok: false, reason: 'credentials' });
    expect(checkUrl('http://127.0.0.1#@good.com/').ok).toBe(false);
    // WHATWG: a backslash is a slash, so the host is good.com (public) and "@127.0.0.1/" is just path
    expect(checkUrl('http://good.com\\@127.0.0.1/')).toMatchObject({ ok: true, hostname: 'good.com' });
    expect(checkUrl('http://good.com%2f@127.0.0.1/').ok).toBe(false);
  });

  it('refuses private hosts in every notation', () => {
    for (const u of [
      'http://127.0.0.1/', 'http://localhost/', 'http://LocalHost./', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/',
      'http://2130706433/', 'http://0x7f000001/', 'http://0177.0.0.1/', 'http://127.1/', 'http://0/', 'http://0.0.0.0/',
      'http://169.254.169.254/latest/meta-data/', 'http://[fd00::1]/', 'http://10.0.0.1/', 'http://192.168.1.1:80/',
      'http://172.16.0.1/', 'http://100.64.0.1/', 'http://foo.localhost/', 'http://metadata.google.internal/',
      'https://localhost:443/', 'http://[::ffff:a9fe:a9fe]/', 'http://3232235777/', 'http://0xc0.0xa8.1.1/',
    ]) {
      expect(checkUrl(u).ok, u).toBe(false);
    }
  });

  it('refuses unparseable, control-character and oversized input', () => {
    expect(checkUrl('http://')).toEqual({ ok: false, reason: 'unparseable' });
    expect(checkUrl('http://exa mple.com/')).toEqual({ ok: false, reason: 'bad_chars' });
    expect(checkUrl('http://example.com/\n')).toMatchObject({ ok: true }); // trimmed
    expect(checkUrl('http://example.com/a\nb')).toEqual({ ok: false, reason: 'bad_chars' });
    expect(checkUrl(`https://example.com/${'a'.repeat(2100)}`)).toEqual({ ok: false, reason: 'bad_length' });
    expect(checkUrl(undefined)).toEqual({ ok: false, reason: 'not_a_string' });
    expect(checkUrl(42)).toEqual({ ok: false, reason: 'not_a_string' });
  });

  it('is stable: same page, same key', () => {
    expect(normalizeUrl('https://EXAMPLE.com/a#x')).toBe(normalizeUrl('https://example.com./a#y'));
  });
});

describe('resolveRedirect', () => {
  it('resolves relative locations and re-validates the target', () => {
    expect(resolveRedirect('https://example.com/a/b', '/c')).toMatchObject({ ok: true, url: 'https://example.com/c' });
    expect(resolveRedirect('https://example.com/a/b', 'https://other.org/x#y')).toMatchObject({ ok: true, url: 'https://other.org/x' });
  });
  it('blocks redirects into private space or other schemes / ports', () => {
    expect(resolveRedirect('https://example.com/', 'http://169.254.169.254/latest/meta-data').ok).toBe(false);
    expect(resolveRedirect('https://example.com/', 'http://localhost/admin').ok).toBe(false);
    expect(resolveRedirect('https://example.com/', '//127.0.0.1/').ok).toBe(false);
    expect(resolveRedirect('https://example.com/', 'file:///etc/passwd').ok).toBe(false);
    expect(resolveRedirect('https://example.com/', 'https://example.com:8443/').ok).toBe(false);
    expect(resolveRedirect('https://example.com/', 'http://[::1]/').ok).toBe(false);
  });
});

describe('content type / charset / cache', () => {
  it('accepts only text/html', () => {
    expect(isHtmlContentType('text/html')).toBe(true);
    expect(isHtmlContentType('text/html; charset=utf-8')).toBe(true);
    expect(isHtmlContentType('TEXT/HTML;charset=UTF-8')).toBe(true);
    expect(isHtmlContentType('application/json')).toBe(false);
    expect(isHtmlContentType('image/png')).toBe(false);
    expect(isHtmlContentType('text/htmlx')).toBe(false);
    expect(isHtmlContentType(null)).toBe(false);
  });
  it('reads charsets', () => {
    expect(charsetFromContentType('text/html; charset="ISO-8859-1"')).toBe('iso-8859-1');
    expect(charsetFromContentType('text/html')).toBeNull();
    expect(charsetFromHtml('<html><head><meta charset="windows-1252">')).toBe('windows-1252');
    expect(charsetFromHtml('<meta http-equiv="Content-Type" content="text/html; charset=utf-8">')).toBe('utf-8');
  });
  it('expires entries (negative ones sooner)', () => {
    const now = Date.parse('2026-01-02T00:00:00Z');
    expect(isCacheFresh(now - PREVIEW_TTL_MS + 1000, true, now)).toBe(true);
    expect(isCacheFresh(now - PREVIEW_TTL_MS - 1000, true, now)).toBe(false);
    expect(isCacheFresh(now - NEGATIVE_TTL_MS + 1000, false, now)).toBe(true);
    expect(isCacheFresh(now - NEGATIVE_TTL_MS - 1000, false, now)).toBe(false);
    expect(isCacheFresh('garbage', true, now)).toBe(false);
  });
  it('hashes with sha256', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('decodeEntities / cleanText', () => {
  it('decodes named, decimal and hex entities in one pass', () => {
    expect(decodeEntities('Tom &amp; Jerry &lt;3 &quot;hi&quot; &#39;x&#39; &#x1F600; &hellip;')).toBe('Tom & Jerry <3 "hi" \'x\' \u{1F600} …');
    expect(decodeEntities('&amp;lt;')).toBe('&lt;');
    expect(decodeEntities('&unknownentity; &')).toBe('&unknownentity; &');
  });
  it('drops invalid numeric entities', () => {
    expect(decodeEntities('a&#0;b&#xD800;c&#1114112;d')).toBe('abcd');
  });
  it('collapses whitespace, strips control / bidi characters and truncates', () => {
    expect(cleanText('  a \n\t b\u202e\u200b  ', 50)).toBe('a b');
    expect(cleanText('', 10)).toBeNull();
    expect(cleanText('   ', 10)).toBeNull();
    const long = cleanText('x'.repeat(500), TITLE_MAX) as string;
    expect(Array.from(long)).toHaveLength(TITLE_MAX);
    expect(long.endsWith('…')).toBe(true);
    expect(Array.from(cleanText('y'.repeat(500), DESCRIPTION_MAX) as string)).toHaveLength(DESCRIPTION_MAX);
  });
});

describe('parseHtmlMeta', () => {
  const base = 'https://example.com/post/1';

  it('reads Open Graph tags', () => {
    const html = `<!doctype html><html><head>
      <title>Fallback title</title>
      <meta property="og:title" content="OG &amp; Title">
      <meta property="og:description" content='A "quoted" description'>
      <meta property="og:image" content="https://cdn.example.com/i.png">
      <meta property="og:site_name" content="Example">
    </head><body>hi</body></html>`;
    expect(parseHtmlMeta(html, base)).toEqual({
      title: 'OG & Title',
      description: 'A "quoted" description',
      image_url: 'https://cdn.example.com/i.png',
      site_name: 'Example',
    });
  });

  it('falls back to twitter:*, name=description and <title>', () => {
    const html = `<head><title> Plain
      title </title><meta name="description" content="meta desc"><meta name="twitter:image" content="https://i.example.com/t.jpg"></head>`;
    expect(parseHtmlMeta(html, base)).toEqual({
      title: 'Plain title', description: 'meta desc', image_url: 'https://i.example.com/t.jpg', site_name: 'example.com',
    });
    const tw = `<meta name="twitter:title" content="TW"><meta name="twitter:description" content="TWD">`;
    expect(parseHtmlMeta(tw, 'https://www.example.com/')).toMatchObject({ title: 'TW', description: 'TWD', site_name: 'example.com' });
  });

  it('is tolerant: attribute order, unquoted, self-closing, uppercase, content before property', () => {
    const html = `<META CONTENT="Shouty" PROPERTY="og:title"/><meta content=bare property=og:site_name><meta content="d" name="og:description" />`;
    expect(parseHtmlMeta(html, base)).toMatchObject({ title: 'Shouty', site_name: 'bare', description: 'd' });
  });

  it('keeps the first occurrence and ignores comments, scripts and styles', () => {
    const html = `<!-- <meta property="og:title" content="commented"> -->
      <script>var s = '<meta property="og:title" content="from script">';</script>
      <style>/* <meta property="og:title" content="from style"> */</style>
      <meta property="og:title" content="first"><meta property="og:title" content="second">`;
    expect(parseHtmlMeta(html, base)?.title).toBe('first');
  });

  it('resolves relative image urls and keeps only https images', () => {
    expect(parseHtmlMeta('<meta property="og:title" content="t"><meta property="og:image" content="/img/a.png">', base)?.image_url)
      .toBe('https://example.com/img/a.png');
    expect(parseHtmlMeta('<meta property="og:title" content="t"><meta property="og:image" content="img/a.png">', base)?.image_url)
      .toBe('https://example.com/post/img/a.png');
    expect(parseHtmlMeta('<meta property="og:title" content="t"><meta property="og:image" content="//cdn.example.com/a.png">', base)?.image_url)
      .toBe('https://cdn.example.com/a.png');
    for (const bad of ['http://example.com/a.png', 'data:image/png;base64,AAAA', 'javascript:alert(1)', 'https://localhost/a.png',
      'https://127.0.0.1/a.png', 'https://user:pw@example.com/a.png', 'ftp://example.com/a.png']) {
      expect(parseHtmlMeta(`<meta property="og:title" content="t"><meta property="og:image" content="${bad}">`, base)?.image_url, bad).toBeNull();
    }
    expect(parseHtmlMeta('<meta property="og:title" content="t"><meta property="og:image" content="/a.png?x=1&amp;y=2">', base)?.image_url)
      .toBe('https://example.com/a.png?x=1&y=2');
  });

  it('prefers og:image:secure_url', () => {
    const html = '<meta property="og:title" content="t"><meta property="og:image" content="http://a.com/1.png"><meta property="og:image:secure_url" content="https://a.com/2.png">';
    expect(parseHtmlMeta(html, base)?.image_url).toBe('https://a.com/2.png');
  });

  it('truncates long fields', () => {
    const html = `<meta property="og:title" content="${'t'.repeat(400)}"><meta property="og:description" content="${'d'.repeat(900)}">`;
    const p = parseHtmlMeta(html, base)!;
    expect(Array.from(p.title!).length).toBe(TITLE_MAX);
    expect(Array.from(p.description!).length).toBe(DESCRIPTION_MAX);
  });

  it('returns null when nothing useful is found', () => {
    expect(parseHtmlMeta('<html><body>nothing</body></html>', base)).toBeNull();
    expect(parseHtmlMeta('', base)).toBeNull();
    expect(parseHtmlMeta('<meta property="og:site_name" content="Only">', base)).toBeNull();
  });

  it('does not execute or keep markup in text', () => {
    const p = parseHtmlMeta('<meta property="og:title" content="&lt;script&gt;alert(1)&lt;/script&gt;">', base)!;
    expect(p.title).toBe('<script>alert(1)</script>'); // plain text; React escapes it on render
  });

  it('survives hostile, unterminated and huge markup quickly', () => {
    const started = Date.now();
    parseHtmlMeta(`<meta "${'<meta "'.repeat(100_000)}`, base);
    parseHtmlMeta(`<title>${'<'.repeat(200_000)}`, base);
    parseHtmlMeta(`${'<script>'.repeat(20_000)}`, base);
    parseHtmlMeta(`<meta property="og:title" content="${'x'.repeat(900_000)}`, base);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
