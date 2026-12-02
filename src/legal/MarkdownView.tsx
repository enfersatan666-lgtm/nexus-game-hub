import React from 'react';
import type { Block, Inline } from '@/lib/legal';

const renderInline = (nodes: Inline[]): React.ReactNode[] =>
  nodes.map((n, i) => {
    switch (n.type) {
      case 'text': return <React.Fragment key={i}>{n.value}</React.Fragment>;
      case 'code': return <code key={i} className="rounded bg-nexus-darkest px-1 py-0.5 font-mono text-[0.85em] text-primary">{n.value}</code>;
      case 'strong': return <strong key={i} className="font-semibold text-foreground">{renderInline(n.children)}</strong>;
      case 'em': return <em key={i}>{renderInline(n.children)}</em>;
      case 'link':
        return (
          <a key={i} href={n.href} className="text-primary underline underline-offset-2 hover:opacity-80"
            {...(n.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
            {renderInline(n.children)}
          </a>
        );
    }
  });

/** Renders parsed Markdown blocks as React elements (text is always escaped by React). */
const MarkdownView: React.FC<{ blocks: Block[] }> = ({ blocks }) => (
  <>
    {blocks.map((b, i) => {
      switch (b.type) {
        case 'heading': {
          const cls = b.level === 1
            ? 'font-display text-3xl font-bold tracking-tight mb-4'
            : b.level === 2 ? 'font-display text-xl font-semibold mt-10 mb-3 scroll-mt-6' : 'text-lg font-semibold mt-6 mb-2';
          const Tag = (`h${b.level}`) as 'h1' | 'h2' | 'h3';
          return <Tag key={i} id={b.id} className={cls}>{renderInline(b.children)}</Tag>;
        }
        case 'paragraph': return <p key={i} className="text-sm leading-relaxed text-muted-foreground my-3">{renderInline(b.children)}</p>;
        case 'quote': return <blockquote key={i} className="my-4 rounded-md border-l-2 border-primary/60 bg-primary/5 px-4 py-2 text-sm text-muted-foreground">{renderInline(b.children)}</blockquote>;
        case 'hr': return <hr key={i} className="my-6 border-border" />;
        case 'list': {
          const Tag = b.ordered ? 'ol' : 'ul';
          return (
            <Tag key={i} className={`my-3 space-y-1.5 pl-6 text-sm leading-relaxed text-muted-foreground ${b.ordered ? 'list-decimal' : 'list-disc'}`}>
              {b.items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}
            </Tag>
          );
        }
      }
    })}
  </>
);

export default MarkdownView;
