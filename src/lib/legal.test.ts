import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import MarkdownView from '@/legal/MarkdownView';
import { extractToc, parseInline, parseMarkdown, sanitizeHref, slugify, substitutePlaceholders } from '@/lib/legal';
import { LEGAL_CONFIG, isConfigured, type LegalConfig } from '@/legal/config';

const render = (md: string) => renderToStaticMarkup(React.createElement(MarkdownView, { blocks: parseMarkdown(md) }));

describe('markdown renderer', () => {
  it('renders headings, paragraphs, lists, bold and italic', () => {
    const html = render('## Title\n\nSome **bold** and *it* text.\n\n- a\n- b\n\n1. one\n2. two');
    expect(html).toContain('<h2');
    expect(html).toContain('<strong');
    expect(html).toContain('<em>it</em>');
    expect(html).toContain('<ul');
    expect(html).toContain('<ol');
    expect(html.match(/<li>/g)).toHaveLength(4);
  });

  it('escapes raw HTML (inert)', () => {
    const html = render('<script>alert(1)</script> <img src=x onerror=alert(1)>');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
  });

  it('neutralises javascript: and data: links', () => {
    for (const bad of ['javascript:alert(1)', 'JaVa\tScRiPt:alert(1)', ' javascript:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.com']) {
      expect(sanitizeHref(bad)).toBeNull();
    }
    const html = render('[click](javascript:alert(1))');
    expect(html).not.toContain('href');
    expect(html).toContain('click');
  });

  it('adds rel=noopener to external links and keeps internal ones', () => {
    const html = render('[x](https://example.com) [y](/legal/privacy) [m](mailto:a@b.co)');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('href="/legal/privacy"');
    expect(html.match(/rel="noopener noreferrer"/g)).toHaveLength(2);
  });

  it('builds unique heading ids and a table of contents from h2', () => {
    const blocks = parseMarkdown('# Top\n\n## A b\n\n## A b\n\n### sub');
    expect(extractToc(blocks).map(t => t.id)).toEqual(['a-b', 'a-b-1']);
    expect(slugify('1. Who can use Nexus?')).toBe('1-who-can-use-nexus');
  });

  it('supports escapes and inline code', () => {
    expect(parseInline('\\*not em\\* `c*d*`')).toEqual([
      { type: 'text', value: '*not em* ' },
      { type: 'code', value: 'c*d*' },
    ]);
  });
});

describe('placeholders and config', () => {
  const filled: LegalConfig = {
    OPERATOR_NAME: 'Acme', OPERATOR_ADDRESS: '1 Rue X', CONTACT_EMAIL: 'a@acme.test', OPERATOR_STATUS: 'micro-entrepreneur',
    SIRET: '123', VAT_NOTE: 'No VAT', GOVERNING_LAW: 'French law',
  };

  it('substitutes known placeholders and leaves unknown ones', () => {
    expect(substitutePlaceholders('{{OPERATOR_NAME}} / {{CONTACT_EMAIL}} / {{NOPE}}', filled)).toBe('Acme / a@acme.test / {{NOPE}}');
    expect(substitutePlaceholders('{{CONTACT_EMAIL}} {{CONTACT_EMAIL}}', filled)).toBe('a@acme.test a@acme.test');
  });

  it('is not configured while TODO values remain', () => {
    expect(isConfigured(LEGAL_CONFIG)).toBe(false);
    expect(isConfigured({ ...filled, SIRET: 'TODO_SIRET' })).toBe(false);
    expect(isConfigured({ ...filled, SIRET: ' ' })).toBe(false);
  });

  it('is configured once everything is filled', () => {
    expect(isConfigured(filled)).toBe(true);
  });
});
