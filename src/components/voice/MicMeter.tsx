import React, { useEffect, useRef } from 'react';
import { meterFromRms } from '@/lib/webrtc';

interface Props {
  /** Returns the current RMS level (0..1), or null when there is no live source. */
  getLevel: (() => number) | null;
  className?: string;
}

/** Level bar updated straight on the DOM node (no React re-render per frame). */
export const MicMeter: React.FC<Props> = ({ getLevel, className = '' }) => {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!getLevel) { if (bar.current) bar.current.style.width = '0%'; return; }
    let raf = 0;
    let smooth = 0;
    const loop = () => {
      const target = meterFromRms(getLevel());
      smooth = target > smooth ? target : smooth * 0.85;
      if (bar.current) bar.current.style.width = `${Math.round(smooth * 100)}%`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [getLevel]);
  return (
    <div
      role="meter"
      aria-label="Microphone level"
      aria-valuemin={0}
      aria-valuemax={100}
      className={`h-2 rounded-full bg-muted overflow-hidden ${className}`}
    >
      <div ref={bar} className="h-full rounded-full" style={{ width: '0%', background: 'linear-gradient(90deg, #2ee6d0, #7cf29a 70%, #f2c94c)' }} />
    </div>
  );
};
