import React, { useMemo } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { getInitials, getAvatarColor } from '@/data/mockData';
import {
  useMembers, canChangeRole, canKick, assignableRoles,
  ROLE_LABELS, ROLE_BADGE_CLASSES, ROLE_TEXT_CLASSES,
} from '@/hooks/useMembers';
import {
  ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem,
  ContextMenuSeparator, ContextMenuSub, ContextMenuSubTrigger, ContextMenuSubContent,
} from '@/components/ui/context-menu';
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
  onChangeRole: (memberId: string, role: MemberRole) => void;
  onKick: (memberId: string) => void;
}

const MemberRow: React.FC<RowProps> = ({ member, myRole, isSelf, onChangeRole, onKick }) => {
  const p = member.profiles;
  const username = p?.username ?? 'Unknown';
  const status = p?.status ?? 'offline';

  const roleChoices = !isSelf && canChangeRole(myRole, member.role)
    ? assignableRoles(myRole).filter(r => r !== member.role) : [];
  const kickAllowed = !isSelf && canKick(myRole, member.role);
  const hasMenu = roleChoices.length > 0 || kickAllowed;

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
        <p className={`text-sm font-medium truncate ${ROLE_TEXT_CLASSES[member.role]}`}>{username}</p>
      </div>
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
        {roleChoices.length > 0 && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>Change role</ContextMenuSubTrigger>
            <ContextMenuSubContent className="bg-nexus-darkest border-border/50">
              {roleChoices.map(r => (
                <ContextMenuItem key={r} onSelect={() => onChangeRole(member.id, r)}>
                  <span className={ROLE_TEXT_CLASSES[r]}>{ROLE_LABELS[r]}</span>
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        {roleChoices.length > 0 && kickAllowed && <ContextMenuSeparator />}
        {kickAllowed && (
          <ContextMenuItem className="text-destructive focus:text-destructive" onSelect={() => onKick(member.id)}>
            Kick {username}
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
};

const MemberSidebar: React.FC = () => {
  const { showMembersSidebar, selectedServerId } = useApp();
  const { user } = useAuth();
  const { members, loading, myRole, changeRole, kickMember } = useMembers(showMembersSidebar ? selectedServerId : null);

  const grouped = useMemo(() => {
    const byName = (a: MemberWithProfile, b: MemberWithProfile) =>
      (a.profiles?.username ?? '').localeCompare(b.profiles?.username ?? '');
    return GROUPS.map(g => ({ ...g, items: members.filter(m => m.role === g.role).sort(byName) }))
      .filter(g => g.items.length > 0);
  }, [members]);

  if (!showMembersSidebar) return null;

  return (
    <aside aria-label="Members" className="w-60 min-w-[240px] bg-nexus-darker border-l border-border overflow-y-auto py-4">
      {loading && members.length === 0 && (
        <p className="text-xs text-muted-foreground px-4" role="status">Loading members…</p>
      )}
      {!loading && members.length === 0 && (
        <p className="text-xs text-muted-foreground px-4">No members to show</p>
      )}

      {grouped.map(g => (
        <div key={g.role} className="mb-4">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground px-4 mb-1">
            {g.label} — {g.items.length}
          </h3>
          {g.items.map(m => (
            <MemberRow
              key={m.id}
              member={m}
              myRole={myRole}
              isSelf={m.user_id === user?.id}
              onChangeRole={changeRole}
              onKick={kickMember}
            />
          ))}
        </div>
      ))}
    </aside>
  );
};

export default MemberSidebar;
