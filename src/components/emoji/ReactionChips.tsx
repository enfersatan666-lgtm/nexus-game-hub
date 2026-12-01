import React from 'react';
import { SmilePlus } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatReactors, type CustomEmoji, type ReactionGroup } from '@/lib/emoji';
import { EmojiGlyph, reactionLabel } from './EmojiGlyph';
import { EmojiPickerPopover, selectionToReaction, type EmojiSelection } from './EmojiPicker';

/** Reaction chips under a message (emoji + count, highlighted when mine, tooltip with reactors). */
export const ReactionChips: React.FC<{
  groups: ReactionGroup[];
  customEmojis: CustomEmoji[];
  emojiById: ReadonlyMap<string, CustomEmoji>;
  canReact: boolean;
  onToggle: (emoji: string) => void;
}> = ({ groups, customEmojis, emojiById, canReact, onToggle }) => {
  const visible = groups.filter(g => !g.emoji.startsWith('custom:') || emojiById.has(g.emoji.slice(7)));
  if (visible.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1" role="group" aria-label="Reactions">
      {visible.map(g => {
        const label = reactionLabel(g.emoji, emojiById);
        const disabled = !canReact && !g.mine;
        return (
          <Tooltip key={g.emoji}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-pressed={g.mine}
                aria-disabled={disabled}
                aria-label={`${label}, ${g.count} ${g.count === 1 ? 'reaction' : 'reactions'}${g.mine ? ', including yours' : ''}`}
                onClick={() => { if (!disabled) onToggle(g.emoji); }}
                className={[
                  'inline-flex h-7 items-center gap-1.5 rounded-full border px-2 text-xs font-medium tabular-nums transition-colors',
                  'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary',
                  g.mine
                    ? 'border-primary/60 bg-primary/15 text-primary shadow-[0_0_8px_hsl(var(--primary)/0.25)]'
                    : 'border-border bg-nexus-darkest text-muted-foreground hover:border-primary/40 hover:text-foreground',
                  disabled ? 'cursor-not-allowed opacity-60' : '',
                ].join(' ')}
              >
                <span className="text-base"><EmojiGlyph emoji={g.emoji} emojiById={emojiById} className="h-4 w-4" /></span>
                <span>{g.count}</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-[16rem] text-xs">
              <span className="font-semibold">{formatReactors(g.usernames)}</span> reacted with {label}
            </TooltipContent>
          </Tooltip>
        );
      })}
      {canReact && (
        <EmojiPickerPopover
          customEmojis={customEmojis}
          align="start"
          onSelect={(s: EmojiSelection) => onToggle(selectionToReaction(s))}
        >
          <button
            type="button"
            title="Add reaction"
            aria-label="Add reaction"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-border bg-nexus-darkest text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
          >
            <SmilePlus className="h-3.5 w-3.5" />
          </button>
        </EmojiPickerPopover>
      )}
    </div>
  );
};
