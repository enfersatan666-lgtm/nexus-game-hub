import React, { useMemo, useState } from 'react';
import { Clock } from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { getInitials, getAvatarColor } from '@/data/mockData';
import RetryPanel from '@/components/system/RetryPanel';
import {
  useMembers, canChangeRole, canKick, assignableRoles,
  ROLE_LABELS, ROLE_BADGE_CLASSES, ROLE_TEXT_CLASSES,
} from '@/hooks/useMembers';
import {
  ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem,
  ContextMenuSeparator, ContextMenuSub, ContextMenuSubTrigger, ContextMenuSubContent,
} from '@/components/ui/context-menu';
import { useRoles, hasAssignableRoles, type RolesApi } from '@/hooks/useRoles';
import { MemberRolesSubmenu } from '@/components/roles/MemberRolesControls';
import { buildMemberColorMap, highestHoistedRole, isHexColor } from '@/lib/permissionCompute';
import { useServerPermissions } from '@/hooks/usePermissions';
import { PERM } from '@/lib/permissionBits';
import { useTimeouts } from '@/hooks/useModeration';
import BanMemberDialog from '@/components/moderation/BanMemberDialog';
import { TimeoutContextSub } from '@/components/moderation/TimeoutMenus';
import { canModerateTarget, timeoutRemainingLabel } from '@/components/moderation/moderationUtils';
import type { MemberWithProfile, MemberRole } from '@/types/database';

const statusColors: Record<string, string> = {
  online: 'bg-nexus-green',
  idle: 'bg-nexus-yellow',
  dnd: 'bg-nexus-red',
  offline: 'bg-muted-foreground',
};

const GROUPS: { role: MemberRole; label: string }[] = [
  { role: 'owner', label: 'Owner' },
  { role: 'admin', label: 'Admins' },
  { role: 'moderator', label: 'Moderators' },
  { role: 'member', label: 'Members' },
];

interface RowProps {
  member: MemberWithProfile;
  myRole: MemberRole | null;
  isSelf: boolean;
  rolesApi: RolesApi;
  nameColor?: string;
  onChangeRole: (memberId: string, role: MemberRole) => void;
  onKick: (memberId: string) => void;
  serverId: string | null;
  /** Moderation (ban/timeout) allowed on this member: KICK_MEMBERS + hierarchy. */
  canModerate: boolean;
  timedOutUntil?: string;
  now: number;
  onBan: (member: MemberWithProfile) => void;
}

const MemberRow: React.FC<RowProps> = ({ member, myRole, isSelf, rolesApi, nameColor, onChangeRole, onKick, serverId, canModerate, timedOutUntil, now, onBan }) => {
  const p = member.profiles;
  const username = p?.username ?? 'Unknown';
  const status = p?.status ?? 'offline';

  const roleChoices = !isSelf && canChangeRole(myRole, member.role)
    ? assignableRoles(myRole).filter(r => r !== member.role) : [];
  const kickAllowed = !isSelf && canKick(myRole, member.role);
  const rolesAllowed = hasAssignableRoles(rolesApi);
  const modAllowed = canModerate && !!serverId;
  const hasMenu = roleChoices.length > 0 || kickAllowed || rolesAllowed || modAllowed;

  const row = (
    <div
      title={hasMenu ? 'Right-click for options' : undefined}
      className={`mx-2 flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-nexus-light/30 transition-colors ${hasMenu ? 'cursor-context-menu' : ''} ${status === 'offline' ? 'opacity-50' : ''}`}
    >
      <div className="relative flex-shrink-0">
        {p?.avatar_url ? (
          <img src={p.avatar_url} alt={username} className="w-8 h-8 rounded-full object-cover" />
        ) : (
          <div
            className="w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold text-primary-foreground"
            style={{ background: getAvatarColor(member.user_id) }}
          >
            {getInitials(username)}
          </div>
        )}
        <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-nexus-darker ${statusColors[status] ?? 'bg-muted-foreground'}`} />
      </div>
      <div className="flex-1 min-w-0 text-left">
        <p
          className={`text-sm font-medium truncate ${nameColor ? '' : ROLE_TEXT_CLASSES[member.role]}`}
          style={nameColor ? { color: nameColor } : undefined}
        >
          {username}
        </p>
      </div>
      {timedOutUntil && (
        <span
          title={`Timed out (${timeoutRemainingLabel(timedOutUntil, now)} left)`}
          aria-label={`${username} is timed out, ${timeoutRemainingLabel(timedOutUntil, now)} left`}
          role="img"
          className="text-nexus-yellow flex-shrink-0"
        >
          <Clock className="w-3.5 h-3.5" />
        </span>
      )}
      {member.role !== 'member' && (
        <span className={`text-[9px] uppercase font-semibold px-1.5 py-0.5 rounded ${ROLE_BADGE_CLASSES[member.role]}`}>
          {ROLE_LABELS[member.role]}
        </span>
      )}
    </div>
  );

  if (!hasMenu) return row;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
      <ContextMenuContent className="w-48 bg-nexus-darkest border-border/50">
        {rolesAllowed && <MemberRolesSubmenu api={rolesApi} userId={member.user_id} />}
        {roleChoices.length > 0 && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>Base role</ContextMenuSubTrigger>
            <ContextMenuSubContent className="bg-nexus-darkest border-border/50">
              {roleChoices.map(r => (
                <ContextMenuItem key={r} onSelect={() => onChangeRole(member.id, r)}>
                  <span className={ROLE_TEXT_CLASSES[r]}>{ROLE_LABELS[r]}</span>
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        {(roleChoices.length > 0 || rolesAllowed) && (kickAllowed || modAllowed) && <ContextMenuSeparator />}
        {modAllowed && serverId && (
          <TimeoutContextSub serverId={serverId} userId={member.user_id} username={username} timedOut={!!timedOutUntil} />
        )}
        {kickAllowed && (
          <ContextMenuItem className="text-destructive focus:text-destructive" onSelect={() => onKick(member.id)}>
            Kick {username}
          </ContextMenuItem>
        )}
        {modAllowed && (
          <ContextMenuItem className="text-destructive focus:text-destructive" onSelect={() => onBan(member)}>
            Ban {username}
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
};

const MemberSidebar: React.FC = () => {
  const { showMembersSidebar, selectedServerId } = useApp();
  const { user } = useAuth();
  const { members, loading, error: membersError, refetch: refetchMembers, myRole, changeRole, kickMember } = useMembers(showMembersSidebar ? selectedServerId : null);

  const rolesApi = useRoles(showMembersSidebar ? selectedServerId : null);
  const perms = useServerPermissions(showMembersSidebar ? selectedServerId : null);
  const { untilByUser, now } = useTimeouts(showMembersSidebar ? selectedServerId : null);
  const [banTarget, setBanTarget] = useState<MemberWithProfile | null>(null);
  const canKickPerm = !!selectedServerId && perms.can(PERM.KICK_MEMBERS);
  const topPositionOf = (userId: string) => rolesApi.rolesOfMember(userId).reduce((m, r) => Math.max(m, r.position), 0);
  const colors = useMemo(
    () => buildMemberColorMap(rolesApi.roles, rolesApi.memberRoles),
    [rolesApi.roles, rolesApi.memberRoles],
  );

  // Sections: one per hoisted role (highest position first), then the legacy base-role groups for everyone else.
  const { roles: allRoles, customRoles, roleIdsOf } = rolesApi;
  const grouped = useMemo(() => {
    const byName = (a: MemberWithProfile, b: MemberWithProfile) =>
      (a.profiles?.username ?? '').localeCompare(b.profiles?.username ?? '');
    const hoistedOf = new Map<string, string>(); // userId -> role id
    for (const m of members) {
      const r = highestHoistedRole(allRoles, roleIdsOf(m.user_id));
      if (r) hoistedOf.set(m.user_id, r.id);
    }
    const sections: { key: string; label: string; color?: string | null; items: MemberWithProfile[] }[] = [];
    for (const r of customRoles.filter(x => x.hoist)) {
      const items = members.filter(m => hoistedOf.get(m.user_id) === r.id).sort(byName);
      if (items.length > 0) sections.push({ key: `role:${r.id}`, label: r.name, color: r.color, items });
    }
    const rest = members.filter(m => !hoistedOf.has(m.user_id));
    for (const g of GROUPS) {
      const items = rest.filter(m => m.role === g.role).sort(byName);
      if (items.length > 0) sections.push({ key: g.role, label: g.label, items });
    }
    return sections;
  }, [members, allRoles, customRoles, roleIdsOf]);

  if (!showMembersSidebar) return null;

  return (
    <aside aria-label="Members" className="w-60 min-w-[240px] bg-nexus-darker border-l border-border overflow-y-auto py-4">
      {loading && members.length === 0 && (
        <p className="text-xs text-muted-foreground px-4" role="status">Loading members…</p>
      )}
      {!loading && membersError && members.length === 0 && (
        <RetryPanel compact message="We could not load the members." onRetry={() => { void refetchMembers(); }} />
      )}
      {!loading && !membersError && members.length === 0 && (
        <p className="text-xs text-muted-foreground px-4">No members to show</p>
      )}

      {grouped.map(g => (
        <div key={g.key} className="mb-4">
          <h3
            className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground px-4 mb-1 truncate"
            style={isHexColor(g.color) ? { color: g.color } : undefined}
          >
            {g.label} — {g.items.length}
          </h3>
          {g.items.map(m => (
            <MemberRow
              key={m.id}
              member={m}
              myRole={myRole}
              isSelf={m.user_id === user?.id}
              rolesApi={rolesApi}
              nameColor={colors.get(m.user_id)}
              onChangeRole={changeRole}
              onKick={kickMember}
              serverId={selectedServerId}
              canModerate={canModerateTarget({
                canKickPerm,
                isSelf: m.user_id === user?.id,
                myRole,
                targetRole: m.role,
                myTopPosition: rolesApi.myTopPosition,
                targetTopPosition: topPositionOf(m.user_id),
              })}
              timedOutUntil={untilByUser.get(m.user_id)}
              now={now}
              onBan={setBanTarget}
            />
          ))}
        </div>
      ))}

      {banTarget && selectedServerId && (
        <BanMemberDialog
          open
          onOpenChange={o => { if (!o) setBanTarget(null); }}
          serverId={selectedServerId}
          userId={banTarget.user_id}
          username={banTarget.profiles?.username ?? 'this member'}
        />
      )}
    </aside>
  );
};

export default MemberSidebar;
