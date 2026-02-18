import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type { ServerRow } from '@/types/database';

export function useServers() {
  const { user } = useAuth();
  const [servers, setServers] = useState<ServerRow[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchServers = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('server_members')
        .select('servers(*)')
        .eq('user_id', user.id);

      if (error) throw error;

      const serverList = (data ?? [])
        .map((row: any) => row.servers)
        .filter(Boolean) as ServerRow[];

      setServers(serverList);
    } catch (err: any) {
      toast.error('Failed to load servers');
    } finally {
      setLoading(false);
    }
  }, [user]);

  const createServer = useCallback(async (name: string, iconUrl?: string) => {
    if (!user) {
      toast.error('You must be logged in to create a server');
      return null;
    }

    // Always get a fresh user to make sure we have the correct ID
    const { data: { user: freshUser }, error: authError } = await supabase.auth.getUser();
    if (authError || !freshUser) {
      console.error('Auth error:', authError);
      toast.error('Authentication error. Please log in again.');
      return null;
    }

    const ownerId = freshUser.id;
    console.log('[createServer] Authenticated user:', freshUser.email, '| ID:', ownerId);
    console.log('[createServer] Inserting server:', { name, owner_id: ownerId });

    try {
      // 1. Create server
      const { data: server, error: serverError } = await supabase
        .from('servers')
        .insert({ name, icon_url: iconUrl ?? null, owner_id: ownerId })
        .select()
        .single();

      console.log('[createServer] Server insert result:', { server, serverError });
      if (serverError) throw serverError;

      // 2. Add owner to server_members
      console.log('[createServer] Adding owner as member:', { server_id: server.id, user_id: ownerId });
      const { error: memberError } = await supabase
        .from('server_members')
        .insert({ server_id: server.id, user_id: ownerId, role: 'owner' });

      console.log('[createServer] Member insert result:', { memberError });
      if (memberError) throw memberError;

      // 3. Create default channels
      const defaultChannels = [
        { server_id: server.id, name: 'general', type: 'text', position: 0 },
        { server_id: server.id, name: 'announcements', type: 'text', position: 1 },
        { server_id: server.id, name: 'General Voice', type: 'voice', position: 2 },
      ];
      console.log('[createServer] Creating default channels:', defaultChannels);
      const { error: channelError } = await supabase
        .from('channels')
        .insert(defaultChannels);

      console.log('[createServer] Channel insert result:', { channelError });
      if (channelError) throw channelError;

      setServers(prev => [...prev, server]);
      console.log('[createServer] ✅ Server created successfully:', server);
      return server;
    } catch (err: any) {
      console.error('[createServer] ❌ Full error object:', err);
      toast.error('Failed to create server: ' + (err.message ?? JSON.stringify(err)));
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
    } catch (err: any) {
      toast.error('Failed to delete server');
    }
  }, [user, servers]);

  useEffect(() => {
    fetchServers();
  }, [fetchServers]);

  // Real-time subscription for server_members changes
  useEffect(() => {
    if (!user) return;
    const sub = supabase
      .channel('server_members_changes')
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'server_members', filter: `user_id=eq.${user.id}` },
        () => { fetchServers(); }
      )
      .subscribe();

    return () => { supabase.removeChannel(sub); };
  }, [user, fetchServers]);

  return { servers, loading, createServer, deleteServer, refetch: fetchServers };
}
