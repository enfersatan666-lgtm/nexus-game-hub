import { describe, expect, it } from 'vitest';
import { parseMarkdown, renderMarkdown } from '@/lib/markdown';
import { parseMarkdown as parseLegal } from '@/lib/legal';
import { extractMentions, findMentionQuery, tokenizeMentions, tokensToDisplay } from '@/lib/mentions';
import { extractUrls, selectEmbeds } from '@/components/embeds/embedUtils';
import { sanitizeBody } from '@/lib/notifications';
import { scrub } from '@/lib/diagnostics';
import { parseHtmlMeta, scanHead } from '@/lib/linkPreview';

/**
 * ReDoS / algorithmic-complexity guard: hostile input of 100k characters must be processed in well under a second
 * (a quadratic parser would need minutes). Budgets are generous so the suite stays stable on slow CI machines.
 */
const N = 100_000;
const BUDGET_MS = 1500;

const UUID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const inputs: Record<string, string> = {
  stars: '*'.repeat(N),
  starWords: '*a '.repeat(N / 3),
  doubleStars: '**'.repeat(N / 2),
  starsThenText: `${'*'.repeat(N / 2)}x${'*'.repeat(N / 2 - 1)}`,
  backticks: '`'.repeat(N),
  backtickNewlines: '`\n'.repeat(N / 2),
  fences: '```'.repeat(N / 3),
  fenceOpen: `\`\`\`${'a'.repeat(N)}`,
  lt: '<'.repeat(N),
  ltAt: '<@'.repeat(N / 2),
  ltAmpAt: '<@&'.repeat(N / 3),
  halfToken: `<@${UUID.slice(0, -1)}`.repeat(N / 40),
  at: '@'.repeat(N),
  everyone: '@everyone'.repeat(N / 9),
  colons: ':'.repeat(N),
  colonNames: ':abc'.repeat(N / 4),
  brackets: '['.repeat(N),
  bracketsMix: '[a](' .repeat(N / 4),
  nestedParens: `${'('.repeat(N / 2)}${')'.repeat(N / 2)}`,
  underscores: ' _'.repeat(N / 2),
  tildes: '~~'.repeat(N / 2),
  http: 'http://'.repeat(N / 7),
  httpLong: `https://${'a'.repeat(N)}`,
  urlBrackets: `https://a.com/${'('.repeat(N / 2)}${')'.repeat(N / 2)}`,
  trailing: `https://a.com/${'.'.repeat(N)}`,
  hashes: '# '.repeat(N / 2),
  quotes: '> '.repeat(N / 2),
  list: '- a\n'.repeat(N / 4),
  backslashes: '\\'.repeat(N),
  spaces: ' '.repeat(N),
  newlines: '\n'.repeat(N),
  emails: 'a@'.repeat(N / 2),
  dots: 'a.'.repeat(N / 2),
  jwtish: 'a.'.repeat(N / 2) + 'b',
  longWord: 'a'.repeat(N),
  htmlLt: '<a '.repeat(N / 3),
  htmlMeta: '<meta '.repeat(N / 6),
  htmlQuote: `<meta content="${'a'.repeat(N)}`,
  htmlComment: '<!--'.repeat(N / 4),
};

const time = (fn: () => unknown): number => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};

describe('hostile input stays linear (100k characters)', () => {
  for (const [name, text] of Object.entries(inputs)) {
    it(`markdown: ${name}`, () => {
      expect(time(() => parseMarkdown(text))).toBeLessThan(BUDGET_MS);
    });
    it(`render: ${name}`, () => {
      expect(time(() => renderMarkdown(text))).toBeLessThan(BUDGET_MS * 3);
    });
    it(`legal markdown: ${name}`, () => {
      expect(time(() => parseLegal(text))).toBeLessThan(BUDGET_MS);
    });
    it(`mentions: ${name}`, () => {
      expect(time(() => { tokenizeMentions(text); extractMentions(text); findMentionQuery(text, text.length); tokensToDisplay(text, { user: () => undefined, role: () => undefined }); })).toBeLessThan(BUDGET_MS);
    });
    it(`embeds: ${name}`, () => {
      expect(time(() => { extractUrls(text); selectEmbeds(text); })).toBeLessThan(BUDGET_MS);
    });
    it(`notification body: ${name}`, () => {
      expect(time(() => sanitizeBody(text))).toBeLessThan(BUDGET_MS);
    });
    it(`diagnostics scrub: ${name}`, () => {
      expect(time(() => scrub(text))).toBeLessThan(BUDGET_MS);
    });
    it(`link preview html: ${name}`, () => {
      expect(time(() => { scanHead(text); parseHtmlMeta(text, 'https://example.com/'); })).toBeLessThan(BUDGET_MS * 3);
    });
  }
});

describe('hostile input never produces executable output', () => {
  it('renders markup characters as text', () => {
    const nodes = renderMarkdown('<img src=x onerror=alert(1)> <script>alert(1)</script> [x](javascript:alert(1)) javascript:alert(1)');
    const html = JSON.stringify(nodes.map(n => (typeof n === 'object' && n !== null && 'props' in n ? (n as { props: unknown }).props : n)));
    expect(html).not.toContain('"href":"javascript');
  });
});
