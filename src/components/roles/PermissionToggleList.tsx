import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { PERM, PERM_LABELS, hasBit, type PermName } from '@/lib/permissionBits';

const GROUP_ORDER = ['General', 'Text', 'Voice', 'Admin'] as const;

interface Props {
  value: number;
  onChange: (next: number) => void;
  /** Whether a given bit may be toggled (hierarchy rules). Defaults to all. */
  canToggle?: (bit: number) => boolean;
  /** Hide ADMINISTRATOR (e.g. for @everyone). */
  hideAdministrator?: boolean;
  disabled?: boolean;
}

/** Grouped toggle list of every permission, driven by PERM_LABELS. */
const PermissionToggleList: React.FC<Props> = ({ value, onChange, canToggle, hideAdministrator, disabled }) => {
  const names = (Object.keys(PERM_LABELS) as PermName[]).filter(n => !(hideAdministrator && n === 'ADMINISTRATOR'));
  const isAdminOn = hasBit(value, PERM.ADMINISTRATOR);

  return (
    <div className="space-y-5">
      {isAdminOn && (
        <div className="flex gap-2 p-3 rounded-lg border border-nexus-red/40 bg-nexus-red/5 text-xs text-foreground/90" role="alert">
          <AlertTriangle className="w-4 h-4 text-nexus-red flex-shrink-0 mt-0.5" />
          <span>
            <strong>Administrator</strong> is enabled: members with this role bypass every permission check and channel override.
            Only give it to people you fully trust.
          </span>
        </div>
      )}
      {GROUP_ORDER.map(group => {
        const items = names.filter(n => PERM_LABELS[n].group === group);
        if (items.length === 0) return null;
        return (
          <fieldset key={group} className="space-y-1">
            <legend className="text-[11px] font-semibold uppercase tracking-wider text-primary mb-1">{group}</legend>
            {items.map(name => {
              const bit = PERM[name];
              const on = hasBit(value, bit);
              const locked = disabled || (canToggle ? !canToggle(bit) : false);
              const id = `perm-${name}`;
              return (
                <div key={name} className="flex items-center gap-3 py-2 px-2 rounded-md hover:bg-nexus-light/10">
                  <div className="flex-1 min-w-0">
                    <label htmlFor={id} className={`text-sm font-medium ${name === 'ADMINISTRATOR' ? 'text-nexus-red' : 'text-foreground'}`}>
                      {PERM_LABELS[name].label}
                    </label>
                    <p className="text-xs text-muted-foreground">{PERM_LABELS[name].description}</p>
                  </div>
                  <Switch
                    id={id}
                    checked={on}
                    disabled={locked}
                    onCheckedChange={checked => onChange(checked ? value | bit : value & ~bit)}
                    aria-label={PERM_LABELS[name].label}
                  />
                </div>
              );
            })}
          </fieldset>
        );
      })}
    </div>
  );
};

export default PermissionToggleList;
