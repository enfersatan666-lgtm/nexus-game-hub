import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type { MessageWithProfile } from '@/types/database';

export function useMessages(channelId: string | null) {
  const { user } = useAuth();
  const [messages, setMessages] = useState<MessageWithProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  // Track temp IDs we've sent so the realtime INSERT handler can swap them out
  const pendingTempIds = useRef<Map<string, string>>(new Map()); // realMessageId -> tempId

  const fetchMessages = useCallback(async () => {
    if (!channelId) { setMessages([]); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('messages')
        .select(`
          *,
          profiles:user_id (
            username,
            discriminator,
            avatar_url,
            status
          )
        `)
        .eq('channel_id', channelId)
        .order('created_at', { ascending: true })
        .limit(100);

      if (error) throw error;
      setMessages((data ?? []) as MessageWithProfile[]);
    } catch (err: any) {
      toast.error('Failed to load messages');
    } finally {
      setLoading(false);
    }
  }, [channelId]);

  const sendMessage = useCallback(async (content: string) => {
    if (!channelId || !user || !content.trim()) return;
    setSending(true);

    // Optimistic update — show immediately with a temp id
    const tempId = `temp_${Date.now()}`;
    const optimistic: MessageWithProfile = {
      id: tempId,
      channel_id: channelId,
      user_id: user.id,
      content: content.trim(),
      edited: false,
      created_at: new Date().toISOString(),
      profiles: {
        username: user.username,
        discriminator: '0000',
        avatar_url: user.avatarUrl ?? null,
        status: 'online',
      },
    };
    setMessages(prev => [...prev, optimistic]);

    try {
      const { data, error } = await supabase
        .from('messages')
        .insert({ channel_id: channelId, user_id: user.id, content: content.trim() })
        .select(`*, profiles:user_id (username, discriminator, avatar_url, status)`)
        .single();

      if (error) throw error;

      const real = data as MessageWithProfile;

      // Register this real id so the realtime handler knows to skip it
      pendingTempIds.current.set(real.id, tempId);

      // Replace optimistic with confirmed server message
      setMessages(prev => prev.map(m => m.id === tempId ? real : m));
    } catch (err: any) {
      setMessages(prev => prev.filter(m => m.id !== tempId));
      toast.error('Failed to send message. Please try again.');
    } finally {
      setSending(false);
    }
  }, [channelId, user]);

  const editMessage = useCallback(async (messageId: string, newContent: string) => {
    // Optimistic local update
    setMessages(prev => prev.map(m => m.id === messageId ? { ...m, content: newContent, edited: true } : m));
    try {
      const { error } = await supabase
        .from('messages')
        .update({ content: newContent, edited: true })
        .eq('id', messageId);
      if (error) throw error;
    } catch (err: any) {
      toast.error('Failed to edit message');
      // Revert — refetch
      fetchMessages();
    }
  }, [fetchMessages]);

  const deleteMessage = useCallback(async (messageId: string) => {
    setMessages(prev => prev.filter(m => m.id !== messageId));
    try {
      const { error } = await supabase.from('messages').delete().eq('id', messageId);
      if (error) throw error;
    } catch (err: any) {
      toast.error('Failed to delete message');
      fetchMessages();
    }
  }, [fetchMessages]);

  // Initial fetch
  useEffect(() => {
    fetchMessages();
  }, [fetchMessages]);

  // Real-time subscription — one per channelId
  useEffect(() => {
    if (!channelId) return;

    const channelName = `messages_rt_${channelId}`;

    const sub = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` },
        async (payload) => {
          const newMsg = payload.new as MessageWithProfile;

          // If this INSERT came from us (we already have the temp + replaced with real),
          // pendingTempIds will have an entry — remove it and skip adding a duplicate.
          if (pendingTempIds.current.has(newMsg.id)) {
            pendingTempIds.current.delete(newMsg.id);
            return;
          }

          // Message from another user — fetch their profile and append
          const { data: profile } = await supabase
            .from('profiles')
            .select('username, discriminator, avatar_url, status')
            .eq('id', newMsg.user_id)
            .maybeSingle();

          const withProfile: MessageWithProfile = { ...newMsg, profiles: profile };

          setMessages(prev => {
            // Guard against duplicates
            if (prev.some(m => m.id === newMsg.id)) return prev;
            return [...prev, withProfile];
          });
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` },
        (payload) => {
          setMessages(prev =>
            prev.map(m => m.id === payload.new.id ? { ...m, ...payload.new } : m)
          );
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` },
        (payload) => {
          setMessages(prev => prev.filter(m => m.id !== (payload.old as any).id));
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log(`[realtime] subscribed to ${channelName}`);
        } else if (status === 'CHANNEL_ERROR') {
          console.error(`[realtime] subscription error on ${channelName}`);
        }
      });

    return () => {
      console.log(`[realtime] unsubscribing from ${channelName}`);
      supabase.removeChannel(sub);
    };
  }, [channelId]);

  return { messages, loading, sending, sendMessage, editMessage, deleteMessage };
}

