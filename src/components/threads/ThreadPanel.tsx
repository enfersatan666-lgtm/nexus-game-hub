import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MessageSquareText, X } from 'lucide-react';
import { useMessages, type LocalMessage } from '@/hooks/useMessages';
import { useReactions } from '@/hooks/useReactions';
import { useTyping } from '@/hooks/useTyping';
import MessageItem, { type MessageExtras } from '@/components/MessageItem';
import { MessageComposer, type ComposerReplyTarget } from '@/components/threads/MessageComposer';
import type { NewAttachment } from '@/lib/attachments';
import {
  groupMessages, replyCountLabel, replyExcerpt, resolveReplyPreview, trimMessageContent,
} from '@/lib/messageGrouping';
import { mentionsToPlain, messageMentionsUser, type MentionCandidate } from '@/lib/mentions';
import type { CustomEmoji } from '@/lib/emoji';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const SCROLL_THRESHOLD = 80;

export interface ThreadPanelProps {
  /** The root message (lives in the main list; replies are loaded here). */
  root: LocalMessage;
  channelId: string;
  channelName: string;
  currentUserId: string;
  /** Moderators can delete other people's messages. */
  canModerate: boolean;
  canReact: boolean;
  /** SEND_MESSAGES missing: composer locked. */
  locked: boolean;
  /** Channel-level extras of the main list (emojis, mention resolver, slots...). Pin / reaction callbacks are overridden here. */
  extras: MessageExtras;
  customEmojis: CustomEmoji[];
  mentionCandidates: readonly MentionCandidate[];
  myRoleIds: readonly string[];
  canMentionEveryone: boolean;
  getNameColor?: (userId: string) => string | undefined;
  onClose: () => void;
  /** Actions on the ROOT message are owned by the main list. */
  onEditRoot: (id: string, content: string) => Promise<boolean>;
  onRequestDeleteRoot: (m: LocalMessage) => void;
  onReport?: (m: LocalMessage) => void;
}

/** Right-hand thread view: the root message, its replies (realtime) and a dedicated composer. */
export const ThreadPanel: React.FC<ThreadPanelProps> = ({
  root, channelId, channelName, currentUserId, canModerate, canReact, locked, extras, customEmojis, mentionCandidates,
  myRoleIds, canMentionEveryone, getNameColor, onClose, onEditRoot, onRequestDeleteRoot, onReport,
}) => {
  const {
    messages, loading, hasMore, loadingOlder, loadOlder, sendMessage, retryMessage, discardMessage, editMessage,
    deleteMessage, lookupReply,
  } = useMessages(channelId, { threadRootId: root.id });

  const reactionIds = useMemo(() => [root.id, ...messages.map(m => m.id)], [root.id, messages]);
  const { getReactions, toggleReaction } = useReactions(channelId, reactionIds, canReact);
  // Typing events of a thread live on their own broadcast topic (the root id)
  const { typingUsers, notifyTyping } = useTyping(root.id);

  const [replyTarget, setReplyTarget] = useState<ComposerReplyTarget | null>(null);
  const [focusSignal, setFocusSignal] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState<LocalMessage | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const prevLen = useRef(0);

  const panelExtras = useMemo<MessageExtras>(() => ({
    ...extras,
    canReact,
    canPin: false,
    onToggleReaction: (messageId, emoji) => { void toggleReaction(messageId, emoji); },
    onPin: () => undefined,
    onUnpin: () => undefined,
  }), [extras, canReact, toggleReaction]);

  const timeline = useMemo(() => groupMessages(messages), [messages]);

  const previews = useMemo(() => {
    const resolver = extras.mentions?.resolver;
    const excerptOf = (c: string) => replyExcerpt(resolver ? mentionsToPlain(trimMessageContent(c), resolver) : c);
    const out = new Map<string, ReturnType<typeof resolveReplyPreview>>();
    for (const m of messages) out.set(m.id, resolveReplyPreview(m, id => (id === root.id
      ? { id: root.id, user_id: root.user_id, content: root.content, username: root.profiles?.username ?? null }
      : lookupReply(id)), excerptOf));
    return out;
  }, [messages, lookupReply, root, extras.mentions]);

  // Follow new replies unless the user scrolled up
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || loading) return;
    const grew = messages.length > prevLen.current;
    const first = prevLen.current === 0;
    prevLen.current = messages.length;
    if (!grew) return;
    const last = messages[messages.length - 1];
    if (first || atBottomRef.current || last.user_id === currentUserId) {
      el.scrollTo({ top: el.scrollHeight, behavior: first ? 'auto' : 'smooth' });
    }
  }, [messages, loading, currentUserId]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_THRESHOLD;
  };

  const jumpTo = useCallback((id: string) => {
    const target = scrollRef.current?.querySelector<HTMLElement>(`[id="message-${id}"]`);
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlashId(id);
    window.setTimeout(() => setFlashId(null), 2500);
  }, []);

  const handleReply = useCallback((m: LocalMessage) => {
    setReplyTarget({ id: m.id, username: m.profiles?.username ?? 'Unknown' });
    setFocusSignal(n => n + 1);
  }, []);

  const handleSend = useCallback((content: string, opts: { replyTo: string | null; attachments?: NewAttachment[] }) => {
    setReplyTarget(null);
    atBottomRef.current = true;
    return sendMessage(content, { replyTo: opts.replyTo, canMentionEveryone, attachments: opts.attachments });
  }, [sendMessage, canMentionEveryone]);

  const meCtx = extras.mentions?.currentUserId ?? currentUserId;

  return (
    <aside
      aria-label={`Thread in #${channelName}`}
      onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) onClose(); }}
      className="fixed inset-0 z-40 flex min-h-0 flex-col bg-background sm:static sm:z-auto sm:w-[22rem] sm:flex-shrink-0 sm:border-l sm:border-border lg:w-[26rem]"
    >
      <header className="flex h-12 min-h-[48px] flex-shrink-0 items-center gap-2 border-b border-border px-4">
        <MessageSquareText className="h-4 w-4 text-primary" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-foreground">Thread</h2>
        <span className="truncate text-xs text-muted-foreground">#{channelName}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close thread"
          title="Close thread (Esc)"
          className="ml-auto rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-nexus-light hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div ref={scrollRef} onScroll={onScroll} role="log" aria-live="polite" aria-label="Thread replies" className="min-h-0 flex-1 overflow-y-auto pb-3">
        <div className="border-b border-border pb-2">
          <MessageItem
            message={root}
            grouped={false}
            currentUserId={currentUserId}
            canModerate={canModerate}
            onEdit={onEditRoot}
            onRequestDelete={onRequestDeleteRoot}
            onRetry={() => undefined}
            onDiscard={() => undefined}
            reactions={getReactions(root.id)}
            pinned={false}
            extras={panelExtras}
            getNameColor={getNameColor}
            mentionsMe={messageMentionsUser(root, meCtx, myRoleIds)}
            onReport={onReport}
          />
        </div>

        <div role="separator" className="mx-4 mt-3 mb-1 flex items-center gap-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {loading ? 'Replies' : replyCountLabel(messages.length)}
          </span>
          <span className="h-px flex-1 bg-border" />
        </div>

        {hasMore && (
          <div className="flex justify-center px-4 py-2">
            <button
              type="button"
              onClick={loadOlder}
              disabled={loadingOlder}
              className="nexus-tag rounded-full border border-border px-3 py-1.5 text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-60"
            >
              {loadingOlder ? 'Loading…' : 'Load older replies'}
            </button>
          </div>
        )}

        {loading && (
          <div className="space-y-4 px-4 py-3" aria-busy="true" aria-label="Loading replies">
            {[0, 1].map(i => (
              <div key={i} className="flex gap-3">
                <Skeleton className="h-10 w-10 flex-shrink-0 rounded-full" />
                <div className="flex-1 space-y-2"><Skeleton className="h-3 w-24" /><Skeleton className="h-4 w-2/3" /></div>
              </div>
            ))}
          </div>
        )}

        {!loading && messages.length === 0 && (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">No replies yet. Start the conversation.</p>
        )}

        {timeline.map(item => {
          if (item.type === 'day') {
            return (
              <div key={item.key} role="separator" className="mx-4 mt-3 mb-1 flex items-center gap-3">
                <span className="h-px flex-1 bg-border" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{item.label}</span>
                <span className="h-px flex-1 bg-border" />
              </div>
            );
          }
          if (item.type === 'unread') return null;
          const m = item.message;
          return (
            <MessageItem
              key={item.key}
              message={m}
              grouped={item.grouped}
              currentUserId={currentUserId}
              canModerate={canModerate}
              flash={flashId === m.id}
              onEdit={editMessage}
              onRequestDelete={setDeleteTarget}
              onRetry={retryMessage}
              onDiscard={discardMessage}
              reactions={getReactions(m.id)}
              pinned={false}
              extras={panelExtras}
              getNameColor={getNameColor}
              replyPreview={previews.get(m.id) ?? null}
              onJumpToMessage={jumpTo}
              onReply={locked ? undefined : handleReply}
              mentionsMe={messageMentionsUser(m, meCtx, myRoleIds)}
              onReport={onReport}
            />
          );
        })}
      </div>

      <MessageComposer
        label={`Reply in thread, #${channelName}`}
        placeholder="Reply in thread"
        disabled={!currentUserId}
        locked={locked}
        customEmojis={customEmojis}
        onSend={handleSend}
        mentionCandidates={mentionCandidates}
        replyingTo={replyTarget}
        onCancelReply={() => setReplyTarget(null)}
        typingUsers={typingUsers}
        onTyping={notifyTyping}
        focusSignal={focusSignal}
        showHint={false}
        allowAttachments
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={open => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent className="bg-card border-border">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete reply</AlertDialogTitle>
            <AlertDialogDescription>This can't be undone. The reply will be permanently deleted.</AlertDialogDescription>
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
    </aside>
  );
};

export default ThreadPanel;
