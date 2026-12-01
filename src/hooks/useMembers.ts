import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type { MemberWithProfile, MemberRole } from '@/types/database';

// ── Rôles & permissions ──────────────────────────────────────────────────────
export const ROLE_RANK: Record<MemberRole, number> = { owner: 3, admin: 2, moderator: 1, member: 0 };

export const ROLE_LABELS: Record<MemberRole, string> = {
  owner: 'Propriétaire',
  admin: 'Admin',
  moderator: 'Modérateur',
  member: 'Membre',
};

export const ROLE_BADGE_CLASSES: Record<MemberRole, string> = {
  owner: 'bg-nexus-yellow/20 text-nexus-yellow',
  admin: 'bg-nexus-red/20 text-nexus-red',
  moderator: 'bg-nexus-neon/20 text-nexus-neon',
  member: 'bg-nexus-light/30 text-muted-foreground',
};

export const ROLE_TEXT_CLASSES: Record<MemberRole, string> = {
  owner: 'text-nexus-yellow',
  admin: 'text-nexus-red',
  moderator: 'text-nexus-neon',
  member: 'text-foreground',
};

/** Rôles attribuables par l'interface (owner n'est jamais attribuable). */
export const ASSIGNABLE_ROLES: Exclude<MemberRole, 'owner'>[] = ['admin', 'moderator', 'member'];

/** Staff = modérateur ou plus (peut supprimer les messages d'autrui). */
export const isStaff = (role: MemberRole | null | undefined): boolean =>
  !!role && ROLE_RANK[role] >= ROLE_RANK.moderator;

/** owner > admin > moderator > member ; l'owner n'est jamais modifiable ; on ne se gère pas soi-même. */
export function canManage(actorRole: MemberRole | null | undefined, targetRole: MemberRole): boolean {
  if (!actorRole || targetRole === 'owner') return false;
  return ROLE_RANK[actorRole] > ROLE_RANK[targetRole];
}

/** Changer un rôle : admin+ uniquement, sur un rôle strictement inférieur. */
export function canChangeRole(actorRole: MemberRole | null | undefined, targetRole: MemberRole): boolean {
  return !!actorRole && ROLE_RANK[actorRole] >= ROLE_RANK.admin && canManage(actorRole, targetRole);
}

/** Rôles que l'acteur peut attribuer (strictement inférieurs au sien, hors owner). */
export function assignableRoles(actorRole: MemberRole | null | undefined): Exclude<MemberRole, 'owner'>[] {
  if (!actorRole) return [];
  return ASSIGNABLE_ROLES.filter(r => ROLE_RANK[r] < ROLE_RANK[actorRole]);
}

/** Expulser : modérateur+ ; un modérateur ne peut expulser que des membres. */
export function canKick(actorRole: MemberRole | null | undefined, targetRole: MemberRole): boolean {
  return isStaff(actorRole) && canManage(actorRole, targetRole);
}

// ── Hook ─────────────────────────────────────────────────────────────────────
export function useMembers(serverId: string | null) {
  const { user } = useAuth();
  const [members, setMembers] = useState<MemberWithProfile[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchMembers = useCallback(async () => {
    if (!serverId) { setMembers([]); return; }
    const { data, error } = await supabase
      .from('server_members')
      .select('id, server_id, user_id, role, joined_at, profiles:user_id(username, discriminator, avatar_url, status)')
      .eq('server_id', serverId);
    if (error) { toast.error('Impossible de charger les membres'); return; }
    setMembers((data ?? []) as unknown as MemberWithProfile[]);
  }, [serverId]);

  useEffect(() => {
    if (!serverId) { setMembers([]); return; }
    let cancelled = false;
    setLoading(true);
    fetchMembers().finally(() => { if (!cancelled) setLoading(false); });

    const sub = supabase
      .channel(`members_rt_${serverId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'server_members', filter: `server_id=eq.${serverId}` },
        () => { fetchMembers(); },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(sub);
    };
  }, [serverId, fetchMembers]);

  const myRole = useMemo<MemberRole | null>(
    () => members.find(m => m.user_id === user?.id)?.role ?? null,
    [members, user?.id],
  );

  const changeRole = useCallback(async (memberId: string, role: MemberRole) => {
    const target = members.find(m => m.id === memberId);
    if (!target || target.user_id === user?.id || role === 'owner' || !canChangeRole(myRole, target.role)
        || !assignableRoles(myRole).includes(role)) {
      toast.error('Action non autorisée');
      return false;
    }
    const previous = members;
    setMembers(prev => prev.map(m => m.id === memberId ? { ...m, role } : m));
    const { error } = await supabase.from('server_members').update({ role }).eq('id', memberId);
    if (error) {
      setMembers(previous);
      toast.error('Échec du changement de rôle');
      return false;
    }
    toast.success(`Rôle mis à jour : ${ROLE_LABELS[role]}`);
    return true;
  }, [members, myRole, user?.id]);

  const kickMember = useCallback(async (memberId: string) => {
    const target = members.find(m => m.id === memberId);
    if (!target || target.user_id === user?.id || !canKick(myRole, target.role)) {
      toast.error('Action non autorisée');
      return false;
    }
    const previous = members;
    setMembers(prev => prev.filter(m => m.id !== memberId));
    const { error } = await supabase.from('server_members').delete().eq('id', memberId);
    if (error) {
      setMembers(previous);
      toast.error("Échec de l'expulsion");
      return false;
    }
    toast.success('Membre expulsé');
    return true;
  }, [members, myRole, user?.id]);

  return { members, loading, myRole, changeRole, kickMember, refetch: fetchMembers };
}
