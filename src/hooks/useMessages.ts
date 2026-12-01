import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type { MessageWithProfile } from '@/types/database';
import { extractMentions } from '@/lib/mentions';
import {
  bumpThreadSummary, buildThreadSummaries, type ReplySource, type ThreadSummary,
} from '@/lib/messageGrouping';
import { MAX_ATTACHMENTS, contentForSend, type NewAttachment } from '@/lib/attachments';
import {
  dropAttachments, getCachedAttachments, removeStorageObjects, saveAttachments, setOptimisticAttachments,
} from '@/hooks/useAttachments';

export const MAX_MESSAGE_LENGTH = 4000;
/** Messages fetched per page: the latest PAGE_SIZE first, older ones on demand. */
export const PAGE_SIZE = 50;

const PROFILE_SELECT = 'username, discriminator, avatar_url, status';
const MESSAGE_SELECT = `*, profiles:user_id (${PROFILE_SELECT})`;

/** Columns added by migration 0004 (optional so older rows / optimistic copies stay valid). */
export interface MessageExtraColumns {
  reply_to?: string | null;
  thread_root_id?: string | null;
  mentioned_user_ids?: string[];
  mentioned_role_ids?: string[];
  mention_everyone?: boolean;
}

/**
 * A message as displayed locally: optimistic ones carry a delivery status. `reply_gone` is a local marker
 * set when the replied-to message was deleted while we were watching (the database nulls reply_to then).
 */
export type LocalMessage = MessageWithProfile & MessageExtraColumns & {
  status?: 'sending' | 'failed';
  reply_gone?: boolean;
};

export interface UseMessagesOptions {
  /** Thread mode: load / send / listen to the replies of this root message instead of the main list. */
  threadRootId?: string | null;
}

export interface SendOptions {
  replyTo?: string | null;
  /** Only honoured server-side with MANAGE_MESSAGES; the composer passes the real permission. */
  canMentionEveryone?: boolean;
  /** Files already uploaded to storage; rows are inserted in message_attachments right after the message. */
  attachments?: NewAttachment[];
}

const SUMMARY_CHUNK = 100;
const NO_SUMMARIES: ReadonlyMap<string, ThreadSummary> = new Map();

const isTempId = (id: string) => id.startsWith('temp_');
const newTempId = () => `temp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

/** Marks every loaded message replying to `deletedId` as "original deleted". */
function markRepliesGone(list: LocalMessage[], deletedId: string): LocalMessage[] {
  if (!list.some(m => m.reply_to === deletedId)) return list;
  return list.map(m => (m.reply_to === deletedId ? { ...m, reply_to: null, reply_gone: true } : m));
}

const asReplySource = (m: LocalMessage): ReplySource => ({
  id: m.id, user_id: m.user_id, content: m.content, username: m.profiles?.username ?? null,
});

export function useMessages(channelId: string | null, options: UseMessagesOptions = {}) {
  const { user } = useAuth();
  const threadRootId = options.threadRootId ?? null;
  const isThread = threadRootId !== null;
  const scopeKey = channelId ? `${channelId}:${threadRootId ?? ''}` : null;

  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [sendingCount, setSendingCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [summaries, setSummaries] = useState<ReadonlyMap<string, ThreadSummary>>(NO_SUMMARIES);
  const [targets, setTargets] = useState<Record<string, ReplySource | 'missing'>>({});
  /** Uploaded files of messages still being sent (kept across retries), by temp id. */
  const outbox = useRef(new Map<string, NewAttachment[]>());
  const scopeRef = useRef<string | null>(scopeKey);
  scopeRef.current = scopeKey;
  const requestedTargets = useRef<Set<string>>(new Set());
  const summaryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const messagesRef = useRef<LocalMessage[]>([]);
  messagesRef.current = messages;

  /** One query for every loaded root id: reply count + last reply time. */
  const loadSummaries = useCallback(async (rootIds: string[], replace: boolean) => {
    if (isThread || !channelId || rootIds.length === 0) return;
    const scope = scopeRef.current;
    try {
      const rows: { thread_root_id: string | null; created_at: string }[] = [];
      for (let i = 0; i < rootIds.length; i += SUMMARY_CHUNK) {
        const { data, error } = await supabase
          .from('messages')
          .select('thread_root_id, created_at')
          .in('thread_root_id', rootIds.slice(i, i + SUMMARY_CHUNK));
        if (error) return; // migration not applied / transient: no thread affordance, no toast
        rows.push(...((data ?? []) as typeof rows));
      }
      if (scopeRef.current !== scope) return;
      const fresh = buildThreadSummaries(rows);
      setSummaries(prev => {
        const next = replace ? new Map<string, ThreadSummary>() : new Map(prev);
        fresh.forEach((v, k) => next.set(k, v));
        return next;
      });
    } catch { /* optional enrichment */ }
  }, [channelId, isThread]);

  const fetchMessages = useCallback(async () => {
    if (!channelId) { setMessages([]); return; }
    try {
      let q = supabase.from('messages').select(MESSAGE_SELECT).eq('channel_id', channelId);
      q = threadRootId ? q.eq('thread_root_id', threadRootId) : q.is('thread_root_id', null);
      const { data, error } = await q.order('created_at', { ascending: false }).limit(PAGE_SIZE);
      if (error) throw error;
      if (scopeRef.current !== scopeKey) return; // channel / thread changed meanwhile
      const rows = ((data ?? []) as LocalMessage[]).slice().reverse(); // oldest -> newest
      setHasMore((data ?? []).length === PAGE_SIZE);
      setMessages(rows);
      void loadSummaries(rows.map(r => r.id), true);
    } catch {
      if (scopeRef.current === scopeKey) toast.error(isThread ? 'Failed to load thread' : 'Failed to load messages');
    } finally {
      if (scopeRef.current === scopeKey) setLoadedFor(scopeKey);
    }
  }, [channelId, threadRootId, scopeKey, isThread, loadSummaries]);

  /** Loads the page of messages just before the oldest one we have. */
  const loadOlder = useCallback(async () => {
    if (!channelId || loadingOlder || !hasMore) return;
    const oldest = messagesRef.current.find(m => m.channel_id === channelId && !isTempId(m.id));
    if (!oldest) return;
    setLoadingOlder(true);
    try {
      let q = supabase.from('messages').select(MESSAGE_SELECT).eq('channel_id', channelId);
      q = threadRootId ? q.eq('thread_root_id', threadRootId) : q.is('thread_root_id', null);
      const { data, error } = await q
        .lt('created_at', oldest.created_at)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE);
      if (error) throw error;
      if (scopeRef.current !== scopeKey) return;
      const rows = ((data ?? []) as LocalMessage[]).slice().reverse();
      setHasMore((data ?? []).length === PAGE_SIZE);
      setMessages(prev => {
        const known = new Set(prev.map(m => m.id));
        return [...rows.filter(m => !known.has(m.id)), ...prev];
      });
      void loadSummaries(rows.map(r => r.id), false);
    } catch {
      toast.error('Failed to load older messages');
    } finally {
      setLoadingOlder(false);
    }
  }, [channelId, threadRootId, scopeKey, loadingOlder, hasMore, loadSummaries]);

  /** Inserts the message on the server and swaps the optimistic copy for the real row. */
  const deliver = useCallback(async (tempId: string, msg: LocalMessage) => {
    setSendingCount(c => c + 1);
    try {
      const row: Record<string, unknown> = { channel_id: msg.channel_id, user_id: msg.user_id, content: msg.content };
      // 0004 columns are only sent when used, so plain messages keep working on any schema version
      if (msg.reply_to) row.reply_to = msg.reply_to;
      if (msg.thread_root_id) row.thread_root_id = msg.thread_root_id;
      if (msg.mentioned_user_ids?.length) row.mentioned_user_ids = msg.mentioned_user_ids;
      if (msg.mentioned_role_ids?.length) row.mentioned_role_ids = msg.mentioned_role_ids;
      if (msg.mention_everyone) row.mention_everyone = true;
      const { data, error } = await supabase.from('messages').insert(row).select(MESSAGE_SELECT).single();
      if (error) throw error;
      const real = data as LocalMessage;
      const files = outbox.current.get(tempId);
      if (files?.length) {
        // Message row exists: now the attachment rows. A failure leaves a "Retry" button on the message.
        const saved = await saveAttachments(real, files);
        if (!saved) toast.error('Your message was sent but its attachments could not be saved. Use "Retry" on the message.');
        dropAttachments(tempId);
      }
      outbox.current.delete(tempId);
      setMessages(prev => {
        // The realtime INSERT may already have delivered the real row: never duplicate.
        const alreadyThere = prev.some(m => m.id === real.id);
        return alreadyThere
          ? prev.filter(m => m.id !== tempId)
          : prev.map(m => (m.id === tempId ? real : m));
      });
      return true;
    } catch {
      setMessages(prev => prev.map(m => (m.id === tempId ? { ...m, status: 'failed' as const } : m)));
      return false;
    } finally {
      setSendingCount(c => c - 1);
    }
  }, []);

  const sendMessage = useCallback(async (raw: string, opts: SendOptions = {}): Promise<boolean> => {
    const files = (opts.attachments ?? []).slice(0, MAX_ATTACHMENTS);
    // The database refuses empty content: attachment-only messages store a zero-width placeholder (hidden when rendered)
    const content = contentForSend(raw, files.length);
    if (!channelId || !user || !content) return false;
    if (content.length > MAX_MESSAGE_LENGTH) {
      toast.error(`Messages are limited to ${MAX_MESSAGE_LENGTH} characters`);
      return false;
    }
    const mentions = extractMentions(content);
    const tempId = newTempId();
    const optimistic: LocalMessage = {
      id: tempId,
      channel_id: channelId,
      user_id: user.id,
      content,
      edited: false,
      created_at: new Date().toISOString(),
      status: 'sending',
      reply_to: opts.replyTo ?? null,
      thread_root_id: threadRootId,
      mentioned_user_ids: mentions.userIds,
      mentioned_role_ids: mentions.roleIds,
      mention_everyone: mentions.everyone && !!opts.canMentionEveryone,
      profiles: { username: user.username, discriminator: '0000', avatar_url: user.avatarUrl ?? null, status: 'online' },
    };
    if (files.length) {
      outbox.current.set(tempId, files);
      setOptimisticAttachments(tempId, { channel_id: channelId, user_id: user.id }, files);
    }
    setMessages(prev => [...prev, optimistic]);
    const ok = await deliver(tempId, optimistic);
    if (!ok) toast.error('Message not sent. Use "Retry" to try again.');
    return ok;
  }, [channelId, user, threadRootId, deliver]);

  /** Retries a failed optimistic message. */
  const retryMessage = useCallback(async (tempId: string) => {
    const msg = messages.find(m => m.id === tempId);
    if (!msg || msg.status !== 'failed' || !user) return false;
    setMessages(prev => prev.map(m => (m.id === tempId ? { ...m, status: 'sending' as const } : m)));
    const ok = await deliver(tempId, msg);
    if (!ok) toast.error('Message still not sent. Check your connection.');
    return ok;
  }, [messages, user, deliver]);

  /** Drops a failed optimistic message without sending it. */
  const discardMessage = useCallback((tempId: string) => {
    outbox.current.delete(tempId);
    dropAttachments(tempId);
    setMessages(prev => prev.filter(m => m.id !== tempId));
  }, []);

  const editMessage = useCallback(async (messageId: string, newContent: string): Promise<boolean> => {
    const content = newContent.trim();
    if (isTempId(messageId) || !content) return false;
    if (content.length > MAX_MESSAGE_LENGTH) {
      toast.error(`Messages are limited to ${MAX_MESSAGE_LENGTH} characters`);
      return false;
    }
    const previous = messages.find(m => m.id === messageId);
    setMessages(prev => prev.map(m => (m.id === messageId ? { ...m, content, edited: true } : m)));
    const { error } = await supabase.from('messages').update({ content, edited: true }).eq('id', messageId);
    if (error) {
      if (previous) setMessages(prev => prev.map(m => (m.id === messageId ? previous : m)));
      toast.error('Failed to edit message');
      return false;
    }
    return true;
  }, [messages]);

  const deleteMessage = useCallback(async (messageId: string): Promise<boolean> => {
    if (isTempId(messageId)) { discardMessage(messageId); return true; }
    const previous = messages.find(m => m.id === messageId);
    const attachmentUrls = getCachedAttachments(messageId).map(a => a.url);
    setMessages(prev => markRepliesGone(prev.filter(m => m.id !== messageId), messageId));
    const { error } = await supabase.from('messages').delete().eq('id', messageId);
    if (error) {
      if (previous) {
        setMessages(prev => [...prev, previous].sort((a, b) => a.created_at.localeCompare(b.created_at)));
      }
      toast.error('Failed to delete message');
      return false;
    }
    // Attachment rows went away by cascade; the author also removes the files (best effort, RLS limits it to own folder)
    if (user && previous?.user_id === user.id && attachmentUrls.length) void removeStorageObjects(attachmentUrls, user.id);
    dropAttachments(messageId);
    return true;
  }, [messages, discardMessage, user]);

  // Reset + fetch on channel / thread change
  useEffect(() => {
    setMessages([]);
    setSummaries(NO_SUMMARIES);
    setTargets({});
    requestedTargets.current = new Set();
    fetchMessages();
  }, [fetchMessages]);

  // Fetch, in ONE query, the replied-to messages that are not part of the loaded page
  useEffect(() => {
    if (!channelId) return;
    const known = new Set(messages.map(m => m.id));
    const missing = [...new Set(messages.map(m => m.reply_to).filter((id): id is string => !!id))]
      .filter(id => !known.has(id) && !requestedTargets.current.has(id));
    if (missing.length === 0) return;
    missing.forEach(id => requestedTargets.current.add(id));
    const scope = scopeRef.current;
    void (async () => {
      const { data, error } = await supabase
        .from('messages')
        .select('id, user_id, content, profiles:user_id (username)')
        .in('id', missing.slice(0, 100));
      if (error || scopeRef.current !== scope) { missing.forEach(id => requestedTargets.current.delete(id)); return; }
      const found = new Map<string, ReplySource>();
      for (const r of (data ?? []) as unknown as { id: string; user_id: string; content: string; profiles: { username: string } | null }[]) {
        found.set(r.id, { id: r.id, user_id: r.user_id, content: r.content, username: r.profiles?.username ?? null });
      }
      setTargets(prev => {
        const next = { ...prev };
        for (const id of missing) next[id] = found.get(id) ?? 'missing';
        return next;
      });
    })();
  }, [channelId, messages]);

  // Real-time subscription — one per channel / thread
  useEffect(() => {
    if (!channelId) return;

    const refreshSummariesSoon = () => {
      if (isThread) return;
      if (summaryTimer.current) clearTimeout(summaryTimer.current);
      summaryTimer.current = setTimeout(() => {
        summaryTimer.current = null;
        void loadSummaries(messagesRef.current.map(m => m.id).filter(id => !isTempId(id)), true);
      }, 1000);
    };

    const sub = supabase
      .channel(isThread ? `messages_rt_${channelId}_t_${threadRootId}` : `messages_rt_${channelId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` },
        async (payload) => {
          const newMsg = payload.new as LocalMessage;
          const root = newMsg.thread_root_id ?? null;
          if (root !== threadRootId) {
            // A reply of some thread, seen from the main list: only the reply counter moves.
            if (!isThread && root) setSummaries(prev => bumpThreadSummary(prev, root, newMsg.created_at));
            return;
          }
          if (messagesRef.current.some(m => m.id === newMsg.id)) return;

          // Reuse the profile of a loaded message by the same author when possible (saves a request)
          const known = messagesRef.current.find(m => m.user_id === newMsg.user_id && m.profiles)?.profiles;
          const profile = known ?? (await supabase
            .from('profiles')
            .select(PROFILE_SELECT)
            .eq('id', newMsg.user_id)
            .maybeSingle()).data;

          const withProfile: LocalMessage = { ...newMsg, profiles: profile as LocalMessage['profiles'] };
          setMessages(prev => (prev.some(m => m.id === newMsg.id) ? prev : [...prev, withProfile]));
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` },
        (payload) => {
          setMessages(prev => prev.map(m => (m.id === payload.new.id
            ? { ...m, ...payload.new, profiles: m.profiles, reply_gone: m.reply_gone && !payload.new.reply_to }
            : m)));
        },
      )
      .on(
        'postgres_changes',
        // DELETE payloads only carry the primary key, so a channel filter would never match.
        { event: 'DELETE', schema: 'public', table: 'messages' },
        (payload) => {
          const id = (payload.old as { id: string }).id;
          const wasLoaded = messagesRef.current.some(m => m.id === id);
          setMessages(prev => markRepliesGone(prev.filter(m => m.id !== id), id));
          // Not one of ours: possibly a thread reply (counter changes). Debounced, one query.
          if (!wasLoaded) refreshSummariesSoon();
          else setSummaries(prev => { if (!prev.has(id)) return prev; const n = new Map(prev); n.delete(id); return n; });
        },
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR') console.error(`[realtime] subscription error on messages_rt_${channelId}`);
      });

    return () => {
      supabase.removeChannel(sub);
      if (summaryTimer.current) { clearTimeout(summaryTimer.current); summaryTimer.current = null; }
    };
  }, [channelId, threadRootId, isThread, loadSummaries]);

  // Derived so the very first render of a new channel already shows the skeleton, never stale rows
  const loading = !!scopeKey && loadedFor !== scopeKey;
  const channelMessages = useMemo(
    () => (channelId ? messages.filter(m => m.channel_id === channelId) : []),
    [messages, channelId],
  );

  /** Source of a replied-to message: loaded, fetched on demand, 'missing' (gone) or undefined (loading). */
  const lookupReply = useCallback((id: string): ReplySource | 'missing' | undefined => {
    const m = messages.find(x => x.id === id);
    return m ? asReplySource(m) : targets[id];
  }, [messages, targets]);

  return {
    messages: channelMessages, loading, sending: sendingCount > 0, hasMore, loadingOlder, loadOlder,
    sendMessage, retryMessage, discardMessage, editMessage, deleteMessage,
    threadSummaries: summaries, lookupReply,
  };
}
