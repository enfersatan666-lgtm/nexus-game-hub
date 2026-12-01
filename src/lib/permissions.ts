/**
 * Hierarchie des roles d'un serveur. Doit rester alignee avec les policies RLS
 * et le trigger guard_member_role de supabase/migrations/0001_init.sql.
 */
export type Role = 'owner' | 'admin' | 'moderator' | 'member';

export const ROLE_RANK: Record<Role, number> = {
  member: 1,
  moderator: 2,
  admin: 3,
  owner: 4,
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ROLE_RANK, value);
}

/** Rang numerique ; 0 pour un role inconnu/absent (aucun droit). */
export function roleRank(role: string | null | undefined): number {
  return isRole(role) ? ROLE_RANK[role] : 0;
}

/** Compare deux roles : > 0 si a est superieur a b. */
export function compareRoles(a: string | null | undefined, b: string | null | undefined): number {
  return roleRank(a) - roleRank(b);
}

/**
 * L'acteur peut-il moderer (expulser, etc.) la cible ?
 * Regle : strictement superieur ; le owner n'est jamais une cible.
 * owner -> tous sauf owner ; admin -> moderator, member ; moderator -> member.
 */
export function canManage(
  actorRole: string | null | undefined,
  targetRole: string | null | undefined,
): boolean {
  if (!isRole(actorRole) || !isRole(targetRole)) return false;
  if (targetRole === 'owner') return false;
  return roleRank(actorRole) > roleRank(targetRole);
}

/**
 * L'acteur peut-il faire passer la cible de son role actuel a newRole ?
 * Seuls admin/owner changent les roles ; 'owner' est intouchable ;
 * toucher au role 'admin' (donner ou retirer) est reserve au owner.
 */
export function canChangeRole(
  actorRole: string | null | undefined,
  targetRole: string | null | undefined,
  newRole: string | null | undefined,
): boolean {
  if (!isRole(actorRole) || !isRole(targetRole) || !isRole(newRole)) return false;
  if (targetRole === 'owner' || newRole === 'owner') return false;
  if (newRole === targetRole) return false;
  if (roleRank(actorRole) < ROLE_RANK.admin) return false;
  if ((targetRole === 'admin' || newRole === 'admin') && actorRole !== 'owner') return false;
  return canManage(actorRole, targetRole);
}
