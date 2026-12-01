import React, { useEffect, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronUp, Loader2, Lock, Plus, Shield, Users } from 'lucide-react';
import { useRoles } from '@/hooks/useRoles';
import RoleDot from './RoleDot';
import RoleEditor from './RoleEditor';
import { primaryBtn } from './styles';

const NEW = '__new__';

/** "Roles" tab of the server settings: list (by position), create, edit, delete, reorder. */
const RolesTab: React.FC<{ serverId: string }> = ({ serverId }) => {
  const api = useRoles(serverId);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Select the first role once loaded; fall back when the selected role disappears (deleted elsewhere).
  useEffect(() => {
    if (api.loading) return;
    if (selected === NEW) return;
    if (!selected || !api.roles.some(r => r.id === selected)) setSelected(api.roles[0]?.id ?? null);
  }, [api.loading, api.roles, selected]);

  if (api.loading) {
    return <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="w-4 h-4 animate-spin" /> Loading roles...</div>;
  }
  if (api.unavailable) {
    return (
      <div className="flex items-start gap-2 text-sm text-nexus-red" role="alert">
        <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" /> Roles are not available on this server yet.
      </div>
    );
  }

  const current = selected && selected !== NEW ? api.roles.find(r => r.id === selected) ?? null : null;

  const move = async (id: string, dir: -1 | 1) => {
    setBusy(true);
    await api.moveRole(id, dir);
    setBusy(false);
  };

  return (
    <section role="tabpanel" id="spanel-roles" aria-labelledby="stab-roles" className="space-y-6">
      <header className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[12rem]">
          <h3 className="text-xl font-bold text-foreground">Roles</h3>
          <p className="text-sm text-muted-foreground">
            Roles are listed from the most to the least powerful. Members get the combined permissions of all their roles.
          </p>
        </div>
        {api.canManageRoles && (
          <button onClick={() => setSelected(NEW)} className={primaryBtn}>
            <Plus className="w-4 h-4" /> Create role
          </button>
        )}
      </header>
      {!api.canManageRoles && (
        <p className="text-sm text-muted-foreground flex items-center gap-2"><Lock className="w-4 h-4" /> You need the "Manage roles" permission to change roles. You can still read them.</p>
      )}

      <div className="grid lg:grid-cols-[17rem_1fr] gap-6">
        <ul className="space-y-1 self-start" aria-label="Roles">
          {api.roles.map(r => {
            const active = selected === r.id;
            const idx = api.customRoles.findIndex(c => c.id === r.id);
            const count = r.is_default ? null : api.memberCount(r.id);
            return (
              <li key={r.id} className={`flex items-center gap-1 rounded-lg border transition-colors ${active ? 'border-primary/60 bg-primary/10' : 'border-transparent hover:bg-nexus-light/10'}`}>
                <button
                  onClick={() => setSelected(r.id)}
                  aria-current={active ? 'true' : undefined}
                  className="flex-1 min-w-0 flex items-center gap-2.5 px-2.5 py-2 text-left"
                >
                  <RoleDot color={r.color} className="w-3.5 h-3.5" />
                  <span className={`flex-1 truncate text-sm ${active ? 'font-semibold text-foreground' : 'text-secondary-foreground'}`}>
                    {r.is_default ? '@everyone' : r.name}
                  </span>
                  {!api.canEditRole(r) && <Lock className="w-3 h-3 text-muted-foreground" aria-label="Read only" />}
                  {r.is_default
                    ? <Shield className="w-3.5 h-3.5 text-muted-foreground" aria-label="Default role" />
                    : (
                      <span className="flex items-center gap-0.5 text-[11px] text-muted-foreground tabular-nums" title={`${count} member${count === 1 ? '' : 's'}`}>
                        <Users className="w-3 h-3" />{count}
                      </span>
                    )}
                </button>
                {!r.is_default && api.canManageRoles && (
                  <span className="flex flex-col pr-1">
                    <button
                      onClick={() => move(r.id, -1)}
                      disabled={busy || !api.canMoveRole(r, -1)}
                      aria-label={`Move ${r.name} up`}
                      title="Move up"
                      className="text-muted-foreground hover:text-primary disabled:opacity-25 disabled:hover:text-muted-foreground"
                    ><ChevronUp className="w-4 h-4" /></button>
                    <button
                      onClick={() => move(r.id, 1)}
                      disabled={busy || !api.canMoveRole(r, 1) || idx === api.customRoles.length - 1}
                      aria-label={`Move ${r.name} down`}
                      title="Move down"
                      className="text-muted-foreground hover:text-primary disabled:opacity-25 disabled:hover:text-muted-foreground"
                    ><ChevronDown className="w-4 h-4" /></button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        <div className="min-w-0 max-w-xl">
          {selected === NEW ? (
            <RoleEditor key="new" role={null} api={api} onCreated={r => setSelected(r.id)} onDeleted={() => setSelected(null)} />
          ) : current ? (
            <RoleEditor key={current.id} role={current} api={api} onCreated={r => setSelected(r.id)} onDeleted={() => setSelected(null)} />
          ) : (
            <p className="text-sm text-muted-foreground">Select a role to edit it.</p>
          )}
        </div>
      </div>
    </section>
  );
};

export default RolesTab;
