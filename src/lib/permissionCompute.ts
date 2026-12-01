/**
 * Pure permission computation (no React, no Supabase) so it can be unit-tested.
 * Mirrors the SQL functions server_permissions / channel_permissions of migration 0003.
 */
import { ALL_PERMS, PERM, applyOverwrites, hasBit } from './permissionBits';
import type { MemberRole } from '@/types/database';

export interface RoleRow {
  id: string;
  server_id: string;
  name: string;
  color: string | null;
  position: number;
  permissions: number;
  hoist: boolean;
  is_default: boolean;
  created_at?: string;
}

export interface MemberRoleRow {
  server_id: string;
  user_id: string;
  role_id: string;
}

export interface OverwriteRow {
  id: string;
  channel_id: string;
  target_type: 'role' | 'member';
  target_id: string;
  allow: number;
  deny: number;
}

export const MODERATOR_PERMS = PERM.MANAGE_MESSAGES | PERM.KICK_MEMBERS | PERM.CREATE_INVITES;

/** bigint columns may come back as number or string from PostgREST. */
export function toBits(v: unknown): number {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : 0;
  return Number.isFinite(n) ? n : 0;
}

export function isHexColor(v: string | null | undefined): v is string {
  return !!v && /^#[0-9a-fA-F]{6}$/.test(v);
}

/** Highest position first; ties broken by creation time; the @everyone role always last. */
export function sortRoles<T extends Pick<RoleRow, 'position' | 'is_default' | 'created_at'>>(roles: T[]): T[] {
  return [...roles].sort((a, b) => {
    if (a.is_default !== b.is_default) return a.is_default ? 1 : -1;
    if (b.position !== a.position) return b.position - a.position;
    return (a.created_at ?? '').localeCompare(b.created_at ?? '');
  });
}

export function legacyBasePerms(role: MemberRole | null | undefined): number {
  if (role === 'owner' || role === 'admin') return ALL_PERMS;
  if (role === 'moderator') return MODERATOR_PERMS;
  return 0;
}

export interface ServerPermInput {
  legacyRole: MemberRole | null | undefined;
  roles: RoleRow[];
  assignedRoleIds: string[];
}

/** Server-wide permissions: legacy base role | @everyone | OR of assigned roles. */
export function computeServerPerms({ legacyRole, roles, assignedRoleIds }: ServerPermInput): number {
  let perms = legacyBasePerms(legacyRole);
  const assigned = new Set(assignedRoleIds);
  for (const r of roles) {
    if (r.is_default || assigned.has(r.id)) perms |= toBits(r.permissions);
  }
  return hasBit(perms, PERM.ADMINISTRATOR) ? ALL_PERMS : perms;
}

export interface ChannelPermInput {
  base: number;
  userId: string;
  channelId: string;
  roles: RoleRow[];
  assignedRoleIds: string[];
  overwrites: OverwriteRow[];
}

/** Channel permissions: @everyone overwrite, then OR'd role overwrites, then the member overwrite. */
export function computeChannelPerms({ base, userId, channelId, roles, assignedRoleIds, overwrites }: ChannelPermInput): number {
  if (hasBit(base, PERM.ADMINISTRATOR)) return ALL_PERMS;
  const mine = overwrites.filter(o => o.channel_id === channelId);
  const everyoneId = roles.find(r => r.is_default)?.id;
  const assigned = new Set(assignedRoleIds);
  const list: { allow: number; deny: number }[] = [];

  const ev = mine.find(o => o.target_type === 'role' && o.target_id === everyoneId);
  if (ev) list.push({ allow: toBits(ev.allow), deny: toBits(ev.deny) });

  let allow = 0;
  let deny = 0;
  for (const o of mine) {
    if (o.target_type === 'role' && o.target_id !== everyoneId && assigned.has(o.target_id)) {
      allow |= toBits(o.allow);
      deny |= toBits(o.deny);
    }
  }
  if (allow || deny) list.push({ allow, deny });

  const mo = mine.find(o => o.target_type === 'member' && o.target_id === userId);
  if (mo) list.push({ allow: toBits(mo.allow), deny: toBits(mo.deny) });

  return applyOverwrites(base, list);
}

/** Highest assigned role position, or -1 when the member has no custom role. */
export function topRolePosition(roles: RoleRow[], assignedRoleIds: string[]): number {
  const assigned = new Set(assignedRoleIds);
  let top = -1;
  for (const r of roles) if (!r.is_default && assigned.has(r.id)) top = Math.max(top, r.position);
  return top;
}

/** Map userId -> color of the highest-position role that has a valid color. */
export function buildMemberColorMap(roles: RoleRow[], memberRoles: MemberRoleRow[]): Map<string, string> {
  const byId = new Map(roles.filter(r => !r.is_default && isHexColor(r.color)).map(r => [r.id, r]));
  const best = new Map<string, RoleRow>();
  for (const mr of memberRoles) {
    const r = byId.get(mr.role_id);
    if (!r) continue;
    const cur = best.get(mr.user_id);
    if (!cur || r.position > cur.position) best.set(mr.user_id, r);
  }
  return new Map([...best].map(([uid, r]) => [uid, r.color as string]));
}

/** Highest hoisted role of a member (members are grouped under it in the sidebar). */
export function highestHoistedRole(roles: RoleRow[], assignedRoleIds: string[]): RoleRow | null {
  const assigned = new Set(assignedRoleIds);
  let best: RoleRow | null = null;
  for (const r of roles) {
    if (r.is_default || !r.hoist || !assigned.has(r.id)) continue;
    if (!best || r.position > best.position) best = r;
  }
  return best;
}

export type TriState = 'allow' | 'inherit' | 'deny';

export function triStateOf(ow: { allow: number; deny: number } | undefined, bit: number): TriState {
  if (!ow) return 'inherit';
  if (hasBit(toBits(ow.allow), bit)) return 'allow';
  if (hasBit(toBits(ow.deny), bit)) return 'deny';
  return 'inherit';
}

export function setTriState(ow: { allow: number; deny: number } | undefined, bit: number, state: TriState): { allow: number; deny: number } {
  let allow = toBits(ow?.allow) & ~bit;
  let deny = toBits(ow?.deny) & ~bit;
  if (state === 'allow') allow |= bit;
  if (state === 'deny') deny |= bit;
  return { allow, deny };
}

/**
 * Move a role one step up (-1) or down (+1) in the displayed order (highest first).
 * Returns the position updates to write. Positions are kept strictly decreasing top to bottom.
 * `roles` must contain the non-default roles only.
 */
export function reorderRoles(roles: RoleRow[], roleId: string, dir: -1 | 1): { id: string; position: number }[] {
  const arr = sortRoles(roles);
  const i = arr.findIndex(r => r.id === roleId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= arr.length) return [];
  const slots = arr.map(r => r.position);
  [arr[i], arr[j]] = [arr[j], arr[i]];
  const next = new Array<number>(arr.length);
  let below = 0; // positions must be >= 1 (0 is @everyone)
  for (let k = arr.length - 1; k >= 0; k--) {
    next[k] = Math.max(slots[k], below + 1);
    below = next[k];
  }
  const updates: { id: string; position: number }[] = [];
  const original = new Map(roles.map(r => [r.id, r.position]));
  arr.forEach((r, k) => { if (original.get(r.id) !== next[k]) updates.push({ id: r.id, position: next[k] }); });
  return updates;
}

/** A channel is "private" when the @everyone role is denied VIEW_CHANNELS on it. */
export function isPrivateChannel(overwrites: OverwriteRow[], everyoneRoleId: string | undefined, channelId: string): boolean {
  if (!everyoneRoleId) return false;
  const ow = overwrites.find(o => o.channel_id === channelId && o.target_type === 'role' && o.target_id === everyoneRoleId);
  return !!ow && hasBit(toBits(ow.deny), PERM.VIEW_CHANNELS);
}
