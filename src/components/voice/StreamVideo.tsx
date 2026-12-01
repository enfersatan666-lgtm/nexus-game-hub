import React, { useEffect, useRef } from 'react';

interface Props { stream: MediaStream; mirrored?: boolean; className?: string; fit?: 'cover' | 'contain' }

/** <video> bound to a MediaStream. Always muted: remote audio plays through dedicated audio elements. */
export const StreamVideo: React.FC<Props> = ({ stream, mirrored = false, className = '', fit = 'cover' }) => {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => {});
    return () => { el.srcObject = null; };
  }, [stream]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={`w-full h-full ${fit === 'cover' ? 'object-cover' : 'object-contain'} ${mirrored ? '-scale-x-100' : ''} ${className}`}
    />
  );
};
