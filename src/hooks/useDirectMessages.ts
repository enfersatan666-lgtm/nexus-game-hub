import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type { Profile } from '@/types/database';

export interface DMMessage {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  read: boolean;
  created_at: string;
  sender?: Pick<Profile, 'username' | 'discriminator' | 'avatar_url'> | null;
}

export interface DMConversation {
  userId: string;
  profile: Profile;
  lastMessage: string;
  lastMessageAt: string;
  unread: number;
}

export function useDirectMessages(otherUserId: string | null) {
  const { user } = useAuth();
  const currentUserId = user?.id ?? '';

  const [messages, setMessages] = useState<DMMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const pendingTempIds = useRef<Map<string, string>>(new Map());

  const fetchMessages = useCallback(async () => {
    if (!currentUserId || !otherUserId) { setMessages([]); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('direct_messages')
        .select(`
          *,
          sender:sender_id (username, discriminator, avatar_url)
        `)
        .or(
          `and(sender_id.eq.${currentUserId},receiver_id.eq.${otherUserId}),` +
          `and(sender_id.eq.${otherUserId},receiver_id.eq.${currentUserId})`
        )
        .order('created_at', { ascending: true });

      if (error) throw error;
      setMessages((data ?? []) as DMMessage[]);

      // Mark messages as read
      await supabase
        .from('direct_messages')
        .update({ read: true })
        .eq('sender_id', otherUserId)
        .eq('receiver_id', currentUserId)
        .eq('read', false);
    } catch {
      toast.error('Failed to load messages');
    } finally {
      setLoading(false);
    }
  }, [currentUserId, otherUserId]);

  const sendDM = useCallback(async (content: string) => {
    if (!currentUserId || !otherUserId || !content.trim()) return;
    setSending(true);

    const tempId = `temp_${Date.now()}`;
    const optimistic: DMMessage = {
      id: tempId,
      sender_id: currentUserId,
      receiver_id: otherUserId,
      content: content.trim(),
      read: false,
      created_at: new Date().toISOString(),
      sender: {
        username: user?.username ?? 'You',
        discriminator: '0000',
        avatar_url: user?.avatarUrl ?? null,
      },
    };
    setMessages(prev => [...prev, optimistic]);

    try {
      const { data, error } = await supabase
        .from('direct_messages')
        .insert({ sender_id: currentUserId, receiver_id: otherUserId, content: content.trim() })
        .select(`*, sender:sender_id (username, discriminator, avatar_url)`)
        .single();

      if (error) throw error;
      const real = data as DMMessage;
      pendingTempIds.current.set(real.id, tempId);
      setMessages(prev => prev.map(m => m.id === tempId ? real : m));
    } catch {
      setMessages(prev => prev.filter(m => m.id !== tempId));
      toast.error('Failed to send message.');
    } finally {
      setSending(false);
    }
  }, [currentUserId, otherUserId, user]);

  useEffect(() => {
    fetchMessages();
  }, [fetchMessages]);

  // Realtime
  useEffect(() => {
    if (!currentUserId || !otherUserId) return;

    const channelName = `dm_rt_${[currentUserId, otherUserId].sort().join('_')}`;
    const sub = supabase
      .channel(channelName)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'direct_messages',
      }, async (payload) => {
        const msg = payload.new as DMMessage;
        // Only process messages in this conversation
        const isInConversation =
          (msg.sender_id === currentUserId && msg.receiver_id === otherUserId) ||
          (msg.sender_id === otherUserId && msg.receiver_id === currentUserId);
        if (!isInConversation) return;

        // Skip own messages already added optimistically
        if (pendingTempIds.current.has(msg.id)) {
          pendingTempIds.current.delete(msg.id);
          return;
        }

        // Fetch sender profile
        const { data: profile } = await supabase
          .from('profiles')
          .select('username, discriminator, avatar_url')
          .eq('id', msg.sender_id)
          .maybeSingle();

        setMessages(prev => {
          if (prev.some(m => m.id === msg.id)) return prev;
          return [...prev, { ...msg, sender: profile }];
        });

        // Mark as read if we're the receiver
        if (msg.receiver_id === currentUserId) {
          await supabase
            .from('direct_messages')
            .update({ read: true })
            .eq('id', msg.id);
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(sub); };
  }, [currentUserId, otherUserId]);

  return { messages, loading, sending, sendDM };
}

interface DMListRow {
  sender_id: string;
  receiver_id: string;
  content: string;
  created_at: string;
  read: boolean;
  sender: Profile | null;
  receiver: Profile | null;
}

export function useDMConversations() {
  const { user } = useAuth();
  const currentUserId = user?.id ?? '';
  const [conversations, setConversations] = useState<DMConversation[]>([]);
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});

  const fetchConversations = useCallback(async () => {
    if (!currentUserId) return;
    try {
      // Get all unique users we've had DMs with
      const { data } = await supabase
        .from('direct_messages')
        .select(`
          sender_id, receiver_id, content, created_at, read,
          sender:sender_id (id, username, discriminator, avatar_url, status, custom_status),
          receiver:receiver_id (id, username, discriminator, avatar_url, status, custom_status)
        `)
        .or(`sender_id.eq.${currentUserId},receiver_id.eq.${currentUserId}`)
        .order('created_at', { ascending: false });

      if (!data) return;

      // Deduplicate by other user
      const seen = new Set<string>();
      const convMap = new Map<string, DMConversation>();
      const unread: Record<string, number> = {};

      for (const msg of data as unknown as DMListRow[]) {
        const isMe = msg.sender_id === currentUserId;
        const otherUser: Profile = isMe ? msg.receiver : msg.sender;
        if (!otherUser) continue;
        const otherId = otherUser.id;

        if (!seen.has(otherId)) {
          seen.add(otherId);
          convMap.set(otherId, {
            userId: otherId,
            profile: otherUser,
            lastMessage: msg.content,
            lastMessageAt: msg.created_at,
            unread: 0,
          });
        }

        // Count unread messages sent to us
        if (!isMe && !msg.read) {
          unread[otherId] = (unread[otherId] ?? 0) + 1;
        }
      }

      // Apply unread counts
      for (const [id, count] of Object.entries(unread)) {
        const conv = convMap.get(id);
        if (conv) conv.unread = count;
      }

      setConversations(Array.from(convMap.values()));
      setUnreadCounts(unread);
    } catch {
      // silently fail
    }
  }, [currentUserId]);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  // Realtime for conversation list updates
  useEffect(() => {
    if (!currentUserId) return;
    const sub = supabase
      .channel(`dm_convs_${currentUserId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'direct_messages',
      }, () => { fetchConversations(); })
      .subscribe();
    return () => { supabase.removeChannel(sub); };
  }, [currentUserId, fetchConversations]);

  const totalUnread = Object.values(unreadCounts).reduce((s, v) => s + v, 0);

  return { conversations, totalUnread, refetch: fetchConversations };
}
