import React from 'react';
import { customReactionId, isCustomReaction, type CustomEmoji } from '@/lib/emoji';

/** Renders a reaction value: unicode text or a custom emoji image. Null if the custom emoji no longer exists. */
export const EmojiGlyph: React.FC<{
  emoji: string;
  emojiById: ReadonlyMap<string, CustomEmoji>;
  className?: string;
}> = ({ emoji, emojiById, className = 'h-5 w-5' }) => {
  if (isCustomReaction(emoji)) {
    const c = emojiById.get(customReactionId(emoji));
    if (!c) return null;
    return <img src={c.image_url} alt={`:${c.name}:`} draggable={false} className={`inline-block object-contain ${className}`} />;
  }
  return <span className="leading-none" aria-hidden="false">{emoji}</span>;
};

export const reactionLabel = (emoji: string, emojiById: ReadonlyMap<string, CustomEmoji>): string => {
  if (isCustomReaction(emoji)) {
    const c = emojiById.get(customReactionId(emoji));
    return c ? `:${c.name}:` : 'a deleted emoji';
  }
  return emoji;
};
