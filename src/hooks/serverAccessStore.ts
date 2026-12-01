/**
 * Shared, provider-free cache of everything needed to compute permissions of the CURRENT user in a
 * server: roles, role assignments (all members, also used for role colours), channel overwrites and
 * the legacy base role. One realtime subscription per server, shared by every hook consumer
 * (reference counted). Consumers use useServerAccess(); do not import the store directly.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabase';
import { toBits, type MemberRoleRow, type OverwriteRow, type RoleRow } from '@/lib/permissionCompute';
import type { MemberRole } from '@/types/database';

export interface ServerAccessState {
  roles: RoleRow[];
  memberRoles: MemberRoleRow[];
  overwrites: OverwriteRow[];
  /** Legacy base role of the current user (server_members.role). */
  myRole: MemberRole | null;
  /** True once the first fetch of every part settled (success or failure). */
  loaded: boolean;
  /** True when the roles tables could not be read (e.g. migration 0003 not applied). */
  rolesUnavailable: boolean;
}

const EMPTY: ServerAccessState = { roles: [], memberRoles: [], overwrites: [], myRole: null, loaded: false, rolesUnavailable: false };
const NONE: ServerAccessState = { ...EMPTY, loaded: true };

interface Entry {
  key: string;
  serverId: string;
  userId: string;
  state: ServerAccessState;
  listeners: Set<() => void>;
  refs: number;
  channel: ReturnType<typeof supabase.channel> | null;
  timers: Record<string, ReturnType<typeof setTimeout> | undefined>;
  disposed: boolean;
}

const entries = new Map<string, Entry>();

function set(e: Entry, patch: Partial<ServerAccessState>) {
  e.state = { ...e.state, ...patch };
  e.listeners.forEach(l => l());
}

const normRole = (r: Record<string, unknown>): RoleRow => ({
  id: r.id as string,
  server_id: r.server_id as string,
  name: (r.name as string) ?? '',
  color: (r.color as string | null) ?? null,
  position: Number(r.position ?? 0),
  permissions: toBits(r.permissions),
  hoist: !!r.hoist,
  is_default: !!r.is_default,
  created_at: r.created_at as string | undefined,
});

const normOverwrite = (o: Record<string, unknown>): OverwriteRow => ({
  id: o.id as string,
  channel_id: o.channel_id as string,
  target_type: o.target_type as 'role' | 'member',
  target_id: o.target_id as string,
  allow: toBits(o.allow),
  deny: toBits(o.deny),
});

async function loadRoles(e: Entry) {
  const { data, error } = await supabase.from('server_roles').select('*').eq('server_id', e.serverId);
  if (e.disposed) return;
  if (error) { set(e, { rolesUnavailable: true }); return; }
  set(e, { roles: (data ?? []).map(normRole), rolesUnavailable: false });
}

async function loadMemberRoles(e: Entry) {
  const { data, error } = await supabase.from('member_roles').select('server_id, user_id, role_id').eq('server_id', e.serverId);
  if (e.disposed || error) return;
  set(e, { memberRoles: (data ?? []) as MemberRoleRow[] });
}

async function loadOverwrites(e: Entry) {
  const { data: chans, error: cErr } = await supabase.from('channels').select('id').eq('server_id', e.serverId);
  if (e.disposed || cErr) return;
  const ids = (chans ?? []).map((c: { id: string }) => c.id);
  if (ids.length === 0) { set(e, { overwrites: [] }); return; }
  const { data, error } = await supabase.from('channel_overwrites').select('*').in('channel_id', ids);
  if (e.disposed || error) return;
  set(e, { overwrites: (data ?? []).map(normOverwrite) });
}

async function loadMyRole(e: Entry) {
  const { data, error } = await supabase
    .from('server_members').select('role').eq('server_id', e.serverId).eq('user_id', e.userId).maybeSingle();
  if (e.disposed || error) return;
  set(e, { myRole: (data?.role as MemberRole | undefined) ?? null });
}

const loaders: Record<string, (e: Entry) => Promise<void>> = {
  roles: loadRoles, memberRoles: loadMemberRoles, overwrites: loadOverwrites, myRole: loadMyRole,
};

function schedule(e: Entry, part: keyof typeof loaders) {
  clearTimeout(e.timers[part]);
  e.timers[part] = setTimeout(() => { void loaders[part](e); }, 120);
}

function start(e: Entry) {
  void Promise.allSettled(Object.values(loaders).map(l => l(e))).then(() => {
    if (!e.disposed) set(e, { loaded: true });
  });
  const f = `server_id=eq.${e.serverId}`;
  e.channel = supabase
    .channel(`access_${e.serverId}_${e.userId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'server_roles', filter: f }, () => schedule(e, 'roles'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'member_roles', filter: f }, () => schedule(e, 'memberRoles'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'server_members', filter: f }, () => schedule(e, 'myRole'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'channels', filter: f }, () => schedule(e, 'overwrites'))
    // channel_overwrites has no server_id column: listen unfiltered (RLS limits the events), refetch our own set.
    .on('postgres_changes', { event: '*', schema: 'public', table: 'channel_overwrites' }, () => schedule(e, 'overwrites'))
    .subscribe();
}

function acquire(serverId: string, userId: string): Entry {
  const key = `${userId}:${serverId}`;
  let e = entries.get(key);
  if (!e) {
    e = { key, serverId, userId, state: EMPTY, listeners: new Set(), refs: 0, channel: null, timers: {}, disposed: false };
    entries.set(key, e);
    start(e);
  }
  e.refs += 1;
  return e;
}

function release(e: Entry) {
  e.refs -= 1;
  if (e.refs > 0) return;
  // Keep the entry briefly so quick re-mounts (tab switch, modal toggle) do not refetch.
  setTimeout(() => {
    if (e.refs > 0 || e.disposed) return;
    e.disposed = true;
    Object.values(e.timers).forEach(t => clearTimeout(t));
    if (e.channel) void supabase.removeChannel(e.channel);
    entries.delete(e.key);
  }, 5000);
}

/** Local patch after a successful write so the UI reacts before the realtime echo. */
export function patchServerAccess(serverId: string, userId: string, fn: (s: ServerAccessState) => Partial<ServerAccessState>) {
  const e = entries.get(`${userId}:${serverId}`);
  if (e && !e.disposed) set(e, fn(e.state));
}

export function refetchServerAccess(serverId: string, userId: string) {
  const e = entries.get(`${userId}:${serverId}`);
  if (!e || e.disposed) return Promise.resolve();
  return Promise.allSettled(Object.values(loaders).map(l => l(e))).then(() => undefined);
}

const noopSubscribe = () => () => {};

/** Subscribes the component to the cached access state of (userId, serverId). */
export function useServerAccessState(serverId: string | null, userId: string | null): ServerAccessState {
  const active = !!serverId && !!userId;
  const key = active ? `${userId}:${serverId}` : null;
  useEffect(() => {
    if (!active) return;
    const e = acquire(serverId as string, userId as string);
    return () => release(e);
  }, [active, serverId, userId]);

  return useSyncExternalStore(
    key ? (cb) => {
      // The entry may not exist yet on the very first render (created in the effect above): poll once via microtask.
      let off: (() => void) | null = null;
      let cancelled = false;
      const attach = () => {
        if (cancelled) return;
        const e = entries.get(key);
        if (!e) { queueMicrotask(attach); return; }
        e.listeners.add(cb);
        off = () => e.listeners.delete(cb);
        cb();
      };
      attach();
      return () => { cancelled = true; off?.(); };
    } : noopSubscribe,
    () => (key ? entries.get(key)?.state ?? EMPTY : NONE),
    () => (key ? EMPTY : NONE),
  );
}
