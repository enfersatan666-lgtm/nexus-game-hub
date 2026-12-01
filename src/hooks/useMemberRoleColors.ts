/**
 * Role colours of members, for rendering usernames (chat, member list, voice...).
 *
 * API:
 *   const colors = useMemberRoleColors(serverId);   // Map<userId, '#rrggbb'>
 *   <span style={{ color: colors.get(msg.user_id) }}>name</span>   // undefined => keep the default colour
 *
 *   const color = useMemberColor(serverId, userId);  // string | undefined
 *
 * The colour is the one of the highest-position role (excluding @everyone) that has a valid colour.
 * Data is shared and realtime (one cached subscription per server), so using this hook in many
 * components is cheap. serverId null => empty map.
 */
import { useMemo } from 'react';
import { buildMemberColorMap } from '@/lib/permissionCompute';
import { useServerAccess } from './usePermissions';

const EMPTY_MAP: Map<string, string> = new Map();

export function useMemberRoleColors(serverId: string | null): Map<string, string> {
  const { access } = useServerAccess(serverId);
  return useMemo(
    () => (access.roles.length === 0 ? EMPTY_MAP : buildMemberColorMap(access.roles, access.memberRoles)),
    [access.roles, access.memberRoles],
  );
}

export function useMemberColor(serverId: string | null, userId: string | null | undefined): string | undefined {
  const colors = useMemberRoleColors(serverId);
  return userId ? colors.get(userId) : undefined;
}
