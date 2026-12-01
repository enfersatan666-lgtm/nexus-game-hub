import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { errorMessage } from '@/lib/errors';
import { toast } from 'sonner';
import type { MessageWithProfile } from '@/types/database';

export interface PinnedMessage {
  id: string;
  channel_id: string;
  message_id: string;
  pinned_by: string;
  created_at: string;
  pinner_name: string | null;
  message: MessageWithProfile | null;
}

const PIN_SELECT =
  'id, channel_id, message_id, pinned_by, created_at, pinner:pinned_by (username), ' +
  'messages:message_id (id, channel_id, user_id, content, edited, created_at, profiles:user_id (username, discriminator, avatar_url, status))';

type RawPin = Omit<PinnedMessage, 'pinner_name' | 'message'> & {
  pinner?: { username: string } | null;
  messages?: MessageWithProfile | MessageWithProfile[] | null;
};

const toPin = (r: RawPin): PinnedMessage => ({
  id: r.id, channel_id: r.channel_id, message_id: r.message_id, pinned_by: r.pinned_by, created_at: r.created_at,
  pinner_name: r.pinner?.username ?? null,
  message: Array.isArray(r.messages) ? r.messages[0] ?? null : r.messages ?? null,
});

let rtCounter = 0;

/** Pinned messages of a channel: list, pin/unpin, realtime. Pinning needs MANAGE_MESSAGES (enforced by RLS). */
export function usePins(channelId: string | null) {
  const { user } = useAuth();
  const [pins, setPins] = useState<PinnedMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const channelRef = useRef(channelId);
  channelRef.current = channelId;
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const userRef = useRef(user);
  userRef.current = user;

  const fetchPins = useCallback(async () => {
    if (!channelId) { setPins([]); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('pinned_messages').select(PIN_SELECT).eq('channel_id', channelId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      if (channelRef.current === channelId) setPins(((data ?? []) as unknown as RawPin[]).map(toPin));
    } catch {
      if (channelRef.current === channelId) setPins([]);
    } finally {
      if (channelRef.current === channelId) setLoading(false);
    }
  }, [channelId]);

  useEffect(() => { setPins([]); void fetchPins(); }, [fetchPins]);

  useEffect(() => {
    if (!channelId) return;
    const sub = supabase
      .channel(`pins_rt_${channelId}_${++rtCounter}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'pinned_messages', filter: `channel_id=eq.${channelId}` }, async payload => {
        const row = payload.new as { id: string; pinned_by: string };
        if (pinsRef.current.some(p => p.id === row.id)) return;
        const { data } = await supabase.from('pinned_messages').select(PIN_SELECT).eq('id', row.id).maybeSingle();
        if (!data || channelRef.current !== channelId) return;
        const pin = toPin(data as unknown as RawPin);
        setPins(prev => (prev.some(p => p.id === pin.id || p.message_id === pin.message_id) ? prev : [pin, ...prev]));
        if (row.pinned_by !== userRef.current?.id) {
          toast(`${pin.pinner_name ?? 'Someone'} pinned a message`, { description: pin.message?.content.slice(0, 80) });
        }
      })
      // DELETE payloads only carry the primary key and cannot be filtered by channel.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'pinned_messages' }, payload => {
        const id = (payload.old as { id?: string }).id;
        if (id) setPins(prev => (prev.some(p => p.id === id) ? prev.filter(p => p.id !== id) : prev));
      })
      .subscribe();
    return () => { void supabase.removeChannel(sub); };
  }, [channelId]);

  const pinnedIds = useMemo(() => new Set(pins.map(p => p.message_id)), [pins]);

  const pinMessage = useCallback(async (messageId: string): Promise<boolean> => {
    if (!channelId || !user) return false;
    if (pinsRef.current.some(p => p.message_id === messageId)) return true;
    const { data, error } = await supabase
      .from('pinned_messages')
      .insert({ channel_id: channelId, message_id: messageId, pinned_by: user.id })
      .select(PIN_SELECT)
      .single();
    if (error) {
      toast.error(errorMessage(error, 'Failed to pin the message'));
      return false;
    }
    const pin = toPin(data as unknown as RawPin);
    setPins(prev => (prev.some(p => p.id === pin.id || p.message_id === pin.message_id) ? prev : [pin, ...prev]));
    toast.success('Message pinned');
    return true;
  }, [channelId, user]);

  const unpinMessage = useCallback(async (messageId: string): Promise<boolean> => {
    const previous = pinsRef.current;
    setPins(prev => prev.filter(p => p.message_id !== messageId));
    const { error } = await supabase.from('pinned_messages').delete().eq('message_id', messageId);
    if (error) {
      setPins(previous);
      toast.error(errorMessage(error, 'Failed to unpin the message'));
      return false;
    }
    toast.success('Message unpinned');
    return true;
  }, []);

  return { pins, pinnedIds, loading, pinMessage, unpinMessage, refetch: fetchPins };
}
