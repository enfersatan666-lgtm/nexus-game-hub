import React from 'react';
import { Crown, Shield, Rocket } from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { users, getInitials, getAvatarColor, type User } from '@/data/mockData';

const statusColors: Record<string, string> = {
  online: 'bg-nexus-green',
  idle: 'bg-nexus-yellow',
  dnd: 'bg-nexus-red',
  offline: 'bg-muted-foreground',
};

const RoleSection: React.FC<{ title: string; icon?: React.ReactNode; members: User[] }> = ({ title, icon, members }) => {
  if (members.length === 0) return null;
  return (
    <div className="mb-4">
      <h3 className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground px-2 mb-1">
        {icon}
        {title} — {members.length}
      </h3>
      {members.map(u => (
        <button key={u.id} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-nexus-light/30 transition-colors group">
          <div className="relative flex-shrink-0">
            <div className="w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold text-primary-foreground" style={{ background: getAvatarColor(u.id) }}>
              {getInitials(u.username)}
            </div>
            <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-nexus-darker ${statusColors[u.status]}`} />
          </div>
          <div className="flex-1 min-w-0 text-left">
            <p className={`text-sm font-medium truncate ${u.status === 'offline' ? 'text-muted-foreground' : 'text-foreground'}`}>
              {u.username}
            </p>
            {u.game && <p className="text-[10px] text-muted-foreground truncate">Playing {u.game}</p>}
            {u.customStatus && !u.game && <p className="text-[10px] text-muted-foreground truncate">{u.customStatus}</p>}
          </div>
        </button>
      ))}
    </div>
  );
};

const MemberSidebar: React.FC = () => {
  const { getActiveServer, showMembersSidebar } = useApp();
  const server = getActiveServer();

  if (!showMembersSidebar || !server) return null;

  const memberList = server.members.map(id => users[id]).filter(Boolean);
  const online = memberList.filter(u => u.status !== 'offline');
  const offline = memberList.filter(u => u.status === 'offline');

  const admins = online.filter(u => u.roles?.includes('Admin'));
  const mods = online.filter(u => u.roles?.includes('Moderator'));
  const vips = online.filter(u => u.roles?.includes('VIP'));
  const regular = online.filter(u => !u.roles?.includes('Admin') && !u.roles?.includes('Moderator') && !u.roles?.includes('VIP'));

  return (
    <div className="w-60 min-w-[240px] bg-nexus-darker overflow-y-auto py-4">
      <RoleSection title="Admin" icon={<Shield className="w-3 h-3" />} members={admins} />
      <RoleSection title="Moderator" icon={<Shield className="w-3 h-3" />} members={mods} />
      <RoleSection title="VIP" icon={<Rocket className="w-3 h-3" />} members={vips} />
      <RoleSection title="Online" members={regular} />
      <RoleSection title="Offline" members={offline} />
    </div>
  );
};

export default MemberSidebar;
