import React from 'react';
import { AtSign, Users } from 'lucide-react';
import { getAvatarColor, getInitials } from '@/data/mockData';
import type { MentionCandidate } from '@/lib/mentions';

/** Suggestion list shown above the composer while typing "@xx" (members, roles, @everyone). */
export const MentionAutocomplete: React.FC<{
  items: readonly MentionCandidate[];
  activeIndex: number;
  onPick: (item: MentionCandidate) => void;
  onHover: (index: number) => void;
  listId: string;
}> = ({ items, activeIndex, onPick, onHover, listId }) => {
  if (items.length === 0) return null;
  return (
    <ul
      id={listId}
      role="listbox"
      aria-label="Mention suggestions"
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
          <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center">
            {it.kind === 'user' ? (
              it.avatarUrl ? (
                <img src={it.avatarUrl} alt="" className="h-6 w-6 rounded-full object-cover" />
              ) : (
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-primary-foreground"
                  style={{ background: getAvatarColor(it.id ?? it.key) }}
                >
                  {getInitials(it.name)}
                </span>
              )
            ) : it.kind === 'role' ? (
              <Users className="h-4 w-4" style={it.color ? { color: it.color } : undefined} aria-hidden="true" />
            ) : (
              <AtSign className="h-4 w-4 text-nexus-yellow" aria-hidden="true" />
            )}
          </span>
          <span className="truncate" style={it.kind === 'role' && it.color ? { color: it.color } : undefined}>
            {it.kind === 'everyone' ? '@everyone' : it.name}
          </span>
          <span className="ml-auto flex-shrink-0 text-[10px] uppercase tracking-wider text-muted-foreground/70">
            {it.kind === 'user' ? 'Member' : it.kind === 'role' ? 'Role' : 'Notify all'}
          </span>
        </li>
      ))}
      <li aria-hidden="true" className="px-2 pt-1 text-[10px] text-muted-foreground/60">
        <kbd className="font-sans">Tab</kbd> or <kbd className="font-sans">Enter</kbd> to insert · <kbd className="font-sans">Esc</kbd> to dismiss
      </li>
    </ul>
  );
};
