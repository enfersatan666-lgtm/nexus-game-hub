import React, { useMemo, useState } from 'react';
import {
  AlertCircle, Clock, FolderMinus, FolderPlus, Gavel, Hash, Link2, Link2Off, Loader2, MessageSquareX,
  ScrollText, Settings, Shield, ShieldMinus, ShieldPlus, TimerOff, Undo2, UserMinus,
} from 'lucide-react';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { AUDIT_CATEGORIES, auditCategoryOf, formatAuditEntry, type AuditCategory } from '@/lib/auditLog';
import { useAuditLog } from '@/hooks/useModeration';
import type { RolesApi } from '@/hooks/useRoles';

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  role_create: ShieldPlus,
  role_update: Shield,
  role_delete: ShieldMinus,
  role_assign: ShieldPlus,
  role_unassign: ShieldMinus,
  channel_create: Hash,
  channel_delete: Hash,
  category_create: FolderPlus,
  category_delete: FolderMinus,
  member_kick: UserMinus,
  member_ban: Gavel,
  member_unban: Undo2,
  member_timeout: Clock,
  member_timeout_clear: TimerOff,
  message_delete: MessageSquareX,
  invite_create: Link2,
  invite_delete: Link2Off,
  server_update: Settings,
};

const DANGER = new Set(['member_ban', 'member_kick', 'role_delete', 'channel_delete', 'category_delete', 'message_delete', 'member_timeout']);

interface Props { serverId: string; rolesApi: RolesApi }

const AuditLogTab: React.FC<Props> = ({ serverId, rolesApi }) => {
  const [category, setCategory] = useState<AuditCategory | 'all'>('all');
  const { rows, loading, hasMore, error, loadMore, reload, nameOf } = useAuditLog(serverId, true, category);

  const resolver = useMemo(() => ({
    user: nameOf,
    role: (id: string) => rolesApi.roles.find(r => r.id === id)?.name ?? null,
  }), [nameOf, rolesApi.roles]);

  const chips: { id: AuditCategory | 'all'; label: string }[] = [{ id: 'all', label: 'All' }, ...AUDIT_CATEGORIES];

  return (
    <section role="tabpanel" id="spanel-audit" aria-labelledby="stab-audit" className="space-y-5">
      <header>
        <h3 className="text-xl font-bold text-foreground">Audit log</h3>
        <p className="text-sm text-muted-foreground">Who did what in this server, newest first.</p>
      </header>

      <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-2">
        {chips.map(c => (
          <button
            key={c.id}
            type="button"
            aria-pressed={category === c.id}
            onClick={() => setCategory(c.id)}
            className={`px-3 py-1 rounded-full text-xs border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              category === c.id ? 'border-primary bg-primary/10 text-primary font-medium' : 'border-border text-muted-foreground hover:text-foreground hover:border-primary/50'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-center gap-2 text-sm text-nexus-red" role="alert">
          <AlertCircle className="w-4 h-4" /> {error}
          <button onClick={() => void reload()} className="underline ml-1">Retry</button>
        </div>
      )}

      {loading && rows.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading audit log...
        </div>
      ) : rows.length === 0 && !error ? (
        <div className="text-center py-10 border border-dashed border-border rounded-lg">
          <ScrollText className="w-8 h-8 mx-auto text-muted-foreground/50 mb-2" />
          <p className="text-sm font-medium text-foreground">No entries yet</p>
          <p className="text-xs text-muted-foreground">Moderation and settings changes will show up here.</p>
        </div>
      ) : (
        <ul className="space-y-1.5" aria-live="polite">
          {rows.map(r => {
            const Icon = ICONS[r.action] ?? ScrollText;
            const d = new Date(r.created_at);
            const cat = auditCategoryOf(r.action);
            return (
              <li key={r.id} className="flex items-start gap-3 p-3 rounded-lg border border-border bg-nexus-darkest/60">
                <span className={`mt-0.5 w-7 h-7 rounded-md flex items-center justify-center flex-shrink-0 ${DANGER.has(r.action) ? 'bg-nexus-red/15 text-nexus-red' : 'bg-primary/10 text-primary'}`}>
                  <Icon className="w-4 h-4" />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-foreground break-words">{formatAuditEntry(r, resolver)}</p>
                  <p className="text-[11px] text-muted-foreground">
                    <time dateTime={r.created_at} title={format(d, 'MMM d, yyyy HH:mm:ss')}>
                      {formatDistanceToNowStrict(d, { addSuffix: true })}
                    </time>
                    {' - '}{format(d, 'MMM d, yyyy HH:mm')}
                    {cat && <span className="ml-2 uppercase tracking-wider">{AUDIT_CATEGORIES.find(c => c.id === cat)?.label}</span>}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {hasMore && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium border border-primary/50 text-primary hover:bg-primary/10 disabled:opacity-50 transition-colors"
        >
          {loading && <Loader2 className="w-4 h-4 animate-spin" />} Load more
        </button>
      )}
    </section>
  );
};

export default AuditLogTab;
