import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { buildGifUrl, parseGifResponse, type GifConfig, type GifResult } from './gifApi';

const GifPanel: React.FC<{ config: GifConfig; onPick: (url: string) => void }> = ({ config, onPick }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GifResult[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  useEffect(() => {
    const controller = new AbortController();
    setState('loading');
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(buildGifUrl(config, query), { signal: controller.signal });
        if (!res.ok) throw new Error(String(res.status));
        setResults(parseGifResponse(config.provider, await res.json()));
        setState('ready');
      } catch (err) {
        if ((err as { name?: string }).name !== 'AbortError') setState('error');
      }
    }, query.trim() ? 350 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [config, query]);

  const attribution = config.provider === 'giphy' ? 'Powered by GIPHY' : 'Via Tenor';

  return (
    <div className="flex w-[320px] max-w-[calc(100vw-2rem)] flex-col gap-2 p-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search GIFs"
          aria-label="Search GIFs"
          maxLength={60}
          className="w-full rounded-md border border-border bg-nexus-darkest py-1.5 pl-7 pr-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-primary/60 focus:outline-none focus:ring-1 focus:ring-primary/40"
        />
      </div>

      <div className="h-[260px] overflow-y-auto" role="region" aria-label="GIF results" aria-busy={state === 'loading'}>
        {state === 'loading' && results.length === 0 && (
          <div className="flex h-full items-center justify-center text-muted-foreground" role="status">
            <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-label="Loading GIFs" />
          </div>
        )}
        {state === 'error' && <p className="p-4 text-center text-xs text-muted-foreground" role="alert">Couldn't load GIFs. Try again in a moment.</p>}
        {state === 'ready' && results.length === 0 && <p className="p-4 text-center text-xs text-muted-foreground">No GIFs found.</p>}
        {results.length > 0 && state !== 'error' && (
          <ul className="columns-2 gap-1.5">
            {results.map(g => (
              <li key={g.id} className="mb-1.5 break-inside-avoid">
                <button
                  type="button"
                  onClick={() => onPick(g.url)}
                  title={g.title}
                  aria-label={`Send GIF: ${g.title}`}
                  className="block w-full overflow-hidden rounded-md border border-transparent bg-nexus-darkest transition-colors hover:border-primary/60 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                >
                  <img
                    src={g.preview}
                    alt={g.title}
                    width={g.width}
                    height={g.height}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="block h-auto w-full"
                  />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-right text-[10px] text-muted-foreground/70">{attribution}</p>
    </div>
  );
};

/** GIF button + search panel. `onPick` receives a direct .gif URL (rendered inline as an embed once sent). */
export const GifPickerPopover: React.FC<{
  config: GifConfig;
  onPick: (url: string) => void;
  children: React.ReactNode; // the trigger button
  onCloseAutoFocus?: (e: Event) => void;
}> = ({ config, onPick, children, onCloseAutoFocus }) => {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="end"
        side="top"
        collisionPadding={12}
        onCloseAutoFocus={onCloseAutoFocus}
        className="w-auto border-border bg-popover p-0 shadow-xl shadow-black/40"
      >
        <GifPanel config={config} onPick={url => { onPick(url); setOpen(false); }} />
      </PopoverContent>
    </Popover>
  );
};
