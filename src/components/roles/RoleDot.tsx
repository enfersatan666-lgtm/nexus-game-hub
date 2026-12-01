import React from 'react';
import { isHexColor } from '@/lib/permissionCompute';

/** Small colour swatch of a role (neutral ring when the role has no colour). */
const RoleDot: React.FC<{ color: string | null | undefined; className?: string }> = ({ color, className = 'w-3 h-3' }) => (
  <span
    aria-hidden
    className={`inline-block rounded-full flex-shrink-0 ${className} ${isHexColor(color) ? '' : 'border border-muted-foreground/60'}`}
    style={isHexColor(color) ? { backgroundColor: color } : undefined}
  />
);

export default RoleDot;
