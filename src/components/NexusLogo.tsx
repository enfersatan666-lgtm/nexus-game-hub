import React from 'react';

interface NexusLogoProps {
  size?: number;
  className?: string;
}

const NexusLogo: React.FC<NexusLogoProps> = ({ size = 40, className = '' }) => (
  <div
    className={`flex items-center justify-center rounded-2xl nexus-gradient font-black tracking-tight select-none ${className}`}
    style={{ width: size, height: size, fontSize: size * 0.5 }}
  >
    <span className="text-primary-foreground" style={{ lineHeight: 1 }}>N</span>
  </div>
);

export default NexusLogo;
