import React, { useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import { Copy, Link2, MoreHorizontal, Pencil, Pin, PinOff, RotateCw, SmilePlus, Trash2, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { renderMarkdown } from '@/lib/markdown';
import { trimMessageContent } from '@/lib/messageGrouping';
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
}

const iconBtn =
  'p-1.5 rounded text-muted-foreground hover:bg-nexus-light hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary';

const MessageItem: React.FC<Props> = ({
  message, grouped, currentUserId, canModerate, highlight, flash,
  onEdit, onRequestDelete, onRetry, onDiscard, reactions, pinned, extras, getNameColor,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editVal, setEditVal] = useState(message.content);
  const [saving, setSaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const editRef = useRef<HTMLTextAreaElement>(null);

  const profile = message.profiles;
  const username = profile?.username ?? 'Unknown';
  const isOwn = message.user_id === currentUserId;
  const local = message.status === 'sending' || message.status === 'failed' || message.id.startsWith('temp_');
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

  const startEdit = () => { setEditVal(message.content); setEditing(true); };
  const cancelEdit = () => { setEditing(false); setEditVal(message.content); };

  const saveEdit = async () => {
    if (saving) return;
    const next = editVal.trim();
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
      className={[
        'group relative flex gap-3 px-4 transition-colors',
        pinned ? 'border-l-2 border-nexus-yellow/60 bg-nexus-yellow/[0.04]' : '',
        grouped ? 'pt-px pb-px' : 'pt-3 pb-px',
        editing ? 'bg-nexus-light/30' : 'hover:bg-nexus-light/20',
        flash ? 'bg-primary/10 ring-1 ring-primary/40' : '',
        message.status === 'sending' ? 'opacity-60' : '',
      ].join(' ')}
    >
      {/* Gutter: avatar on the first message, hover time on continuations */}
      <div className="w-10 flex-shrink-0">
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
            {renderMarkdown(content, { highlight, emojis: extras.emojiMap })}
            {message.edited && <span className="ml-1 text-[10px] text-muted-foreground select-none">(edited)</span>}
          </div>
        )}

        {!local && !editing && (reactions.length > 0) && (
          <ReactionChips
            groups={reactions}
            customEmojis={extras.customEmojis}
            emojiById={extras.emojiById}
            canReact={extras.canReact}
            onToggle={emoji => extras.onToggleReaction(message.id, emoji)}
          />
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
