import React from 'react';
import { AlertCircle, Gavel, Loader2, Undo2 } from 'lucide-react';
import { format } from 'date-fns';
import { useBans } from '@/hooks/useModeration';
import { getAvatarColor, getInitials } from '@/data/mockData';

const BansTab: React.FC<{ serverId: string }> = ({ serverId }) => {
  const { bans, loading, error, reload, unban, nameOf } = useBans(serverId, true);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  return (
    <section role="tabpanel" id="spanel-bans" aria-labelledby="stab-bans" className="space-y-5">
      <header>
        <h3 className="text-xl font-bold text-foreground">Bans</h3>
        <p className="text-sm text-muted-foreground">Banned users cannot rejoin this server until they are unbanned.</p>
      </header>

      {error && (
        <div className="flex items-center gap-2 text-sm text-nexus-red" role="alert">
          <AlertCircle className="w-4 h-4" /> {error}
          <button onClick={() => void reload()} className="underline ml-1">Retry</button>
        </div>
      )}

      {loading && bans.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading bans...
        </div>
      ) : bans.length === 0 && !error ? (
        <div className="text-center py-10 border border-dashed border-border rounded-lg">
          <Gavel className="w-8 h-8 mx-auto text-muted-foreground/50 mb-2" />
          <p className="text-sm font-medium text-foreground">No banned users</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {bans.map(b => {
            const uname = nameOf(b.user_id) ?? 'Unknown user';
            return (
              <li key={b.user_id} className="flex flex-wrap items-center gap-3 p-3 rounded-lg border border-border bg-nexus-darkest/60">
                <span className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground flex-shrink-0" style={{ background: getAvatarColor(b.user_id) }}>
                  {getInitials(uname)}
                </span>
                <div className="flex-1 min-w-[10rem]">
                  <p className="text-sm font-medium text-foreground truncate">{uname}</p>
                  <p className="text-xs text-muted-foreground break-words">{b.reason ? `Reason: ${b.reason}` : 'No reason given'}</p>
                  <p className="text-[11px] text-muted-foreground">
                    Banned by {nameOf(b.banned_by) ?? 'Unknown user'} on {format(new Date(b.created_at), 'MMM d, yyyy HH:mm')}
                  </p>
                </div>
                <button
                  onClick={async () => { setBusyId(b.user_id); await unban(b.user_id); setBusyId(null); }}
                  disabled={busyId === b.user_id}
                  aria-label={`Unban ${uname}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-primary/50 text-primary hover:bg-primary/10 disabled:opacity-50 transition-colors"
                >
                  {busyId === b.user_id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Undo2 className="w-3.5 h-3.5" />} Unban
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default BansTab;
