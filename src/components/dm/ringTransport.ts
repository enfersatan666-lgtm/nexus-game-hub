import { PRIVATE_CHANNELS } from '@/lib/realtimePrivate';
import { supabase } from '@/lib/supabase';
import {
  CANCEL_EVENT, RING_EVENT, parseCancelMessage, parseRingMessage, userRingTopic,
  type CancelMessage, type RingMessage,
} from '@/lib/webrtc/dmCall';

/** Listens on my personal channel `user:<id>`. Being subscribed + tracked there is what makes me "online" for callers. */
export function listenForRings(
  userId: string,
  onRing: (m: RingMessage) => void,
  onCancel: (m: CancelMessage) => void,
): () => void {
  const ch = supabase.channel(userRingTopic(userId), { config: { broadcast: { self: false }, presence: { key: userId }, private: PRIVATE_CHANNELS } });
  ch.on('broadcast', { event: RING_EVENT }, ({ payload }) => { const m = parseRingMessage(payload); if (m) onRing(m); })
    .on('broadcast', { event: CANCEL_EVENT }, ({ payload }) => { const m = parseCancelMessage(payload); if (m) onCancel(m); })
    .subscribe(status => { if (status === 'SUBSCRIBED') void ch.track({ userId, at: Date.now() }); });
  return () => {
    void ch.untrack().catch(() => {});
    void supabase.removeChannel(ch);
  };
}

export type SendOutcome = 'sent' | 'offline' | 'error';

const SEND_TIMEOUT_MS = 5000;

function sendToUser(target: string, event: string, payload: object, onlyOnline: boolean): Promise<SendOutcome> {
  return new Promise(resolve => {
    const ch = supabase.channel(userRingTopic(target), { config: { broadcast: { self: false, ack: true }, private: PRIVATE_CHANNELS } });
    let finished = false;
    const finish = (r: SendOutcome) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      setTimeout(() => { void supabase.removeChannel(ch); }, 300);
      resolve(r);
    };
    const timer = setTimeout(() => finish(onlyOnline ? 'offline' : 'error'), SEND_TIMEOUT_MS);
    const deliver = async () => {
      try {
        const res = await ch.send({ type: 'broadcast', event, payload });
        finish(res === 'ok' ? 'sent' : 'error');
      } catch { finish('error'); }
    };

    if (onlyOnline) {
      // The callee tracks presence under their own user id: only ring when that key is present.
      ch.on('presence', { event: 'sync' }, () => {
        if (finished) return;
        if (Object.keys(ch.presenceState()).includes(target)) void deliver();
        else finish('offline');
      });
    }
    ch.subscribe(status => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') finish('error');
      else if (status === 'SUBSCRIBED' && !onlyOnline) void deliver();
    });
  });
}

/** One-shot broadcast to each user's personal channel. With onlyOnline, offline users are skipped (and reported). */
export async function sendToUsers(targets: string[], event: string, payload: object, onlyOnline: boolean) {
  const results = await Promise.all(targets.map(async t => [t, await sendToUser(t, event, payload, onlyOnline)] as const));
  return {
    sent: results.filter(([, r]) => r === 'sent').map(([t]) => t),
    offline: results.filter(([, r]) => r === 'offline').map(([t]) => t),
    failed: results.filter(([, r]) => r === 'error').map(([t]) => t),
  };
}
