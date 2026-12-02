import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Hash, Search, Users, Volume2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { useMessages, type LocalMessage } from '@/hooks/useMessages';
import RetryPanel from '@/components/system/RetryPanel';
import { useChannels } from '@/hooks/useChannels';
import { useChannelPermissions } from '@/hooks/usePermissions';
import { usePins } from '@/hooks/usePins';
import { useReactions } from '@/hooks/useReactions';
import { useEmojis } from '@/hooks/useEmojis';
import { useMemberRoleColors } from '@/hooks/useMemberRoleColors';
import { PERM } from '@/lib/permissionBits';
import type { ReactionGroup } from '@/lib/emoji';
import { supabase } from '@/lib/supabase';
import { useRoles } from '@/hooks/useRoles';
import { useUnread } from '@/hooks/useUnread';
import { useTyping } from '@/hooks/useTyping';
import { PinnedMessagesPanel } from '@/components/pins/PinnedMessagesPanel';
import { VoicePanel } from '@/components/voice/VoicePanel';
import { VoiceChannelBanner, VoiceViewToggle } from '@/components/voice/VoiceChannelUi';
import { useVoiceActions } from '@/components/voice/useVoiceActions';
import MessageItem, { type MessageExtras } from '@/components/MessageItem';
import { MessageComposer, type ComposerReplyTarget } from '@/components/threads/MessageComposer';
import { MessageAttachments } from '@/components/attachments/MessageAttachments';
import { MessageEmbeds } from '@/components/embeds/MessageEmbeds';
import { useAttachmentsRealtime } from '@/hooks/useAttachments';
import type { NewAttachment } from '@/lib/attachments';
import { ThreadPanel } from '@/components/threads/ThreadPanel';
import { useMentionDirectory } from '@/components/threads/useMentionDirectory';
import ReportMessageDialog from '@/components/moderation/ReportMessageDialog';
import { useVoicePresenceCounts } from '@/hooks/useVoicePresence';
import {
  computeUnreadDivider, groupMessages, replyExcerpt, resolveReplyPreview, trimMessageContent,
  type ReplyPreview, type ThreadSummary,
} from '@/lib/messageGrouping';
import {
  mentionsToPlain, messageMentionsUser, type MentionCandidate, type MentionResolver,
} from '@/lib/mentions';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const SCROLL_THRESHOLD = 80;
/** Minimum gap between two mark_channel_read calls while messages keep arriving. */
const MARK_READ_MIN_INTERVAL_MS = 3000;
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
  loadError: boolean;
  onReload: () => void;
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
  myRoleIds: readonly string[];
  replyPreviews: ReadonlyMap<string, ReplyPreview | null>;
  threadSummaries: ReadonlyMap<string, ThreadSummary>;
  onReply: (m: LocalMessage) => void;
  onOpenThread: (m: LocalMessage) => void;
  onReport: (m: LocalMessage) => void;
  onJumpToMessage: (id: string) => void;
  /** Frozen "NEW" divider computed when the channel was opened (null = nothing unread). */
  unread: { firstUnreadId: string; unreadCount: number } | null;
  onAtBottomChange: (atBottom: boolean) => void;
  /** The channel is a voice channel: its text chat is shown with voice wording. */
  isVoice?: boolean;
}

const MessageList: React.FC<ListProps> = ({
  channelName, channelTopic, isVoice, messages, loading, loadError, onReload, query, currentUserId, canModerate,
  onEdit, onRequestDelete, onRetry, onDiscard, getReactions, pinnedIds, extras, getNameColor, jump, hasMore, loadingOlder, onLoadOlder,
  myRoleIds, replyPreviews, threadSummaries, onReply, onOpenThread, onReport, onJumpToMessage, unread, onAtBottomChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const prevLenRef = useRef(0);
  const initialScrollDone = useRef(false);
  const hashHandled = useRef(false);
  const [atBottom, setAtBottom] = useState(true);
  const [newCount, setNewCount] = useState(0);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [dividerAbove, setDividerAbove] = useState(false);

  const searching = query.trim().length > 0;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(m =>
      m.content.toLowerCase().includes(q) || (m.profiles?.username ?? '').toLowerCase().includes(q));
  }, [messages, query]);

  const unreadBeforeId = !searching && unread ? unread.firstUnreadId : null;
  const timeline = useMemo(
    () => groupMessages(visible, { groupConsecutive: !searching, unreadBeforeId }),
    [visible, searching, unreadBeforeId],
  );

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
    onAtBottomChange(bottom);
    if (bottom) setNewCount(0);
    const divider = el.querySelector<HTMLElement>('#unread-divider');
    setDividerAbove(!!divider && divider.getBoundingClientRect().bottom < el.getBoundingClientRect().top);
  };

  const scrollToDivider = () => {
    const el = containerRef.current;
    const divider = el?.querySelector<HTMLElement>('#unread-divider');
    if (!el || !divider) return;
    divider.scrollIntoView({ block: 'start', behavior: 'smooth' });
    setDividerAbove(false);
  };

  // Initial positioning + follow new messages unless the user scrolled up
  useLayoutEffect(() => {
    if (loading) return;
    const prevLen = prevLenRef.current;
    prevLenRef.current = messages.length;

    if (!initialScrollDone.current) {
      if (messages.length > 0) {
        // Opened with unread messages: land on the "NEW" divider, otherwise on the latest message
        const divider = unreadBeforeId ? containerRef.current?.querySelector<HTMLElement>('#unread-divider') : null;
        if (divider) { divider.scrollIntoView({ block: 'start' }); handleScroll(); } else { scrollToBottom('auto'); }
        initialScrollDone.current = true;
      }
      return;
    }
    if (searching || messages.length <= prevLen) return;
    const last = messages[messages.length - 1];
    if (last.user_id === currentUserId || atBottomRef.current) scrollToBottom('smooth');
    else setNewCount(c => c + (messages.length - prevLen));
  // eslint-disable-next-line react-hooks/exhaustive-deps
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
  if (loadError && messages.length === 0) {
    return (
      <div className="flex flex-1 min-h-0 items-center justify-center">
        <RetryPanel message="We could not load the messages. Check your connection and try again." onRetry={onReload} />
      </div>
    );
  }

  return (
    <div className="relative flex-1 min-h-0">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
        aria-label={`Messages in ${isVoice ? channelName : `#${channelName}`}`}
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
              {isVoice ? <Volume2 className="h-7 w-7" /> : <Hash className="h-7 w-7" />}
            </div>
            <h2 className="text-2xl font-bold text-foreground">{isVoice ? `Text chat for ${channelName}` : `Welcome to #${channelName}`}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {channelTopic || (isVoice ? `This is the start of the text chat of the ${channelName} voice channel.` : `This is the start of the #${channelName} channel.`)}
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
          ) : item.type === 'unread' ? (
            <div
              key={item.key}
              id="unread-divider"
              role="separator"
              aria-label={`New messages${unread ? `, ${unread.unreadCount} unread` : ''}`}
              className="mx-4 mt-3 mb-1 flex items-center gap-2"
            >
              <span className="h-px flex-1 bg-nexus-red/70" />
              <span className="rounded bg-nexus-red/15 px-1.5 py-px text-[10px] font-bold uppercase tracking-wider text-nexus-red">New</span>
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
              replyPreview={replyPreviews.get(item.message.id) ?? null}
              onJumpToMessage={onJumpToMessage}
              onReply={onReply}
              onOpenThread={onOpenThread}
              threadSummary={threadSummaries.get(item.message.id)}
              mentionsMe={item.message.user_id !== currentUserId && messageMentionsUser(item.message, currentUserId, myRoleIds)}
              onReport={onReport}
            />
          ),
        )}
      </div>

      {unread && !searching && dividerAbove && (
        <button
          type="button"
          onClick={scrollToDivider}
          className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-nexus-red/60 bg-card px-3 py-1.5 text-xs font-medium text-nexus-red shadow-lg transition-colors hover:bg-nexus-light"
        >
          <ArrowUp className="h-3.5 w-3.5" />
          Jump to first unread
        </button>
      )}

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

// ── Main ChatArea ────────────────────────────────────────────────────────────

/** EXTENSION SLOTS (Media agent): optional hooks into the composer and the message rows. */
export interface ChatAreaSlots {
  /** Buttons inside the composer bar, left of the emoji picker (e.g. "Attach file"). */
  composerAccessory?: React.ReactNode;
  /** Rendered between the reply chip and the composer bar (upload previews). */
  composerAboveSlot?: React.ReactNode;
  /** Attachments of a message, rendered under its text. */
  renderAttachments?: MessageExtras['renderAttachments'];
  /** Link previews / embeds of a message, rendered under its attachments. */
  renderEmbeds?: MessageExtras['renderEmbeds'];
}

/** Default renderers: attachments (images, video, audio, files) and embeds (link previews, inline images / GIFs). */
const defaultRenderAttachments: NonNullable<MessageExtras['renderAttachments']> = m => <MessageAttachments message={m} />;
const defaultRenderEmbeds: NonNullable<MessageExtras['renderEmbeds']> = m => <MessageEmbeds message={m} />;

const ChatArea: React.FC<ChatAreaSlots> = ({
  composerAccessory, composerAboveSlot, renderAttachments = defaultRenderAttachments, renderEmbeds = defaultRenderEmbeds,
}) => {
  const {
    selectedChannelId, selectedServerId, showMembersSidebar, toggleMembersSidebar,
    activeVoiceChannelId, setActiveVoiceChannel,
  } = useApp();
  const { user } = useAuth();
  const { channels } = useChannels(selectedServerId);
  const channel = channels.find(c => c.id === selectedChannelId);
  const {
    messages, loading, loadError, reload, hasMore, loadingOlder, loadOlder, sendMessage, retryMessage, discardMessage, editMessage, deleteMessage,
    threadSummaries, lookupReply,
  } = useMessages(selectedChannelId);

  useAttachmentsRealtime(selectedChannelId);
  const { can } = useChannelPermissions(selectedServerId, selectedChannelId);
  const canPin = can(PERM.MANAGE_MESSAGES);
  const canReact = can(PERM.ADD_REACTIONS);
  const canSend = can(PERM.SEND_MESSAGES);
  const { emojis, emojiMap, emojiById } = useEmojis(selectedServerId);
  const { pins, pinnedIds, loading: pinsLoading, pinMessage, unpinMessage } = usePins(selectedChannelId);
  const messageIds = useMemo(() => messages.map(m => m.id), [messages]);
  const { getReactions, toggleReaction } = useReactions(selectedChannelId, messageIds, canReact);
  const [jump, setJump] = useState<{ id: string; n: number } | null>(null);
  const canMentionEveryone = canPin; // MANAGE_MESSAGES

  // ── Mentions: members + roles (current names), resolver for rendering
  const dirUsers = useMentionDirectory(selectedServerId);
  const { customRoles, myRoleIds } = useRoles(selectedServerId);
  const authorNames = useRef(new Map<string, string>());
  for (const m of messages) if (m.profiles?.username) authorNames.current.set(m.user_id, m.profiles.username);
  const resolver = useMemo<MentionResolver>(() => {
    const users = new Map(dirUsers.map(u => [u.id, u.name]));
    const roles = new Map(customRoles.map(r => [r.id, { name: r.name, color: r.color }]));
    return {
      user: id => {
        const name = users.get(id) ?? authorNames.current.get(id);
        return name ? { name } : undefined;
      },
      role: id => roles.get(id),
    };
  }, [dirUsers, customRoles]);
  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    const list: MentionCandidate[] = [];
    if (canMentionEveryone) list.push({ key: 'everyone', kind: 'everyone', name: 'everyone', token: '@everyone' });
    for (const u of dirUsers) list.push({ key: `u:${u.id}`, id: u.id, kind: 'user', name: u.name, token: `<@${u.id}>`, avatarUrl: u.avatarUrl });
    for (const r of customRoles) {
      // `mentionable` is not part of the contract yet: a role is mentionable unless explicitly flagged false
      if ((r as { mentionable?: boolean }).mentionable === false) continue;
      list.push({ key: `r:${r.id}`, id: r.id, kind: 'role', name: r.name, token: `<@&${r.id}>`, color: r.color });
    }
    return list;
  }, [dirUsers, customRoles, canMentionEveryone]);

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
    mentions: { resolver, currentUserId: user?.id ?? '' },
    renderAttachments,
    renderEmbeds,
  }), [emojis, emojiMap, emojiById, canReact, canPin, toggleReaction, pinMessage, unpinMessage, resolver, user?.id, renderAttachments, renderEmbeds]);

  const [query, setQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<LocalMessage | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const [replyTarget, setReplyTarget] = useState<ComposerReplyTarget | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);
  const [threadRootId, setThreadRootId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<LocalMessage | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [windowFocused, setWindowFocused] = useState(() => (typeof document === 'undefined' ? true : document.hasFocus()));

  // A search, a reply draft or an open thread never leak from one channel to another
  useEffect(() => {
    setQuery('');
    setReplyTarget(null);
    setThreadRootId(null);
    setAtBottom(true);
  }, [selectedChannelId]);

  // ── Voice channels: their text chat lives in the channel itself. While connected to the selected one the
  // user can flip between the call and the chat; the call panel stays mounted (hidden) so nothing restarts.
  const isVoice = channel?.type === 'voice';
  const inCall = !!channel && isVoice && activeVoiceChannelId === channel.id;
  const [callView, setCallView] = useState<'call' | 'chat'>('call');
  useEffect(() => { setCallView('call'); }, [selectedChannelId, activeVoiceChannelId]);
  const showCall = inCall && callView === 'call';
  const voiceActions = useVoiceActions();
  const { counts: voiceCounts } = useVoicePresenceCounts(isVoice ? selectedServerId : null);

  const { typingUsers, notifyTyping } = useTyping(channel && channel.type !== 'voice' ? channel.id : null);

  // ── Unread: read last_read_at BEFORE marking the channel read, to place the "NEW" divider
  const userId = user?.id ?? null;
  const { byChannel, markRead } = useUnread(selectedServerId);
  const [lastRead, setLastRead] = useState<{ channelId: string; at: string | null } | null>(null);
  useEffect(() => {
    setLastRead(null);
    if (!selectedChannelId || !userId) return;
    let cancelled = false;
    void (async () => {
      let at: string | null = null;
      try {
        const { data } = await supabase
          .from('channel_reads')
          .select('last_read_at')
          .eq('user_id', userId)
          .eq('channel_id', selectedChannelId)
          .maybeSingle();
        at = (data as { last_read_at?: string } | null)?.last_read_at ?? null;
      } catch { /* table missing / offline: no divider */ }
      if (!cancelled) setLastRead({ channelId: selectedChannelId, at });
    })();
    return () => { cancelled = true; };
  }, [selectedChannelId, userId]);
  const lastReadReady = !!lastRead && lastRead.channelId === selectedChannelId;

  // The divider is frozen for the whole visit: computed once, when history and last_read_at are both known.
  const dividerRef = useRef<{ channelId: string; value: { firstUnreadId: string; unreadCount: number } | null } | null>(null);
  if (selectedChannelId && !loading && lastReadReady && dividerRef.current?.channelId !== selectedChannelId) {
    dividerRef.current = { channelId: selectedChannelId, value: computeUnreadDivider(messages, lastRead.at, user?.id ?? '') };
  }
  const divider = dividerRef.current?.channelId === selectedChannelId ? dividerRef.current.value : null;

  useEffect(() => {
    const on = () => setWindowFocused(true);
    const off = () => setWindowFocused(false);
    window.addEventListener('focus', on);
    window.addEventListener('blur', off);
    return () => { window.removeEventListener('focus', on); window.removeEventListener('blur', off); };
  }, []);

  // markRead: channel open + window focused + scrolled to the bottom. Throttled; also fires when new
  // unread messages show up while the user is reading (counter > 0 for the open channel).
  const unreadHere = selectedChannelId ? (byChannel[selectedChannelId]?.unread ?? 0) + (byChannel[selectedChannelId]?.mentions ?? 0) : 0;
  const markedOpenRef = useRef<string | null>(null);
  const lastMarkAtRef = useRef(0);
  useEffect(() => {
    if (!selectedChannelId || loading || !lastReadReady || !atBottom || !windowFocused || showCall) return;
    if (markedOpenRef.current === selectedChannelId && unreadHere === 0) return;
    const wait = Math.max(300, lastMarkAtRef.current + MARK_READ_MIN_INTERVAL_MS - Date.now());
    const t = window.setTimeout(() => {
      markedOpenRef.current = selectedChannelId;
      lastMarkAtRef.current = Date.now();
      void markRead(selectedChannelId);
    }, wait);
    return () => window.clearTimeout(t);
  }, [selectedChannelId, loading, lastReadReady, atBottom, windowFocused, showCall, unreadHere, markRead]);

  // ── Replies & threads
  const handleReply = useCallback((m: LocalMessage) => {
    setReplyTarget({ id: m.id, username: m.profiles?.username ?? 'Unknown' });
    setFocusSignal(n => n + 1);
  }, []);
  const handleOpenThread = useCallback((m: LocalMessage) => setThreadRootId(m.id), []);
  const handleReport = useCallback((m: LocalMessage) => setReportTarget(m), []);
  const handleJumpToMessage = useCallback((id: string) => {
    setQuery('');
    setJump(j => ({ id, n: (j?.n ?? 0) + 1 }));
  }, []);

  const threadRoot = threadRootId ? messages.find(m => m.id === threadRootId) ?? null : null;
  useEffect(() => {
    // The root was deleted (or its channel unloaded): nothing left to show
    if (threadRootId && !loading && !threadRoot) setThreadRootId(null);
  }, [threadRootId, threadRoot, loading]);

  const replyPreviews = useMemo(() => {
    const excerptOf = (c: string) => replyExcerpt(mentionsToPlain(trimMessageContent(c), resolver));
    const out = new Map<string, ReplyPreview | null>();
    for (const m of messages) {
      if (m.reply_to || m.reply_gone) out.set(m.id, resolveReplyPreview(m, lookupReply, excerptOf));
    }
    return out;
  }, [messages, lookupReply, resolver]);

  const handleSend = useCallback((content: string, opts: { replyTo: string | null; attachments?: NewAttachment[] }) => {
    setReplyTarget(null);
    return sendMessage(content, { replyTo: opts.replyTo, canMentionEveryone, attachments: opts.attachments });
  }, [sendMessage, canMentionEveryone]);

  const handleLeaveVoice = () => { void voiceActions.leave(); };
  const handleJoinVoice = () => { if (channel) void voiceActions.join(channel.id); };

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
    <div className="flex min-h-0 min-w-0 flex-1 bg-background">
    {inCall && (
      <div className={showCall ? 'flex flex-1 min-h-0 min-w-0' : 'hidden'}>
        <VoicePanel
          channelId={channel.id}
          channelName={channel.name}
          username={user?.username ?? 'User'}
          onLeave={handleLeaveVoice}
          headerExtra={<VoiceViewToggle view="call" onChange={setCallView} unread={unreadHere > 0} />}
        />
      </div>
    )}
    {!showCall && (<>
    <div className="flex-1 flex flex-col bg-background min-w-0 min-h-0">
      {/* Channel header */}
      <header className="h-12 min-h-[48px] px-4 flex items-center gap-3 border-b border-border flex-shrink-0">
        {isVoice ? <Volume2 className="w-5 h-5 text-primary" aria-hidden="true" /> : <Hash className="w-5 h-5 text-primary" aria-hidden="true" />}
        <h1 className="font-semibold text-foreground text-sm">{channel.name}</h1>
        {channel.topic && (
          <>
            <div className="hidden md:block w-px h-5 bg-border" />
            <span className="hidden md:block text-xs text-muted-foreground truncate" title={channel.topic}>{channel.topic}</span>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          {inCall && <VoiceViewToggle view="chat" onChange={setCallView} unread={unreadHere > 0} />}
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

      {isVoice && (
        <VoiceChannelBanner
          count={voiceCounts[channel.id] ?? 0}
          connectedHere={inCall}
          canConnect={can(PERM.CONNECT)}
          onJoin={handleJoinVoice}
          onReturn={() => setCallView('call')}
          onLeave={handleLeaveVoice}
        />
      )}

      <MessageList
        key={`list-${channel.id}`}
        isVoice={isVoice}
        channelName={channel.name}
        channelTopic={channel.topic}
        messages={messages}
        loading={loading || !lastReadReady}
        loadError={loadError}
        onReload={reload}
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
        myRoleIds={myRoleIds}
        replyPreviews={replyPreviews}
        threadSummaries={threadSummaries}
        onReply={handleReply}
        onOpenThread={handleOpenThread}
        onReport={handleReport}
        onJumpToMessage={handleJumpToMessage}
        unread={divider}
        onAtBottomChange={setAtBottom}
      />

      <MessageComposer
        key={`input-${channel.id}`}
        label={isVoice ? `Message ${channel.name}` : `Message #${channel.name}`}
        placeholder={isVoice ? `Message ${channel.name}` : `Message #${channel.name}`}
        disabled={!user}
        locked={!canSend}
        customEmojis={emojis}
        onSend={handleSend}
        mentionCandidates={mentionCandidates}
        replyingTo={replyTarget}
        onCancelReply={() => setReplyTarget(null)}
        typingUsers={typingUsers}
        onTyping={notifyTyping}
        focusSignal={focusSignal}
        captureTyping={!threadRootId}
        composerAccessory={composerAccessory}
        composerAboveSlot={composerAboveSlot}
        allowAttachments
      />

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

      {reportTarget && selectedServerId && (
        <ReportMessageDialog
          message={{ id: reportTarget.id, channel_id: reportTarget.channel_id }}
          serverId={selectedServerId}
          open
          onOpenChange={open => { if (!open) setReportTarget(null); }}
        />
      )}
    </div>

    {threadRoot && user && (
      <ThreadPanel
        key={`thread-${threadRoot.id}`}
        root={threadRoot}
        channelId={channel.id}
        channelName={channel.name}
        currentUserId={user.id}
        canModerate={canPin}
        canReact={canReact}
        locked={!canSend}
        extras={extras}
        customEmojis={emojis}
        mentionCandidates={mentionCandidates}
        myRoleIds={myRoleIds}
        canMentionEveryone={canMentionEveryone}
        getNameColor={getNameColor}
        onClose={() => setThreadRootId(null)}
        onEditRoot={editMessage}
        onRequestDeleteRoot={setDeleteTarget}
        onReport={handleReport}
      />
    )}
    </>)}
    </div>
  );
};

export default ChatArea;
