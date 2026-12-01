import React, { useRef, useEffect, useState } from 'react';
import { format, isToday, isYesterday } from 'date-fns';
import { Hash, Bell, Pin, Users, Search, Edit2, Trash2, MoreHorizontal } from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { useMessages } from '@/hooks/useMessages';
import { useChannels } from '@/hooks/useChannels';
import { useMembers, isStaff } from '@/hooks/useMembers';
import { JitsiVoicePanel } from '@/components/JitsiVoicePanel';
import { leaveVoiceChannel } from '@/hooks/useVoicePresence';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { Skeleton } from '@/components/ui/skeleton';
import type { MessageWithProfile } from '@/types/database';

// ── Timestamp formatter ──────────────────────────────────────────────────────
function formatTimestamp(ts: string) {
  const d = new Date(ts);
  if (isToday(d)) return `Today at ${format(d, 'h:mm a')}`;
  if (isYesterday(d)) return `Yesterday at ${format(d, 'h:mm a')}`;
  return format(d, 'MM/dd/yyyy');
}

// ── Single message bubble ────────────────────────────────────────────────────
const MessageBubble = React.memo(({
  msg,
  compact,
  onEdit,
  onDelete,
  currentUserId,
  canModerate,
}: {
  msg: MessageWithProfile;
  compact: boolean;
  onEdit: (id: string, content: string) => void;
  onDelete: (id: string) => void;
  currentUserId: string;
  canModerate: boolean;
}) => {
  const [hovered, setHovered] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editVal, setEditVal] = useState(msg.content);
  const profile = msg.profiles;
  const username = profile?.username ?? 'Unknown';
  const userId = msg.user_id;
  const isOwn = userId === currentUserId;

  const handleEditSave = () => {
    if (editVal.trim() && editVal !== msg.content) onEdit(msg.id, editVal.trim());
    setEditing(false);
  };

  return (
    <div
      className={`group relative flex gap-3 py-0.5 px-2 -mx-2 rounded-md hover:bg-nexus-light/20 transition-colors ${!compact ? 'pt-3' : ''}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Avatar / spacer */}
      <div className="w-10 flex-shrink-0 mt-0.5">
        {!compact ? (
          profile?.avatar_url ? (
            <img src={profile.avatar_url} alt={username} className="w-10 h-10 rounded-full object-cover" />
          ) : (
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground"
              style={{ background: getAvatarColor(userId) }}
            >
              {getInitials(username)}
            </div>
          )
        ) : (
          <span className="text-[10px] text-muted-foreground/0 group-hover:text-muted-foreground/60 transition-colors block text-center leading-[40px] select-none">
            {format(new Date(msg.created_at), 'HH:mm')}
          </span>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        {!compact && (
          <div className="flex items-baseline gap-2 mb-0.5">
            <span className="font-semibold text-sm text-foreground hover:underline cursor-pointer">{username}</span>
            {profile?.discriminator && (
              <span className="text-[10px] text-muted-foreground/60">#{profile.discriminator}</span>
            )}
            <span className="text-[10px] text-muted-foreground">{formatTimestamp(msg.created_at)}</span>
            {msg.edited && <span className="text-[10px] text-muted-foreground italic">(edited)</span>}
          </div>
        )}

        {editing ? (
          <div className="flex gap-2 items-center mt-1">
            <input
              className="flex-1 bg-nexus-darkest border border-border rounded-md px-2 py-1 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
              value={editVal}
              onChange={e => setEditVal(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleEditSave();
                if (e.key === 'Escape') setEditing(false);
              }}
              autoFocus
            />
            <button onClick={handleEditSave} className="text-xs text-primary hover:underline">Save</button>
            <button onClick={() => setEditing(false)} className="text-xs text-muted-foreground hover:underline">Cancel</button>
          </div>
        ) : (
          <div className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap break-words">
            {msg.content.split(/(```[\s\S]*?```)/g).map((part, i) => {
              if (part.startsWith('```') && part.endsWith('```')) {
                const code = part.slice(3, -3).replace(/^\w+\n/, '');
                return (
                  <pre key={i} className="bg-nexus-darkest rounded-md p-3 my-1 text-xs font-mono overflow-x-auto border border-border/50">
                    <code>{code}</code>
                  </pre>
                );
              }
              return <span key={i}>{part}</span>;
            })}
          </div>
        )}
      </div>

      {/* Hover actions */}
      {hovered && !editing && (
        <div className="absolute -top-3 right-2 flex items-center gap-0.5 bg-nexus-darker border border-border/50 rounded-md shadow-lg p-0.5 z-10">
          {isOwn && (
            <button
              onClick={() => setEditing(true)}
              className="p-1.5 hover:bg-nexus-light rounded text-muted-foreground hover:text-foreground transition-colors"
              title="Edit"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
          )}
          {(isOwn || canModerate) && (
            <button
              onClick={() => onDelete(msg.id)}
              className="p-1.5 hover:bg-nexus-light rounded text-muted-foreground hover:text-destructive transition-colors"
              title={isOwn ? "Supprimer" : "Supprimer (modération)"}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button className="p-1.5 hover:bg-nexus-light rounded text-muted-foreground hover:text-foreground transition-colors">
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
});

// ── Message list ─────────────────────────────────────────────────────────────
const MessageList: React.FC<{
  channelName: string;
  channelTopic: string | null;
  messages: MessageWithProfile[];
  loading: boolean;
  editMessage: (id: string, content: string) => void;
  deleteMessage: (id: string) => void;
}> = ({ channelName, channelTopic, messages, loading, editMessage, deleteMessage }) => {
  const { user } = useAuth();
  const { selectedServerId } = useApp();
  const { myRole } = useMembers(selectedServerId);
  const canModerate = isStaff(myRole);
  const currentUserId = user?.id ?? '';

  const bottomRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);

  // Auto-scroll on new messages if at bottom
  useEffect(() => {
    if (atBottom) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, atBottom]);

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    const threshold = 100;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < threshold);
  };

  const jumpToBottom = () => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    setAtBottom(true);
  };

  if (loading) {
    return (
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="w-10 h-10 rounded-full flex-shrink-0" />
            <div className="space-y-2 flex-1">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  // Group messages: same user within 5 minutes
  const grouped: { msg: MessageWithProfile; compact: boolean }[] = [];
  messages.forEach((msg, i) => {
    const prev = messages[i - 1];
    const isCompact = !!prev &&
      prev.user_id === msg.user_id &&
      new Date(msg.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60 * 1000;
    grouped.push({ msg, compact: isCompact });
  });

  return (
    <div className="relative flex-1 min-h-0">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto px-4 py-4 space-y-0"
      >
        {/* Welcome header */}
        <div className="mb-6 pb-4 border-b border-border/30">
          <div className="w-16 h-16 rounded-full bg-nexus-light flex items-center justify-center mb-3">
            <Hash className="w-8 h-8 text-foreground" />
          </div>
          <h2 className="text-2xl font-bold text-foreground">Welcome to #{channelName}!</h2>
          <p className="text-sm text-muted-foreground mt-1">
            {channelTopic || `This is the start of the #${channelName} channel.`}
          </p>
        </div>

        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <p className="text-muted-foreground">No messages yet.</p>
            <p className="text-sm text-muted-foreground/60 mt-1">Be the first to say something! 🎮</p>
          </div>
        )}

        {grouped.map(({ msg, compact }) => (
          <MessageBubble
            key={msg.id}
            msg={msg}
            compact={compact}
            currentUserId={currentUserId}
            canModerate={canModerate}
            onEdit={editMessage}
            onDelete={deleteMessage}
          />
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Jump to present */}
      {!atBottom && (
        <button
          onClick={jumpToBottom}
          className="absolute bottom-4 right-4 bg-primary text-primary-foreground text-xs px-3 py-1.5 rounded-full shadow-lg hover:bg-primary/90 transition-colors"
        >
          Jump to present ↓
        </button>
      )}
    </div>
  );
};

// ── Message input ─────────────────────────────────────────────────────────────
const MessageInput: React.FC<{
  channelName: string;
  sendMessage: (content: string) => Promise<void>;
  sending: boolean;
}> = ({ channelName, sendMessage, sending }) => {
  const { selectedChannelId } = useApp();
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const MAX = 2000;

  const handleSend = async () => {
    if (!value.trim() || sending) return;
    const content = value;
    setValue('');
    await sendMessage(content);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Auto-grow textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
    }
  }, [value]);

  const overLimit = value.length > 1800;

  return (
    <div className="px-4 pb-4">
      <div className="flex items-end gap-2 bg-nexus-light rounded-lg px-3 py-2">
        <textarea
          ref={textareaRef}
          value={value}
          onChange={e => setValue(e.target.value.slice(0, MAX))}
          onKeyDown={handleKeyDown}
          placeholder={`Message #${channelName}`}
          disabled={!selectedChannelId || sending}
          rows={1}
          className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none resize-none leading-5 max-h-[120px] overflow-y-auto"
        />
        <div className="flex items-center gap-2 flex-shrink-0">
          {overLimit && (
            <span className={`text-xs ${value.length >= MAX ? 'text-destructive' : 'text-nexus-yellow'}`}>
              {MAX - value.length}
            </span>
          )}
          <button
            onClick={handleSend}
            disabled={!value.trim() || sending || !selectedChannelId}
            className="text-primary hover:text-primary/80 disabled:text-muted-foreground/30 transition-colors"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
              <path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
};

// ── Main ChatArea ─────────────────────────────────────────────────────────────
const ChatArea: React.FC = () => {
  const { selectedChannelId, selectedServerId, toggleMembersSidebar, activeVoiceChannelId, setActiveVoiceChannel } = useApp();
  const { user } = useAuth();
  const { channels } = useChannels(selectedServerId);
  const channel = channels.find(c => c.id === selectedChannelId);
  const { messages, loading, sendMessage, sending, editMessage, deleteMessage } = useMessages(selectedChannelId);

  // If the user is in a voice channel and that voice channel is selected, show Jitsi
  const voiceChannel = activeVoiceChannelId ? channels.find(c => c.id === activeVoiceChannelId) : null;

  const handleLeaveVoice = async () => {
    if (user) await leaveVoiceChannel(user.id);
    setActiveVoiceChannel(null);
  };

  // Show Jitsi panel when user is in a voice channel and it's the selected channel
  if (voiceChannel && selectedChannelId === activeVoiceChannelId) {
    const displayName = user?.email?.split('@')[0] ?? 'User';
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

  return (
    <div className="flex-1 flex flex-col bg-background min-w-0 min-h-0">
      {/* Channel header */}
      <div className="h-12 min-h-[48px] px-4 flex items-center gap-3 border-b border-border/50 shadow-sm flex-shrink-0">
        <Hash className="w-5 h-5 text-muted-foreground" />
        <span className="font-semibold text-foreground text-sm">{channel.name}</span>
        {channel.topic && (
          <>
            <div className="w-px h-5 bg-border" />
            <span className="text-xs text-muted-foreground truncate">{channel.topic}</span>
          </>
        )}
        <div className="ml-auto flex items-center gap-3">
          <button className="text-muted-foreground hover:text-foreground transition-colors"><Bell className="w-4 h-4" /></button>
          <button className="text-muted-foreground hover:text-foreground transition-colors"><Pin className="w-4 h-4" /></button>
          <button onClick={toggleMembersSidebar} className="text-muted-foreground hover:text-foreground transition-colors"><Users className="w-4 h-4" /></button>
          <div className="relative">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <input className="bg-nexus-darkest rounded-md pl-7 pr-2 py-1 text-xs text-foreground w-36 placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary/50" placeholder="Search" />
          </div>
        </div>
      </div>

      {/* Messages */}
      <MessageList
        channelName={channel.name}
        channelTopic={channel.topic}
        messages={messages}
        loading={loading}
        editMessage={editMessage}
        deleteMessage={deleteMessage}
      />

      {/* Typing indicator placeholder */}
      <div className="px-4 h-6 flex items-center flex-shrink-0">
        <div className="flex items-center gap-1">
          <div className="flex gap-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40" style={{ animation: 'nexus-typing 1.4s ease-in-out infinite' }} />
            <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40" style={{ animation: 'nexus-typing 1.4s ease-in-out 0.2s infinite' }} />
            <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40" style={{ animation: 'nexus-typing 1.4s ease-in-out 0.4s infinite' }} />
          </div>
        </div>
      </div>

      {/* Input */}
      <MessageInput channelName={channel.name} sendMessage={sendMessage} sending={sending} />
    </div>
  );
};

export default ChatArea;
