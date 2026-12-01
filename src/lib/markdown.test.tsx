import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { parseMarkdown, renderMarkdown, isSafeUrl } from './markdown';

const html = (s: string, highlight?: string) =>
  render(<div>{renderMarkdown(s, { highlight })}</div>).container.firstElementChild!;

describe('parseMarkdown', () => {
  it('parses bold, italic and inline code', () => {
    expect(parseMarkdown('a **b** *c* `d`').map(n => n.type)).toEqual(['text', 'bold', 'text', 'italic', 'text', 'code']);
  });
  it('supports nesting italic in bold', () => {
    const [n] = parseMarkdown('**x *y* z**');
    expect(n.type).toBe('bold');
  });
  it('leaves unmatched markers as text', () => {
    expect(parseMarkdown('2 * 3 and **oops')).toEqual([{ type: 'text', value: '2 * 3 and **oops' }]);
  });
  it('does not parse markup inside code', () => {
    const [n] = parseMarkdown('`**no**`');
    expect(n).toEqual({ type: 'code', value: '**no**' });
  });
  it('parses fenced code blocks with language and strips adjoining newlines', () => {
    const nodes = parseMarkdown('before\n```ts\nconst a = 1;\n```\nafter');
    expect(nodes.map(n => n.type)).toEqual(['text', 'codeblock', 'text']);
    expect(nodes[0]).toEqual({ type: 'text', value: 'before' });
    expect(nodes[1]).toEqual({ type: 'codeblock', value: 'const a = 1;', lang: 'ts' });
    expect(nodes[2]).toEqual({ type: 'text', value: 'after' });
  });
});

describe('links', () => {
  it('detects URLs and strips trailing punctuation', () => {
    const el = html('see https://example.com/a?b=1, ok');
    const a = el.querySelector('a')!;
    expect(a.getAttribute('href')).toBe('https://example.com/a?b=1');
    expect(a.getAttribute('rel')).toContain('noopener');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(el.textContent).toBe('see https://example.com/a?b=1, ok');
  });
  it('only allows http(s)', () => {
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('https://x.io')).toBe(true);
    expect(html('javascript:alert(1)').querySelector('a')).toBeNull();
  });
});

describe('renderMarkdown safety', () => {
  it('never renders raw HTML', () => {
    const el = html('<img src=x onerror=alert(1)> <script>alert(1)</script>');
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('script')).toBeNull();
    expect(el.textContent).toContain('<script>alert(1)</script>');
  });
  it('renders expected elements', () => {
    const el = html('**b** *i* `c`\n```\nblock\n```');
    expect(el.querySelector('strong')?.textContent).toBe('b');
    expect(el.querySelector('em')?.textContent).toBe('i');
    expect(el.querySelectorAll('code').length).toBe(2);
    expect(el.querySelector('pre')?.textContent).toBe('block');
  });
  it('highlights search matches case-insensitively', () => {
    const marks = html('Hello hello', 'HELLO').querySelectorAll('mark');
    expect(marks.length).toBe(2);
  });
});

describe('custom emojis', () => {
  const emojis = new Map([['pepe', 'https://cdn.test/pepe.png'], ['blob_ok', 'https://cdn.test/ok.gif']]);
  const htmlE = (s: string) => render(<div>{renderMarkdown(s, { emojis })}</div>).container.firstElementChild!;

  it('turns known :name: into emoji nodes', () => {
    const nodes = parseMarkdown('hi :pepe: there', emojis);
    expect(nodes.map(n => n.type)).toEqual(['text', 'emoji', 'text']);
    expect(nodes[1]).toEqual({ type: 'emoji', name: 'pepe', url: 'https://cdn.test/pepe.png' });
  });
  it('leaves unknown names and everything without a map as text', () => {
    expect(parseMarkdown(':nope:', emojis)).toEqual([{ type: 'text', value: ':nope:' }]);
    expect(parseMarkdown(':pepe:')).toEqual([{ type: 'text', value: ':pepe:' }]);
  });
  it('does not render emojis inside code', () => {
    expect(htmlE('`:pepe:`').querySelector('img')).toBeNull();
  });
  it('renders an <img> with h-6 w-6 and no raw HTML injection', () => {
    const el = htmlE('a :pepe: b');
    const img = el.querySelector('img')!;
    expect(img.className).toContain('h-6');
    expect(img.className).toContain('w-6');
    expect(img.getAttribute('src')).toBe('https://cdn.test/pepe.png');
    expect(img.getAttribute('alt')).toBe(':pepe:');
  });
  it('renders emoji-only messages bigger', () => {
    const el = htmlE(':pepe: :blob_ok:');
    expect(el.querySelectorAll('img')).toHaveLength(2);
    expect(el.querySelector('img')!.className).toContain('h-10');
  });
  it('renders unicode emoji-only messages bigger, but not mixed text', () => {
    expect(html('🔥🔥').querySelector('span')?.className).toContain('text-[2rem]');
    expect(html('hello 🔥').querySelector('span')).toBeNull();
  });
  it('works inside bold', () => {
    expect(htmlE('**:pepe: hi**').querySelector('strong img')).not.toBeNull();
  });
});
