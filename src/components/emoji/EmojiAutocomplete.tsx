import React from 'react';

export interface AutocompleteItem {
  key: string;
  label: string; // ":name:"
  /** Text inserted into the composer. */
  insert: string;
  char?: string;
  imageUrl?: string;
}

/** Suggestion list shown above the composer while typing ":xx". */
export const EmojiAutocomplete: React.FC<{
  items: AutocompleteItem[];
  activeIndex: number;
  onPick: (item: AutocompleteItem) => void;
  onHover: (index: number) => void;
  listId: string;
}> = ({ items, activeIndex, onPick, onHover, listId }) => {
  if (items.length === 0) return null;
  return (
    <ul
      id={listId}
      role="listbox"
      aria-label="Emoji suggestions"
      className="absolute bottom-full left-0 right-0 z-20 mb-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-xl shadow-black/40"
    >
      {items.map((it, i) => (
        <li
          key={it.key}
          id={`${listId}-${i}`}
          role="option"
          aria-selected={i === activeIndex}
          onMouseEnter={() => onHover(i)}
          onMouseDown={e => { e.preventDefault(); onPick(it); }}
          className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${i === activeIndex ? 'bg-primary/15 text-foreground' : 'text-muted-foreground'}`}
        >
          <span className="flex h-6 w-6 items-center justify-center text-lg leading-none">
            {it.imageUrl ? <img src={it.imageUrl} alt="" className="h-6 w-6 object-contain" /> : it.char}
          </span>
          <span className="truncate font-mono text-xs">{it.label}</span>
        </li>
      ))}
      <li aria-hidden="true" className="px-2 pt-1 text-[10px] text-muted-foreground/60">
        <kbd className="font-sans">Tab</kbd> or <kbd className="font-sans">Enter</kbd> to insert · <kbd className="font-sans">Esc</kbd> to dismiss
      </li>
    </ul>
  );
};
