/**
 * Client-side permission resolution (contract: docs/schema-0003.md). The SQL functions remain the
 * source of truth (RLS); this only drives the UI. Data comes from a shared cache + one realtime
 * subscription per server (serverAccessStore.ts), so calling these hooks in many components is cheap.
 *
 * - useServerPermissions(serverId): { perms, can, loading }
 * - useChannelPermissions(serverId, channelId): same shape, with channel overwrites applied.
 * - usePermissionResolver(serverId): { server, channel(channelId), loading } for lists of channels.
 *
 * A null serverId (DMs, no server selected) means "no server restrictions": everything is allowed.
 * While loading, perms = 0 and loading = true (consumers that must not flash UI should check `loading`).
 * If the roles tables are unreadable (migration not applied) it degrades to legacy role + default @everyone.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { ALL_PERMS, DEFAULT_EVERYONE_PERMS, PERM, hasBit } from '@/lib/permissionBits';
import {
  computeChannelPerms, computeServerPerms, type RoleRow,
} from '@/lib/permissionCompute';
import { useServerAccessState, type ServerAccessState } from './serverAccessStore';

export interface PermissionState {
  perms: number;
  can: (bit: number) => boolean;
  loading: boolean;
}

const makeState = (perms: number, loading: boolean): PermissionState => ({
  perms,
  loading,
  can: (bit: number) => hasBit(perms, bit),
});

const ALLOW_ALL = makeState(ALL_PERMS, false);

const FALLBACK_EVERYONE: RoleRow = {
  id: '__everyone__', server_id: '', name: '@everyone', color: null, position: 0,
  permissions: DEFAULT_EVERYONE_PERMS, hoist: false, is_default: true,
};

/** Roles to use for computation (synthesizes @everyone when the table is unavailable). */
function effectiveRoles(a: ServerAccessState): RoleRow[] {
  return a.rolesUnavailable || !a.roles.some(r => r.is_default) ? [...a.roles, FALLBACK_EVERYONE] : a.roles;
}

/**
 * Announcement channels: mirror of the SQL rule (messages_insert) - only users with MANAGE_MESSAGES can post.
 * useChannels() registers the channel types here so every resolver (ChatArea, sidebar...) applies it
 * without changing any signature. An explicit `type` can also be passed to channel().
 */
const announcementIds = new Set<string>();
let typesVersion = 0;
const typeListeners = new Set<() => void>();

export function registerChannelTypes(channels: readonly { id: string; type: string }[]) {
  let changed = false;
  for (const c of channels) {
    const isAnn = c.type === 'announcement';
    if (isAnn && !announcementIds.has(c.id)) { announcementIds.add(c.id); changed = true; }
    else if (!isAnn && announcementIds.delete(c.id)) changed = true;
  }
  if (changed) { typesVersion++; typeListeners.forEach(l => l()); }
}

const subscribeTypes = (cb: () => void) => { typeListeners.add(cb); return () => { typeListeners.delete(cb); }; };
const getTypesVersion = () => typesVersion;

/** Removes SEND_MESSAGES on announcement channels unless the user can manage messages. */
export function applyAnnouncementRule(perms: number, isAnnouncement: boolean): number {
  if (!isAnnouncement || hasBit(perms, PERM.MANAGE_MESSAGES)) return perms;
  return perms & ~PERM.SEND_MESSAGES;
}

export function useServerAccess(serverId: string | null) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const access = useServerAccessState(serverId, userId);
  return { access, userId };
}

export function usePermissionResolver(serverId: string | null) {
  const { access, userId } = useServerAccess(serverId);
  const typesV = useSyncExternalStore(subscribeTypes, getTypesVersion, getTypesVersion);

  return useMemo(() => {
    if (!serverId || !userId) {
      return { server: ALLOW_ALL, channel: (_id: string | null, _type?: string) => ALLOW_ALL, loading: false };
    }
    if (!access.loaded) {
      const none = makeState(0, true);
      return { server: none, channel: (_id: string | null, _type?: string) => none, loading: true };
    }
    const roles = effectiveRoles(access);
    const assigned = access.memberRoles.filter(m => m.user_id === userId).map(m => m.role_id);
    const base = computeServerPerms({ legacyRole: access.myRole, roles, assignedRoleIds: assigned });
    const server = makeState(base, false);
    const cache = new Map<string, PermissionState>();
    const channel = (channelId: string | null, type?: string): PermissionState => {
      if (!channelId) return server;
      const isAnn = type ? type === 'announcement' : announcementIds.has(channelId);
      const key = isAnn ? `${channelId}:a` : channelId;
      let s = cache.get(key);
      if (!s) {
        const raw = computeChannelPerms({ base, userId, channelId, roles, assignedRoleIds: assigned, overwrites: access.overwrites });
        s = makeState(applyAnnouncementRule(raw, isAnn), false);
        cache.set(key, s);
      }
      return s;
    };
    return { server, channel, loading: false };
    // typesV: re-resolve when channel types are (re)registered
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverId, userId, access, typesV]);
}

export function useServerPermissions(serverId: string | null): PermissionState {
  return usePermissionResolver(serverId).server;
}

export function useChannelPermissions(serverId: string | null, channelId: string | null, channelType?: string): PermissionState {
  const r = usePermissionResolver(serverId);
  return useMemo(() => r.channel(channelId, channelType), [r, channelId, channelType]);
}

