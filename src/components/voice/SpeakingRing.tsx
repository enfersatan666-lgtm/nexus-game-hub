import React from 'react';
import { useSpeakingUsers } from './useSpeakingUsers';

const GLOW = '0 0 0 2px #2ee6d0, 0 0 14px 3px rgba(46, 230, 208, 0.65)';

interface Props {
  userId: string;
  channelId: string | null | undefined;
  className?: string;
  /** Wrap an avatar. Without children, renders an absolutely positioned overlay ring (put it in a `relative` avatar box). */
  children?: React.ReactNode;
}

/** Glowing turquoise ring shown while `userId` is speaking in `channelId`. */
export const SpeakingRing: React.FC<Props> = ({ userId, channelId, className = '', children }) => {
  const speaking = useSpeakingUsers(channelId).has(userId);
  const style: React.CSSProperties = { boxShadow: speaking ? GLOW : '0 0 0 0 rgba(46, 230, 208, 0)' };
  if (children === undefined) {
    return (
      <span
        aria-hidden
        data-speaking={speaking}
        className={`pointer-events-none absolute inset-0 rounded-full transition-shadow duration-150 ${className}`}
        style={style}
      />
    );
  }
  return (
    <span data-speaking={speaking} className={`relative inline-flex rounded-full transition-shadow duration-150 ${className}`} style={style}>
      {children}
    </span>
  );
};

export default SpeakingRing;
