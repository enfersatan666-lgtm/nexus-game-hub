import React from 'react';
import { getInitials, getAvatarColor } from '@/data/mockData';

export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';

export const statusDot: Record<PresenceStatus, string> = {
  online: 'bg-nexus-green',
  idle: 'bg-nexus-yellow',
  dnd: 'bg-nexus-red',
  offline: 'bg-muted-foreground/60',
};

export const statusLabel: Record<PresenceStatus, string> = {
  online: 'Online',
  idle: 'Idle',
  dnd: 'Do not disturb',
  offline: 'Offline',
};

interface Props {
  profile: { id?: string; username?: string; avatar_url?: string | null; status?: PresenceStatus } | null | undefined;
  /** Diameter in px */
  size?: number;
  /** Show a presence dot */
  showStatus?: boolean;
  /** Tailwind border color class matching the surface behind the avatar (for the dot cut-out) */
  ringClass?: string;
}

const UserAvatar: React.FC<Props> = ({ profile, size = 40, showStatus = false, ringClass = 'border-background' }) => {
  const name = profile?.username ?? '?';
  const dot = Math.max(8, Math.round(size * 0.32));
  return (
    <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
      {profile?.avatar_url ? (
        <img src={profile.avatar_url} alt="" className="w-full h-full rounded-full object-cover" />
      ) : (
        <div
          className="w-full h-full rounded-full flex items-center justify-center font-bold text-primary-foreground select-none"
          style={{ background: getAvatarColor(profile?.id ?? name), fontSize: Math.max(10, size * 0.32) }}
          aria-hidden
        >
          {getInitials(name)}
        </div>
      )}
      {showStatus && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 rounded-full border-2 ${ringClass} ${statusDot[profile?.status ?? 'offline']}`}
          style={{ width: dot, height: dot }}
          title={statusLabel[profile?.status ?? 'offline']}
        />
      )}
    </div>
  );
};

export default UserAvatar;
