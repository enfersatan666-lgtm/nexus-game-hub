import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { actionsOfCategory, type AuditCategory, type AuditRow } from '@/lib/auditLog';
import { isTimeoutActive } from '@/components/moderation/moderationUtils';

let channelSeq = 0;
/** Unique realtime channel name (supabase-js reuses channels by name, which breaks multiple subscribers). */
const rtName = (base: string) => `${base}_${++channelSeq}`;

// ── RPC wrappers (contract: docs/schema-0004.md) ────────────────────────────

export async function banMember(serverId: string, userId: string, reason: string): Promise<boolean> {
  const { error } = await supabase.rpc('ban_member', { sid: serverId, uid: userId, reason: reason.trim() });
  if (error) { toast.error('Could not ban this member. ' + friendlyError(error)); return false; }
  toast.success('Member banned');
  return true;
}

export async function unbanMember(serverId: string, userId: string): Promise<boolean> {
  const { error } = await supabase.rpc('unban_member', { sid: serverId, uid: userId });
  if (error) { toast.error('Could not unban this user. ' + friendlyError(error)); return false; }
  toast.success('User unbanned');
  return true;
}

/** minutes = 0 clears the timeout. */
export async function timeoutMember(serverId: string, userId: string, minutes: number, reason = ''): Promise<boolean> {
  const { error } = await supabase.rpc('timeout_member', { sid: serverId, uid: userId, minutes, reason: reason.trim() });
  if (error) { toast.error('Could not update the timeout. ' + friendlyError(error)); return false; }
  toast.success(minutes === 0 ? 'Timeout removed' : 'Member timed out');
  return true;
}

// ── Profile name cache ──────────────────────────────────────────────────────

export interface NameProfile { username: string; discriminator?: string }

/** Resolves user ids to usernames lazily (one `in` query per batch of unknown ids). */
export function useProfileNames() {
  const [names, setNames] = useState<Record<string, NameProfile>>({});
  const requested = useRef<Set<string>>(new Set());

  const ensure = useCallback(async (ids: string[]) => {
    const missing = [...new Set(ids)].filter(id => id && !requested.current.has(id));
    if (missing.length === 0) return;
    missing.forEach(id => requested.current.add(id));
    const { data } = await supabase.from('profiles').select('id, username, discriminator').in('id', missing);
    if (!data) { missing.forEach(id => requested.current.delete(id)); return; }
    setNames(prev => {
      const next = { ...prev };
      for (const p of data as { id: string; username: string; discriminator: string }[]) next[p.id] = { username: p.username, discriminator: p.discriminator };
      return next;
    });
  }, []);

  const nameOf = useCallback((id: string): string | null => names[id]?.username ?? null, [names]);
  return { names, nameOf, ensure };
}

// ── Timeouts ────────────────────────────────────────────────────────────────

interface TimeoutRow { user_id: string; until: string }

/** Active timeouts of a server (until > now), realtime, expiring on the client clock. */
export function useTimeouts(serverId: string | null) {
  const [rows, setRows] = useState<TimeoutRow[]>([]);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    if (!serverId) { setRows([]); return; }
    const { data, error } = await supabase
      .from('server_timeouts').select('user_id, until')
      .eq('server_id', serverId).gt('until', new Date().toISOString());
    if (!error) setRows((data ?? []) as TimeoutRow[]);
  }, [serverId]);

  useEffect(() => {
    if (!serverId) { setRows([]); return; }
    void load();
    const sub = supabase
      .channel(rtName(`timeouts_rt_${serverId}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'server_timeouts', filter: `server_id=eq.${serverId}` },
        payload => {
          if (payload.eventType === 'DELETE') {
            const old = payload.old as Partial<TimeoutRow>;
            if (old.user_id) setRows(prev => prev.filter(r => r.user_id !== old.user_id));
            else void load();
            return;
          }
          const row = payload.new as TimeoutRow;
          setNow(Date.now());
          setRows(prev => [...prev.filter(r => r.user_id !== row.user_id), row]);
        })
      .subscribe();
    return () => { void supabase.removeChannel(sub); };
  }, [serverId, load]);

  // Re-render exactly when the next timeout ends.
  useEffect(() => {
    const ends = rows.map(r => new Date(r.until).getTime()).filter(t => t > Date.now());
    if (ends.length === 0) return;
    const delay = Math.min(Math.min(...ends) - Date.now() + 250, 2 ** 31 - 1);
    const id = setTimeout(() => setNow(Date.now()), Math.max(delay, 250));
    return () => clearTimeout(id);
  }, [rows, now]);

  const untilByUser = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows) if (isTimeoutActive(r.until, now)) m.set(r.user_id, r.until);
    return m;
  }, [rows, now]);

  return { untilByUser, now, refetch: load };
}

// ── Bans ────────────────────────────────────────────────────────────────────

export interface BanRow { server_id: string; user_id: string; banned_by: string; reason: string | null; created_at: string }

export function useBans(serverId: string, enabled: boolean) {
  const [bans, setBans] = useState<BanRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const profiles = useProfileNames();
  const { ensure } = profiles;

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    const { data, error: err } = await supabase
      .from('server_bans').select('*').eq('server_id', serverId).order('created_at', { ascending: false });
    if (err) setError(friendlyError(err));
    else {
      const list = (data ?? []) as BanRow[];
      setBans(list);
      void ensure(list.flatMap(b => [b.user_id, b.banned_by]));
    }
    setLoading(false);
  }, [serverId, ensure]);

  useEffect(() => {
    if (!enabled) return;
    void load();
    const sub = supabase
      .channel(rtName(`bans_rt_${serverId}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'server_bans', filter: `server_id=eq.${serverId}` }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(sub); };
  }, [enabled, serverId, load]);

  const unban = useCallback(async (userId: string) => {
    const ok = await unbanMember(serverId, userId);
    if (ok) setBans(prev => prev.filter(b => b.user_id !== userId));
    return ok;
  }, [serverId]);

  return { bans, loading, error, reload: load, unban, nameOf: profiles.nameOf };
}

// ── Audit log ───────────────────────────────────────────────────────────────

export const AUDIT_PAGE_SIZE = 50;

export function useAuditLog(serverId: string, enabled: boolean, category: AuditCategory | 'all') {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const profiles = useProfileNames();
  const { ensure } = profiles;
  const actions = useMemo(() => (category === 'all' ? null : actionsOfCategory(category)), [category]);
  const seq = useRef(0);

  const fetchPage = useCallback(async (before: string | null) => {
    const my = ++seq.current;
    setLoading(true); setError(null);
    let q = supabase.from('audit_log').select('*').eq('server_id', serverId)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(AUDIT_PAGE_SIZE);
    if (actions) q = q.in('action', actions);
    if (before) q = q.lt('created_at', before);
    const { data, error: err } = await q;
    if (my !== seq.current) return;
    if (err) { setError(friendlyError(err)); setLoading(false); return; }
    const page = (data ?? []) as AuditRow[];
    setHasMore(page.length === AUDIT_PAGE_SIZE);
    setRows(prev => {
      if (!before) return page;
      const seen = new Set(prev.map(r => r.id));
      return [...prev, ...page.filter(r => !seen.has(r.id))];
    });
    void ensure(page.flatMap(r => [r.actor_id, r.target_id, (r.details as Record<string, unknown> | null)?.author_id as string | undefined]).filter((x): x is string => typeof x === 'string'));
    setLoading(false);
  }, [serverId, actions, ensure]);

  useEffect(() => {
    if (!enabled) return;
    setRows([]);
    const counter = seq;
    void fetchPage(null);
    const sub = supabase
      .channel(rtName(`audit_rt_${serverId}`))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'audit_log', filter: `server_id=eq.${serverId}` },
        payload => {
          const row = payload.new as AuditRow;
          if (actions && !actions.includes(row.action)) return;
          setRows(prev => (prev.some(r => r.id === row.id) ? prev : [row, ...prev]));
          void ensure([row.actor_id, row.target_id].filter((x): x is string => typeof x === 'string'));
        })
      .subscribe();
    return () => { counter.current++; void supabase.removeChannel(sub); };
  }, [enabled, serverId, actions, fetchPage, ensure]);

  const loadMore = useCallback(() => {
    const last = rows[rows.length - 1];
    if (last && !loading) void fetchPage(last.created_at);
  }, [rows, loading, fetchPage]);

  return { rows, loading, hasMore, error, loadMore, reload: () => fetchPage(null), nameOf: profiles.nameOf };
}

// ── Reports ─────────────────────────────────────────────────────────────────

export interface ReportRow {
  id: string; message_id: string; channel_id: string; server_id: string; reporter_id: string;
  reason: string; status: 'open' | 'resolved' | 'dismissed'; handled_by: string | null; created_at: string;
}
export interface ReportedMessage { id: string; content: string; user_id: string }

export function useReports(serverId: string, enabled: boolean, myUserId: string | undefined) {
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [messages, setMessages] = useState<Record<string, ReportedMessage | null>>({});
  const [channelNames, setChannelNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const profiles = useProfileNames();
  const { ensure } = profiles;

  const enrich = useCallback(async (list: ReportRow[]) => {
    const msgIds = [...new Set(list.map(r => r.message_id))];
    if (msgIds.length) {
      const { data } = await supabase.from('messages').select('id, content, user_id').in('id', msgIds);
      const found = new Map(((data ?? []) as ReportedMessage[]).map(m => [m.id, m]));
      setMessages(prev => {
        const next = { ...prev };
        for (const id of msgIds) next[id] = found.get(id) ?? null;
        return next;
      });
      void ensure([...found.values()].map(m => m.user_id));
    }
    const chIds = [...new Set(list.map(r => r.channel_id))];
    if (chIds.length) {
      const { data } = await supabase.from('channels').select('id, name').in('id', chIds);
      if (data) setChannelNames(prev => ({ ...prev, ...Object.fromEntries((data as { id: string; name: string }[]).map(c => [c.id, c.name])) }));
    }
    void ensure(list.map(r => r.reporter_id));
  }, [ensure]);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    const { data, error: err } = await supabase
      .from('message_reports').select('*').eq('server_id', serverId).eq('status', 'open')
      .order('created_at', { ascending: false }).limit(100);
    if (err) setError(friendlyError(err));
    else { const list = (data ?? []) as ReportRow[]; setReports(list); void enrich(list); }
    setLoading(false);
  }, [serverId, enrich]);

  useEffect(() => {
    if (!enabled) return;
    void load();
    const sub = supabase
      .channel(rtName(`reports_rt_${serverId}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reports', filter: `server_id=eq.${serverId}` }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(sub); };
  }, [enabled, serverId, load]);

  const setStatus = useCallback(async (id: string, status: 'resolved' | 'dismissed') => {
    const { data, error: err } = await supabase
      .from('message_reports').update({ status, handled_by: myUserId ?? null }).eq('id', id).select('id');
    if (err || !data?.length) { toast.error('Could not update the report. ' + (err ? friendlyError(err) : 'Permission denied.')); return false; }
    setReports(prev => prev.filter(r => r.id !== id));
    toast.success(status === 'resolved' ? 'Report marked as resolved' : 'Report dismissed');
    return true;
  }, [myUserId]);

  /** Deletes the reported message, then resolves the report. */
  const deleteMessage = useCallback(async (report: ReportRow) => {
    const { data, error: err } = await supabase.from('messages').delete().eq('id', report.message_id).select('id');
    if (err || !data?.length) { toast.error('Could not delete the message. ' + (err ? friendlyError(err) : 'Permission denied.')); return false; }
    toast.success('Message deleted');
    // Deleting cascades the report away; refresh to stay consistent.
    void load();
    return true;
  }, [load]);

  return { reports, messages, channelNames, loading, error, reload: load, setStatus, deleteMessage, nameOf: profiles.nameOf };
}

/** Open-report count for the tab badge (cheap head query + realtime). */
export function useOpenReportCount(serverId: string | null, enabled: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!serverId || !enabled) { setCount(0); return; }
    let cancelled = false;
    const load = async () => {
      const { count: c, error } = await supabase
        .from('message_reports').select('id', { count: 'exact', head: true }).eq('server_id', serverId).eq('status', 'open');
      if (!cancelled && !error) setCount(c ?? 0);
    };
    void load();
    const sub = supabase
      .channel(rtName(`reports_count_${serverId}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reports', filter: `server_id=eq.${serverId}` }, () => { void load(); })
      .subscribe();
    return () => { cancelled = true; void supabase.removeChannel(sub); };
  }, [serverId, enabled]);
  return count;
}
