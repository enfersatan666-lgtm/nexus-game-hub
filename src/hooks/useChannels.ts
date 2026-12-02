import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { toast } from 'sonner';
import { nextChannelPosition, sortByPosition, applyChannelPlacements, type ChannelWithCategory, type ChannelPlacement } from '@/lib/channelOrder';
import { registerChannelTypes } from '@/hooks/usePermissions';

/** Realtime topics must be unique per hook instance: supabase-js hands back the SAME channel for a repeated topic, and removing it on unmount would silence the other instances. */
let rtCounter = 0;

type ChannelRow = ChannelWithCategory;

export function useChannels(serverId: string | null) {
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const channelsRef = useRef<ChannelRow[]>([]);
  channelsRef.current = channels;

  // Lets usePermissions know which channels are announcement channels (SEND_MESSAGES needs MANAGE_MESSAGES).
  useEffect(() => { registerChannelTypes(channels); }, [channels]);

  const fetchChannels = useCallback(async () => {
    if (!serverId) { setChannels([]); return; }
    setLoading(true);
    try {
      const { data, error: queryError } = await supabase
        .from('channels')
        .select('*')
        .eq('server_id', serverId)
        .order('position', { ascending: true });

      if (queryError) throw queryError;
      setChannels((data ?? []) as ChannelRow[]);
      setError(false);
    } catch {
      setError(true);
      toast.error('Failed to load channels');
    } finally {
      setLoading(false);
    }
  }, [serverId]);

  const createChannel = useCallback(async (name: string, type: 'text' | 'voice' | 'announcement', categoryId?: string | null) => {
    if (!serverId) return null;
    try {
      const position = nextChannelPosition(channelsRef.current, categoryId ?? null);
      const { data, error } = await supabase
        .from('channels')
        .insert({ server_id: serverId, name, type, position, ...(categoryId ? { category_id: categoryId } : {}) })
        .select()
        .single();

      if (error) throw error;
      setChannels(prev => (prev.some(c => c.id === data.id) ? prev : [...prev, data]));
      return data as ChannelRow;
    } catch (err: unknown) {
      toast.error('Failed to create channel: ' + errorMessage(err));
      return null;
    }
  }, [serverId]);

  const deleteChannel = useCallback(async (channelId: string) => {
    try {
      const { error } = await supabase.from('channels').delete().eq('id', channelId);
      if (error) throw error;
      setChannels(prev => prev.filter(c => c.id !== channelId));
    } catch {
      toast.error('Failed to delete channel');
    }
  }, []);

  /** Optimistic batch move (position + category_id) with rollback on any failure. */
  const updatePlacements = useCallback(async (placements: ChannelPlacement[]): Promise<boolean> => {
    if (placements.length === 0) return true;
    const snapshot = channelsRef.current;
    setChannels(prev => sortByPosition(applyChannelPlacements(prev, placements)));
    const results = await Promise.all(
      placements.map(p => supabase.from('channels').update({ position: p.position, category_id: p.category_id }).eq('id', p.id)),
    );
    const failed = results.find(r => r.error);
    if (failed?.error) {
      setChannels(snapshot);
      toast.error('Failed to reorder channels: ' + errorMessage(failed.error));
      return false;
    }
    return true;
  }, []);

  useEffect(() => {
    fetchChannels();
  }, [fetchChannels]);

  // Real-time subscription for channels in selected server
  useEffect(() => {
    if (!serverId) return;
    const sub = supabase
      .channel(`channels:${serverId}:${++rtCounter}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'channels', filter: `server_id=eq.${serverId}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setChannels(prev => {
              if (prev.find(c => c.id === (payload.new as ChannelRow).id)) return prev;
              return [...prev, payload.new as ChannelRow].sort((a, b) => a.position - b.position);
            });
          } else if (payload.eventType === 'DELETE') {
            setChannels(prev => prev.filter(c => c.id !== payload.old.id));
          } else if (payload.eventType === 'UPDATE') {
            setChannels(prev => prev.map(c => c.id === (payload.new as ChannelRow).id ? payload.new as ChannelRow : c));
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(sub); };
  }, [serverId]);

  return { channels, loading, error, createChannel, deleteChannel, updatePlacements, refetch: fetchChannels };
}
