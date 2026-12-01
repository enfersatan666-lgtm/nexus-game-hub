import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { customReactionKey, searchCustomEmojis, searchEmojis, type CustomEmoji } from '@/lib/emoji';
import { EMOJIS, EMOJI_CATEGORIES } from './emojiData';
import { loadRecentEmojis, rememberEmoji } from './recentEmojis';

export type EmojiSelection =
  | { kind: 'unicode'; char: string }
  | { kind: 'custom'; emoji: CustomEmoji };

/** Value stored in message_reactions.emoji. */
export const selectionToReaction = (s: EmojiSelection) => (s.kind === 'unicode' ? s.char : customReactionKey(s.emoji.id));
/** Text inserted in the composer. */
export const selectionToText = (s: EmojiSelection) => (s.kind === 'unicode' ? s.char : `:${s.emoji.name}:`);

interface Item { key: string; label: string; sel: EmojiSelection }

const COLS = 8;
const unicodeItem = (char: string, label: string): Item => ({ key: char, label, sel: { kind: 'unicode', char } });
const customItem = (emoji: CustomEmoji): Item => ({ key: customReactionKey(emoji.id), label: `:${emoji.name}:`, sel: { kind: 'custom', emoji } });

const ItemButton: React.FC<{ item: Item; onPick: (s: EmojiSelection) => void }> = ({ item, onPick }) => (
  <button
    type="button"
    data-emoji-btn
    tabIndex={-1}
    title={item.label}
    aria-label={item.label}
    onClick={() => onPick(item.sel)}
    className="flex h-9 w-9 items-center justify-center rounded-md text-xl transition-colors hover:bg-nexus-light focus-visible:bg-nexus-light focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
  >
    {item.sel.kind === 'unicode'
      ? <span className="leading-none">{item.sel.char}</span>
      : <img src={item.sel.emoji.image_url} alt="" draggable={false} loading="lazy" className="h-6 w-6 object-contain" />}
  </button>
);

const Grid: React.FC<{ items: Item[]; onPick: (s: EmojiSelection) => void }> = ({ items, onPick }) => (
  <div role="group" className="grid grid-cols-8 gap-0.5">
    {items.map(i => <ItemButton key={i.key} item={i} onPick={onPick} />)}
  </div>
);

/** Searchable emoji grid with categories, recents and a Server category. Keyboard: arrows move, Enter picks. */
export const EmojiPicker: React.FC<{
  customEmojis: CustomEmoji[];
  onSelect: (s: EmojiSelection) => void;
}> = ({ customEmojis, onSelect }) => {
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(() => loadRecentEmojis());
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const customById = useMemo(() => new Map(customEmojis.map(c => [customReactionKey(c.id), c])), [customEmojis]);
  const byChar = useMemo(() => new Map(EMOJIS.map(e => [e.char, e])), []);

  const pick = useCallback((s: EmojiSelection) => {
    setRecent(rememberEmoji(selectionToReaction(s)));
    onSelect(s);
  }, [onSelect]);

  const recentItems = useMemo<Item[]>(() => recent.flatMap(k => {
    const c = customById.get(k);
    if (c) return [customItem(c)];
    const e = byChar.get(k);
    return e ? [unicodeItem(e.char, e.name.replace(/_/g, ' '))] : [];
  }), [recent, customById, byChar]);

  const sections = useMemo(() => {
    const out: { id: string; label: string; icon: string; items: Item[] }[] = [];
    if (recentItems.length) out.push({ id: 'recent', label: 'Recent', icon: '🕘', items: recentItems });
    if (customEmojis.length) out.push({ id: 'server', label: 'Server', icon: '⭐', items: customEmojis.map(customItem) });
    for (const c of EMOJI_CATEGORIES) {
      out.push({ id: c.id, label: c.label, icon: c.icon, items: EMOJIS.filter(e => e.category === c.id).map(e => unicodeItem(e.char, e.name.replace(/_/g, ' '))) });
    }
    return out;
  }, [recentItems, customEmojis]);

  const results = useMemo<Item[] | null>(() => {
    if (!query.trim()) return null;
    return [
      ...searchCustomEmojis(customEmojis, query, 40).map(customItem),
      ...searchEmojis(EMOJIS, query, 120).map(e => unicodeItem(e.char, e.name.replace(/_/g, ' '))),
    ];
  }, [query, customEmojis]);

  const buttons = () => Array.from(scrollRef.current?.querySelectorAll<HTMLButtonElement>('[data-emoji-btn]') ?? []);

  const onGridKey = (e: React.KeyboardEvent) => {
    const list = buttons();
    const idx = list.indexOf(document.activeElement as HTMLButtonElement);
    if (idx < 0) return;
    const delta = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS } as Record<string, number>)[e.key];
    if (delta === undefined && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    if (e.key === 'Home') return list[0]?.focus();
    if (e.key === 'End') return list[list.length - 1]?.focus();
    const next = idx + delta;
    if (next < 0) searchRef.current?.focus();
    else (list[Math.min(next, list.length - 1)])?.focus();
  };

  const jump = (id: string) => {
    scrollRef.current?.querySelector(`[data-section="${id}"]`)?.scrollIntoView({ block: 'start' });
  };

  return (
    <div className="flex h-[22rem] w-[min(21rem,calc(100vw-1.5rem))] flex-col" role="dialog" aria-label="Emoji picker">
      <div className="relative border-b border-border p-2">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          ref={searchRef}
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); buttons()[0]?.focus(); }
            else if (e.key === 'Enter') {
              e.preventDefault();
              const first = (results ?? [])[0];
              if (first) pick(first.sel);
            }
          }}
          placeholder="Search emojis"
          aria-label="Search emojis"
          autoComplete="off"
          className="w-full rounded-md border border-border bg-nexus-darkest py-1.5 pl-7 pr-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-primary/60 focus:outline-none focus:ring-1 focus:ring-primary/40"
        />
      </div>

      {!results && (
        <div role="tablist" aria-label="Emoji categories" className="flex gap-0.5 overflow-x-auto border-b border-border px-1 py-1">
          {sections.map(s => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected="false"
              title={s.label}
              aria-label={s.label}
              onClick={() => jump(s.id)}
              className="flex h-8 min-w-8 flex-shrink-0 items-center justify-center rounded-md text-base opacity-70 transition hover:bg-nexus-light hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            >
              {s.icon}
            </button>
          ))}
        </div>
      )}

      <div ref={scrollRef} onKeyDown={onGridKey} className="min-h-0 flex-1 overflow-y-auto p-2">
        {results ? (
          results.length === 0
            ? <p className="py-8 text-center text-sm text-muted-foreground">No emoji found for "{query.trim()}"</p>
            : <Grid items={results} onPick={pick} />
        ) : (
          sections.map(s => (
            <section key={s.id} data-section={s.id} className="mb-2">
              <h3 className="sticky top-[-0.5rem] z-10 -mx-2 bg-popover px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{s.label}</h3>
              <Grid items={s.items} onPick={pick} />
            </section>
          ))
        )}
      </div>
    </div>
  );
};

/** Popover wrapper: modal (focus trapped, Esc closes, focus returns to the trigger). */
export const EmojiPickerPopover: React.FC<{
  customEmojis: CustomEmoji[];
  onSelect: (s: EmojiSelection) => void;
  children: React.ReactNode; // the trigger button
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'bottom' | 'left' | 'right';
  onCloseAutoFocus?: (e: Event) => void;
}> = ({ customEmojis, onSelect, children, open, onOpenChange, align = 'end', side = 'top', onCloseAutoFocus }) => {
  const [inner, setInner] = useState(false);
  const isOpen = open ?? inner;
  const setOpen = (v: boolean) => { setInner(v); onOpenChange?.(v); };
  return (
    <Popover open={isOpen} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align={align}
        side={side}
        collisionPadding={12}
        onCloseAutoFocus={onCloseAutoFocus}
        className="w-auto border-border bg-popover p-0 shadow-xl shadow-black/40"
      >
        <EmojiPicker customEmojis={customEmojis} onSelect={s => { onSelect(s); setOpen(false); }} />
      </PopoverContent>
    </Popover>
  );
};
