import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type { Profile } from '@/types/database';
import { useGroupConversations } from '@/hooks/useGroupDMs';
import { useCallBridge } from '@/components/dm/useCallBridge';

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

const HISTORY_LIMIT = 300;

/** Realtime topics must be unique per hook instance (several components can mount the same hook). */
function useInstanceId() {
  return useRef(Math.random().toString(36).slice(2, 8)).current;
}

export function useDirectMessages(otherUserId: string | null) {
  const { user } = useAuth();
  const currentUserId = user?.id ?? '';
  const instanceId = useInstanceId();

  const [messages, setMessages] = useState<DMMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);

  /** Marks every message received from `otherUserId` as read. */
  const markAsRead = useCallback(async () => {
    if (!currentUserId || !otherUserId) return;
    await supabase
      .from('direct_messages')
      .update({ read: true })
      .eq('sender_id', otherUserId)
      .eq('receiver_id', currentUserId)
      .eq('read', false);
  }, [currentUserId, otherUserId]);

  const fetchMessages = useCallback(async () => {
    if (!currentUserId || !otherUserId) { setMessages([]); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('direct_messages')
        .select(`*, sender:sender_id (username, discriminator, avatar_url)`)
        .or(
          `and(sender_id.eq.${currentUserId},receiver_id.eq.${otherUserId}),` +
          `and(sender_id.eq.${otherUserId},receiver_id.eq.${currentUserId})`
        )
        .order('created_at', { ascending: false })
        .limit(HISTORY_LIMIT);

      if (error) throw error;
      setMessages(((data ?? []) as DMMessage[]).reverse());
      if (document.visibilityState === 'visible') await markAsRead();
    } catch {
      toast.error('Failed to load messages.');
    } finally {
      setLoading(false);
    }
  }, [currentUserId, otherUserId, markAsRead]);

  const sendDM = useCallback(async (content: string): Promise<boolean> => {
    const text = content.trim();
    if (!currentUserId || !otherUserId || !text) return false;
    setSending(true);

    const tempId = `temp_${Date.now()}`;
    const optimistic: DMMessage = {
      id: tempId,
      sender_id: currentUserId,
      receiver_id: otherUserId,
      content: text,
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
        .insert({ sender_id: currentUserId, receiver_id: otherUserId, content: text })
        .select(`*, sender:sender_id (username, discriminator, avatar_url)`)
        .single();

      if (error) throw error;
      const real = data as DMMessage;
      // The realtime event may already have inserted the real row: never duplicate it.
      setMessages(prev =>
        prev.some(m => m.id === real.id)
          ? prev.filter(m => m.id !== tempId)
          : prev.map(m => (m.id === tempId ? real : m)),
      );
      return true;
    } catch {
      setMessages(prev => prev.filter(m => m.id !== tempId));
      toast.error("Message not sent. You may have been blocked, or the connection dropped.");
      return false;
    } finally {
      setSending(false);
    }
  }, [currentUserId, otherUserId, user]);

  useEffect(() => {
    fetchMessages();
  }, [fetchMessages]);

  // Mark as read again when the user comes back to the tab
  useEffect(() => {
    if (!currentUserId || !otherUserId) return;
    const onVisible = () => { if (document.visibilityState === 'visible') void markAsRead(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [currentUserId, otherUserId, markAsRead]);

  // Realtime
  useEffect(() => {
    if (!currentUserId || !otherUserId) return;

    const sub = supabase
      .channel(`dm_rt_${currentUserId}_${otherUserId}_${instanceId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages' }, async (payload) => {
        const msg = payload.new as DMMessage;
        const isInConversation =
          (msg.sender_id === currentUserId && msg.receiver_id === otherUserId) ||
          (msg.sender_id === otherUserId && msg.receiver_id === currentUserId);
        if (!isInConversation) return;

        const fromMe = msg.sender_id === currentUserId;
        let senderProfile: DMMessage['sender'] = null;
        if (fromMe) {
          senderProfile = { username: user?.username ?? 'You', discriminator: '0000', avatar_url: user?.avatarUrl ?? null };
        } else {
          const { data: profile } = await supabase
            .from('profiles')
            .select('username, discriminator, avatar_url')
            .eq('id', msg.sender_id)
            .maybeSingle();
          senderProfile = profile;
        }

        setMessages(prev => {
          if (prev.some(m => m.id === msg.id)) return prev;
          return [...prev, { ...msg, sender: senderProfile }];
        });

        if (!fromMe && document.visibilityState === 'visible') {
          await supabase.from('direct_messages').update({ read: true }).eq('id', msg.id);
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'direct_messages' }, (payload) => {
        const msg = payload.new as DMMessage;
        setMessages(prev => prev.map(m => (m.id === msg.id ? { ...m, read: msg.read } : m)));
      })
      .subscribe();

    return () => { supabase.removeChannel(sub); };
  }, [currentUserId, otherUserId, instanceId, user?.username, user?.avatarUrl]);

  return { messages, loading, sending, sendDM, markAsRead };
}

/** Loads a single profile (used to open a DM with someone who has no conversation yet). */
export function useDMProfile(userId: string | null) {
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    setProfile(null);
    if (!userId) return;
    let cancelled = false;
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle().then(({ data }) => {
      if (!cancelled && data) setProfile(data as Profile);
    });
    return () => { cancelled = true; };
  }, [userId]);
  return profile;
}

interface DMListRow {
  sender_id: string;
  receiver_id: string;
  content: string;
  created_at: string;
  sender: Profile | null;
  receiver: Profile | null;
}

export function useDMConversations() {
  const { user } = useAuth();
  const currentUserId = user?.id ?? '';
  const instanceId = useInstanceId();
  const [conversations, setConversations] = useState<DMConversation[]>([]);
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const fetchConversations = useCallback(async () => {
    if (!currentUserId) { setLoading(false); return; }
    try {
      const [{ data, error: listError }, { data: unreadRows }] = await Promise.all([
        supabase
          .from('direct_messages')
          .select(`
            sender_id, receiver_id, content, created_at,
            sender:sender_id (*),
            receiver:receiver_id (*)
          `)
          .or(`sender_id.eq.${currentUserId},receiver_id.eq.${currentUserId}`)
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('direct_messages')
          .select('sender_id')
          .eq('receiver_id', currentUserId)
          .eq('read', false),
      ]);

      if (listError) throw listError;
      if (!data) return;
      setError(false);

      const unread: Record<string, number> = {};
      for (const row of (unreadRows ?? []) as { sender_id: string }[]) {
        unread[row.sender_id] = (unread[row.sender_id] ?? 0) + 1;
      }

      // Newest message first, so the first row seen per user is the last message
      const convMap = new Map<string, DMConversation>();
      for (const msg of data as unknown as DMListRow[]) {
        const otherUser: Profile | null = msg.sender_id === currentUserId ? msg.receiver : msg.sender;
        if (!otherUser || convMap.has(otherUser.id)) continue;
        convMap.set(otherUser.id, {
          userId: otherUser.id,
          profile: otherUser,
          lastMessage: msg.content,
          lastMessageAt: msg.created_at,
          unread: unread[otherUser.id] ?? 0,
        });
      }

      setConversations(Array.from(convMap.values()));
      setUnreadCounts(unread);
    } catch {
      // the list stays as it was; the sidebar shows an inline Retry when it is empty
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [currentUserId]);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  // Realtime: new messages and read receipts both change the list
  useEffect(() => {
    if (!currentUserId) return;
    const sub = supabase
      .channel(`dm_convs_${currentUserId}_${instanceId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_messages' }, () => { fetchConversations(); })
      .subscribe();
    return () => { supabase.removeChannel(sub); };
  }, [currentUserId, fetchConversations, instanceId]);

  // Group conversations share one app-wide store; their unread count joins the sidebar badge.
  const { totalUnread: groupUnread } = useGroupConversations();
  // Private-call plumbing (incoming ring listener) rides on this hook because the server sidebar always mounts it.
  useCallBridge();

  const totalUnread = Object.values(unreadCounts).reduce((s, v) => s + v, 0) + groupUnread;

  return { conversations, totalUnread, loading, error, refetch: fetchConversations };
}
