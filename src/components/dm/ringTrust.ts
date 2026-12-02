import type { SupabaseClient } from '@supabase/supabase-js';
import type { RingMessage } from '@/lib/webrtc/dmCall';
import { safeHttpsUrl } from '@/lib/safeUrl';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface VerifiedCaller { id: string; username: string; avatarUrl: string | null }

/**
 * A ring is an unauthenticated broadcast: its `from` block (id, name, avatar) is whatever the sender typed. Before a
 * banner is shown we therefore (1) load the caller's real profile and display THAT, never the payload, and (2) for a
 * 1:1 call require that the caller is someone I have a relationship with (accepted friend, or an existing DM thread).
 * A sender can still claim to be one of my friends (Realtime broadcast carries no verified sender id): fully fixing it
 * needs Realtime Authorization (private channels + policies on realtime.messages), see the security report.
 * Group rings: membership of the group is checked by the caller of this function (groups come from the database).
 */
export async function verifyRingCaller(
  client: Pick<SupabaseClient, 'from'>,
  selfId: string,
  ring: Pick<RingMessage, 'kind' | 'from'>,
  groupMemberIds?: readonly string[],
): Promise<VerifiedCaller | null> {
  const callerId = ring.from.id;
  if (!UUID.test(callerId) || !UUID.test(selfId) || callerId === selfId) return null;
  try {
    const { data: profile, error } = await client
      .from('profiles').select('id, username, avatar_url').eq('id', callerId).maybeSingle();
    if (error || !profile || typeof profile.username !== 'string' || !profile.username) return null;

    if (ring.kind === 'group') {
      if (!groupMemberIds?.includes(callerId)) return null;
    } else {
      const pair = `and(user_id.eq.${callerId},friend_id.eq.${selfId}),and(user_id.eq.${selfId},friend_id.eq.${callerId})`;
      const friend = await client.from('friends').select('id', { count: 'exact', head: true })
        .eq('status', 'accepted').or(pair);
      let known = !friend.error && (friend.count ?? 0) > 0;
      if (!known) {
        const dm = await client.from('direct_messages').select('id', { count: 'exact', head: true })
          .or(`and(sender_id.eq.${callerId},receiver_id.eq.${selfId}),and(sender_id.eq.${selfId},receiver_id.eq.${callerId})`);
        known = !dm.error && (dm.count ?? 0) > 0;
      }
      if (!known) return null;
    }
    return { id: callerId, username: profile.username.slice(0, 64), avatarUrl: safeHttpsUrl(profile.avatar_url) };
  } catch {
    return null;
  }
}
