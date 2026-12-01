import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Hash, Search, SendHorizontal, Smile, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { useMessages, MAX_MESSAGE_LENGTH, type LocalMessage } from '@/hooks/useMessages';
import { useChannels } from '@/hooks/useChannels';
import { useChannelPermissions } from '@/hooks/usePermissions';
import { usePins } from '@/hooks/usePins';
import { useReactions } from '@/hooks/useReactions';
import { useEmojis } from '@/hooks/useEmojis';
import { useMemberRoleColors } from '@/hooks/useMemberRoleColors';
import { PERM } from '@/lib/permissionBits';
import {
  applyShortcodeCompletion, findShortcodeQuery, searchCustomEmojis, searchEmojis,
  type CustomEmoji, type ReactionGroup,
} from '@/lib/emoji';
import { EMOJIS } from '@/components/emoji/emojiData';
import { EmojiPickerPopover, selectionToText } from '@/components/emoji/EmojiPicker';
import { EmojiAutocomplete, type AutocompleteItem } from '@/components/emoji/EmojiAutocomplete';
import { PinnedMessagesPanel } from '@/components/pins/PinnedMessagesPanel';
import { JitsiVoicePanel } from '@/components/JitsiVoicePanel';
import MessageItem, { type MessageExtras } from '@/components/MessageItem';
import { leaveVoiceChannel } from '@/hooks/useVoicePresence';
import { groupMessages, trimMessageContent } from '@/lib/messageGrouping';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const SCROLL_THRESHOLD = 80;
const COUNTER_FROM = MAX_MESSAGE_LENGTH - 500;
const SKELETON_WIDTHS = ['w-2/3', 'w-1/2', 'w-3/4', 'w-2/5', 'w-3/5', 'w-1/3'];

// ── Skeleton ─────────────────────────────────────────────────────────────────
const MessageSkeleton: React.FC = () => (
  <div className="flex-1 overflow-hidden px-4 py-4 space-y-5" aria-busy="true" aria-label="Loading messages">
    {SKELETON_WIDTHS.map((w, i) => (
      <div key={i} className="flex gap-3">
        <Skeleton className="w-10 h-10 rounded-full flex-shrink-0" />
        <div className="space-y-2 flex-1">
          <Skeleton className="h-3 w-28" />
          <Skeleton className={`h-4 ${w}`} />
        </div>
      </div>
    ))}
  </div>
);

// ── Message list ─────────────────────────────────────────────────────────────
interface ListProps {
  channelName: string;
  channelTopic: string | null;
  messages: LocalMessage[];
  loading: boolean;
  query: string;
  currentUserId: string;
  canModerate: boolean;
  onEdit: (id: string, content: string) => Promise<boolean>;
  onRequestDelete: (m: LocalMessage) => void;
  onRetry: (id: string) => void;
  onDiscard: (id: string) => void;
  getReactions: (messageId: string) => ReactionGroup[];
  pinnedIds: ReadonlySet<string>;
  extras: MessageExtras;
  getNameColor?: (userId: string) => string | undefined;
  /** Scrolls to and flashes a message (pinned messages panel). */
  jump: { id: string; n: number } | null;
  hasMore: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
}

const MessageList: React.FC<ListProps> = ({
  channelName, channelTopic, messages, loading, query, currentUserId, canModerate,
  onEdit, onRequestDelete, onRetry, onDiscard, getReactions, pinnedIds, extras, getNameColor, jump, hasMore, loadingOlder, onLoadOlder,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const prevLenRef = useRef(0);
  const initialScrollDone = useRef(false);
  const hashHandled = useRef(false);
  const [atBottom, setAtBottom] = useState(true);
  const [newCount, setNewCount] = useState(0);
  const [flashId, setFlashId] = useState<string | null>(null);

  const searching = query.trim().length > 0;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(m =>
      m.content.toLowerCase().includes(q) || (m.profiles?.username ?? '').toLowerCase().includes(q));
  }, [messages, query]);

  const timeline = useMemo(() => groupMessages(visible, { groupConsecutive: !searching }), [visible, searching]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = containerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_THRESHOLD;
    atBottomRef.current = bottom;
    setAtBottom(bottom);
    if (bottom) setNewCount(0);
  };

  // Initial positioning + follow new messages unless the user scrolled up
  useLayoutEffect(() => {
    if (loading) return;
    const prevLen = prevLenRef.current;
    prevLenRef.current = messages.length;

    if (!initialScrollDone.current) {
      if (messages.length > 0) { scrollToBottom('auto'); initialScrollDone.current = true; }
      return;
    }
    if (searching || messages.length <= prevLen) return;
    const last = messages[messages.length - 1];
    if (last.user_id === currentUserId || atBottomRef.current) scrollToBottom('smooth');
    else setNewCount(c => c + (messages.length - prevLen));
  }, [messages, loading, searching, currentUserId, scrollToBottom]);

  // Jump to #message-<id> (copied message link)
  useEffect(() => {
    if (loading || hashHandled.current || messages.length === 0) return;
    const m = window.location.hash.match(/^#message-(.+)$/);
    if (!m) { hashHandled.current = true; return; }
    hashHandled.current = true;
    const target = document.getElementById(`message-${m[1]}`);
    if (!target) return;
    target.scrollIntoView({ block: 'center' });
    setFlashId(m[1]);
    const t = window.setTimeout(() => setFlashId(null), 2500);
    return () => window.clearTimeout(t);
  }, [loading, messages]);

  // Jump to a message requested from the pinned messages panel
  useEffect(() => {
    if (!jump || loading) return;
    const target = document.getElementById(`message-${jump.id}`);
    if (!target) {
      toast.info('That message is older than the loaded history.');
      return;
    }
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlashId(jump.id);
    const t = window.setTimeout(() => setFlashId(null), 2500);
    return () => window.clearTimeout(t);
  }, [jump, loading]);

  if (loading) return <MessageSkeleton />;

  return (
    <div className="relative flex-1 min-h-0">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
        aria-label={`Messages in #${channelName}`}
        className="h-full overflow-y-auto pb-4"
      >
        {!searching && hasMore && (
          <div className="flex justify-center px-4 pt-4">
            <button
              type="button"
              onClick={onLoadOlder}
              disabled={loadingOlder}
              className="nexus-tag rounded-full border border-border px-3 py-1.5 text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-60"
            >
              {loadingOlder ? 'Loading…' : 'Load older messages'}
            </button>
          </div>
        )}

        {!searching && !hasMore && (
          <div className="px-4 pt-6 pb-4">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-xl border border-primary/40 bg-nexus-darkest text-primary">
              <Hash className="h-7 w-7" />
            </div>
            <h2 className="text-2xl font-bold text-foreground">Welcome to #{channelName}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {channelTopic || `This is the start of the #${channelName} channel.`}
            </p>
          </div>
        )}

        {messages.length === 0 && (
          <div className="px-4 py-10 text-center">
            <p className="text-sm text-muted-foreground">No messages yet</p>
            <p className="mt-1 text-xs text-muted-foreground/70">Be the first to say something in #{channelName}.</p>
          </div>
        )}

        {searching && visible.length === 0 && (
          <div className="px-4 py-10 text-center">
            <p className="text-sm text-muted-foreground">No messages match "{query.trim()}"</p>
            <p className="mt-1 text-xs text-muted-foreground/70">Search covers the {messages.length} loaded messages.</p>
          </div>
        )}

        {timeline.map(item =>
          item.type === 'day' ? (
            <div key={item.key} role="separator" className="mx-4 mt-4 mb-1 flex items-center gap-3">
              <span className="h-px flex-1 bg-border" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{item.label}</span>
              <span className="h-px flex-1 bg-border" />
            </div>
          ) : (
            <MessageItem
              key={item.key}
              message={item.message}
              grouped={item.grouped}
              currentUserId={currentUserId}
              canModerate={canModerate}
              highlight={searching ? query.trim() : undefined}
              flash={flashId === item.message.id}
              onEdit={onEdit}
              onRequestDelete={onRequestDelete}
              onRetry={onRetry}
              onDiscard={onDiscard}
              reactions={getReactions(item.message.id)}
              pinned={pinnedIds.has(item.message.id)}
              extras={extras}
              getNameColor={getNameColor}
            />
          ),
        )}
      </div>

      {!atBottom && newCount > 0 && (
        <button
          type="button"
          onClick={() => { scrollToBottom('smooth'); setNewCount(0); }}
          className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-primary/50 bg-card px-3 py-1.5 text-xs font-medium text-primary shadow-lg transition-colors hover:bg-nexus-light"
        >
          <ArrowDown className="h-3.5 w-3.5" />
          New messages{newCount > 1 ? ` (${newCount})` : ''}
        </button>
      )}
    </div>
  );
};

// ── Message input ────────────────────────────────────────────────────────────
const MAX_SUGGESTIONS = 8;

const MessageInput: React.FC<{
  channelName: string;
  disabled: boolean;
  /** SEND_MESSAGES missing: the composer is shown but locked. */
  locked: boolean;
  customEmojis: CustomEmoji[];
  sendMessage: (content: string) => Promise<boolean>;
}> = ({ channelName, disabled, locked, customEmojis, sendMessage }) => {
  const [value, setValue] = useState('');
  const [caret, setCaret] = useState(0);
  const [activeIdx, setActiveIdx] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const listId = useId();

  const query = useMemo(() => findShortcodeQuery(value, caret), [value, caret]);
  const suggestions = useMemo<AutocompleteItem[]>(() => {
    if (!query || dismissedAt === `${query.start}:${query.query}`) return [];
    const custom = searchCustomEmojis(customEmojis, query.query, MAX_SUGGESTIONS).map<AutocompleteItem>(c => ({
      key: `c:${c.id}`, label: `:${c.name}:`, insert: `:${c.name}:`, imageUrl: c.image_url,
    }));
    const uni = searchEmojis(EMOJIS, query.query, MAX_SUGGESTIONS - custom.length).map<AutocompleteItem>(e => ({
      key: `u:${e.char}`, label: `:${e.name}:`, insert: e.char, char: e.char,
    }));
    return [...custom, ...uni].slice(0, MAX_SUGGESTIONS);
  }, [query, dismissedAt, customEmojis]);
  const queryKey = query ? `${query.start}:${query.query}` : '';
  useEffect(() => { setActiveIdx(0); }, [queryKey]);

  // Restore the caret after a programmatic edit
  useLayoutEffect(() => {
    if (pendingCaret.current === null) return;
    const el = textareaRef.current;
    if (el) { el.focus(); el.setSelectionRange(pendingCaret.current, pendingCaret.current); setCaret(pendingCaret.current); }
    pendingCaret.current = null;
  }, [value]);

  const acceptSuggestion = (item: AutocompleteItem) => {
    if (!query) return;
    const done = applyShortcodeCompletion(value, query.start, caret, item.insert);
    pendingCaret.current = done.caret;
    setValue(done.text.slice(0, MAX_MESSAGE_LENGTH));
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
    const content = value;
    setValue('');
    void sendMessage(content);
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggestions.length > 0 && !e.nativeEvent.isComposing) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx(i => (i + 1) % suggestions.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx(i => (i - 1 + suggestions.length) % suggestions.length); return; }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); acceptSuggestion(suggestions[activeIdx] ?? suggestions[0]); return; }
      if (e.key === 'Escape') { e.preventDefault(); if (query) setDismissedAt(queryKey); return; }
    }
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

  return (
    <div className="relative px-4 pb-4 pt-1 flex-shrink-0">
      <EmojiAutocomplete
        items={suggestions}
        activeIndex={activeIdx}
        listId={listId}
        onPick={acceptSuggestion}
        onHover={setActiveIdx}
      />
      <div className="flex items-end gap-2 rounded-lg border border-border bg-nexus-darkest px-3 py-2 transition-shadow focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/40">
        <textarea
          ref={textareaRef}
          value={value}
          onChange={e => { setValue(e.target.value.slice(0, MAX_MESSAGE_LENGTH)); setCaret(e.target.selectionStart); }}
          onSelect={e => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={handleKeyDown}
          placeholder={locked ? "You don't have permission to send messages here" : `Message #${channelName}`}
          aria-label={`Message #${channelName}`}
          role="combobox"
          aria-expanded={suggestions.length > 0}
          aria-controls={suggestions.length > 0 ? listId : undefined}
          aria-activedescendant={suggestions.length > 0 ? `${listId}-${activeIdx}` : undefined}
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
      <p className="mt-1 px-1 text-[10px] text-muted-foreground/60 hidden sm:block">
        Enter to send · Shift+Enter for a new line · **bold** *italic* `code` · :emoji:
      </p>
    </div>
  );
};

// ── Main ChatArea ────────────────────────────────────────────────────────────
const ChatArea: React.FC = () => {
  const {
    selectedChannelId, selectedServerId, showMembersSidebar, toggleMembersSidebar,
    activeVoiceChannelId, setActiveVoiceChannel,
  } = useApp();
  const { user } = useAuth();
  const { channels } = useChannels(selectedServerId);
  const channel = channels.find(c => c.id === selectedChannelId);
  const {
    messages, loading, hasMore, loadingOlder, loadOlder, sendMessage, retryMessage, discardMessage, editMessage, deleteMessage,
  } = useMessages(selectedChannelId);

  const { can } = useChannelPermissions(selectedServerId, selectedChannelId);
  const canPin = can(PERM.MANAGE_MESSAGES);
  const canReact = can(PERM.ADD_REACTIONS);
  const canSend = can(PERM.SEND_MESSAGES);
  const { emojis, emojiMap, emojiById } = useEmojis(selectedServerId);
  const { pins, pinnedIds, loading: pinsLoading, pinMessage, unpinMessage } = usePins(selectedChannelId);
  const messageIds = useMemo(() => messages.map(m => m.id), [messages]);
  const { getReactions, toggleReaction } = useReactions(selectedChannelId, messageIds, canReact);
  const [jump, setJump] = useState<{ id: string; n: number } | null>(null);

  const roleColors = useMemberRoleColors(selectedServerId);
  const getNameColor = useCallback((userId: string) => roleColors.get(userId), [roleColors]);

  const extras = useMemo<MessageExtras>(() => ({
    customEmojis: emojis,
    emojiMap,
    emojiById,
    canReact,
    canPin,
    onToggleReaction: (messageId, emoji) => { void toggleReaction(messageId, emoji); },
    onPin: messageId => { void pinMessage(messageId); },
    onUnpin: messageId => { void unpinMessage(messageId); },
  }), [emojis, emojiMap, emojiById, canReact, canPin, toggleReaction, pinMessage, unpinMessage]);

  const [query, setQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<LocalMessage | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // A search never leaks from one channel to another
  useEffect(() => { setQuery(''); }, [selectedChannelId]);

  const voiceChannel = activeVoiceChannelId ? channels.find(c => c.id === activeVoiceChannelId) : null;

  const handleLeaveVoice = async () => {
    if (user) await leaveVoiceChannel(user.id);
    setActiveVoiceChannel(null);
  };

  if (voiceChannel && selectedChannelId === activeVoiceChannelId) {
    const displayName = user?.username ?? 'User';
    return (
      <JitsiVoicePanel
        channelId={voiceChannel.id}
        channelName={voiceChannel.name}
        username={displayName}
        onLeave={handleLeaveVoice}
      />
    );
  }

  if (!selectedChannelId || !channel) {
    return (
      <div className="flex-1 bg-background flex flex-col items-center justify-center text-muted-foreground gap-3">
        <Hash className="w-16 h-16 opacity-20" />
        <p className="text-lg font-semibold">No channel selected</p>
        <p className="text-sm opacity-60">Pick a channel from the sidebar to start chatting</p>
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const resultCount = q
    ? messages.filter(m => m.content.toLowerCase().includes(q) || (m.profiles?.username ?? '').toLowerCase().includes(q)).length
    : 0;

  return (
    <div className="flex-1 flex flex-col bg-background min-w-0 min-h-0">
      {/* Channel header */}
      <header className="h-12 min-h-[48px] px-4 flex items-center gap-3 border-b border-border flex-shrink-0">
        <Hash className="w-5 h-5 text-primary" aria-hidden="true" />
        <h1 className="font-semibold text-foreground text-sm">{channel.name}</h1>
        {channel.topic && (
          <>
            <div className="hidden md:block w-px h-5 bg-border" />
            <span className="hidden md:block text-xs text-muted-foreground truncate" title={channel.topic}>{channel.topic}</span>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              ref={searchRef}
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') { setQuery(''); searchRef.current?.blur(); } }}
              placeholder="Search messages"
              aria-label="Search messages in this channel"
              className="w-36 rounded-md border border-border bg-nexus-darkest py-1 pl-7 pr-7 text-xs text-foreground transition-[width] placeholder:text-muted-foreground/60 focus:w-56 focus:border-primary/60 focus:outline-none focus:ring-1 focus:ring-primary/40"
            />
            {query && (
              <button
                type="button"
                onClick={() => { setQuery(''); searchRef.current?.focus(); }}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {q && (
            <span className="hidden sm:inline text-xs text-muted-foreground tabular-nums" role="status">
              {resultCount} {resultCount === 1 ? 'result' : 'results'}
            </span>
          )}
          <PinnedMessagesPanel
            pins={pins}
            loading={pinsLoading}
            canPin={canPin}
            onUnpin={id => { void unpinMessage(id); }}
            onJump={id => { setQuery(''); setJump(j => ({ id, n: (j?.n ?? 0) + 1 })); }}
          />
          <button
            type="button"
            onClick={toggleMembersSidebar}
            aria-pressed={showMembersSidebar}
            title={showMembersSidebar ? 'Hide member list' : 'Show member list'}
            aria-label={showMembersSidebar ? 'Hide member list' : 'Show member list'}
            className={`rounded-md p-1.5 transition-colors hover:bg-nexus-light ${showMembersSidebar ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}
          >
            <Users className="h-4 w-4" />
          </button>
        </div>
      </header>

      <MessageList
        key={`list-${channel.id}`}
        channelName={channel.name}
        channelTopic={channel.topic}
        messages={messages}
        loading={loading}
        query={query}
        currentUserId={user?.id ?? ''}
        canModerate={canPin}
        onEdit={editMessage}
        onRequestDelete={setDeleteTarget}
        onRetry={retryMessage}
        onDiscard={discardMessage}
        getReactions={getReactions}
        pinnedIds={pinnedIds}
        extras={extras}
        getNameColor={getNameColor}
        jump={jump}
        hasMore={hasMore}
        loadingOlder={loadingOlder}
        onLoadOlder={loadOlder}
      />

      <MessageInput key={`input-${channel.id}`} channelName={channel.name} disabled={!user} locked={!canSend} customEmojis={emojis} sendMessage={sendMessage} />

      <AlertDialog open={!!deleteTarget} onOpenChange={open => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent className="bg-card border-border">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete message</AlertDialogTitle>
            <AlertDialogDescription>
              This can't be undone. The message will be permanently deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteTarget && (
            <blockquote className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-border bg-nexus-darkest px-3 py-2 text-sm text-foreground/80">
              {trimMessageContent(deleteTarget.content).slice(0, 400)}
            </blockquote>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (deleteTarget) void deleteMessage(deleteTarget.id); setDeleteTarget(null); }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default ChatArea;
