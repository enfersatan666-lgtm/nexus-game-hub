import { PRIVATE_CHANNELS } from '@/lib/realtimePrivate';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SIGNAL_EVENT } from './config';
import { voiceTopic, type PresenceMeta, type VoiceMessage } from './protocol';
import type { SignalingChannel, SignalingHandlers } from './session';

/** Realtime channel `voice:<channelId>`: broadcast for offer/answer/ice, presence for the roster. */
export function createSupabaseSignaling(client: SupabaseClient, channelId: string, selfId: string): SignalingChannel {
  const channel = client.channel(voiceTopic(channelId), {
    config: { broadcast: { self: false, ack: false }, presence: { key: selfId }, private: PRIVATE_CHANNELS },
  });
  let closed = false;

  return {
    join(h: SignalingHandlers) {
      channel
        .on('broadcast', { event: SIGNAL_EVENT }, ({ payload }) => h.onMessage(payload))
        .on('presence', { event: 'sync' }, () => {
          const state = channel.presenceState() as Record<string, unknown[]>;
          // one entry per key; take the most recent meta of each
          const metas = Object.values(state).map(arr => arr[arr.length - 1]);
          h.onPresence(metas);
        })
        .subscribe(status => {
          if (closed) return;
          if (status === 'SUBSCRIBED') h.onStatus('connected');
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') h.onStatus('error');
          else if (status === 'CLOSED') h.onStatus('closed');
        });
    },
    async track(meta: PresenceMeta) {
      await channel.track(meta);
    },
    async send(msg: VoiceMessage) {
      await channel.send({ type: 'broadcast', event: SIGNAL_EVENT, payload: msg });
    },
    leave() {
      closed = true;
      void channel.untrack().catch(() => {});
      void client.removeChannel(channel);
    },
  };
}
