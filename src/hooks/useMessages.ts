import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type { MessageWithProfile } from '@/types/database';

export const MAX_MESSAGE_LENGTH = 4000;
/** Messages fetched per page: the latest PAGE_SIZE first, older ones on demand. */
export const PAGE_SIZE = 50;

const PROFILE_SELECT = 'username, discriminator, avatar_url, status';
const MESSAGE_SELECT = `*, profiles:user_id (${PROFILE_SELECT})`;

/** A message as displayed locally: optimistic ones carry a delivery status. */
export type LocalMessage = MessageWithProfile & { status?: 'sending' | 'failed' };

const isTempId = (id: string) => id.startsWith('temp_');
const newTempId = () => `temp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export function useMessages(channelId: string | null) {
  const { user } = useAuth();
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [sendingCount, setSendingCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const channelRef = useRef<string | null>(channelId);
  channelRef.current = channelId;

  const messagesRef = useRef<LocalMessage[]>([]);
  messagesRef.current = messages;

  const fetchMessages = useCallback(async () => {
    if (!channelId) { setMessages([]); return; }
    try {
      const { data, error } = await supabase
        .from('messages')
        .select(`*, profiles:user_id (${PROFILE_SELECT})`)
        .eq('channel_id', channelId)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE);
      if (error) throw error;
      if (channelRef.current !== channelId) return; // channel changed meanwhile
      const rows = ((data ?? []) as MessageWithProfile[]).slice().reverse(); // oldest -> newest
      setHasMore((data ?? []).length === PAGE_SIZE);
      setMessages(rows);
    } catch {
      if (channelRef.current === channelId) toast.error('Failed to load messages');
    } finally {
      if (channelRef.current === channelId) setLoadedFor(channelId);
    }
  }, [channelId]);

  /** Loads the page of messages just before the oldest one we have. */
  const loadOlder = useCallback(async () => {
    if (!channelId || loadingOlder || !hasMore) return;
    const oldest = messagesRef.current.find(m => m.channel_id === channelId && !isTempId(m.id));
    if (!oldest) return;
    setLoadingOlder(true);
    try {
      const { data, error } = await supabase
        .from('messages')
        .select(MESSAGE_SELECT)
        .eq('channel_id', channelId)
        .lt('created_at', oldest.created_at)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE);
      if (error) throw error;
      if (channelRef.current !== channelId) return;
      const rows = ((data ?? []) as MessageWithProfile[]).slice().reverse();
      setHasMore((data ?? []).length === PAGE_SIZE);
      setMessages(prev => {
        const known = new Set(prev.map(m => m.id));
        return [...rows.filter(m => !known.has(m.id)), ...prev];
      });
    } catch {
      toast.error('Failed to load older messages');
    } finally {
      setLoadingOlder(false);
    }
  }, [channelId, loadingOlder, hasMore]);

  /** Inserts the message on the server and swaps the optimistic copy for the real row. */
  const deliver = useCallback(async (tempId: string, chId: string, userId: string, content: string) => {
    setSendingCount(c => c + 1);
    try {
      const { data, error } = await supabase
        .from('messages')
        .insert({ channel_id: chId, user_id: userId, content })
        .select(MESSAGE_SELECT)
        .single();
      if (error) throw error;
      const real = data as MessageWithProfile;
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

  const sendMessage = useCallback(async (raw: string): Promise<boolean> => {
    const content = raw.trim();
    if (!channelId || !user || !content) return false;
    if (content.length > MAX_MESSAGE_LENGTH) {
      toast.error(`Messages are limited to ${MAX_MESSAGE_LENGTH} characters`);
      return false;
    }
    const tempId = newTempId();
    const optimistic: LocalMessage = {
      id: tempId,
      channel_id: channelId,
      user_id: user.id,
      content,
      edited: false,
      created_at: new Date().toISOString(),
      status: 'sending',
      profiles: { username: user.username, discriminator: '0000', avatar_url: user.avatarUrl ?? null, status: 'online' },
    };
    setMessages(prev => [...prev, optimistic]);
    const ok = await deliver(tempId, channelId, user.id, content);
    if (!ok) toast.error('Message not sent. Use "Retry" to try again.');
    return ok;
  }, [channelId, user, deliver]);

  /** Retries a failed optimistic message. */
  const retryMessage = useCallback(async (tempId: string) => {
    const msg = messages.find(m => m.id === tempId);
    if (!msg || msg.status !== 'failed' || !user) return false;
    setMessages(prev => prev.map(m => (m.id === tempId ? { ...m, status: 'sending' as const } : m)));
    const ok = await deliver(tempId, msg.channel_id, user.id, msg.content);
    if (!ok) toast.error('Message still not sent. Check your connection.');
    return ok;
  }, [messages, user, deliver]);

  /** Drops a failed optimistic message without sending it. */
  const discardMessage = useCallback((tempId: string) => {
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
    setMessages(prev => prev.filter(m => m.id !== messageId));
    const { error } = await supabase.from('messages').delete().eq('id', messageId);
    if (error) {
      if (previous) {
        setMessages(prev => [...prev, previous].sort((a, b) => a.created_at.localeCompare(b.created_at)));
      }
      toast.error('Failed to delete message');
      return false;
    }
    return true;
  }, [messages, discardMessage]);

  // Reset + fetch on channel change
  useEffect(() => {
    setMessages([]);
    fetchMessages();
  }, [fetchMessages]);

  // Real-time subscription — one per channelId
  useEffect(() => {
    if (!channelId) return;

    const sub = supabase
      .channel(`messages_rt_${channelId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` },
        async (payload) => {
          const newMsg = payload.new as MessageWithProfile;
          if (messagesRef.current.some(m => m.id === newMsg.id)) return;

          const { data: profile } = await supabase
            .from('profiles')
            .select(PROFILE_SELECT)
            .eq('id', newMsg.user_id)
            .maybeSingle();

          const withProfile: LocalMessage = { ...newMsg, profiles: profile };
          setMessages(prev => (prev.some(m => m.id === newMsg.id) ? prev : [...prev, withProfile]));
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` },
        (payload) => {
          setMessages(prev => prev.map(m => (m.id === payload.new.id ? { ...m, ...payload.new, profiles: m.profiles } : m)));
        },
      )
      .on(
        'postgres_changes',
        // DELETE payloads only carry the primary key, so a channel filter would never match.
        { event: 'DELETE', schema: 'public', table: 'messages' },
        (payload) => {
          setMessages(prev => prev.filter(m => m.id !== (payload.old as { id: string }).id));
        },
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR') console.error(`[realtime] subscription error on messages_rt_${channelId}`);
      });

    return () => { supabase.removeChannel(sub); };
  }, [channelId]);

  // Derived so the very first render of a new channel already shows the skeleton, never stale rows
  const loading = !!channelId && loadedFor !== channelId;
  const channelMessages = useMemo(
    () => (channelId ? messages.filter(m => m.channel_id === channelId) : []),
    [messages, channelId],
  );

  return {
    messages: channelMessages, loading, sending: sendingCount > 0, hasMore, loadingOlder, loadOlder,
    sendMessage, retryMessage, discardMessage, editMessage, deleteMessage,
  };
}
