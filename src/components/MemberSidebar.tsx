import React from 'react';
import { Shield, Rocket } from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { getInitials, getAvatarColor } from '@/data/mockData';

const statusColors: Record<string, string> = {
  online: 'bg-nexus-green',
  idle: 'bg-nexus-yellow',
  dnd: 'bg-nexus-red',
  offline: 'bg-muted-foreground',
};

// MemberSidebar now shows only the current user profile since we don't have a full members list yet
// TODO: fetch server members from server_members + profiles join
const MemberSidebar: React.FC = () => {
  const { showMembersSidebar, currentUserProfile, selectedServerId } = useApp();

  if (!showMembersSidebar) return null;

  return (
    <div className="w-60 min-w-[240px] bg-nexus-darker overflow-y-auto py-4">
      <div className="px-2 mb-3">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground px-2">
          Members
        </h3>
      </div>

      {currentUserProfile && (
        <div className="mb-4">
          <h3 className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground px-3 mb-1">
            <Shield className="w-3 h-3" />
            Online — 1
          </h3>
          <button className="w-full flex items-center gap-2 px-3 py-1.5 rounded-md hover:bg-nexus-light/30 transition-colors group">
            <div className="relative flex-shrink-0">
              {currentUserProfile.avatar_url ? (
                <img src={currentUserProfile.avatar_url} alt={currentUserProfile.username} className="w-8 h-8 rounded-full object-cover" />
              ) : (
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold text-primary-foreground"
                  style={{ background: getAvatarColor(currentUserProfile.id) }}
                >
                  {getInitials(currentUserProfile.username)}
                </div>
              )}
              <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-nexus-darker ${statusColors[currentUserProfile.status] ?? 'bg-nexus-green'}`} />
            </div>
            <div className="flex-1 min-w-0 text-left">
              <p className="text-sm font-medium truncate text-foreground">
                {currentUserProfile.username}
              </p>
              {currentUserProfile.custom_status && (
                <p className="text-[10px] text-muted-foreground truncate">{currentUserProfile.custom_status}</p>
              )}
            </div>
          </button>
        </div>
      )}

      {!currentUserProfile && (
        <p className="text-xs text-muted-foreground px-4">No members to show</p>
      )}
    </div>
  );
};

export default MemberSidebar;
