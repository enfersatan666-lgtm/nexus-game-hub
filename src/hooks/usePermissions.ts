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
import { useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { ALL_PERMS, DEFAULT_EVERYONE_PERMS, hasBit } from '@/lib/permissionBits';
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

export function useServerAccess(serverId: string | null) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const access = useServerAccessState(serverId, userId);
  return { access, userId };
}

export function usePermissionResolver(serverId: string | null) {
  const { access, userId } = useServerAccess(serverId);

  return useMemo(() => {
    if (!serverId || !userId) {
      return { server: ALLOW_ALL, channel: (_id: string | null) => ALLOW_ALL, loading: false };
    }
    if (!access.loaded) {
      const none = makeState(0, true);
      return { server: none, channel: (_id: string | null) => none, loading: true };
    }
    const roles = effectiveRoles(access);
    const assigned = access.memberRoles.filter(m => m.user_id === userId).map(m => m.role_id);
    const base = computeServerPerms({ legacyRole: access.myRole, roles, assignedRoleIds: assigned });
    const server = makeState(base, false);
    const cache = new Map<string, PermissionState>();
    const channel = (channelId: string | null): PermissionState => {
      if (!channelId) return server;
      let s = cache.get(channelId);
      if (!s) {
        s = makeState(computeChannelPerms({ base, userId, channelId, roles, assignedRoleIds: assigned, overwrites: access.overwrites }), false);
        cache.set(channelId, s);
      }
      return s;
    };
    return { server, channel, loading: false };
  }, [serverId, userId, access]);
}

export function useServerPermissions(serverId: string | null): PermissionState {
  return usePermissionResolver(serverId).server;
}

export function useChannelPermissions(serverId: string | null, channelId: string | null): PermissionState {
  const r = usePermissionResolver(serverId);
  return useMemo(() => r.channel(channelId), [r, channelId]);
}

