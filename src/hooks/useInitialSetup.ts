import { useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useApp } from '@/contexts/AppContext';
import type { ServerRow } from '@/types/database';

export function useInitialSetup(
  servers: ServerRow[],
  serversLoading: boolean,
  createServer: (name: string) => Promise<ServerRow | null>
) {
  const { user } = useAuth();
  const { selectedServerId, setSelectedServer, selectedChannelId, setSelectedChannel } = useApp();
  const hasSetup = useRef(false);

  // Auto-select first server/channel when servers load
  useEffect(() => {
    if (serversLoading || !user) return;
    if (servers.length === 0) return;

    if (!selectedServerId || !servers.find(s => s.id === selectedServerId)) {
      setSelectedServer(servers[0].id);
    }
  }, [servers, serversLoading, user, selectedServerId, setSelectedServer]);

  // Auto-create "My First Server" if user has no servers
  useEffect(() => {
    if (serversLoading || !user || hasSetup.current) return;
    if (servers.length > 0) { hasSetup.current = true; return; }

    hasSetup.current = true;
    createServer('My First Server').then(async (server) => {
      if (!server) return;
      // Find the general channel and select it
      const { data: channels } = await supabase
        .from('channels')
        .select('*')
        .eq('server_id', server.id)
        .order('position', { ascending: true })
        .limit(1);

      if (channels?.[0]) {
        setSelectedServer(server.id);
        setSelectedChannel(channels[0].id);
      }
    });
  }, [serversLoading, user, servers.length, createServer, setSelectedServer, setSelectedChannel]);

  // Auto-select first channel when server changes
  useEffect(() => {
    if (!selectedServerId || selectedChannelId) return;
    supabase
      .from('channels')
      .select('*')
      .eq('server_id', selectedServerId)
      .order('position', { ascending: true })
      .limit(1)
      .then(({ data }) => {
        if (data?.[0]) setSelectedChannel(data[0].id);
      });
  }, [selectedServerId, selectedChannelId, setSelectedChannel]);
}
