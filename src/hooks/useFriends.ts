import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type { Profile } from '@/types/database';

export interface FriendEntry {
  id: string;
  user_id: string;
  friend_id: string;
  status: 'pending' | 'accepted' | 'blocked';
  created_at: string;
  friend: Profile | null;
}

export interface PendingEntry {
  id: string;
  user_id: string;
  friend_id: string;
  status: 'pending';
  created_at: string;
  requester?: Profile | null;
  recipient?: Profile | null;
}

export interface PendingRequests {
  incoming: PendingEntry[];
  outgoing: PendingEntry[];
}

export function useFriends() {
  const { user } = useAuth();
  const currentUserId = user?.id ?? '';

  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [pendingRequests, setPendingRequests] = useState<PendingRequests>({ incoming: [], outgoing: [] });
  const [blockedUsers, setBlockedUsers] = useState<FriendEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchFriends = useCallback(async () => {
    if (!currentUserId) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('friends')
        .select(`
          *,
          friend:friend_id (
            id, username, discriminator, avatar_url, status, custom_status
          )
        `)
        .eq('user_id', currentUserId)
        .eq('status', 'accepted');

      if (error) throw error;
      setFriends((data ?? []) as FriendEntry[]);
    } catch {
      toast.error('Failed to load friends');
    } finally {
      setLoading(false);
    }
  }, [currentUserId]);

  const fetchPendingRequests = useCallback(async () => {
    if (!currentUserId) return;
    try {
      const [{ data: incoming }, { data: outgoing }] = await Promise.all([
        supabase
          .from('friends')
          .select(`*, requester:user_id (id, username, discriminator, avatar_url, status)`)
          .eq('friend_id', currentUserId)
          .eq('status', 'pending'),
        supabase
          .from('friends')
          .select(`*, recipient:friend_id (id, username, discriminator, avatar_url, status)`)
          .eq('user_id', currentUserId)
          .eq('status', 'pending'),
      ]);
      setPendingRequests({
        incoming: (incoming ?? []) as PendingEntry[],
        outgoing: (outgoing ?? []) as PendingEntry[],
      });
    } catch {
      // silently fail
    }
  }, [currentUserId]);

  const fetchBlocked = useCallback(async () => {
    if (!currentUserId) return;
    try {
      const { data } = await supabase
        .from('friends')
        .select(`*, friend:friend_id (id, username, discriminator, avatar_url, status)`)
        .eq('user_id', currentUserId)
        .eq('status', 'blocked');
      setBlockedUsers((data ?? []) as FriendEntry[]);
    } catch {
      // silently fail
    }
  }, [currentUserId]);

  const refetchAll = useCallback(() => {
    fetchFriends();
    fetchPendingRequests();
    fetchBlocked();
  }, [fetchFriends, fetchPendingRequests, fetchBlocked]);

  // Send friend request by username (optionally with #discriminator)
  const sendFriendRequest = useCallback(async (input: string) => {
    if (!currentUserId) return;
    const parts = input.trim().split('#');
    const username = parts[0];
    const discriminator = parts[1];

    let query = supabase.from('profiles').select('id').ilike('username', username.replace(/[\\%_]/g, '\\$&'));
    if (discriminator) query = query.eq('discriminator', discriminator);

    const { data: users, error } = await query.limit(1).maybeSingle();
    if (error || !users) {
      toast.error('User not found. Try Username#1234 format.');
      return;
    }

    if (users.id === currentUserId) {
      toast.error("You can't send a friend request to yourself.");
      return;
    }

    const { error: insertErr } = await supabase
      .from('friends')
      .insert({ user_id: currentUserId, friend_id: users.id, status: 'pending' });

    if (insertErr) {
      if (insertErr.code === '23505') {
        toast.error('Friend request already sent or you are already friends.');
      } else {
        toast.error('Failed to send friend request.');
      }
      return;
    }
    toast.success('Friend request sent!');
    fetchPendingRequests();
  }, [currentUserId, fetchPendingRequests]);

  const acceptFriendRequest = useCallback(async (requestId: string, requestUserId: string) => {
    if (!currentUserId) return;
    try {
      // Update the incoming request to accepted
      const { error: updErr } = await supabase.from('friends').update({ status: 'accepted' }).eq('id', requestId);
      if (updErr) throw updErr;
      // Create reciprocal entry (onConflict : sinon l'upsert viserait la cle primaire et echouerait sur unique)
      const { error: recipErr } = await supabase.from('friends').upsert(
        { user_id: currentUserId, friend_id: requestUserId, status: 'accepted' },
        { onConflict: 'user_id,friend_id' },
      );
      if (recipErr) throw recipErr;
      toast.success('Friend request accepted!');
      refetchAll();
    } catch {
      toast.error('Failed to accept friend request.');
    }
  }, [currentUserId, refetchAll]);

  const declineFriendRequest = useCallback(async (requestId: string) => {
    try {
      await supabase.from('friends').delete().eq('id', requestId);
      toast.success('Friend request declined.');
      fetchPendingRequests();
    } catch {
      toast.error('Failed to decline request.');
    }
  }, [fetchPendingRequests]);

  const removeFriend = useCallback(async (friendshipId: string, friendId: string) => {
    try {
      // Remove both sides of the friendship
      await Promise.all([
        supabase.from('friends').delete().eq('id', friendshipId),
        supabase.from('friends')
          .delete()
          .eq('user_id', friendId)
          .eq('friend_id', currentUserId),
      ]);
      toast.success('Friend removed.');
      fetchFriends();
    } catch {
      toast.error('Failed to remove friend.');
    }
  }, [currentUserId, fetchFriends]);

  const blockUser = useCallback(async (userId: string) => {
    if (!currentUserId) return;
    try {
      const { error } = await supabase.from('friends').upsert(
        { user_id: currentUserId, friend_id: userId, status: 'blocked' },
        { onConflict: 'user_id,friend_id' },
      );
      if (error) throw error;
      toast.success('User blocked.');
      refetchAll();
    } catch {
      toast.error('Failed to block user.');
    }
  }, [currentUserId, refetchAll]);

  const unblockUser = useCallback(async (entryId: string) => {
    try {
      await supabase.from('friends').delete().eq('id', entryId);
      toast.success('User unblocked.');
      fetchBlocked();
    } catch {
      toast.error('Failed to unblock user.');
    }
  }, [fetchBlocked]);

  // Initial fetch
  useEffect(() => {
    if (!currentUserId) return;
    refetchAll();
  }, [currentUserId, refetchAll]);

  // Realtime subscription
  useEffect(() => {
    if (!currentUserId) return;

    const sub = supabase
      .channel(`friends_rt_${currentUserId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'friends',
      }, () => {
        refetchAll();
      })
      .subscribe();

    return () => { supabase.removeChannel(sub); };
  }, [currentUserId, refetchAll]);

  return {
    friends,
    pendingRequests,
    blockedUsers,
    loading,
    sendFriendRequest,
    acceptFriendRequest,
    declineFriendRequest,
    removeFriend,
    blockUser,
    unblockUser,
    refetchAll,
  };
}
