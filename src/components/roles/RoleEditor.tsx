import React, { useState } from 'react';
import { Loader2, Lock, Trash2 } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { validateRoleName, ROLE_NAME_MAX, type RolesApi } from '@/hooks/useRoles';
import type { RoleRow } from '@/lib/permissionCompute';
import RoleColorPicker from './RoleColorPicker';
import PermissionToggleList from './PermissionToggleList';
import { inputCls, labelCls, primaryBtn, ghostBtn, dangerBtn } from './styles';

interface Props {
  /** null = creating a new role. */
  role: RoleRow | null;
  api: RolesApi;
  onCreated: (role: RoleRow) => void;
  onDeleted: () => void;
}

const RoleEditor: React.FC<Props> = ({ role, api, onCreated, onDeleted }) => {
  const isNew = role === null;
  const isEveryone = !!role?.is_default;
  const editable = isNew ? api.canManageRoles : api.canEditRole(role);

  const [name, setName] = useState(role?.name ?? 'New role');
  const [color, setColor] = useState<string | null>(role?.color ?? null);
  const [hoist, setHoist] = useState(role?.hoist ?? false);
  const [perms, setPerms] = useState(role?.permissions ?? 0);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const dirty = isNew || !role || name.trim() !== role.name || color !== role.color || hoist !== role.hoist || perms !== role.permissions;
  const nameError = isEveryone ? null : validateRoleName(name);

  const reset = () => {
    setName(role?.name ?? 'New role');
    setColor(role?.color ?? null);
    setHoist(role?.hoist ?? false);
    setPerms(role?.permissions ?? 0);
  };

  const save = async () => {
    if (saving || nameError || !editable) return;
    setSaving(true);
    try {
      if (isNew) {
        const created = await api.createRole({ name, color, hoist, permissions: perms });
        if (created) onCreated(created);
      } else if (await api.updateRole(role.id, { name, color, hoist, permissions: perms })) {
        // toast kept quiet: the save bar state flips to "saved"
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!role) return;
    setSaving(true);
    const ok = await api.deleteRole(role.id);
    setSaving(false);
    setConfirmDelete(false);
    if (ok) onDeleted();
  };

  return (
    <div className="space-y-6">
      <header className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <h4 className="text-lg font-bold text-foreground">{isNew ? 'Create role' : isEveryone ? '@everyone' : `Edit "${role.name}"`}</h4>
          <p className="text-xs text-muted-foreground">
            {isEveryone
              ? 'Base permissions every member has. Only its permissions can be edited.'
              : isNew
                ? 'New roles start below your own highest role.'
                : editable
                  ? 'Changes apply to every member holding this role.'
                  : 'This role is above your own highest role, so you can only read it.'}
          </p>
        </div>
        {!editable && <Lock className="w-4 h-4 text-muted-foreground mt-1" aria-label="Read only" />}
      </header>

      {!isEveryone && (
        <>
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="role-name" className={labelCls}>Role name</label>
              <span className="text-[11px] tabular-nums text-muted-foreground">{name.length}/{ROLE_NAME_MAX}</span>
            </div>
            <input
              id="role-name"
              value={name}
              disabled={!editable}
              onChange={e => setName(e.target.value.slice(0, ROLE_NAME_MAX))}
              aria-invalid={!!nameError}
              className={`${inputCls} ${nameError ? '!border-nexus-red' : ''}`}
            />
            {nameError && <p className="mt-1 text-[11px] text-nexus-red" role="alert">{nameError}</p>}
          </div>

          <RoleColorPicker value={color} onChange={setColor} disabled={!editable} previewName={name} />

          <div className="flex items-center gap-3 p-3 rounded-lg border border-border bg-nexus-darkest/60">
            <div className="flex-1">
              <label htmlFor="role-hoist" className="text-sm font-medium text-foreground">Show members separately</label>
              <p className="text-xs text-muted-foreground">Group members with this role in their own section of the member list.</p>
            </div>
            <Switch id="role-hoist" checked={hoist} disabled={!editable} onCheckedChange={setHoist} />
          </div>
        </>
      )}

      <div>
        <p className={labelCls}>Permissions</p>
        <PermissionToggleList
          value={perms}
          onChange={setPerms}
          disabled={!editable}
          canToggle={api.canGrantPermission}
          hideAdministrator={isEveryone}
        />
        {!api.isAdmin && editable && (
          <p className="mt-2 text-[11px] text-muted-foreground">You can only grant permissions you have yourself, and never Administrator.</p>
        )}
      </div>

      {editable && (
        <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-border">
          {!isNew && !isEveryone && (
            confirmDelete ? (
              <span className="flex items-center gap-2 text-xs">
                <span className="text-nexus-yellow">Delete this role for everyone?</span>
                <button onClick={remove} disabled={saving} className={dangerBtn}>Delete</button>
                <button onClick={() => setConfirmDelete(false)} className={ghostBtn}>Cancel</button>
              </span>
            ) : (
              <button
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-sm font-medium border border-border text-muted-foreground hover:text-nexus-red hover:border-nexus-red/50 transition-colors"
              >
                <Trash2 className="w-4 h-4" /> Delete role
              </button>
            )
          )}
          <span className="flex-1" />
          {!isNew && <button onClick={reset} disabled={!dirty || saving} className={ghostBtn}>Reset</button>}
          <button onClick={save} disabled={(!dirty && !isNew) || saving || !!nameError} className={primaryBtn}>
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {isNew ? 'Create role' : 'Save changes'}
          </button>
        </div>
      )}
    </div>
  );
};

export default RoleEditor;
