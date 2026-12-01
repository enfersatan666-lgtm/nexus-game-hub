/**
 * Unread / mention counters per channel of a server (contract: docs/schema-0004.md).
 *
 *   const { byChannel, markRead, totalMentions } = useUnread(serverId);
 *   byChannel[channelId] -> { unread, mentions }   (capped at 99 by the RPC; missing key = 0)
 *   await markRead(channelId)                       (optimistic: counters drop to 0 immediately)
 *
 * Data comes from the RPC `unread_counts(sid)`; writes go through `mark_channel_read(cid)`.
 * State is shared per (server, user) with a reference-counted realtime subscription, so the sidebar and
 * the chat area can both call this hook without duplicating requests. New messages from other people
 * trigger ONE debounced (500 ms) refresh, never one RPC per message.
 */
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';

export interface UnreadMap { [channelId: string]: { unread: number; mentions: number } }

const REFRESH_DEBOUNCE_MS = 500;
const EMPTY: UnreadMap = Object.freeze({}) as UnreadMap;

interface Entry {
  key: string;
  serverId: string;
  userId: string;
  map: UnreadMap;
  refs: number;
  listeners: Set<() => void>;
  timer: ReturnType<typeof setTimeout> | null;
  /** Bumped by markRead: a fetch that started before it must not overwrite the optimistic state. */
  epoch: number;
  marking: Map<string, Promise<void>>;
  teardown: (() => void) | null;
}

const entries = new Map<string, Entry>();

const emit = (e: Entry) => e.listeners.forEach(l => l());

async function fetchCounts(e: Entry) {
  const epoch = e.epoch;
  const { data, error } = await supabase.rpc('unread_counts', { sid: e.serverId });
  if (error || epoch !== e.epoch || !entries.has(e.key)) return;
  const next: UnreadMap = {};
  for (const r of (data ?? []) as { channel_id: string; unread: number; mentions: number }[]) {
    if (r.unread > 0 || r.mentions > 0) next[r.channel_id] = { unread: r.unread, mentions: r.mentions };
  }
  e.map = next;
  emit(e);
}

function scheduleRefresh(e: Entry, delay = REFRESH_DEBOUNCE_MS) {
  if (e.timer) clearTimeout(e.timer);
  e.timer = setTimeout(() => { e.timer = null; void fetchCounts(e); }, delay);
}

function start(e: Entry) {
  void fetchCounts(e);
  const sub = supabase
    .channel(`unread_rt_${e.serverId}_${e.userId}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, payload => {
      const m = payload.new as { channel_id?: string; user_id?: string; thread_root_id?: string | null };
      // Own messages and thread replies never count; channels we do not track yet are picked up on the next refresh.
      if (!m.channel_id || m.user_id === e.userId || m.thread_root_id) return;
      scheduleRefresh(e);
    })
    .subscribe();
  const onVisible = () => { if (document.visibilityState === 'visible') scheduleRefresh(e, 0); };
  document.addEventListener('visibilitychange', onVisible);
  e.teardown = () => {
    document.removeEventListener('visibilitychange', onVisible);
    void supabase.removeChannel(sub);
    if (e.timer) { clearTimeout(e.timer); e.timer = null; }
  };
}

function acquire(serverId: string, userId: string): Entry {
  const key = `${serverId}:${userId}`;
  let e = entries.get(key);
  if (!e) {
    e = { key, serverId, userId, map: EMPTY, refs: 0, listeners: new Set(), timer: null, epoch: 0, marking: new Map(), teardown: null };
    entries.set(key, e);
  }
  e.refs += 1;
  if (e.refs === 1) start(e);
  return e;
}

function release(e: Entry) {
  e.refs -= 1;
  if (e.refs > 0) return;
  e.teardown?.();
  e.teardown = null;
  entries.delete(e.key);
}

async function markChannelRead(e: Entry, channelId: string): Promise<void> {
  const pending = e.marking.get(channelId);
  if (pending) return pending; // coalesce bursts
  e.epoch += 1;
  if (e.map[channelId]) {
    const { [channelId]: _dropped, ...rest } = e.map;
    e.map = rest;
    emit(e);
  }
  const run = (async () => {
    try { await supabase.rpc('mark_channel_read', { cid: channelId }); } catch { /* best effort */ }
  })().finally(() => { e.marking.delete(channelId); });
  e.marking.set(channelId, run);
  return run;
}

export function useUnread(serverId: string | null): {
  byChannel: UnreadMap;
  markRead: (channelId: string) => Promise<void>;
  totalMentions: number;
} {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const entry = useMemo(() => (serverId && userId ? { serverId, userId } : null), [serverId, userId]);

  const subscribe = useCallback((listener: () => void) => {
    if (!entry) return () => undefined;
    const e = acquire(entry.serverId, entry.userId);
    e.listeners.add(listener);
    listener(); // the entry may already hold data
    return () => { e.listeners.delete(listener); release(e); };
  }, [entry]);

  const getSnapshot = useCallback(
    () => (entry ? entries.get(`${entry.serverId}:${entry.userId}`)?.map ?? EMPTY : EMPTY),
    [entry],
  );
  const byChannel = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);

  // Stable across renders so effects can depend on it
  const markRead = useCallback(async (channelId: string) => {
    if (!entry) return;
    const e = entries.get(`${entry.serverId}:${entry.userId}`);
    if (e) { await markChannelRead(e, channelId); return; }
    try { await supabase.rpc('mark_channel_read', { cid: channelId }); } catch { /* best effort */ }
  }, [entry]);

  const totalMentions = useMemo(
    () => Object.values(byChannel).reduce((sum, c) => sum + c.mentions, 0),
    [byChannel],
  );


  return { byChannel, markRead, totalMentions };
}
