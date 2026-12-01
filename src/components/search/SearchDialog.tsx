import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Hash, Volume2, Megaphone, Search, Loader2, AlertCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { getInitials, getAvatarColor } from '@/data/mockData';
import {
  fuzzyFilter, splitHighlight, snippetAround, groupHitsByChannel, mergeHits, wrapIndex,
  MIN_QUERY_LENGTH, PAGE_SIZE, type SearchHit,
} from './searchUtils';

export interface SearchChannel {
  id: string;
  name: string;
  type: 'text' | 'voice' | 'announcement';
  categoryName?: string;
}

interface SearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverId: string | null;
  channels: SearchChannel[];
  onOpenChannel: (channelId: string) => void;
  /** Open the channel and jump to the message. */
  onJumpToMessage: (channelId: string, messageId: string) => void;
}

type Tab = 'channels' | 'messages';
type Status = 'idle' | 'loading' | 'error' | 'done';

const TypeIcon: React.FC<{ type: SearchChannel['type']; className?: string }> = ({ type, className = 'w-4 h-4' }) => {
  if (type === 'voice') return <Volume2 className={className} />;
  if (type === 'announcement') return <Megaphone className={className} />;
  return <Hash className={className} />;
};

const Highlighted: React.FC<{ text: string; query: string }> = ({ text, query }) => (
  <>
    {splitHighlight(text, query).map((s, i) =>
      s.match
        ? <mark key={i} className="bg-primary/25 text-primary rounded-sm px-0.5">{s.text}</mark>
        : <React.Fragment key={i}>{s.text}</React.Fragment>)}
  </>
);

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const SearchDialog: React.FC<SearchDialogProps> = ({ open, onOpenChange, serverId, channels, onOpenChannel, onJumpToMessage }) => {
  const [tab, setTab] = useState<Tab>('channels');
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const requestId = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);

  // Reset every time the dialog opens
  useEffect(() => {
    if (open) { setTab('channels'); setQuery(''); setActive(0); setHits([]); setStatus('idle'); setHasMore(false); setError(''); }
    else requestId.current++;
  }, [open]);

  const channelName = useMemo(() => new Map(channels.map(c => [c.id, c.name])), [channels]);
  const channelResults = useMemo(() => fuzzyFilter(channels, query, c => c.name), [channels, query]);
  const trimmed = query.trim();
  const searchable = tab === 'messages' && trimmed.length >= MIN_QUERY_LENGTH;

  const runSearch = useCallback(async (q: string, before: string | null, append: boolean) => {
    if (!serverId) return;
    const id = ++requestId.current;
    if (append) setLoadingMore(true); else { setStatus('loading'); setError(''); }
    try {
      const { data, error: rpcError } = await supabase.rpc('search_messages', {
        sid: serverId, q, lim: PAGE_SIZE, ...(before ? { before } : {}),
      });
      if (rpcError) throw rpcError;
      if (id !== requestId.current) return; // stale
      const page = (data ?? []) as SearchHit[];
      setHits(prev => (append ? mergeHits(prev, page) : page));
      setHasMore(page.length >= PAGE_SIZE);
      setStatus('done');
    } catch (err: unknown) {
      if (id !== requestId.current) return;
      setError(errorMessage(err));
      setStatus('error');
    } finally {
      if (id === requestId.current) setLoadingMore(false);
    }
  }, [serverId]);

  // Debounced search (300 ms, min 2 chars)
  useEffect(() => {
    if (!open || tab !== 'messages') return;
    if (trimmed.length < MIN_QUERY_LENGTH) {
      requestId.current++;
      setHits([]); setStatus('idle'); setHasMore(false); setLoadingMore(false);
      return;
    }
    setStatus('loading');
    const t = setTimeout(() => { void runSearch(trimmed, null, false); }, 300);
    return () => clearTimeout(t);
  }, [open, tab, trimmed, runSearch]);

  const groups = useMemo(() => groupHitsByChannel(hits), [hits]);
  const flatHits = useMemo(() => groups.flatMap(g => g.hits), [groups]);
  const itemCount = tab === 'channels' ? channelResults.length : flatHits.length + (hasMore ? 1 : 0);

  useEffect(() => { setActive(0); }, [tab, query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, flatHits.length]);

  const loadMore = () => {
    const oldest = hits[hits.length - 1];
    if (oldest && !loadingMore) void runSearch(trimmed, oldest.created_at, true);
  };

  const activate = (index: number) => {
    if (tab === 'channels') {
      const ch = channelResults[index];
      if (ch) { onOpenChannel(ch.id); onOpenChange(false); }
    } else if (index === flatHits.length && hasMore) {
      loadMore();
    } else {
      const h = flatHits[index];
      if (h) { onJumpToMessage(h.channel_id, h.id); onOpenChange(false); }
    }
  };

  const onInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => wrapIndex(i + 1, itemCount)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => wrapIndex(i - 1, itemCount)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (itemCount > 0) activate(active); }
  };

  const onTabKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setTab(t => (t === 'channels' ? 'messages' : 'channels'));
    }
  };

  const tabBtn = (id: Tab, label: string) => (
    <button
      type="button"
      role="tab"
      id={`search-tab-${id}`}
      aria-selected={tab === id}
      tabIndex={tab === id ? 0 : -1}
      onClick={() => setTab(id)}
      onKeyDown={onTabKeyDown}
      className={`px-3 h-7 rounded-lg text-xs font-medium transition-colors ${tab === id ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground'}`}
    >
      {label}
    </button>
  );

  const listboxId = 'search-results';
  let flatIndex = -1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="nexus-hairline bg-popover/95 backdrop-blur-xl border-border rounded-2xl max-w-xl p-0 gap-0 top-[18%] translate-y-0 data-[state=open]:slide-in-from-top-[10%] shadow-[0_0_60px_-12px_hsl(var(--primary)/0.25)] [&>button]:hidden">
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">Jump to a channel or search messages across this server.</DialogDescription>

        <div className="p-3 pb-2 space-y-2 border-b border-border">
          <div role="tablist" aria-label="Search type" className="flex gap-1">
            {tabBtn('channels', 'Channels')}
            {tabBtn('messages', 'Messages')}
            <span className="ml-auto nexus-tag self-center hidden sm:inline">Esc to close</span>
          </div>
          <label className="nexus-input nexus-ring-glow flex items-center gap-2 px-3 h-10">
            <Search className="w-4 h-4 text-muted-foreground flex-shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={tab === 'channels' ? 'Jump to a channel…' : 'Search messages in this server…'}
              role="combobox"
              aria-expanded
              aria-controls={listboxId}
              aria-activedescendant={itemCount > 0 ? `search-opt-${active}` : undefined}
              aria-label={tab === 'channels' ? 'Find a channel' : 'Search messages'}
              className="flex-1 min-w-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:!outline-none focus-visible:!shadow-none"
            />
          </label>
        </div>

        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-labelledby={`search-tab-${tab}`}
          className="max-h-[50vh] overflow-y-auto p-2"
        >
          {tab === 'channels' && (
            channelResults.length === 0 ? (
              <p className="px-3 py-8 text-center text-xs text-muted-foreground">No channel matches “{trimmed}”.</p>
            ) : channelResults.map((c, i) => (
              <div
                key={c.id}
                id={`search-opt-${i}`}
                data-index={i}
                role="option"
                aria-selected={i === active}
                onMouseMove={() => setActive(i)}
                onClick={() => activate(i)}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg cursor-pointer text-sm ${i === active ? 'bg-primary/12 text-foreground' : 'text-muted-foreground'}`}
              >
                <TypeIcon type={c.type} className={`w-4 h-4 flex-shrink-0 ${i === active ? 'text-primary' : ''}`} />
                <span className="truncate flex-1"><Highlighted text={c.name} query={trimmed} /></span>
                {c.categoryName && <span className="nexus-tag truncate max-w-[40%]">{c.categoryName}</span>}
              </div>
            ))
          )}

          {tab === 'messages' && (
            <>
              {!searchable && (
                <p className="px-3 py-8 text-center text-xs text-muted-foreground">
                  Type at least {MIN_QUERY_LENGTH} characters to search messages.
                </p>
              )}
              {searchable && status === 'loading' && hits.length === 0 && (
                <p role="status" className="px-3 py-8 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching…
                </p>
              )}
              {searchable && status === 'error' && (
                <div role="alert" className="px-3 py-8 text-center text-xs text-nexus-red flex flex-col items-center gap-2">
                  <span className="flex items-center gap-1.5"><AlertCircle className="w-3.5 h-3.5" /> Search failed</span>
                  <span className="text-muted-foreground">{error}</span>
                  <button type="button" onClick={() => void runSearch(trimmed, null, false)} className="text-primary hover:underline">Try again</button>
                </div>
              )}
              {searchable && status === 'done' && hits.length === 0 && (
                <p className="px-3 py-8 text-center text-xs text-muted-foreground">No messages match “{trimmed}”.</p>
              )}
              {searchable && status !== 'error' && groups.map(g => (
                <div key={g.channelId} role="group" aria-label={channelName.get(g.channelId) ?? 'Unknown channel'} className="mb-2">
                  <div className="px-3 py-1 nexus-tag flex items-center gap-1">
                    <Hash className="w-3 h-3" />{channelName.get(g.channelId) ?? 'unknown-channel'}
                  </div>
                  {g.hits.map(h => {
                    flatIndex++;
                    const i = flatIndex;
                    const name = h.username ?? 'Unknown user';
                    return (
                      <div
                        key={h.id}
                        id={`search-opt-${i}`}
                        data-index={i}
                        role="option"
                        aria-selected={i === active}
                        onMouseMove={() => setActive(i)}
                        onClick={() => activate(i)}
                        className={`flex gap-2.5 px-3 py-2 rounded-lg cursor-pointer ${i === active ? 'bg-primary/12' : ''}`}
                      >
                        {h.avatar_url ? (
                          <img src={h.avatar_url} alt="" className="w-7 h-7 rounded-full object-cover flex-shrink-0 mt-0.5" />
                        ) : (
                          <div className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-primary-foreground flex-shrink-0 mt-0.5" style={{ background: getAvatarColor(h.user_id) }}>
                            {getInitials(name)}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2">
                            <span className="text-xs font-semibold text-foreground truncate">{name}</span>
                            <span className="nexus-mono text-[10px] text-muted-foreground flex-shrink-0">{formatDate(h.created_at)}</span>
                          </div>
                          <p className="text-[13px] text-secondary-foreground break-words">
                            <Highlighted text={snippetAround(h.content, trimmed)} query={trimmed} />
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
              {searchable && status === 'done' && hasMore && (
                <div
                  id={`search-opt-${flatHits.length}`}
                  data-index={flatHits.length}
                  role="option"
                  aria-selected={active === flatHits.length}
                  onMouseMove={() => setActive(flatHits.length)}
                  onClick={loadMore}
                  className={`px-3 py-2 rounded-lg cursor-pointer text-center text-xs text-primary ${active === flatHits.length ? 'bg-primary/12' : ''}`}
                >
                  {loadingMore ? <span className="inline-flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…</span> : 'Load more'}
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default SearchDialog;
