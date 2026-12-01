import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { errorMessage } from '@/lib/errors';
import { toast } from 'sonner';
import { aggregateReactions, type ReactionGroup, type ReactionRow } from '@/lib/emoji';

const CHUNK = 100;
const NO_REACTIONS: ReactionGroup[] = [];
const isTemp = (id: string) => id.startsWith('temp_');
let rtCounter = 0;

type RowsByMessage = Map<string, ReactionRow[]>;
type RawRow = Omit<ReactionRow, 'username'> & { profiles?: { username: string } | null };

const toRow = (r: RawRow): ReactionRow => ({
  id: r.id, message_id: r.message_id, user_id: r.user_id, emoji: r.emoji, created_at: r.created_at,
  username: r.profiles?.username ?? null,
});

/**
 * Reactions of the messages currently loaded in a channel. Reactions are
 * fetched in ONE query per batch of message ids (not per message), kept live
 * through a single realtime subscription, and toggled optimistically.
 */
export function useReactions(channelId: string | null, messageIds: readonly string[], canReact = true) {
  const { user } = useAuth();
  const [rows, setRows] = useState<RowsByMessage>(new Map());
  const loadedRef = useRef<Set<string>>(new Set());
  const trackedRef = useRef<Set<string>>(new Set());
  const namesRef = useRef<Map<string, string>>(new Map());
  const channelRef = useRef(channelId);
  channelRef.current = channelId;
  const aggCache = useRef(new WeakMap<ReactionRow[], ReactionGroup[]>());
  const aggUser = useRef<string | undefined>(undefined);

  const ids = useMemo(() => messageIds.filter(id => !isTemp(id)), [messageIds]);
  const idsKey = ids.join(',');
  trackedRef.current = useMemo(() => new Set(ids), [idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Channel change: start clean
  useEffect(() => {
    loadedRef.current = new Set();
    setRows(new Map());
  }, [channelId]);

  // Batched load of reactions for ids we have not loaded yet
  useEffect(() => {
    if (!channelId) return;
    const missing = ids.filter(id => !loadedRef.current.has(id));
    if (missing.length === 0) return;
    missing.forEach(id => loadedRef.current.add(id));
    let cancelled = false;
    (async () => {
      for (let i = 0; i < missing.length; i += CHUNK) {
        const chunk = missing.slice(i, i + CHUNK);
        const { data, error } = await supabase
          .from('message_reactions')
          .select('id, message_id, user_id, emoji, created_at, profiles:user_id (username)')
          .in('message_id', chunk)
          .order('created_at', { ascending: true });
        if (cancelled || channelRef.current !== channelId) return;
        if (error) {
          chunk.forEach(id => loadedRef.current.delete(id)); // retry on next change
          continue;
        }
        const incoming = ((data ?? []) as unknown as RawRow[]).map(toRow);
        incoming.forEach(r => { if (r.username) namesRef.current.set(r.user_id, r.username); });
        setRows(prev => {
          const next = new Map(prev);
          for (const id of chunk) next.delete(id);
          const byMsg = new Map<string, ReactionRow[]>();
          for (const r of incoming) {
            const list = byMsg.get(r.message_id);
            if (list) list.push(r); else byMsg.set(r.message_id, [r]);
          }
          byMsg.forEach((list, id) => {
            // keep optimistic rows that raced with this fetch
            const optimistic = (prev.get(id) ?? []).filter(r => r.id.startsWith('temp_') && !list.some(x => x.user_id === r.user_id && x.emoji === r.emoji));
            next.set(id, [...list, ...optimistic]);
          });
          return next;
        });
      }
    })();
    return () => { cancelled = true; };
  }, [channelId, idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Realtime: one subscription, filtered client-side by loaded message ids
  useEffect(() => {
    if (!channelId) return;
    const sub = supabase
      .channel(`reactions_rt_${channelId}_${++rtCounter}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reactions' }, async payload => {
        const r = payload.new as ReactionRow;
        if (!trackedRef.current.has(r.message_id)) return;
        let username = namesRef.current.get(r.user_id) ?? null;
        if (!username) {
          const { data } = await supabase.from('profiles').select('username').eq('id', r.user_id).maybeSingle();
          username = (data as { username?: string } | null)?.username ?? null;
          if (username) namesRef.current.set(r.user_id, username);
        }
        const row: ReactionRow = { ...r, username };
        setRows(prev => {
          const list = prev.get(r.message_id) ?? [];
          const dupIdx = list.findIndex(x => x.id === r.id || (x.user_id === r.user_id && x.emoji === r.emoji));
          const next = new Map(prev);
          if (dupIdx >= 0) {
            const copy = [...list];
            copy[dupIdx] = row; // replaces the optimistic copy by the real row
            next.set(r.message_id, copy);
          } else {
            next.set(r.message_id, [...list, row]);
          }
          return next;
        });
      })
      // DELETE payloads only carry the primary key: find the row by id.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'message_reactions' }, payload => {
        const old = payload.old as { id?: string; message_id?: string };
        if (!old.id) return;
        setRows(prev => {
          for (const [mid, list] of prev) {
            if (old.message_id && mid !== old.message_id) continue;
            if (list.some(r => r.id === old.id)) {
              const next = new Map(prev);
              next.set(mid, list.filter(r => r.id !== old.id));
              return next;
            }
          }
          return prev;
        });
      })
      .subscribe();
    return () => { void supabase.removeChannel(sub); };
  }, [channelId]);

  /** Per-message groups. A message whose rows did not change keeps the same array identity. */
  const groupsByMessage = useMemo(() => {
    const out = new Map<string, ReactionGroup[]>();
    const uid = user?.id;
    if (aggUser.current !== uid) { aggUser.current = uid; aggCache.current = new WeakMap(); }
    const cache = aggCache.current;
    rows.forEach((list, mid) => {
      if (list.length === 0) return;
      let g = cache.get(list);
      if (!g) { g = aggregateReactions(list, uid); cache.set(list, g); }
      out.set(mid, g);
    });
    return out;
  }, [rows, user?.id]);

  const getReactions = useCallback((messageId: string) => groupsByMessage.get(messageId) ?? NO_REACTIONS, [groupsByMessage]);

  /** Adds my reaction if absent, removes it otherwise. Optimistic with rollback. */
  const toggleReaction = useCallback(async (messageId: string, emoji: string): Promise<boolean> => {
    if (!user || isTemp(messageId)) return false;
    const mine = (rows.get(messageId) ?? []).find(r => r.user_id === user.id && r.emoji === emoji);
    if (!mine && !canReact) {
      toast.error("You don't have permission to add reactions here.");
      return false;
    }
    namesRef.current.set(user.id, user.username);

    if (mine) {
      setRows(prev => {
        const next = new Map(prev);
        next.set(messageId, (prev.get(messageId) ?? []).filter(r => r.id !== mine.id));
        return next;
      });
      const { error } = await supabase
        .from('message_reactions').delete()
        .eq('message_id', messageId).eq('user_id', user.id).eq('emoji', emoji);
      if (error) {
        setRows(prev => {
          const list = prev.get(messageId) ?? [];
          if (list.some(r => r.id === mine.id)) return prev;
          return new Map(prev).set(messageId, [...list, mine]);
        });
        toast.error(errorMessage(error, 'Failed to remove the reaction'));
        return false;
      }
      return true;
    }

    const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const optimistic: ReactionRow = {
      id: tempId, message_id: messageId, user_id: user.id, emoji,
      created_at: new Date().toISOString(), username: user.username,
    };
    setRows(prev => new Map(prev).set(messageId, [...(prev.get(messageId) ?? []), optimistic]));
    const { data, error } = await supabase
      .from('message_reactions')
      .insert({ message_id: messageId, user_id: user.id, emoji })
      .select('id, message_id, user_id, emoji, created_at')
      .single();
    if (error) {
      setRows(prev => new Map(prev).set(messageId, (prev.get(messageId) ?? []).filter(r => r.id !== tempId)));
      toast.error(errorMessage(error, 'Failed to add the reaction'));
      return false;
    }
    const real = data as ReactionRow;
    setRows(prev => {
      const list = prev.get(messageId) ?? [];
      // The realtime INSERT may have replaced the temp row already: never duplicate.
      const cleaned = list.filter(r => r.id !== tempId);
      const has = cleaned.some(r => r.id === real.id || (r.user_id === real.user_id && r.emoji === real.emoji));
      return new Map(prev).set(messageId, has ? cleaned : [...cleaned, { ...real, username: user.username }]);
    });
    return true;
  }, [user, rows, canReact]);

  return { getReactions, groupsByMessage, toggleReaction };
}
