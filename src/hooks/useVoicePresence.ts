import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { voiceSession } from '@/components/voice/voiceSession';

/** Realtime topics must be unique per hook instance: supabase-js hands back the SAME channel for a repeated topic, and removing it on unmount would silence the other instances. */
let rtCounter = 0;

export interface VoicePresenceEntry {
  channel_id: string;
  user_id: string;
  username: string;
  avatar_url: string | null;
  joined_at: string;
}

/** Returns the list of users in a given voice channel (from Supabase Realtime presence) */
export function useVoicePresence(channelId: string | null) {
  const [participants, setParticipants] = useState<VoicePresenceEntry[]>([]);

  const fetchParticipants = useCallback(async () => {
    if (!channelId) { setParticipants([]); return; }
    const { data } = await supabase
      .from('voice_presence')
      .select('channel_id, user_id, username, avatar_url, joined_at')
      .eq('channel_id', channelId);
    setParticipants(data ?? []);
  }, [channelId]);

  useEffect(() => {
    fetchParticipants();
  }, [fetchParticipants]);

  useEffect(() => {
    if (!channelId) return;
    const sub = supabase
      .channel(`voice_presence:${channelId}:${++rtCounter}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'voice_presence', filter: `channel_id=eq.${channelId}` },
        () => { fetchParticipants(); }
      )
      .subscribe();
    return () => { supabase.removeChannel(sub); };
  }, [channelId, fetchParticipants]);

  return { participants };
}

/** Returns participant counts for all channels in a server */
export function useVoicePresenceCounts(serverId: string | null) {
  const [counts, setCounts] = useState<Record<string, number>>({});

  const fetchCounts = useCallback(async () => {
    if (!serverId) { setCounts({}); return; }
    // Get all voice presence rows for channels in this server (via join)
    const { data } = await supabase
      .from('voice_presence')
      .select('channel_id, channels!inner(server_id)')
      .eq('channels.server_id', serverId);

    if (!data) return;
    const c: Record<string, number> = {};
    for (const row of data) {
      c[row.channel_id] = (c[row.channel_id] ?? 0) + 1;
    }
    setCounts(c);
  }, [serverId]);

  useEffect(() => { fetchCounts(); }, [fetchCounts]);

  useEffect(() => {
    if (!serverId) return;
    const sub = supabase
      .channel(`voice_presence_counts:${serverId}:${++rtCounter}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'voice_presence' },
        () => { fetchCounts(); }
      )
      .subscribe();
    return () => { supabase.removeChannel(sub); };
  }, [serverId, fetchCounts]);

  return { counts };
}

export async function joinVoiceChannel(channelId: string, userId: string, username: string, avatarUrl: string | null) {
  // Only one voice channel at a time: drop the live call of any other channel first
  // (the new call is started by <VoicePanel> once the channel is shown).
  if (voiceSession.channelId && voiceSession.channelId !== channelId) voiceSession.leave();
  // Remove any existing presence for this user first
  await supabase.from('voice_presence').delete().eq('user_id', userId);
  await supabase.from('voice_presence').insert({
    channel_id: channelId,
    user_id: userId,
    username,
    avatar_url: avatarUrl,
  });
}

export async function leaveVoiceChannel(userId: string) {
  // Stop the call synchronously (mic released, peers told "bye") before touching the database
  voiceSession.leave();
  await supabase.from('voice_presence').delete().eq('user_id', userId);
}

/* ---- Cleanup when the window / tab goes away ---- */
// A normal supabase-js request would be cancelled by the unload, so the last access token is cached
// and the DELETE is sent with fetch(..., { keepalive: true }).
let cachedToken: string | null = null;
void supabase.auth.getSession().then(({ data }) => { cachedToken = data.session?.access_token ?? null; }).catch(() => {});
supabase.auth.onAuthStateChange((_event, session) => { cachedToken = session?.access_token ?? null; });

function cleanupOnUnload() {
  const userId = voiceSession.userId;
  if (!userId) return;
  voiceSession.leave();
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key || !cachedToken) return;
  try {
    void fetch(`${url}/rest/v1/voice_presence?user_id=eq.${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      keepalive: true,
      headers: { apikey: key, Authorization: `Bearer ${cachedToken}` },
    }).catch(() => {});
  } catch { /* best effort */ }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', cleanupOnUnload);
  window.addEventListener('pagehide', cleanupOnUnload);
}
