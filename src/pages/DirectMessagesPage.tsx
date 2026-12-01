import React, { useRef, useEffect, useLayoutEffect, useState, useMemo, useCallback } from 'react';
import { MessageCircle, Search, Send, Users, ChevronDown } from 'lucide-react';
import { format, isToday, isYesterday, isSameDay, formatDistanceToNowStrict } from 'date-fns';
import { useDirectMessages, useDMConversations, useDMProfile, type DMConversation, type DMMessage } from '@/hooks/useDirectMessages';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import UserAvatar from '@/components/UserAvatar';
import { Skeleton } from '@/components/ui/skeleton';
import type { Profile } from '@/types/database';

const MAX_LENGTH = 2000;
const GROUP_WINDOW_MS = 5 * 60 * 1000;

function formatTimestamp(ts: string) {
  const d = new Date(ts);
  if (isToday(d)) return `Today at ${format(d, 'h:mm a')}`;
  if (isYesterday(d)) return `Yesterday at ${format(d, 'h:mm a')}`;
  return format(d, 'MM/dd/yyyy h:mm a');
}

function formatDay(ts: string) {
  const d = new Date(ts);
  if (isToday(d)) return 'Today';
  if (isYesterday(d)) return 'Yesterday';
  return format(d, 'MMMM d, yyyy');
}

function shortAgo(ts: string) {
  const d = new Date(ts);
  if (isToday(d)) return format(d, 'h:mm a');
  if (isYesterday(d)) return 'Yesterday';
  return formatDistanceToNowStrict(d, { addSuffix: false }).replace(/ (\w)\w*/, '$1') + ' ago';
}

// ── Conversation list ─────────────────────────────────────────────────────────
const ConversationList: React.FC<{ draftProfile: Profile | null }> = ({ draftProfile }) => {
  const { selectedDMUserId, setSelectedDMUser, setAppView } = useApp();
  const { conversations, loading } = useDMConversations();
  const [search, setSearch] = useState('');

  // A selected user without any message yet (e.g. just opened from the Friends page) still gets a row.
  const list: DMConversation[] = useMemo(() => {
    if (draftProfile && !conversations.some(c => c.userId === draftProfile.id)) {
      return [{ userId: draftProfile.id, profile: draftProfile, lastMessage: '', lastMessageAt: '', unread: 0 }, ...conversations];
    }
    return conversations;
  }, [conversations, draftProfile]);

  const q = search.trim().toLowerCase();
  const filtered = list.filter(c => !q || c.profile.username.toLowerCase().includes(q));

  return (
    <div className="w-64 min-w-[256px] bg-nexus-darker border-r border-border flex flex-col">
      <div className="px-3 pt-4 pb-3 border-b border-border/60">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.15em] text-muted-foreground px-1 mb-2.5">Direct messages</p>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search conversations"
            aria-label="Search conversations"
            className="w-full bg-nexus-darkest border border-border rounded-md pl-8 pr-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2">
        {loading && list.length === 0 ? (
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-2.5 px-2 py-2">
              <Skeleton className="w-9 h-9 rounded-full" />
              <div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-24" /><Skeleton className="h-2.5 w-32" /></div>
            </div>
          ))
        ) : filtered.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-sm text-muted-foreground">{q ? 'No conversation matches your search.' : 'No conversations yet.'}</p>
            {!q && (
              <button onClick={() => setAppView('friends')} className="mt-3 text-xs text-primary hover:underline">
                Find a friend to message
              </button>
            )}
          </div>
        ) : (
          filtered.map(conv => {
            const selected = selectedDMUserId === conv.userId;
            const unread = selected ? 0 : conv.unread;
            return (
              <button
                key={conv.userId}
                onClick={() => setSelectedDMUser(conv.userId)}
                aria-current={selected ? 'true' : undefined}
                className={`w-full flex items-center gap-2.5 px-2 py-2 rounded-md transition-colors mb-0.5 text-left border ${
                  selected ? 'bg-primary/10 border-primary/30 text-foreground' : 'border-transparent text-muted-foreground hover:bg-nexus-light/20 hover:text-foreground'
                }`}
              >
                <UserAvatar profile={conv.profile} size={36} showStatus ringClass="border-nexus-darker" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className={`text-sm truncate ${unread > 0 ? 'font-bold text-foreground' : 'font-medium'}`}>{conv.profile.username}</p>
                    {conv.lastMessageAt && <span className="text-[10px] text-muted-foreground/70 flex-shrink-0">{shortAgo(conv.lastMessageAt)}</span>}
                  </div>
                  <p className={`text-[11px] truncate ${unread > 0 ? 'text-foreground/80' : 'text-muted-foreground'}`}>
                    {conv.lastMessage || 'Say hello 👋'}
                  </p>
                </div>
                {unread > 0 && (
                  <span aria-label={`${unread} unread`} className="bg-nexus-red text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center flex-shrink-0">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};

// ── Chat pane ─────────────────────────────────────────────────────────────────
const DMChatView: React.FC<{ otherUserId: string }> = ({ otherUserId }) => {
  const { user } = useAuth();
  const { conversations } = useDMConversations();
  const { messages, loading, sending, sendDM } = useDirectMessages(otherUserId);
  const [value, setValue] = useState('');
  const [atBottom, setAtBottom] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);

  const convProfile = conversations.find(c => c.userId === otherUserId)?.profile;
  const fetchedProfile = useDMProfile(convProfile ? null : otherUserId);
  const otherProfile = convProfile ?? fetchedProfile;
  const currentUserId = user?.id ?? '';

  // Reset the draft and focus the composer when switching conversation
  useEffect(() => {
    setValue('');
    stickToBottom.current = true;
    textareaRef.current?.focus();
  }, [otherUserId]);

  const scrollToBottom = useCallback((smooth = true) => {
    bottomRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  useLayoutEffect(() => {
    const last = messages[messages.length - 1];
    if (stickToBottom.current || last?.sender_id === currentUserId) scrollToBottom(!loading && messages.length > 1);
  }, [messages, loading, currentUserId, scrollToBottom]);

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stickToBottom.current = near;
    setAtBottom(near);
  };

  // Auto-grow textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`;
  }, [value]);

  const handleSend = async () => {
    const content = value.trim();
    if (!content || sending) return;
    setValue('');
    stickToBottom.current = true;
    const ok = await sendDM(content);
    if (!ok) setValue(prev => prev || content); // give the text back so nothing is lost
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSend();
    }
  };

  // Group: same author within 5 minutes and the same day = compact. Day separators between days.
  const rows = useMemo(() => {
    const out: { msg: DMMessage; compact: boolean; day: string | null }[] = [];
    messages.forEach((msg, i) => {
      const prev = messages[i - 1];
      const newDay = !prev || !isSameDay(new Date(prev.created_at), new Date(msg.created_at));
      const compact = !newDay && !!prev &&
        prev.sender_id === msg.sender_id &&
        new Date(msg.created_at).getTime() - new Date(prev.created_at).getTime() < GROUP_WINDOW_MS;
      out.push({ msg, compact, day: newDay ? formatDay(msg.created_at) : null });
    });
    return out;
  }, [messages]);

  return (
    <div className="flex-1 flex flex-col bg-background min-w-0 min-h-0">
      <div className="h-12 min-h-[48px] px-4 flex items-center gap-3 border-b border-border flex-shrink-0">
        {otherProfile ? (
          <>
            <UserAvatar profile={otherProfile} size={28} showStatus />
            <span className="font-display font-semibold text-foreground text-sm">{otherProfile.username}</span>
            <span className="font-mono text-xs text-muted-foreground/60 -ml-1.5">#{otherProfile.discriminator}</span>
            {otherProfile.custom_status && (
              <>
                <div className="w-px h-4 bg-border" />
                <span className="text-xs text-muted-foreground truncate">{otherProfile.custom_status}</span>
              </>
            )}
          </>
        ) : (
          <Skeleton className="h-4 w-32" />
        )}
      </div>

      <div className="relative flex-1 min-h-0">
        {loading ? (
          <div className="h-full overflow-y-auto px-4 py-4 space-y-4" role="status" aria-label="Loading messages">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex gap-3">
                <Skeleton className="w-10 h-10 rounded-full flex-shrink-0" />
                <div className="space-y-2 flex-1"><Skeleton className="h-3 w-28" /><Skeleton className="h-4 w-2/3" /></div>
              </div>
            ))}
          </div>
        ) : (
          <div ref={containerRef} onScroll={handleScroll} className="h-full overflow-y-auto px-4 py-4">
            {/* Start-of-conversation banner */}
            {otherProfile && (
              <div className="mb-6 pb-4 border-b border-border/40">
                <UserAvatar profile={otherProfile} size={64} />
                <h2 className="font-display text-2xl font-bold text-foreground mt-3">{otherProfile.username}</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {messages.length === 0
                    ? <>This is the start of your conversation with <strong className="text-foreground">{otherProfile.username}</strong>. Say hello!</>
                    : <>This is the beginning of your direct message history with <strong className="text-foreground">{otherProfile.username}</strong>.</>}
                </p>
              </div>
            )}

            {rows.map(({ msg, compact, day }) => {
              const isOwn = msg.sender_id === currentUserId;
              const sender = msg.sender;
              const username = sender?.username ?? (isOwn ? user?.username : otherProfile?.username) ?? 'Unknown';
              const isTemp = msg.id.startsWith('temp_');
              return (
                <React.Fragment key={msg.id}>
                  {day && (
                    <div className="flex items-center gap-3 my-4" role="separator" aria-label={day}>
                      <div className="flex-1 h-px bg-border" />
                      <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{day}</span>
                      <div className="flex-1 h-px bg-border" />
                    </div>
                  )}
                  <div className={`group flex gap-3 py-0.5 px-2 -mx-2 rounded-md hover:bg-nexus-light/20 transition-colors ${!compact && !day ? 'pt-3' : ''} ${isTemp ? 'opacity-60' : ''}`}>
                    <div className="w-10 flex-shrink-0 mt-0.5">
                      {!compact ? (
                        <UserAvatar profile={{ id: msg.sender_id, username, avatar_url: sender?.avatar_url }} size={40} />
                      ) : (
                        <span className="text-[10px] text-muted-foreground/0 group-hover:text-muted-foreground/70 transition-colors block text-center leading-[22px] select-none">
                          {format(new Date(msg.created_at), 'HH:mm')}
                        </span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      {!compact && (
                        <div className="flex items-baseline gap-2 mb-0.5">
                          <span className="font-semibold text-sm text-foreground">{username}</span>
                          {sender?.discriminator && <span className="font-mono text-[10px] text-muted-foreground/60">#{sender.discriminator}</span>}
                          <span className="text-[10px] text-muted-foreground">{formatTimestamp(msg.created_at)}</span>
                          {isTemp && <span className="text-[10px] text-muted-foreground italic">Sending…</span>}
                        </div>
                      )}
                      <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap break-words">{msg.content}</p>
                    </div>
                  </div>
                </React.Fragment>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}

        {!loading && !atBottom && (
          <button
            onClick={() => scrollToBottom()}
            className="absolute bottom-4 right-6 inline-flex items-center gap-1 bg-primary text-primary-foreground text-xs px-3 py-1.5 rounded-full shadow-lg nexus-glow-sm hover:opacity-90 transition-opacity"
          >
            Jump to latest <ChevronDown className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="px-4 pb-4 pt-1">
        <div className="flex items-end gap-2 bg-nexus-darker border border-border focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15 rounded-lg px-3 py-2 transition-colors">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={e => setValue(e.target.value.slice(0, MAX_LENGTH))}
            onKeyDown={handleKeyDown}
            placeholder={otherProfile ? `Message @${otherProfile.username}` : 'Write a message…'}
            aria-label="Message"
            rows={1}
            className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none resize-none leading-5 max-h-[140px] overflow-y-auto"
          />
          {value.length > MAX_LENGTH - 200 && (
            <span className={`text-[10px] font-mono self-center ${value.length >= MAX_LENGTH ? 'text-destructive' : 'text-muted-foreground'}`}>{value.length}/{MAX_LENGTH}</span>
          )}
          <button
            onClick={() => void handleSend()}
            disabled={!value.trim() || sending}
            aria-label="Send message"
            title="Send (Enter)"
            className="text-primary hover:text-primary/80 disabled:text-muted-foreground/30 transition-colors flex-shrink-0 pb-0.5"
          >
            <Send className="w-5 h-5" />
          </button>
        </div>
        <p className="text-[10px] text-muted-foreground/60 mt-1.5 px-1 hidden sm:block">
          <kbd className="font-mono">Enter</kbd> to send &middot; <kbd className="font-mono">Shift + Enter</kbd> for a new line
        </p>
      </div>
    </div>
  );
};

// ── No conversation selected ──────────────────────────────────────────────────
const NoDMSelected: React.FC = () => {
  const { setAppView } = useApp();
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 bg-background px-6">
      <div className="w-16 h-16 rounded-2xl border border-border bg-nexus-darker flex items-center justify-center text-muted-foreground/60">
        <MessageCircle className="w-7 h-7" />
      </div>
      <p className="font-display text-lg font-semibold text-foreground">No conversation selected</p>
      <p className="text-sm text-muted-foreground max-w-xs">Pick a conversation on the left, or open one from your friends list.</p>
      <button onClick={() => setAppView('friends')} className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border text-sm text-foreground hover:border-primary/50 hover:text-primary transition-colors">
        <Users className="w-4 h-4" /> Open friends
      </button>
    </div>
  );
};

// ── Page ──────────────────────────────────────────────────────────────────────
const DirectMessagesPage: React.FC = () => {
  const { selectedDMUserId } = useApp();
  const { conversations } = useDMConversations();
  const known = !!selectedDMUserId && conversations.some(c => c.userId === selectedDMUserId);
  const draftProfile = useDMProfile(selectedDMUserId && !known ? selectedDMUserId : null);

  return (
    <div className="flex-1 flex min-w-0 min-h-0">
      <ConversationList draftProfile={draftProfile} />
      {selectedDMUserId ? <DMChatView otherUserId={selectedDMUserId} /> : <NoDMSelected />}
    </div>
  );
};

export default DirectMessagesPage;
