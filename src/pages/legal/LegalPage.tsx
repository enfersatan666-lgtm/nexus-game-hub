import React, { useEffect, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import NexusLogo from '@/components/NexusLogo';
import MarkdownView from '@/legal/MarkdownView';
import { LEGAL_DOCS, LEGAL_DOC_KEYS, isLegalDocKey } from '@/legal/docs';
import { LEGAL_LAST_UPDATED, LEGAL_VERSION, isConfigured } from '@/legal/config';
import { extractToc, parseMarkdown, substitutePlaceholders } from '@/lib/legal';

/** Public page (works logged-out) rendering one legal document chosen by the `:doc` route param. */
const LegalPage: React.FC = () => {
  const { doc } = useParams<{ doc: string }>();
  const key = isLegalDocKey(doc) ? doc : null;

  const blocks = useMemo(() => (key ? parseMarkdown(substitutePlaceholders(LEGAL_DOCS[key].source)) : []), [key]);
  const toc = useMemo(() => extractToc(blocks), [blocks]);

  useEffect(() => {
    if (key) document.title = `${LEGAL_DOCS[key].title} · Nexus`;
    window.scrollTo?.(0, 0);
  }, [key]);

  return (
    <div className="min-h-screen bg-nexus-darkest text-foreground">
      <header className="border-b border-border/60">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4">
          <Link to="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" aria-hidden /> Back to Nexus
          </Link>
          <span className="flex items-center gap-2">
            <NexusLogo size={24} />
            <span className="font-display text-sm font-bold tracking-[0.2em]">NEXUS</span>
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8">
        <nav aria-label="Legal documents" className="mb-6 flex flex-wrap gap-2">
          {LEGAL_DOC_KEYS.map(k => (
            <Link key={k} to={`/legal/${k}`} aria-current={k === key ? 'page' : undefined}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${k === key ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}>
              {LEGAL_DOCS[k].short}
            </Link>
          ))}
        </nav>

        {!key ? (
          <div>
            <h1 className="font-display text-2xl font-bold">Document not found</h1>
            <p className="mt-2 text-sm text-muted-foreground">Pick one of the documents above.</p>
          </div>
        ) : (
          <>
            {!isConfigured() && (
              <div role="note" className="mb-6 flex gap-3 rounded-md border border-nexus-yellow/40 bg-nexus-yellow/10 p-3 text-xs text-nexus-yellow">
                <TriangleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
                <span>Draft template: the operator details are not filled in yet and this text has not been reviewed by a lawyer.</span>
              </div>
            )}
            <p className="mb-6 font-mono text-xs text-muted-foreground">
              Last updated {LEGAL_LAST_UPDATED} · version {LEGAL_VERSION}
            </p>
            {toc.length > 0 && (
              <nav aria-label="Table of contents" className="mb-8 rounded-lg border border-border bg-card/40 p-4">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Contents</p>
                <ol className="space-y-1 text-sm">
                  {toc.map(t => (
                    <li key={t.id}><a href={`#${t.id}`} className="text-primary hover:underline">{t.text}</a></li>
                  ))}
                </ol>
              </nav>
            )}
            <article><MarkdownView blocks={blocks} /></article>
          </>
        )}
      </main>
    </div>
  );
};

export default LegalPage;
