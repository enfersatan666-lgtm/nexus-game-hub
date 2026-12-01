import React from 'react';
import { Check, Minus, X } from 'lucide-react';
import type { TriState } from '@/lib/permissionCompute';

const OPTIONS: { value: TriState; label: string; icon: React.ReactNode; on: string }[] = [
  { value: 'deny', label: 'Deny', icon: <X className="w-3.5 h-3.5" />, on: 'bg-nexus-red/90 text-white' },
  { value: 'inherit', label: 'Inherit', icon: <Minus className="w-3.5 h-3.5" />, on: 'bg-nexus-light/60 text-foreground' },
  { value: 'allow', label: 'Allow', icon: <Check className="w-3.5 h-3.5" />, on: 'bg-nexus-green/90 text-black' },
];

/** Allow / inherit / deny segmented control. */
const TriStateToggle: React.FC<{
  value: TriState;
  onChange: (v: TriState) => void;
  label: string;
  disabled?: boolean;
}> = ({ value, onChange, label, disabled }) => (
  <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-border overflow-hidden flex-shrink-0">
    {OPTIONS.map(o => (
      <button
        key={o.value}
        type="button"
        role="radio"
        aria-checked={value === o.value}
        aria-label={`${label}: ${o.label}`}
        title={o.label}
        disabled={disabled}
        onClick={() => { if (value !== o.value) onChange(o.value); }}
        className={`w-8 h-7 flex items-center justify-center transition-colors disabled:opacity-50 ${value === o.value ? o.on : 'text-muted-foreground hover:bg-nexus-light/20'}`}
      >
        {o.icon}
      </button>
    ))}
  </div>
);

export default TriStateToggle;
