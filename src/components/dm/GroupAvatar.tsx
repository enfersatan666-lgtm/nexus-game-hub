import React from 'react';
import { getAvatarColor, getInitials } from '@/data/mockData';
import type { GroupMember } from '@/hooks/useGroupDMs';

interface Props {
  members: GroupMember[];
  selfId: string;
  size?: number;
}

const Bubble: React.FC<{ id: string; name: string; url?: string | null; px: number; style: React.CSSProperties }> = ({ id, name, url, px, style }) => (
  <span
    className="absolute rounded-full border-2 border-nexus-darker overflow-hidden flex items-center justify-center font-bold text-primary-foreground select-none"
    style={{ width: px, height: px, fontSize: Math.max(8, px * 0.36), background: url ? undefined : getAvatarColor(id), ...style }}
    aria-hidden
  >
    {url ? <img src={url} alt="" className="w-full h-full object-cover" /> : getInitials(name)}
  </span>
);

/** Group conversation avatar: two stacked member bubbles (initials), the second shows "+N" when there are more. */
export const GroupAvatar: React.FC<Props> = ({ members, selfId, size = 36 }) => {
  const others = members.filter(m => m.user_id !== selfId);
  const a = others[0];
  const b = others[1];
  const px = Math.round(size * 0.68);
  const extra = others.length - 2;
  return (
    <div className="relative flex-shrink-0" style={{ width: size, height: size }} role="img" aria-label={`Group of ${members.length} people`}>
      <Bubble id={a?.user_id ?? 'a'} name={a?.profile?.username ?? '?'} url={a?.profile?.avatar_url} px={px} style={{ top: 0, left: 0 }} />
      {extra > 0 ? (
        <span
          className="absolute rounded-full border-2 border-nexus-darker bg-nexus-raised text-muted-foreground flex items-center justify-center font-semibold"
          style={{ width: px, height: px, right: 0, bottom: 0, fontSize: Math.max(8, px * 0.34) }}
          aria-hidden
        >
          +{extra + 1}
        </span>
      ) : (
        <Bubble id={b?.user_id ?? 'b'} name={b?.profile?.username ?? '?'} url={b?.profile?.avatar_url} px={px} style={{ right: 0, bottom: 0 }} />
      )}
    </div>
  );
};
