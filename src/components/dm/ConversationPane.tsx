import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Send } from 'lucide-react';
import { format, isSameDay, isToday, isYesterday } from 'date-fns';
import UserAvatar from '@/components/UserAvatar';
import { Skeleton } from '@/components/ui/skeleton';

const MAX_LENGTH = 2000;
const GROUP_WINDOW_MS = 5 * 60 * 1000;

export interface PaneMessage {
  id: string;
  sender_id: string;
  content: string;
  created_at: string;
  sender?: { username: string; discriminator?: string; avatar_url: string | null } | null;
}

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

interface Props {
  /** Changes when the conversation changes: resets the draft and the scroll. */
  conversationKey: string;
  header: React.ReactNode;
  /** Docked call panel (renders nothing when there is no call). */
  callPanel?: React.ReactNode;
  /** Start-of-conversation banner, shown above the first message. */
  intro: React.ReactNode;
  messages: PaneMessage[];
  loading: boolean;
  sending: boolean;
  onSend: (content: string) => Promise<boolean>;
  placeholder: string;
  currentUserId: string;
  /** Username to show when a message has no sender profile. */
  fallbackName: (senderId: string) => string;
}

/** Grouped message list + composer shared by 1:1 DMs and group DMs (same look as before the groups feature). */
export const ConversationPane: React.FC<Props> = ({
  conversationKey, header, callPanel, intro, messages, loading, sending, onSend, placeholder, currentUserId, fallbackName,
}) => {
  const [value, setValue] = useState('');
  const [atBottom, setAtBottom] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);

  // Reset the draft and focus the composer when switching conversation
  useEffect(() => {
    setValue('');
    stickToBottom.current = true;
    textareaRef.current?.focus();
  }, [conversationKey]);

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
    const ok = await onSend(content);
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
    const out: { msg: PaneMessage; compact: boolean; day: string | null }[] = [];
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
      <div className="h-12 min-h-[48px] px-4 flex items-center gap-3 border-b border-border flex-shrink-0">{header}</div>
      {callPanel}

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
            {intro}

            {rows.map(({ msg, compact, day }) => {
              const sender = msg.sender;
              const username = sender?.username ?? fallbackName(msg.sender_id);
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
            placeholder={placeholder}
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
