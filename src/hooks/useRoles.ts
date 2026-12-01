/**
 * Roles CRUD, assignments and channel overwrites for one server (contract: docs/schema-0003.md).
 * Reads come from the shared realtime cache (serverAccessStore.ts); writes go straight to Supabase
 * (RLS is the real guard) and patch the cache so the UI updates immediately.
 *
 * Hierarchy rules mirrored in the UI:
 *  - ADMINISTRATOR holders (legacy owner/admin included) manage everything.
 *  - Others need MANAGE_ROLES and can only touch roles strictly below their highest role.
 *  - Non-admins can only grant permissions they hold themselves, never ADMINISTRATOR.
 *  - The @everyone role (is_default) only has its permissions editable: no rename, colour, delete, reorder.
 */
import { useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { PERM, hasBit } from '@/lib/permissionBits';
import {
  isHexColor, reorderRoles, sortRoles, topRolePosition, toBits,
  type MemberRoleRow, type OverwriteRow, type RoleRow,
} from '@/lib/permissionCompute';
import { patchServerAccess } from './serverAccessStore';
import { useServerAccess, usePermissionResolver } from './usePermissions';

export interface RoleInput {
  name: string;
  color: string | null;
  hoist: boolean;
  permissions: number;
}

export type RolePatch = Partial<RoleInput>;

export const ROLE_NAME_MAX = 32;

export function validateRoleName(name: string): string | null {
  const n = name.trim();
  if (n.length < 1) return 'Role name is required.';
  if (n.length > ROLE_NAME_MAX) return `Role name must be at most ${ROLE_NAME_MAX} characters.`;
  return null;
}

export function useRoles(serverId: string | null) {
  const { access, userId } = useServerAccess(serverId);
  const { server } = usePermissionResolver(serverId);

  const roles = useMemo(() => sortRoles(access.roles), [access.roles]);
  const everyoneRole = useMemo(() => roles.find(r => r.is_default) ?? null, [roles]);
  const customRoles = useMemo(() => roles.filter(r => !r.is_default), [roles]);

  const myRoleIds = useMemo(
    () => access.memberRoles.filter(m => m.user_id === userId).map(m => m.role_id),
    [access.memberRoles, userId],
  );

  const isAdmin = hasBit(server.perms, PERM.ADMINISTRATOR);
  const canManageRoles = server.can(PERM.MANAGE_ROLES);
  /** Highest position the current user owns; Infinity for administrators. */
  const myTopPosition = isAdmin ? Infinity : topRolePosition(access.roles, myRoleIds);

  const canEditRole = useCallback((role: RoleRow): boolean => {
    if (!canManageRoles) return false;
    if (role.is_default) return true; // permissions only
    return isAdmin || role.position < myTopPosition;
  }, [canManageRoles, isAdmin, myTopPosition]);

  /** Can the current user give/remove this role to/from members? */
  const canAssignRole = useCallback((role: RoleRow): boolean => !role.is_default && canEditRole(role), [canEditRole]);

  /** Permission bits the user may toggle on a role (admin: all; others: only their own, not ADMINISTRATOR). */
  const canGrantPermission = useCallback((bit: number): boolean => {
    if (isAdmin) return true;
    if (bit === PERM.ADMINISTRATOR) return false;
    return server.can(bit);
  }, [isAdmin, server]);

  const memberCount = useCallback(
    (roleId: string) => access.memberRoles.filter(m => m.role_id === roleId).length,
    [access.memberRoles],
  );

  const roleIdsOf = useCallback(
    (uid: string) => access.memberRoles.filter(m => m.user_id === uid).map(m => m.role_id),
    [access.memberRoles],
  );

  const rolesOfMember = useCallback((uid: string): RoleRow[] => {
    const ids = new Set(roleIdsOf(uid));
    return customRoles.filter(r => ids.has(r.id));
  }, [roleIdsOf, customRoles]);

  const patch = useCallback((fn: Parameters<typeof patchServerAccess>[2]) => {
    if (serverId && userId) patchServerAccess(serverId, userId, fn);
  }, [serverId, userId]);

  // ── Roles ──────────────────────────────────────────────────────────────────
  const createRole = useCallback(async (input: RoleInput): Promise<RoleRow | null> => {
    if (!serverId || !canManageRoles) { toast.error('You do not have permission to create roles.'); return null; }
    const err = validateRoleName(input.name);
    if (err) { toast.error(err); return null; }
    if (input.color && !isHexColor(input.color)) { toast.error('Color must look like #rrggbb.'); return null; }
    const maxPos = customRoles.reduce((m, r) => Math.max(m, r.position), 0);
    const position = isAdmin ? maxPos + 1 : Math.max(1, Math.min(maxPos + 1, myTopPosition - 1));
    const { data, error } = await supabase
      .from('server_roles')
      .insert({ server_id: serverId, name: input.name.trim(), color: input.color, hoist: input.hoist, permissions: input.permissions, position })
      .select('*')
      .single();
    if (error || !data) { toast.error('Could not create the role. ' + friendlyError(error)); return null; }
    const row: RoleRow = { ...(data as RoleRow), permissions: toBits(data.permissions), position: Number(data.position) };
    patch(s => ({ roles: s.roles.some(r => r.id === row.id) ? s.roles : [...s.roles, row] }));
    toast.success(`Role "${row.name}" created`);
    return row;
  }, [serverId, canManageRoles, customRoles, isAdmin, myTopPosition, patch]);

  const updateRole = useCallback(async (roleId: string, p: RolePatch): Promise<boolean> => {
    const role = access.roles.find(r => r.id === roleId);
    if (!role || !canEditRole(role)) { toast.error('You cannot edit this role.'); return false; }
    const body: Record<string, unknown> = {};
    if (!role.is_default) {
      if (p.name !== undefined) {
        const err = validateRoleName(p.name);
        if (err) { toast.error(err); return false; }
        body.name = p.name.trim();
      }
      if (p.color !== undefined) {
        if (p.color && !isHexColor(p.color)) { toast.error('Color must look like #rrggbb.'); return false; }
        body.color = p.color;
      }
      if (p.hoist !== undefined) body.hoist = p.hoist;
    }
    if (p.permissions !== undefined) body.permissions = p.permissions;
    if (Object.keys(body).length === 0) return true;
    const { data, error } = await supabase.from('server_roles').update(body).eq('id', roleId).select('*').maybeSingle();
    if (error || !data) { toast.error('Could not save the role. ' + (error ? friendlyError(error) : 'Permission denied.')); return false; }
    patch(s => ({ roles: s.roles.map(r => r.id === roleId ? { ...r, ...body } as RoleRow : r) }));
    return true;
  }, [access.roles, canEditRole, patch]);

  const deleteRole = useCallback(async (roleId: string): Promise<boolean> => {
    const role = access.roles.find(r => r.id === roleId);
    if (!role || role.is_default || !canEditRole(role)) { toast.error('You cannot delete this role.'); return false; }
    const { data, error } = await supabase.from('server_roles').delete().eq('id', roleId).select('id');
    if (error || !data?.length) { toast.error('Could not delete the role. ' + (error ? friendlyError(error) : 'Permission denied.')); return false; }
    patch(s => ({
      roles: s.roles.filter(r => r.id !== roleId),
      memberRoles: s.memberRoles.filter(m => m.role_id !== roleId),
      overwrites: s.overwrites.filter(o => !(o.target_type === 'role' && o.target_id === roleId)),
    }));
    toast.success(`Role "${role.name}" deleted`);
    return true;
  }, [access.roles, canEditRole, patch]);

  /** Whether the role can move up (-1) or down (+1) in the list. */
  const canMoveRole = useCallback((role: RoleRow, dir: -1 | 1): boolean => {
    if (role.is_default || !canEditRole(role)) return false;
    const i = customRoles.findIndex(r => r.id === role.id);
    const neighbour = customRoles[i + dir];
    if (!neighbour) return false;
    return isAdmin || neighbour.position < myTopPosition;
  }, [canEditRole, customRoles, isAdmin, myTopPosition]);

  const moveRole = useCallback(async (roleId: string, dir: -1 | 1): Promise<boolean> => {
    const role = access.roles.find(r => r.id === roleId);
    if (!role || !canMoveRole(role, dir)) return false;
    const updates = reorderRoles(customRoles, roleId, dir);
    if (updates.length === 0) return false;
    const results = await Promise.all(updates.map(u =>
      supabase.from('server_roles').update({ position: u.position }).eq('id', u.id).select('id')));
    const failed = results.find(r => r.error || !r.data?.length);
    if (failed) {
      toast.error('Could not reorder roles. ' + (failed.error ? friendlyError(failed.error) : 'Permission denied.'));
      return false;
    }
    const pos = new Map(updates.map(u => [u.id, u.position]));
    patch(s => ({ roles: s.roles.map(r => pos.has(r.id) ? { ...r, position: pos.get(r.id) as number } : r) }));
    return true;
  }, [access.roles, canMoveRole, customRoles, patch]);

  // ── Assignments ────────────────────────────────────────────────────────────
  const assignRole = useCallback(async (uid: string, roleId: string): Promise<boolean> => {
    const role = access.roles.find(r => r.id === roleId);
    if (!serverId || !role || !canAssignRole(role)) { toast.error('You cannot assign this role.'); return false; }
    const { error } = await supabase.from('member_roles').insert({ server_id: serverId, user_id: uid, role_id: roleId });
    if (error && error.code !== '23505') { toast.error('Could not assign the role. ' + friendlyError(error)); return false; }
    const row: MemberRoleRow = { server_id: serverId, user_id: uid, role_id: roleId };
    patch(s => ({
      memberRoles: s.memberRoles.some(m => m.user_id === uid && m.role_id === roleId) ? s.memberRoles : [...s.memberRoles, row],
    }));
    return true;
  }, [serverId, access.roles, canAssignRole, patch]);

  const unassignRole = useCallback(async (uid: string, roleId: string): Promise<boolean> => {
    const role = access.roles.find(r => r.id === roleId);
    if (!serverId || !role || !canAssignRole(role)) { toast.error('You cannot remove this role.'); return false; }
    const { data, error } = await supabase.from('member_roles').delete()
      .eq('role_id', roleId).eq('user_id', uid).eq('server_id', serverId).select('role_id');
    if (error || !data) { toast.error('Could not remove the role. ' + (error ? friendlyError(error) : '')); return false; }
    patch(s => ({ memberRoles: s.memberRoles.filter(m => !(m.user_id === uid && m.role_id === roleId)) }));
    return true;
  }, [serverId, access.roles, canAssignRole, patch]);

  const toggleMemberRole = useCallback(
    (uid: string, roleId: string, assigned: boolean) => (assigned ? unassignRole(uid, roleId) : assignRole(uid, roleId)),
    [assignRole, unassignRole],
  );

  // ── Channel overwrites ─────────────────────────────────────────────────────
  const overwritesFor = useCallback(
    (channelId: string): OverwriteRow[] => access.overwrites.filter(o => o.channel_id === channelId),
    [access.overwrites],
  );

  /** Create/update an overwrite; when both masks are empty the row is deleted. */
  const saveOverwrite = useCallback(async (
    channelId: string, targetType: 'role' | 'member', targetId: string, allow: number, deny: number,
  ): Promise<boolean> => {
    const existing = access.overwrites.find(o => o.channel_id === channelId && o.target_type === targetType && o.target_id === targetId);
    if (allow === 0 && deny === 0) {
      if (!existing) return true;
      const { data, error } = await supabase.from('channel_overwrites').delete().eq('id', existing.id).select('id');
      if (error || !data?.length) { toast.error('Could not update permissions. ' + (error ? friendlyError(error) : 'Permission denied.')); return false; }
      patch(s => ({ overwrites: s.overwrites.filter(o => o.id !== existing.id) }));
      return true;
    }
    const { data, error } = await supabase
      .from('channel_overwrites')
      .upsert({ channel_id: channelId, target_type: targetType, target_id: targetId, allow, deny }, { onConflict: 'channel_id,target_type,target_id' })
      .select('*')
      .single();
    if (error || !data) { toast.error('Could not update permissions. ' + (error ? friendlyError(error) : 'Permission denied.')); return false; }
    const row: OverwriteRow = { ...(data as OverwriteRow), allow: toBits(data.allow), deny: toBits(data.deny) };
    patch(s => ({ overwrites: [...s.overwrites.filter(o => o.id !== row.id && !(o.channel_id === channelId && o.target_type === targetType && o.target_id === targetId)), row] }));
    return true;
  }, [access.overwrites, patch]);

  return {
    roles, customRoles, everyoneRole, memberRoles: access.memberRoles, overwrites: access.overwrites,
    loading: !access.loaded, unavailable: access.rolesUnavailable,
    isAdmin, canManageRoles, myTopPosition, myRoleIds,
    canEditRole, canAssignRole, canGrantPermission, canMoveRole,
    memberCount, roleIdsOf, rolesOfMember,
    createRole, updateRole, deleteRole, moveRole,
    assignRole, unassignRole, toggleMemberRole,
    overwritesFor, saveOverwrite,
  };
}

export type RolesApi = ReturnType<typeof useRoles>;

/** True when the current user can assign at least one custom role. */
export const hasAssignableRoles = (api: RolesApi): boolean =>
  api.canManageRoles && api.customRoles.some(r => api.canAssignRole(r));
