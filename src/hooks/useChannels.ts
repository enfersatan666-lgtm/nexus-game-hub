import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { toast } from 'sonner';
import type { ChannelRow } from '@/types/database';

export function useChannels(serverId: string | null) {
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchChannels = useCallback(async () => {
    if (!serverId) { setChannels([]); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('channels')
        .select('*')
        .eq('server_id', serverId)
        .order('position', { ascending: true });

      if (error) throw error;
      setChannels(data ?? []);
    } catch {
      toast.error('Failed to load channels');
    } finally {
      setLoading(false);
    }
  }, [serverId]);

  const createChannel = useCallback(async (name: string, type: 'text' | 'voice' | 'announcement') => {
    if (!serverId) return null;
    try {
      const maxPos = channels.reduce((m, c) => Math.max(m, c.position), -1);
      const { data, error } = await supabase
        .from('channels')
        .insert({ server_id: serverId, name, type, position: maxPos + 1 })
        .select()
        .single();

      if (error) throw error;
      setChannels(prev => [...prev, data]);
      return data;
    } catch (err: unknown) {
      toast.error('Failed to create channel: ' + errorMessage(err));
      return null;
    }
  }, [serverId, channels]);

  const deleteChannel = useCallback(async (channelId: string) => {
    try {
      const { error } = await supabase.from('channels').delete().eq('id', channelId);
      if (error) throw error;
      setChannels(prev => prev.filter(c => c.id !== channelId));
    } catch {
      toast.error('Failed to delete channel');
    }
  }, []);

  useEffect(() => {
    fetchChannels();
  }, [fetchChannels]);

  // Real-time subscription for channels in selected server
  useEffect(() => {
    if (!serverId) return;
    const sub = supabase
      .channel(`channels:${serverId}`)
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

  return { channels, loading, createChannel, deleteChannel, refetch: fetchChannels };
}
