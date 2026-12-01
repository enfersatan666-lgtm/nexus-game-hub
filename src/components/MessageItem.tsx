import React, { useEffect, useRef, useState } from 'react';
import { format, formatDistanceToNowStrict } from 'date-fns';
import {
  Copy, CornerUpRight, Flag, Link2, MessageSquareText, MoreHorizontal, Pencil, Pin, PinOff, Reply, RotateCw, SmilePlus,
  Trash2, AlertCircle,
  Clock,
} from 'lucide-react';
import { toast } from 'sonner';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { renderMarkdown } from '@/lib/markdown';
import {
  replyCountLabel, trimMessageContent, type ReplyPreview, type ThreadSummary,
} from '@/lib/messageGrouping';
import { serializeMentions, tokensToDisplay, type MentionPick, type MentionResolver } from '@/lib/mentions';
import { MAX_MESSAGE_LENGTH, type LocalMessage } from '@/hooks/useMessages';
import type { CustomEmoji, EmojiMap, ReactionGroup } from '@/lib/emoji';
import { EmojiPickerPopover, selectionToReaction } from '@/components/emoji/EmojiPicker';
import { ReactionChips } from '@/components/emoji/ReactionChips';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export async function copyToClipboard(text: string, successMessage: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(successMessage);
  } catch {
    toast.error('Could not access the clipboard');
  }
}

/** Link to a message; ChatArea scrolls to `#message-<id>` when it is in the loaded channel. */
export function buildMessageLink(channelId: string, messageId: string): string {
  const { origin } = window.location;
  return `${origin}/channels?channel=${encodeURIComponent(channelId)}#message-${messageId}`;
}

/** Channel-level data and callbacks shared by every message (memoized by the parent). */
export interface MessageExtras {
  customEmojis: CustomEmoji[];
  emojiMap: EmojiMap;
  emojiById: ReadonlyMap<string, CustomEmoji>;
  canReact: boolean;
  canPin: boolean;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onPin: (messageId: string) => void;
  onUnpin: (messageId: string) => void;
  /** Resolves mention tokens to CURRENT usernames / role names + colours (undefined => raw tokens render as @unknown). */
  mentions?: { resolver: MentionResolver; currentUserId: string };
  /**
   * EXTENSION SLOTS (Media agent): per-message render callbacks. Attachments render right under the text,
   * embeds (link previews) under the attachments, both above the reactions. Can be overridden per row with
   * the `attachmentsSlot` / `embedsSlot` props.
   */
  renderAttachments?: (message: LocalMessage) => React.ReactNode;
  renderEmbeds?: (message: LocalMessage) => React.ReactNode;
}

interface Props {
  message: LocalMessage;
  /** Continuation of the previous message (same author, < 5 min): no avatar / header. */
  grouped: boolean;
  currentUserId: string;
  canModerate: boolean;
  /** Search query to highlight. */
  highlight?: string;
  /** Briefly emphasised after jumping to it via a link. */
  flash?: boolean;
  onEdit: (id: string, content: string) => Promise<boolean>;
  onRequestDelete: (message: LocalMessage) => void;
  onRetry: (id: string) => void;
  onDiscard: (id: string) => void;
  reactions: ReactionGroup[];
  pinned: boolean;
  extras: MessageExtras;
  /** Role colour of the author (undefined = default colour). */
  getNameColor?: (userId: string) => string | undefined;
  /** Compact quote of the replied-to message (null/undefined => not a reply). */
  replyPreview?: ReplyPreview | null;
  /** Scrolls to the original of a reply. */
  onJumpToMessage?: (id: string) => void;
  /** 'Reply' action (hover bar + menu). Omit to hide it. */
  onReply?: (message: LocalMessage) => void;
  /** 'Start thread' / 'N replies' action. Omit to hide it (e.g. inside the thread panel). */
  onOpenThread?: (message: LocalMessage) => void;
  threadSummary?: ThreadSummary;
  /** The message pings me: turquoise left rule. */
  mentionsMe?: boolean;
  /** 'Report message' (only offered for other people's messages). Omit to hide it. */
  onReport?: (message: LocalMessage) => void;
  /** EXTENSION SLOT (Media agent): attachments, rendered under the text. */
  attachmentsSlot?: React.ReactNode;
  /** EXTENSION SLOT (Media agent): link previews / embeds, rendered under the attachments. */
  embedsSlot?: React.ReactNode;
}

const iconBtn =
  'p-1.5 rounded text-muted-foreground hover:bg-nexus-light hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary';

/** Compact quote shown above a reply: author colour + name, one-line excerpt, click to jump. */
const ReplyQuote: React.FC<{
  preview: ReplyPreview;
  getNameColor?: (userId: string) => string | undefined;
  onJump?: (id: string) => void;
}> = ({ preview, getNameColor, onJump }) => {
  const base = 'mb-0.5 flex min-w-0 items-center gap-1.5 text-xs leading-5 text-muted-foreground';
  if (preview.state !== 'ok') {
    return (
      <div className={`${base} italic`} data-reply-state={preview.state}>
        <CornerUpRight className="h-3 w-3 flex-shrink-0 opacity-70" aria-hidden="true" />
        {preview.state === 'deleted' ? 'Original message was deleted' : 'Loading original message\u2026'}
      </div>
    );
  }
  const color = getNameColor?.(preview.userId);
  return (
    <button
      type="button"
      onClick={() => onJump?.(preview.id)}
      aria-label={`Replying to ${preview.username}: ${preview.excerpt || 'attachment'}. Jump to original message`}
      className={`${base} w-full rounded text-left transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary`}
    >
      <CornerUpRight className="h-3 w-3 flex-shrink-0 text-primary/70" aria-hidden="true" />
      <span className="flex-shrink-0 font-semibold" style={color ? { color } : undefined}>{preview.username}</span>
      <span className="truncate">{preview.excerpt || 'Click to see attachment'}</span>
    </button>
  );
};

const MessageItem: React.FC<Props> = ({
  message, grouped, currentUserId, canModerate, highlight, flash,
  onEdit, onRequestDelete, onRetry, onDiscard, reactions, pinned, extras, getNameColor,
  replyPreview, onJumpToMessage, onReply, onOpenThread, threadSummary, mentionsMe, onReport, attachmentsSlot, embedsSlot,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editVal, setEditVal] = useState(message.content);
  const [saving, setSaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const editPicks = useRef<MentionPick[]>([]);

  const profile = message.profiles;
  const username = profile?.username ?? 'Unknown';
  const isOwn = message.user_id === currentUserId;
  const local = message.status === 'sending' || message.status === 'failed' || message.status === 'queued' || message.id.startsWith('temp_');
  const canEdit = isOwn && !local;
  const canDelete = (isOwn || canModerate) && !local;
  const nameColor = getNameColor?.(message.user_id);
  const created = new Date(message.created_at);
  const content = trimMessageContent(message.content);

  useEffect(() => {
    if (!editing) return;
    const el = editRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  useEffect(() => {
    const el = editRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [editVal, editing]);

  const resolver = extras.mentions?.resolver;
  const startEdit = () => {
    // Edit the readable `@Name` form; tokens are restored on save
    if (resolver) {
      const d = tokensToDisplay(message.content, resolver);
      editPicks.current = d.picks;
      setEditVal(d.text);
    } else {
      editPicks.current = [];
      setEditVal(message.content);
    }
    setEditing(true);
  };
  const cancelEdit = () => { setEditing(false); setEditVal(message.content); };

  const saveEdit = async () => {
    if (saving) return;
    const next = serializeMentions(editVal, editPicks.current).trim();
    if (!next) { toast.error("A message can't be empty. Delete it instead."); return; }
    if (next === message.content.trim()) { setEditing(false); return; }
    setSaving(true);
    const ok = await onEdit(message.id, next);
    setSaving(false);
    if (ok) setEditing(false);
  };

  const onEditKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
    else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void saveEdit(); }
  };

  return (
    <div
      id={`message-${message.id}`}
      data-grouped={grouped}
      data-mention-me={mentionsMe ? 'true' : undefined}
      className={[
        'group relative flex gap-3 px-4 transition-colors',
        pinned
          ? 'border-l-2 border-nexus-yellow/60 bg-nexus-yellow/[0.04]'
          : mentionsMe ? 'border-l-2 border-primary bg-primary/[0.07]' : '',
        grouped ? 'pt-px pb-px' : 'pt-3 pb-px',
        editing ? 'bg-nexus-light/30' : 'hover:bg-nexus-light/20',
        flash ? 'bg-primary/10 ring-1 ring-primary/40' : '',
        message.status === 'sending' || message.status === 'queued' ? 'opacity-60' : '',
      ].join(' ')}
    >
      {/* Gutter: avatar on the first message, hover time on continuations */}
      <div className={`w-10 flex-shrink-0 ${replyPreview ? 'mt-5' : ''}`}>
        {grouped ? (
          <span
            className="block text-center text-[10px] leading-[22px] text-transparent group-hover:text-muted-foreground/70 select-none"
            title={format(created, 'PPpp')}
          >
            {format(created, 'h:mm')}
          </span>
        ) : profile?.avatar_url ? (
          <img src={profile.avatar_url} alt="" className="w-10 h-10 rounded-full object-cover ring-1 ring-border" />
        ) : (
          <div
            aria-hidden="true"
            className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground ring-1 ring-border"
            style={{ background: getAvatarColor(message.user_id) }}
          >
            {getInitials(username)}
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        {replyPreview && <ReplyQuote preview={replyPreview} getNameColor={getNameColor} onJump={onJumpToMessage} />}

        {!grouped && (
          <div className="flex items-baseline gap-2 leading-[22px]">
            <span
              className={`font-semibold text-sm ${nameColor ? '' : isOwn ? 'text-primary' : 'text-foreground'}`}
              style={nameColor ? { color: nameColor } : undefined}
            >
              {username}
            </span>
            <time dateTime={message.created_at} title={format(created, 'PPpp')} className="text-[11px] text-muted-foreground">
              {format(created, 'h:mm a')}
            </time>
          </div>
        )}

        {pinned && (
          <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-nexus-yellow" title="This message is pinned">
            <Pin className="h-3 w-3" aria-hidden="true" /> Pinned
          </div>
        )}

        {editing ? (
          <div className="mt-0.5">
            <textarea
              ref={editRef}
              value={editVal}
              onChange={e => setEditVal(e.target.value.slice(0, MAX_MESSAGE_LENGTH))}
              onKeyDown={onEditKey}
              rows={1}
              aria-label="Edit message"
              disabled={saving}
              className="w-full resize-none rounded-md border border-primary/40 bg-nexus-darkest px-3 py-2 text-sm leading-[22px] text-foreground focus:outline-none focus:ring-1 focus:ring-primary/60"
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              <kbd className="font-sans">Esc</kbd> to{' '}
              <button type="button" onClick={cancelEdit} className="text-primary hover:underline">cancel</button>
              {' · '}
              <kbd className="font-sans">Enter</kbd> to{' '}
              <button type="button" onClick={() => void saveEdit()} disabled={saving} className="text-primary hover:underline">save</button>
              {' · '}
              <kbd className="font-sans">Shift+Enter</kbd> for a new line
            </p>
          </div>
        ) : (
          <div className="text-sm leading-[22px] text-foreground/90 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
            {renderMarkdown(content, {
              highlight,
              emojis: extras.emojiMap,
              mentions: extras.mentions
                ? { resolver: extras.mentions.resolver, currentUserId: extras.mentions.currentUserId, everyone: !!message.mention_everyone }
                : undefined,
            })}
            {message.edited && <span className="ml-1 text-[10px] text-muted-foreground select-none">(edited)</span>}
          </div>
        )}

        {/* EXTENSION SLOTS (Media agent): attachments, then embeds, under the text and above the reactions */}
        {!editing && (attachmentsSlot ?? extras.renderAttachments?.(message))}
        {!editing && (embedsSlot ?? extras.renderEmbeds?.(message))}

        {!local && !editing && (reactions.length > 0) && (
          <ReactionChips
            groups={reactions}
            customEmojis={extras.customEmojis}
            emojiById={extras.emojiById}
            canReact={extras.canReact}
            onToggle={emoji => extras.onToggleReaction(message.id, emoji)}
          />
        )}

        {!local && !editing && onOpenThread && threadSummary && threadSummary.count > 0 && (
          <button
            type="button"
            onClick={() => onOpenThread(message)}
            aria-label={`Open thread, ${replyCountLabel(threadSummary.count)}`}
            className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-nexus-darkest/60 px-2 py-1 text-xs text-primary transition-colors hover:border-primary/50 hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
          >
            <MessageSquareText className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
            <span className="font-medium">{replyCountLabel(threadSummary.count)}</span>
            <span className="truncate text-muted-foreground">
              · last reply {formatDistanceToNowStrict(new Date(threadSummary.lastAt), { addSuffix: true })}
            </span>
          </button>
        )}

        {message.status === 'queued' && (
          <div role="status" data-testid="queued-message" className="mt-1 flex items-center gap-2 text-xs text-nexus-yellow">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Queued. Will send when you are back online.</span>
            <button type="button" onClick={() => onRetry(message.id)} className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline">
              <RotateCw className="w-3 h-3" aria-hidden="true" /> Retry now
            </button>
            <button type="button" onClick={() => onDiscard(message.id)} className="text-muted-foreground underline-offset-2 hover:underline">
              Discard
            </button>
          </div>
        )}

        {message.status === 'failed' && (
          <div role="alert" className="mt-1 flex items-center gap-2 text-xs text-destructive">
            <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Failed to send.</span>
            <button type="button" onClick={() => onRetry(message.id)} className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline">
              <RotateCw className="w-3 h-3" aria-hidden="true" /> Retry
            </button>
            <button type="button" onClick={() => onDiscard(message.id)} className="text-muted-foreground underline-offset-2 hover:underline">
              Discard
            </button>
          </div>
        )}
      </div>

      {/* Hover / focus toolbar */}
      {!editing && !local && (
        <div
          className={[
            'absolute -top-3 right-4 z-10 flex items-center gap-0.5 rounded-md border border-border bg-card p-0.5 shadow-lg',
            'opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100',
            menuOpen || pickerOpen ? 'opacity-100' : '',
          ].join(' ')}
        >
          {extras.canReact && (
            <EmojiPickerPopover
              customEmojis={extras.customEmojis}
              open={pickerOpen}
              onOpenChange={setPickerOpen}
              side="left"
              align="start"
              onSelect={sel => extras.onToggleReaction(message.id, selectionToReaction(sel))}
            >
              <button type="button" className={iconBtn} title="Add reaction" aria-label="Add reaction">
                <SmilePlus className="w-3.5 h-3.5" />
              </button>
            </EmojiPickerPopover>
          )}
          {onReply && (
            <button type="button" onClick={() => onReply(message)} className={iconBtn} title="Reply" aria-label="Reply">
              <Reply className="w-3.5 h-3.5" />
            </button>
          )}
          {onOpenThread && (
            <button
              type="button"
              onClick={() => onOpenThread(message)}
              className={iconBtn}
              title={threadSummary?.count ? 'Open thread' : 'Start thread'}
              aria-label={threadSummary?.count ? 'Open thread' : 'Start thread'}
            >
              <MessageSquareText className="w-3.5 h-3.5" />
            </button>
          )}
          {canEdit && (
            <button type="button" onClick={startEdit} className={iconBtn} title="Edit message" aria-label="Edit message">
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={() => onRequestDelete(message)}
              className={`${iconBtn} hover:text-destructive`}
              title={isOwn ? 'Delete message' : 'Delete message (moderation)'}
              aria-label="Delete message"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button type="button" className={iconBtn} title="More" aria-label="More actions">
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 bg-card border-border">
              {onReply && (
                <DropdownMenuItem onSelect={() => onReply(message)}>
                  <Reply className="mr-2 h-4 w-4" /> Reply
                </DropdownMenuItem>
              )}
              {onOpenThread && (
                <DropdownMenuItem onSelect={() => onOpenThread(message)}>
                  <MessageSquareText className="mr-2 h-4 w-4" /> {threadSummary?.count ? 'Open thread' : 'Start thread'}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => void copyToClipboard(content, 'Message copied')}>
                <Copy className="mr-2 h-4 w-4" /> Copy text
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void copyToClipboard(buildMessageLink(message.channel_id, message.id), 'Message link copied')}>
                <Link2 className="mr-2 h-4 w-4" /> Copy message link
              </DropdownMenuItem>
              {extras.canPin && (
                <DropdownMenuItem onSelect={() => (pinned ? extras.onUnpin(message.id) : extras.onPin(message.id))}>
                  {pinned
                    ? <><PinOff className="mr-2 h-4 w-4" /> Unpin message</>
                    : <><Pin className="mr-2 h-4 w-4" /> Pin message</>}
                </DropdownMenuItem>
              )}
              {onReport && !isOwn && (
                <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onReport(message)}>
                  <Flag className="mr-2 h-4 w-4" /> Report message
                </DropdownMenuItem>
              )}
              {(canEdit || canDelete) && <DropdownMenuSeparator />}
              {canEdit && (
                <DropdownMenuItem onSelect={startEdit}>
                  <Pencil className="mr-2 h-4 w-4" /> Edit message
                </DropdownMenuItem>
              )}
              {canDelete && (
                <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onRequestDelete(message)}>
                  <Trash2 className="mr-2 h-4 w-4" /> Delete message
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </div>
  );
};

export default React.memo(MessageItem);
