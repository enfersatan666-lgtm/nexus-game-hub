import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CornerUpRight, Loader2, SendHorizontal, Smile, X } from 'lucide-react';
import { MAX_MESSAGE_LENGTH } from '@/hooks/useMessages';
import {
  applyShortcodeCompletion, findShortcodeQuery, searchCustomEmojis, searchEmojis, type CustomEmoji,
} from '@/lib/emoji';
import {
  applyMentionCompletion, filterMentionCandidates, findMentionQuery, prunePicks, serializeMentions,
  type MentionCandidate, type MentionPick,
} from '@/lib/mentions';
import { typingLabel } from '@/lib/messageGrouping';
import { shouldCaptureKey } from '@/lib/typeToFocus';
import { EMOJIS } from '@/components/emoji/emojiData';
import { EmojiPickerPopover, selectionToText } from '@/components/emoji/EmojiPicker';
import { EmojiAutocomplete, type AutocompleteItem } from '@/components/emoji/EmojiAutocomplete';
import { MentionAutocomplete } from './MentionAutocomplete';
import { AttachButton, PendingAttachments } from '@/components/attachments/ComposerAttachments';
import { useComposerAttachments } from '@/components/attachments/useComposerAttachments';
import { GifPickerPopover } from '@/components/embeds/GifPicker';
import { useGifConfig } from '@/components/embeds/useGifConfig';
import type { NewAttachment } from '@/lib/attachments';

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
  onSend: (content: string, options: { replyTo: string | null; attachments?: NewAttachment[] }) => void | Promise<unknown>;
  /**
   * Enables the attach button, drag & drop, paste-from-clipboard and the GIF picker (when a key is configured).
   * The caller's `onSend` must forward `options.attachments` to `sendMessage`.
   */
  allowAttachments?: boolean;
  /** Members, roles and (if allowed) @everyone. */
  mentionCandidates: readonly MentionCandidate[];
  replyingTo?: ComposerReplyTarget | null;
  onCancelReply?: () => void;
  typingUsers?: readonly { id: string; username: string }[];
  /** Called on every edit of the draft; useTyping throttles it. */
  onTyping?: () => void;
  /** Bump to move focus into the composer (e.g. after clicking "Reply"). */
  focusSignal?: number;
  /** "Just start typing": printable keys pressed outside any field are redirected into this composer. */
  captureTyping?: boolean;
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
  typingUsers = [], onTyping, focusSignal = 0, captureTyping = false, composerAccessory, composerAboveSlot, showHint = true, allowAttachments = false,
}) => {
  const [value, setValue] = useState('');
  const [caret, setCaret] = useState(0);
  const [activeIdx, setActiveIdx] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);
  const [picks, setPicks] = useState<MentionPick[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const listId = useId();
  const attachments = useComposerAttachments(allowAttachments);
  const gifConfig = useGifConfig();
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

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

  // Just start typing: a printable key pressed while nothing editable has focus goes into the composer.
  // The character is inserted explicitly (not left to the browser) so it works the same in every webview.
  useEffect(() => {
    if (!captureTyping || disabled || locked) return;
    const onKey = (e: KeyboardEvent) => {
      const el = textareaRef.current;
      if (!el || !shouldCaptureKey(e, document.activeElement, document)) return;
      e.preventDefault();
      el.focus();
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      const next = (el.value.slice(0, start) + e.key + el.value.slice(end)).slice(0, MAX_MESSAGE_LENGTH);
      const pos = Math.min(start + e.key.length, next.length);
      setValue(next);
      pendingCaret.current = pos;
      if (next.trim()) onTyping?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [captureTyping, disabled, locked, onTyping]);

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

  const hasFiles = allowAttachments && attachments.count > 0;
  const canSend = (value.trim().length > 0 || hasFiles) && !disabled && !locked && !attachments.uploading;

  const handleSend = async () => {
    if (!canSend) return;
    const content = serializeMentions(value, prunePicks(value, picks));
    let uploaded: NewAttachment[] | undefined;
    if (hasFiles) {
      // Upload first: if anything fails the draft and the files stay here and the message is NOT sent
      const result = await attachments.uploadAll();
      if (!result) return;
      uploaded = result;
    }
    setValue('');
    setPicks([]);
    attachments.clear();
    void onSend(content, { replyTo: replyingTo?.id ?? null, ...(uploaded ? { attachments: uploaded } : {}) });
    textareaRef.current?.focus();
  };

  // ── Files: drag & drop and paste
  const hasFilePayload = (e: React.DragEvent) => allowAttachments && !locked && !disabled && Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const onDragEnter = (e: React.DragEvent) => {
    if (!hasFilePayload(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };
  const onDragOver = (e: React.DragEvent) => {
    if (!hasFilePayload(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (e: React.DragEvent) => {
    if (!hasFilePayload(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };
  const onDrop = (e: React.DragEvent) => {
    if (!hasFilePayload(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    attachments.addFiles(Array.from(e.dataTransfer.files));
  };
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!allowAttachments || locked || disabled) return;
    const files = Array.from(e.clipboardData?.files ?? []);
    if (files.length === 0) return;
    e.preventDefault();
    attachments.addFiles(files);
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
      void handleSend();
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
    <div
      className="relative px-4 pb-2 pt-1 flex-shrink-0"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {dragging && (
        <div
          className="pointer-events-none absolute inset-x-2 inset-y-0 z-20 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-background/85 text-sm font-medium text-primary"
          role="status"
        >
          Drop files to attach (up to 10)
        </div>
      )}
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

      {/* Pending files: thumbnails / icons with remove buttons and upload progress */}
      {allowAttachments && <PendingAttachments controller={attachments} attachedToReply={!!replyingTo} />}

      {/* EXTENSION SLOT (Media agent): upload previews etc. */}
      {composerAboveSlot}

      <div
        className={`flex items-end gap-2 border border-border bg-nexus-darkest px-3 py-2 transition-shadow focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/40 ${replyingTo || hasFiles ? 'rounded-b-lg' : 'rounded-lg'}`}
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
          onPaste={onPaste}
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
          {allowAttachments && <AttachButton controller={attachments} disabled={disabled || locked} onDone={() => textareaRef.current?.focus()} />}
          {allowAttachments && gifConfig && (
            <GifPickerPopover
              config={gifConfig}
              onPick={url => insertAtCursor(`${url} `)}
              onCloseAutoFocus={e => { e.preventDefault(); textareaRef.current?.focus(); }}
            >
              <button
                type="button"
                disabled={disabled || locked}
                aria-label="Open GIF picker"
                title="GIFs"
                className="rounded-md px-1.5 py-1 text-[11px] font-bold tracking-wide text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              >
                GIF
              </button>
            </GifPickerPopover>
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
            onClick={() => { void handleSend(); }}
            disabled={!canSend}
            aria-label="Send message"
            title="Send (Enter)"
            className="rounded-md p-1.5 text-primary transition-colors hover:bg-primary/10 disabled:text-muted-foreground/40 disabled:hover:bg-transparent"
          >
            {attachments.uploading ? <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-label="Uploading files" /> : <SendHorizontal className="h-5 w-5" />}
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
