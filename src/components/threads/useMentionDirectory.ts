/**
 * Current usernames / avatars of the members of a server, for mention autocomplete and for resolving
 * `<@userId>` tokens to the CURRENT name. It deliberately does NOT use useMembers(): that hook opens a
 * realtime channel with a fixed name (shared with the member sidebar), and supabase-js returns the same
 * channel object for the same name, so a second subscriber would crash. This one uses a unique name.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';

export interface DirectoryUser { id: string; name: string; avatarUrl: string | null }

let rtCounter = 0;

export function useMentionDirectory(serverId: string | null): DirectoryUser[] {
  const [users, setUsers] = useState<DirectoryUser[]>([]);

  useEffect(() => {
    setUsers([]);
    if (!serverId) return;
    let cancelled = false;

    const load = async () => {
      const { data, error } = await supabase
        .from('server_members')
        .select('user_id, profiles:user_id(username, avatar_url)')
        .eq('server_id', serverId);
      if (cancelled || error) return;
      const rows = (data ?? []) as unknown as { user_id: string; profiles: { username: string; avatar_url: string | null } | null }[];
      setUsers(
        rows
          .filter(r => r.profiles?.username)
          .map(r => ({ id: r.user_id, name: r.profiles!.username, avatarUrl: r.profiles!.avatar_url ?? null })),
      );
    };
    void load();

    let timer: ReturnType<typeof setTimeout> | null = null;
    const sub = supabase
      .channel(`mention_dir_${serverId}_${++rtCounter}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'server_members', filter: `server_id=eq.${serverId}` },
        () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { void load(); }, 500); },
      )
      .subscribe();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(sub);
    };
  }, [serverId]);

  return useMemo(() => users, [users]);
}
