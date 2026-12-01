import React from 'react';
import { Check, Tag } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  ContextMenuCheckboxItem, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger,
} from '@/components/ui/context-menu';
import type { RolesApi } from '@/hooks/useRoles';
import RoleDot from './RoleDot';

/** True when the current user can assign at least one custom role. */
export const hasAssignableRoles = (api: RolesApi): boolean =>
  api.canManageRoles && api.customRoles.some(r => api.canAssignRole(r));

/** Coloured chips of a member's custom roles. */
export const MemberRoleChips: React.FC<{ api: RolesApi; userId: string }> = ({ api, userId }) => {
  const list = api.rolesOfMember(userId);
  if (list.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {list.map(r => (
        <span key={r.id} className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full border border-border bg-nexus-darkest text-foreground/90">
          <RoleDot color={r.color} className="w-2 h-2" />{r.name}
        </span>
      ))}
    </span>
  );
};

/** Members tab: button + popover with a checkbox per role. */
export const MemberRolesPopover: React.FC<{ api: RolesApi; userId: string; username: string }> = ({ api, userId, username }) => {
  if (!hasAssignableRoles(api)) return null;
  const assigned = new Set(api.roleIdsOf(userId));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          aria-label={`Edit roles of ${username}`}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors"
        >
          <Tag className="w-3.5 h-3.5" /> Roles
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-1.5 bg-nexus-darkest border-border">
        <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Roles of {username}</p>
        <ul className="max-h-64 overflow-y-auto">
          {api.customRoles.map(r => {
            const on = assigned.has(r.id);
            const allowed = api.canAssignRole(r);
            return (
              <li key={r.id}>
                <button
                  role="checkbox"
                  aria-checked={on}
                  disabled={!allowed}
                  title={allowed ? undefined : 'This role is above your highest role'}
                  onClick={() => api.toggleMemberRole(userId, r.id, on)}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-left hover:bg-primary/10 disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  <span className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 ${on ? 'bg-primary border-primary text-primary-foreground' : 'border-border'}`}>
                    {on && <Check className="w-3 h-3" />}
                  </span>
                  <RoleDot color={r.color} />
                  <span className="truncate">{r.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
};

/** Member sidebar context menu: "Roles" submenu with checkboxes of assignable roles. */
export const MemberRolesSubmenu: React.FC<{ api: RolesApi; userId: string }> = ({ api, userId }) => {
  if (!hasAssignableRoles(api)) return null;
  const assigned = new Set(api.roleIdsOf(userId));
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>Roles</ContextMenuSubTrigger>
      <ContextMenuSubContent className="bg-nexus-darkest border-border/50 max-h-72 overflow-y-auto">
        {api.customRoles.filter(r => api.canAssignRole(r) || assigned.has(r.id)).map(r => (
          <ContextMenuCheckboxItem
            key={r.id}
            checked={assigned.has(r.id)}
            disabled={!api.canAssignRole(r)}
            onSelect={e => e.preventDefault()}
            onCheckedChange={() => { void api.toggleMemberRole(userId, r.id, assigned.has(r.id)); }}
          >
            <RoleDot color={r.color} className="w-2.5 h-2.5 mr-2" />
            {r.name}
          </ContextMenuCheckboxItem>
        ))}
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
};
