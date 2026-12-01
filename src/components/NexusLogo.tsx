import React from 'react';

interface NexusLogoProps {
  size?: number;
  className?: string;
}

/** Nexus mark: neon turquoise tile with a dark glyph and a tiny violet node. */
const NexusLogo: React.FC<NexusLogoProps> = ({ size = 40, className = '' }) => (
  <div
    className={`relative flex items-center justify-center rounded-[28%] nexus-gradient font-display font-bold tracking-tight select-none ${className}`}
    style={{ width: size, height: size, fontSize: size * 0.5 }}
    role="img" aria-label="Nexus"
  >
    <span className="text-primary-foreground" style={{ lineHeight: 1 }}>N</span>
    <span
      aria-hidden
      className="absolute rounded-full bg-nexus-violet"
      style={{
        width: Math.max(4, size * 0.16),
        height: Math.max(4, size * 0.16),
        top: size * 0.12,
        right: size * 0.12,
        boxShadow: '0 0 6px hsl(var(--nexus-violet) / 0.9)',
      }}
    />
  </div>
);

export default NexusLogo;
