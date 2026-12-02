import React from 'react';
import { BADGE_META, knownBadges } from '@/lib/profileLinks';

/** Small pills for the profile's badges (read-only; unknown keys are ignored). */
export const ProfileBadges: React.FC<{ badges: unknown; className?: string }> = ({ badges, className = '' }) => {
  const list = knownBadges(badges);
  if (list.length === 0) return null;
  return (
    <ul className={`flex flex-wrap gap-1 ${className}`} aria-label="Badges">
      {list.map(k => (
        <li key={k} className={`px-1.5 py-0.5 rounded-full border text-[10px] font-semibold leading-none ${BADGE_META[k].className}`}>
          {BADGE_META[k].label}
        </li>
      ))}
    </ul>
  );
};

/** One-line activity ("Playing Valorant") shown under a username. Renders nothing when empty. */
export const ActivityLine: React.FC<{ activity?: string | null; className?: string }> = ({ activity, className = '' }) => {
  const text = activity?.trim();
  if (!text) return null;
  return <p className={`text-[11px] text-nexus-neon truncate ${className}`} title={text}>{text}</p>;
};
