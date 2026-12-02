import { useState, useEffect, useCallback, useRef } from 'react';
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
  // Several components use this hook at once: each needs its own realtime channel topic.
  const instanceId = useRef(Math.random().toString(36).slice(2, 8)).current;

  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [pendingRequests, setPendingRequests] = useState<PendingRequests>({ incoming: [], outgoing: [] });
  const [blockedUsers, setBlockedUsers] = useState<FriendEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchFriends = useCallback(async () => {
    if (!currentUserId) { setLoading(false); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('friends')
        .select(`
          *,
          friend:friend_id (
            id, username, discriminator, avatar_url, status, custom_status, activity, accent_color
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

  /**
   * Upserts the current user's own row towards `otherId`.
   * The friends table only allows updating `status` (column grants), so a plain
   * upsert would be rejected: look the row up, then update or insert.
   */
  const setOwnRow = useCallback(async (otherId: string, status: 'pending' | 'accepted' | 'blocked') => {
    const { data: existing, error: selErr } = await supabase
      .from('friends')
      .select('id')
      .eq('user_id', currentUserId)
      .eq('friend_id', otherId)
      .maybeSingle();
    if (selErr) throw selErr;
    if (existing) {
      const { error } = await supabase.from('friends').update({ status }).eq('id', existing.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('friends').insert({ user_id: currentUserId, friend_id: otherId, status });
      if (error) throw error;
    }
  }, [currentUserId]);

  const acceptRequestRow = useCallback(async (requestId: string, requesterId: string) => {
    const { error: updErr } = await supabase.from('friends').update({ status: 'accepted' }).eq('id', requestId);
    if (updErr) throw updErr;
    // Reciprocal row so both users see each other in their list
    await setOwnRow(requesterId, 'accepted');
    refetchAll();
  }, [setOwnRow, refetchAll]);

  /** Sends a friend request to `Username#0000` (the #0000 tag is optional when the name is unique). */
  const sendFriendRequest = useCallback(async (input: string): Promise<{ ok: boolean; message: string }> => {
    const fail = (message: string) => ({ ok: false, message });
    if (!currentUserId) return fail('You need to be logged in.');

    const raw = input.trim().replace(/^@/, '');
    const hashIdx = raw.lastIndexOf('#');
    const username = (hashIdx >= 0 ? raw.slice(0, hashIdx) : raw).trim();
    const discriminator = hashIdx >= 0 ? raw.slice(hashIdx + 1).trim() : '';
    if (!username) return fail('Enter a username, e.g. Username#1234.');
    if (hashIdx >= 0 && !/^\d{4}$/.test(discriminator)) return fail('The tag after # must be exactly 4 digits, e.g. Username#1234.');

    // Escape LIKE wildcards so the name is matched literally (case-insensitive).
    let query = supabase
      .from('profiles')
      .select('id, username, discriminator')
      .ilike('username', username.replace(/[\\%_]/g, '\\$&'));
    if (discriminator) query = query.eq('discriminator', discriminator);

    const { data: matches, error } = await query.limit(2);
    if (error) return fail('Could not search for that user. Please try again.');
    if (!matches || matches.length === 0) return fail(`No user found for "${raw}". Check the spelling and the #tag.`);
    if (matches.length > 1) return fail('Several users share this name. Add their 4-digit tag, e.g. Username#1234.');

    const target = matches[0];
    const label = `${target.username}#${target.discriminator}`;
    if (target.id === currentUserId) return fail("You can't send a friend request to yourself.");

    try {
      const { data: rows, error: relErr } = await supabase
        .from('friends')
        .select('id, user_id, friend_id, status')
        .or(
          `and(user_id.eq.${currentUserId},friend_id.eq.${target.id}),` +
          `and(user_id.eq.${target.id},friend_id.eq.${currentUserId})`
        );
      if (relErr) throw relErr;
      const mine = rows?.find(r => r.user_id === currentUserId);
      const theirs = rows?.find(r => r.user_id === target.id);

      if (mine?.status === 'accepted') return fail(`You are already friends with ${label}.`);
      if (mine?.status === 'blocked') return fail(`You blocked ${label}. Unblock them first from the Blocked tab.`);
      if (mine?.status === 'pending') return fail(`You already sent a request to ${label}.`);

      // They already asked us: sending a request back simply accepts theirs.
      if (theirs?.status === 'pending') {
        await acceptRequestRow(theirs.id, target.id);
        return { ok: true, message: `${label} had already sent you a request, you are now friends!` };
      }

      const { error: insertErr } = await supabase
        .from('friends')
        .insert({ user_id: currentUserId, friend_id: target.id, status: 'pending' });
      if (insertErr) {
        if (insertErr.code === '23505') return fail(`You already sent a request to ${label}.`);
        if (insertErr.code === '42501') return fail(`You can't send a request to ${label}.`);
        return fail('Failed to send the friend request. Please try again.');
      }
      fetchPendingRequests();
      return { ok: true, message: `Friend request sent to ${label}.` };
    } catch {
      return fail('Failed to send the friend request. Please try again.');
    }
  }, [currentUserId, fetchPendingRequests, acceptRequestRow]);

  const acceptFriendRequest = useCallback(async (requestId: string, requestUserId: string) => {
    if (!currentUserId) return;
    try {
      await acceptRequestRow(requestId, requestUserId);
      toast.success('Friend request accepted.');
    } catch {
      toast.error('Failed to accept the friend request.');
    }
  }, [currentUserId, acceptRequestRow]);

  const deleteRequest = useCallback(async (requestId: string, ok: string, ko: string) => {
    const { error } = await supabase.from('friends').delete().eq('id', requestId);
    if (error) { toast.error(ko); return; }
    toast.success(ok);
    fetchPendingRequests();
  }, [fetchPendingRequests]);

  const declineFriendRequest = useCallback(
    (requestId: string) => deleteRequest(requestId, 'Friend request declined.', 'Failed to decline the request.'),
    [deleteRequest],
  );

  const cancelFriendRequest = useCallback(
    (requestId: string) => deleteRequest(requestId, 'Friend request canceled.', 'Failed to cancel the request.'),
    [deleteRequest],
  );

  const removeFriend = useCallback(async (friendshipId: string, friendId: string) => {
    if (!currentUserId) return;
    const results = await Promise.all([
      supabase.from('friends').delete().eq('id', friendshipId),
      supabase.from('friends').delete().eq('user_id', friendId).eq('friend_id', currentUserId),
    ]);
    if (results.some(r => r.error)) { toast.error('Failed to remove friend.'); return; }
    toast.success('Friend removed.');
    fetchFriends();
  }, [currentUserId, fetchFriends]);

  const blockUser = useCallback(async (userId: string) => {
    if (!currentUserId) return;
    try {
      await setOwnRow(userId, 'blocked');
      toast.success('User blocked.');
      refetchAll();
    } catch {
      toast.error('Failed to block user.');
    }
  }, [currentUserId, setOwnRow, refetchAll]);

  const unblockUser = useCallback(async (entryId: string) => {
    const { error } = await supabase.from('friends').delete().eq('id', entryId);
    if (error) { toast.error('Failed to unblock user.'); return; }
    toast.success('User unblocked.');
    fetchBlocked();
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
      .channel(`friends_rt_${currentUserId}_${instanceId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'friends',
      }, () => {
        refetchAll();
      })
      .subscribe();

    return () => { supabase.removeChannel(sub); };
  }, [currentUserId, refetchAll, instanceId]);

  return {
    friends,
    pendingRequests,
    blockedUsers,
    loading,
    sendFriendRequest,
    acceptFriendRequest,
    declineFriendRequest,
    cancelFriendRequest,
    removeFriend,
    blockUser,
    unblockUser,
    refetchAll,
  };
}
