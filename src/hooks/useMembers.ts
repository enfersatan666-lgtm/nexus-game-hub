import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type { MemberWithProfile, MemberRole } from '@/types/database';

// ── Roles & permissions ──────────────────────────────────────────────────────
export const ROLE_RANK: Record<MemberRole, number> = { owner: 3, admin: 2, moderator: 1, member: 0 };

export const ROLE_LABELS: Record<MemberRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  moderator: 'Moderator',
  member: 'Member',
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

/** Roles assignable from the UI (owner is never assignable). */
export const ASSIGNABLE_ROLES: Exclude<MemberRole, 'owner'>[] = ['admin', 'moderator', 'member'];

/** Staff = moderator or above (can delete other people's messages). */
export const isStaff = (role: MemberRole | null | undefined): boolean =>
  !!role && ROLE_RANK[role] >= ROLE_RANK.moderator;

/** owner > admin > moderator > member; the owner is never manageable. */
export function canManage(actorRole: MemberRole | null | undefined, targetRole: MemberRole): boolean {
  if (!actorRole || targetRole === 'owner') return false;
  return ROLE_RANK[actorRole] > ROLE_RANK[targetRole];
}

/** Change a role: admin+ only, on a strictly lower role. */
export function canChangeRole(actorRole: MemberRole | null | undefined, targetRole: MemberRole): boolean {
  return !!actorRole && ROLE_RANK[actorRole] >= ROLE_RANK.admin && canManage(actorRole, targetRole);
}

/** Roles the actor can assign (strictly below their own, excluding owner). */
export function assignableRoles(actorRole: MemberRole | null | undefined): Exclude<MemberRole, 'owner'>[] {
  if (!actorRole) return [];
  return ASSIGNABLE_ROLES.filter(r => ROLE_RANK[r] < ROLE_RANK[actorRole]);
}

/** Kick: moderator+; a moderator can only kick plain members. */
export function canKick(actorRole: MemberRole | null | undefined, targetRole: MemberRole): boolean {
  return isStaff(actorRole) && canManage(actorRole, targetRole);
}

// ── Hook ─────────────────────────────────────────────────────────────────────
export function useMembers(serverId: string | null) {
  const { user } = useAuth();
  const [members, setMembers] = useState<MemberWithProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const fetchMembers = useCallback(async () => {
    if (!serverId) { setMembers([]); return; }
    const { data, error } = await supabase
      .from('server_members')
      .select('id, server_id, user_id, role, joined_at, profiles:user_id(username, discriminator, avatar_url, status)')
      .eq('server_id', serverId);
    if (error) { setError(true); toast.error('Failed to load members'); return; }
    setError(false);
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
      toast.error('Action not allowed');
      return false;
    }
    const previous = members;
    setMembers(prev => prev.map(m => m.id === memberId ? { ...m, role } : m));
    const { error } = await supabase.from('server_members').update({ role }).eq('id', memberId);
    if (error) {
      setMembers(previous);
      toast.error('Failed to change role');
      return false;
    }
    toast.success(`Role updated: ${ROLE_LABELS[role]}`);
    return true;
  }, [members, myRole, user?.id]);

  const kickMember = useCallback(async (memberId: string) => {
    const target = members.find(m => m.id === memberId);
    if (!target || target.user_id === user?.id || !canKick(myRole, target.role)) {
      toast.error('Action not allowed');
      return false;
    }
    const previous = members;
    setMembers(prev => prev.filter(m => m.id !== memberId));
    const { error } = await supabase.from('server_members').delete().eq('id', memberId);
    if (error) {
      setMembers(previous);
      toast.error('Failed to kick member');
      return false;
    }
    toast.success('Member kicked');
    return true;
  }, [members, myRole, user?.id]);

  return { members, loading, error, myRole, changeRole, kickMember, refetch: fetchMembers };
}
