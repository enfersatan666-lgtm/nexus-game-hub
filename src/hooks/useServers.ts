import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useApp } from '@/contexts/AppContext';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/errors';
import type { ServerRow } from '@/types/database';

/** Realtime topics must be unique per hook instance: supabase-js hands back the SAME channel for a repeated topic, and removing it on unmount would silence the other instances. */
let rtCounter = 0;

export function useServers() {
  const { user } = useAuth();
  const { serversVersion } = useApp();
  const userId = user?.id;
  const [servers, setServers] = useState<ServerRow[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchServers = useCallback(async () => {
    if (!userId) return;
    try {
      const { data, error } = await supabase
        .from('server_members')
        .select('servers(*)')
        .eq('user_id', userId);

      if (error) throw error;

      const serverList = (data ?? [])
        .map((row) => (row as unknown as { servers: ServerRow | null }).servers)
        .filter(Boolean) as ServerRow[];

      setServers(serverList);
    } catch {
      toast.error('Failed to load servers');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  const createServer = useCallback(async (name: string, iconUrl?: string) => {
    if (!user) {
      toast.error('You must be logged in to create a server');
      return null;
    }

    // Always get a fresh user to make sure we have the correct ID
    const { data: { user: freshUser }, error: authError } = await supabase.auth.getUser();
    if (authError || !freshUser) {
      toast.error('Authentication error. Please log in again.');
      return null;
    }

    const ownerId = freshUser.id;

    try {
      // 1. Create server
      const { data: server, error: serverError } = await supabase
        .from('servers')
        .insert({ name, icon_url: iconUrl ?? null, owner_id: ownerId })
        .select()
        .single();

      if (serverError) throw serverError;

      // 2. Add owner to server_members
      const { error: memberError } = await supabase
        .from('server_members')
        .insert({ server_id: server.id, user_id: ownerId, role: 'owner' });

      if (memberError) throw memberError;

      // 3. Create default channels
      const defaultChannels = [
        { server_id: server.id, name: 'general', type: 'text', position: 0 },
        { server_id: server.id, name: 'announcements', type: 'text', position: 1 },
        { server_id: server.id, name: 'General Voice', type: 'voice', position: 2 },
      ];
      const { error: channelError } = await supabase
        .from('channels')
        .insert(defaultChannels);

      if (channelError) throw channelError;

      setServers(prev => [...prev, server]);
      return server;
    } catch (err: unknown) {
      toast.error('Failed to create server: ' + errorMessage(err));
      return null;
    }
  }, [user]);

  const deleteServer = useCallback(async (serverId: string) => {
    if (!user) return;
    const server = servers.find(s => s.id === serverId);
    if (server?.owner_id !== user.id) {
      toast.error('Only the server owner can delete this server');
      return;
    }
    try {
      const { error } = await supabase.from('servers').delete().eq('id', serverId);
      if (error) throw error;
      setServers(prev => prev.filter(s => s.id !== serverId));
    } catch {
      toast.error('Failed to delete server');
    }
  }, [user, servers]);

  // Refetch on mount, and whenever a settings dialog reports a change (rename, icon, delete)
  useEffect(() => {
    fetchServers();
  }, [fetchServers, serversVersion]);

  // Real-time subscription for server_members changes
  useEffect(() => {
    if (!userId) return;
    const sub = supabase
      .channel(`server_members_changes:${++rtCounter}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'server_members', filter: `user_id=eq.${userId}` },
        () => { fetchServers(); }
      )
      .subscribe();

    return () => { supabase.removeChannel(sub); };
  }, [userId, fetchServers]);

  return { servers, loading, createServer, deleteServer, refetch: fetchServers };
}
