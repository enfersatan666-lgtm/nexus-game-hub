import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CornerUpRight, SendHorizontal, Smile, X } from 'lucide-react';
import { MAX_MESSAGE_LENGTH } from '@/hooks/useMessages';
import {
  applyShortcodeCompletion, findShortcodeQuery, searchCustomEmojis, searchEmojis, type CustomEmoji,
} from '@/lib/emoji';
import {
  applyMentionCompletion, filterMentionCandidates, findMentionQuery, prunePicks, serializeMentions,
  type MentionCandidate, type MentionPick,
} from '@/lib/mentions';
import { typingLabel } from '@/lib/messageGrouping';
import { EMOJIS } from '@/components/emoji/emojiData';
import { EmojiPickerPopover, selectionToText } from '@/components/emoji/EmojiPicker';
import { EmojiAutocomplete, type AutocompleteItem } from '@/components/emoji/EmojiAutocomplete';
import { MentionAutocomplete } from './MentionAutocomplete';

const COUNTER_FROM = MAX_MESSAGE_LENGTH - 500;
const MAX_SUGGESTIONS = 8;

export interface ComposerReplyTarget { id: string; username: string }

export interface MessageComposerProps {
  /** Used in the placeholder and the accessible label ("Message #general", "Reply in thread"). */
  label: string;
  placeholder?: string;
  disabled: boolean;
  /** SEND_MESSAGES missing: the composer is shown but locked. */
  locked: boolean;
  customEmojis: CustomEmoji[];
  /** Receives content with mention tokens already serialized. Clearing the reply target is up to the caller. */
  onSend: (content: string, options: { replyTo: string | null }) => void | Promise<unknown>;
  /** Members, roles and (if allowed) @everyone. */
  mentionCandidates: readonly MentionCandidate[];
  replyingTo?: ComposerReplyTarget | null;
  onCancelReply?: () => void;
  typingUsers?: readonly { id: string; username: string }[];
  /** Called on every edit of the draft; useTyping throttles it. */
  onTyping?: () => void;
  /** Bump to move focus into the composer (e.g. after clicking "Reply"). */
  focusSignal?: number;
  /**
   * EXTENSION SLOT (Media agent): buttons rendered inside the input bar, left of the emoji picker
   * (e.g. an "Attach file" button).
   */
  composerAccessory?: React.ReactNode;
  /** EXTENSION SLOT (Media agent): rendered between the reply chip and the input bar (upload previews). */
  composerAboveSlot?: React.ReactNode;
  /** Show the keyboard hint line (main composer only). */
  showHint?: boolean;
}

const TypingDots: React.FC = () => (
  <span className="inline-flex items-end gap-0.5" aria-hidden="true">
    {[0, 150, 300].map(delay => (
      <span
        key={delay}
        className="h-1 w-1 rounded-full bg-primary animate-pulse motion-reduce:animate-none"
        style={{ animationDelay: `${delay}ms` }}
      />
    ))}
  </span>
);

export const MessageComposer: React.FC<MessageComposerProps> = ({
  label, placeholder, disabled, locked, customEmojis, onSend, mentionCandidates, replyingTo, onCancelReply,
  typingUsers = [], onTyping, focusSignal = 0, composerAccessory, composerAboveSlot, showHint = true,
}) => {
  const [value, setValue] = useState('');
  const [caret, setCaret] = useState(0);
  const [activeIdx, setActiveIdx] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);
  const [picks, setPicks] = useState<MentionPick[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const listId = useId();

  // ── Mentions ("@xx") take precedence over emojis (":xx")
  const mentionQuery = useMemo(() => findMentionQuery(value, caret), [value, caret]);
  const mentionKey = mentionQuery ? `@${mentionQuery.start}:${mentionQuery.query}` : '';
  const mentionItems = useMemo(
    () => (mentionQuery && dismissedAt !== mentionKey ? filterMentionCandidates(mentionCandidates, mentionQuery.query, MAX_SUGGESTIONS) : []),
    [mentionQuery, mentionKey, dismissedAt, mentionCandidates],
  );

  // ── Emojis
  const emojiQuery = useMemo(() => (mentionQuery ? null : findShortcodeQuery(value, caret)), [value, caret, mentionQuery]);
  const emojiKey = emojiQuery ? `:${emojiQuery.start}:${emojiQuery.query}` : '';
  const emojiItems = useMemo<AutocompleteItem[]>(() => {
    if (!emojiQuery || dismissedAt === emojiKey) return [];
    const custom = searchCustomEmojis(customEmojis, emojiQuery.query, MAX_SUGGESTIONS).map<AutocompleteItem>(c => ({
      key: `c:${c.id}`, label: `:${c.name}:`, insert: `:${c.name}:`, imageUrl: c.image_url,
    }));
    const uni = searchEmojis(EMOJIS, emojiQuery.query, MAX_SUGGESTIONS - custom.length).map<AutocompleteItem>(e => ({
      key: `u:${e.char}`, label: `:${e.name}:`, insert: e.char, char: e.char,
    }));
    return [...custom, ...uni].slice(0, MAX_SUGGESTIONS);
  }, [emojiQuery, emojiKey, dismissedAt, customEmojis]);

  const mode: 'mention' | 'emoji' | null = mentionItems.length > 0 ? 'mention' : emojiItems.length > 0 ? 'emoji' : null;
  const count = mode === 'mention' ? mentionItems.length : mode === 'emoji' ? emojiItems.length : 0;
  const activeKey = mode === 'mention' ? mentionKey : emojiKey;
  useEffect(() => { setActiveIdx(0); }, [activeKey]);

  // Restore the caret after a programmatic edit
  useLayoutEffect(() => {
    if (pendingCaret.current === null) return;
    const el = textareaRef.current;
    if (el) { el.focus(); el.setSelectionRange(pendingCaret.current, pendingCaret.current); setCaret(pendingCaret.current); }
    pendingCaret.current = null;
  }, [value]);

  useEffect(() => { if (focusSignal > 0) textareaRef.current?.focus(); }, [focusSignal]);

  const acceptEmoji = (item: AutocompleteItem) => {
    if (!emojiQuery) return;
    const done = applyShortcodeCompletion(value, emojiQuery.start, caret, item.insert);
    pendingCaret.current = done.caret;
    setValue(done.text.slice(0, MAX_MESSAGE_LENGTH));
  };

  const acceptMention = (c: MentionCandidate) => {
    if (!mentionQuery) return;
    const done = applyMentionCompletion(value, mentionQuery.start, caret, `@${c.name}`);
    pendingCaret.current = done.caret;
    setValue(done.text.slice(0, MAX_MESSAGE_LENGTH));
    if (c.kind !== 'everyone') setPicks(prev => [...prev.filter(p => p.label !== c.name), { label: c.name, token: c.token }]);
  };

  const acceptActive = () => {
    if (mode === 'mention') acceptMention(mentionItems[activeIdx] ?? mentionItems[0]);
    else if (mode === 'emoji') acceptEmoji(emojiItems[activeIdx] ?? emojiItems[0]);
  };

  const insertAtCursor = (text: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = `${value.slice(0, start)}${text}${value.slice(end)}`;
    pendingCaret.current = Math.min(start + text.length, MAX_MESSAGE_LENGTH);
    setValue(next.slice(0, MAX_MESSAGE_LENGTH));
  };

  const canSend = value.trim().length > 0 && !disabled && !locked;

  const handleSend = () => {
    if (!canSend) return;
    const content = serializeMentions(value, prunePicks(value, picks));
    setValue('');
    setPicks([]);
    void onSend(content, { replyTo: replyingTo?.id ?? null });
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (count > 0 && !e.nativeEvent.isComposing) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx(i => (i + 1) % count); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx(i => (i - 1 + count) % count); return; }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); acceptActive(); return; }
      if (e.key === 'Escape') { e.preventDefault(); setDismissedAt(activeKey); return; }
    }
    if (e.key === 'Escape' && replyingTo && onCancelReply) { e.preventDefault(); onCancelReply(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  };

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  const remaining = MAX_MESSAGE_LENGTH - value.length;
  const typing = typingLabel(typingUsers);

  return (
    <div className="relative px-4 pb-2 pt-1 flex-shrink-0">
      {mode === 'emoji' && (
        <EmojiAutocomplete items={emojiItems} activeIndex={activeIdx} listId={listId} onPick={acceptEmoji} onHover={setActiveIdx} />
      )}
      {mode === 'mention' && (
        <MentionAutocomplete items={mentionItems} activeIndex={activeIdx} listId={listId} onPick={acceptMention} onHover={setActiveIdx} />
      )}

      {replyingTo && (
        <div className="flex items-center gap-2 rounded-t-lg border border-b-0 border-border bg-nexus-light/40 px-3 py-1.5 text-xs text-muted-foreground">
          <CornerUpRight className="h-3.5 w-3.5 flex-shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">
            Replying to <span className="font-semibold text-foreground">{replyingTo.username}</span>
          </span>
          <button
            type="button"
            onClick={onCancelReply}
            aria-label="Cancel reply"
            title="Cancel reply (Esc)"
            className="rounded p-0.5 hover:bg-nexus-light hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* EXTENSION SLOT (Media agent): upload previews etc. */}
      {composerAboveSlot}

      <div
        className={`flex items-end gap-2 border border-border bg-nexus-darkest px-3 py-2 transition-shadow focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/40 ${replyingTo ? 'rounded-b-lg' : 'rounded-lg'}`}
      >
        <textarea
          ref={textareaRef}
          value={value}
          onChange={e => {
            const next = e.target.value.slice(0, MAX_MESSAGE_LENGTH);
            setValue(next);
            setCaret(e.target.selectionStart);
            if (next.trim()) onTyping?.();
          }}
          onSelect={e => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={handleKeyDown}
          placeholder={locked ? "You don't have permission to send messages here" : (placeholder ?? label)}
          aria-label={label}
          role="combobox"
          aria-expanded={count > 0}
          aria-controls={count > 0 ? listId : undefined}
          aria-activedescendant={count > 0 ? `${listId}-${activeIdx}` : undefined}
          aria-autocomplete="list"
          disabled={disabled || locked}
          rows={1}
          className="max-h-40 flex-1 resize-none overflow-y-auto bg-transparent text-sm leading-6 text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
        />
        <div className="flex flex-shrink-0 items-center gap-2 pb-0.5">
          {value.length >= COUNTER_FROM && (
            <span
              aria-live="polite"
              className={`text-xs tabular-nums ${remaining <= 0 ? 'text-destructive' : remaining <= 100 ? 'text-nexus-yellow' : 'text-muted-foreground'}`}
            >
              {remaining}
            </span>
          )}
          {composerAccessory}
          <EmojiPickerPopover
            customEmojis={customEmojis}
            onSelect={sel => insertAtCursor(selectionToText(sel))}
            onCloseAutoFocus={e => { e.preventDefault(); textareaRef.current?.focus(); }}
          >
            <button
              type="button"
              disabled={disabled || locked}
              aria-label="Open emoji picker"
              title="Emojis"
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            >
              <Smile className="h-5 w-5" />
            </button>
          </EmojiPickerPopover>
          <button
            type="button"
            onClick={handleSend}
            disabled={!canSend}
            aria-label="Send message"
            title="Send (Enter)"
            className="rounded-md p-1.5 text-primary transition-colors hover:bg-primary/10 disabled:text-muted-foreground/40 disabled:hover:bg-transparent"
          >
            <SendHorizontal className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Fixed height: the typing line appearing never shifts the layout */}
      <div className="mt-1 flex h-4 items-center gap-1.5 px-1 text-[11px] text-muted-foreground" role="status" aria-live="polite">
        {typing && (
          <>
            <TypingDots />
            <span className="truncate">{typing}</span>
          </>
        )}
        {!typing && showHint && (
          <span className="hidden truncate text-[10px] text-muted-foreground/60 sm:block">
            Enter to send · Shift+Enter for a new line · **bold** *italic* `code` · :emoji: · @mention
          </span>
        )}
      </div>
    </div>
  );
};

export default MessageComposer;
