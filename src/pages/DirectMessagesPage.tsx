import React, { useRef, useEffect, useState } from 'react';
import { MessageCircle, Search, Phone, Video, Users, Send } from 'lucide-react';
import { useDirectMessages, useDMConversations } from '@/hooks/useDirectMessages';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { format, isToday, isYesterday } from 'date-fns';
import { Skeleton } from '@/components/ui/skeleton';
import type { Profile } from '@/types/database';

const statusColors: Record<string, string> = {
  online: 'bg-nexus-green',
  idle: 'bg-nexus-yellow',
  dnd: 'bg-nexus-red',
  offline: 'bg-muted-foreground',
};

function formatTS(ts: string) {
  const d = new Date(ts);
  if (isToday(d)) return format(d, 'h:mm a');
  if (isYesterday(d)) return `Yesterday ${format(d, 'h:mm a')}`;
  return format(d, 'MM/dd/yyyy');
}

const UserAvatar: React.FC<{ profile: Partial<Profile> & { id?: string }; size?: string }> = ({ profile, size = '10' }) => {
  const cls = `w-${size} h-${size} rounded-full object-cover`;
  if (profile?.avatar_url) return <img src={profile.avatar_url} alt={profile.username} className={cls} />;
  return (
    <div
      className={`w-${size} h-${size} rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground flex-shrink-0`}
      style={{ background: getAvatarColor(profile?.id ?? 'default') }}
    >
      {getInitials(profile?.username ?? '?')}
    </div>
  );
};

// ── DM Conversation List ──────────────────────────────────────────────────────
const ConversationList: React.FC = () => {
  const { selectedDMUserId, setSelectedDMUser } = useApp();
  const { conversations } = useDMConversations();
  const [search, setSearch] = useState('');

  const filtered = conversations.filter(c =>
    !search || c.profile.username.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="w-60 min-w-[240px] bg-nexus-darker flex flex-col">
      <div className="px-3 pt-4 pb-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground px-1 mb-2">Direct Messages</p>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Find or start a conversation"
            className="w-full bg-nexus-darkest border border-border/50 rounded-md pl-8 pr-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary/50"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {filtered.length === 0 ? (
          <p className="text-xs text-muted-foreground px-2 py-4 text-center">No conversations yet</p>
        ) : (
          filtered.map(conv => (
            <button
              key={conv.userId}
              onClick={() => setSelectedDMUser(conv.userId)}
              className={`w-full flex items-center gap-2.5 px-2 py-2 rounded-md transition-colors mb-0.5 text-left ${
                selectedDMUserId === conv.userId
                  ? 'bg-nexus-light/30 text-foreground'
                  : 'text-muted-foreground hover:bg-nexus-light/20 hover:text-foreground'
              }`}
            >
              <div className="relative flex-shrink-0">
                <UserAvatar profile={conv.profile} size="8" />
                <div className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-nexus-darker ${statusColors[conv.profile.status ?? 'offline']}`} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{conv.profile.username}</p>
                {conv.lastMessage && (
                  <p className="text-[11px] text-muted-foreground truncate">{conv.lastMessage}</p>
                )}
              </div>
              {conv.unread > 0 && (
                <span className="bg-nexus-red text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center flex-shrink-0">
                  {conv.unread > 99 ? '99+' : conv.unread}
                </span>
              )}
            </button>
          ))
        )}
      </div>
    </div>
  );
};

// ── DM Chat View ──────────────────────────────────────────────────────────────
const DMChatView: React.FC<{ otherUserId: string }> = ({ otherUserId }) => {
  const { user } = useAuth();
  const { conversations } = useDMConversations();
  const { messages, loading, sending, sendDM } = useDirectMessages(otherUserId);
  const [value, setValue] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const otherProfile = conversations.find(c => c.userId === otherUserId)?.profile;
  const currentUserId = user?.id ?? '';

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Auto-grow textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
    }
  }, [value]);

  const handleSend = async () => {
    if (!value.trim() || sending) return;
    const content = value;
    setValue('');
    await sendDM(content);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Group messages by time proximity
  const grouped = messages.map((msg, i) => {
    const prev = messages[i - 1];
    const compact = !!prev &&
      prev.sender_id === msg.sender_id &&
      new Date(msg.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60 * 1000;
    return { msg, compact };
  });

  return (
    <div className="flex-1 flex flex-col bg-background min-w-0 min-h-0">
      {/* Header */}
      <div className="h-12 min-h-[48px] px-4 flex items-center gap-3 border-b border-border/50 shadow-sm flex-shrink-0">
        {otherProfile ? (
          <>
            <div className="relative">
              <UserAvatar profile={otherProfile} size="7" />
              <div className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-background ${statusColors[otherProfile.status ?? 'offline']}`} />
            </div>
            <span className="font-semibold text-foreground text-sm">{otherProfile.username}</span>
            {otherProfile.custom_status && (
              <>
                <div className="w-px h-4 bg-border" />
                <span className="text-xs text-muted-foreground truncate">{otherProfile.custom_status}</span>
              </>
            )}
          </>
        ) : (
          <span className="font-semibold text-foreground text-sm">Direct Message</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <button className="text-muted-foreground hover:text-foreground transition-colors" title="Voice Call">
            <Phone className="w-4 h-4" />
          </button>
          <button className="text-muted-foreground hover:text-foreground transition-colors" title="Video Call">
            <Video className="w-4 h-4" />
          </button>
          <button className="text-muted-foreground hover:text-foreground transition-colors" title="User Info">
            <Users className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Messages */}
      {loading ? (
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="w-10 h-10 rounded-full flex-shrink-0" />
              <div className="space-y-2 flex-1">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-4 py-4">
          {/* Welcome banner */}
          {messages.length === 0 && otherProfile && (
            <div className="mb-6 pb-4 border-b border-border/30">
              <div className="w-16 h-16 rounded-full mb-3 overflow-hidden">
                <UserAvatar profile={otherProfile} size="16" />
              </div>
              <h2 className="text-2xl font-bold text-foreground">{otherProfile.username}</h2>
              <p className="text-sm text-muted-foreground mt-1">
                This is the beginning of your direct message history with <strong>{otherProfile.username}</strong>.
              </p>
            </div>
          )}

          {grouped.map(({ msg, compact }) => {
            const isOwn = msg.sender_id === currentUserId;
            const senderProfile = msg.sender;
            const username = senderProfile?.username ?? (isOwn ? user?.username : 'Unknown') ?? 'Unknown';
            const isTemp = msg.id.startsWith('temp_');

            return (
              <div
                key={msg.id}
                className={`group flex gap-3 py-0.5 px-2 -mx-2 rounded-md hover:bg-nexus-light/20 transition-colors ${!compact ? 'pt-3' : ''} ${isTemp ? 'opacity-70' : ''}`}
              >
                <div className="w-10 flex-shrink-0 mt-0.5">
                  {!compact ? (
                    senderProfile?.avatar_url ? (
                      <img src={senderProfile.avatar_url} alt={username} className="w-10 h-10 rounded-full object-cover" />
                    ) : (
                      <div
                        className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground"
                        style={{ background: getAvatarColor(msg.sender_id) }}
                      >
                        {getInitials(username)}
                      </div>
                    )
                  ) : (
                    <span className="text-[10px] text-muted-foreground/0 group-hover:text-muted-foreground/60 transition-colors block text-center leading-[40px]">
                      {format(new Date(msg.created_at), 'HH:mm')}
                    </span>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  {!compact && (
                    <div className="flex items-baseline gap-2 mb-0.5">
                      <span className="font-semibold text-sm text-foreground">{username}</span>
                      <span className="text-[10px] text-muted-foreground">{formatTS(msg.created_at)}</span>
                      {isTemp && <span className="text-[10px] text-muted-foreground italic">Sending…</span>}
                    </div>
                  )}
                  <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap break-words">
                    {msg.content}
                  </p>
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>
      )}

      {/* Input */}
      <div className="px-4 pb-4">
        <div className="flex items-end gap-2 bg-nexus-light rounded-lg px-3 py-2">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={e => setValue(e.target.value.slice(0, 2000))}
            onKeyDown={handleKeyDown}
            placeholder={otherProfile ? `Message @${otherProfile.username}` : 'Message...'}
            disabled={sending}
            rows={1}
            className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none resize-none leading-5 max-h-[120px] overflow-y-auto"
          />
          <button
            onClick={handleSend}
            disabled={!value.trim() || sending}
            className="text-primary hover:text-primary/80 disabled:text-muted-foreground/30 transition-colors flex-shrink-0"
          >
            <Send className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};

// ── No Conversation Selected ──────────────────────────────────────────────────
const NoDMSelected: React.FC = () => (
  <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground gap-3 bg-background">
    <MessageCircle className="w-16 h-16 opacity-20" />
    <p className="text-lg font-semibold">No conversation selected</p>
    <p className="text-sm opacity-60">Pick a conversation or start a new one!</p>
  </div>
);

// ── DirectMessagesPage ────────────────────────────────────────────────────────
const DirectMessagesPage: React.FC = () => {
  const { selectedDMUserId } = useApp();

  return (
    <div className="flex-1 flex min-w-0 min-h-0">
      <ConversationList />
      {selectedDMUserId ? (
        <DMChatView otherUserId={selectedDMUserId} />
      ) : (
        <NoDMSelected />
      )}
    </div>
  );
};

export default DirectMessagesPage;
