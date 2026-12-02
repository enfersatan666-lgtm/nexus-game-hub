import React, { useState } from 'react';
import { AlertCircle, Check, EyeOff, Flag, Gavel, Loader2, Trash2 } from 'lucide-react';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { useReports, type ReportRow } from '@/hooks/useModeration';
import BanMemberDialog from './BanMemberDialog';
import { TimeoutDropdown } from './TimeoutMenus';
import { excerpt } from './moderationUtils';

interface Props {
  serverId: string;
  myUserId: string | undefined;
  canDeleteMessages: boolean;
  /** Whether the current user may ban / timeout this user (permission + hierarchy). */
  canModerateUser: (userId: string) => boolean;
}

const btn = 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

const ReportsTab: React.FC<Props> = ({ serverId, myUserId, canDeleteMessages, canModerateUser }) => {
  const { reports, messages, channelNames, loading, error, reload, setStatus, deleteMessage, nameOf } = useReports(serverId, true, myUserId);
  const [busy, setBusy] = useState<string | null>(null);
  const [banTarget, setBanTarget] = useState<{ userId: string; name: string } | null>(null);

  const run = async (id: string, fn: () => Promise<boolean>) => { setBusy(id); await fn(); setBusy(null); };

  const renderItem = (r: ReportRow) => {
    const msg = messages[r.message_id];
    const authorId = msg?.user_id ?? null;
    const authorName = authorId ? (nameOf(authorId) ?? 'Unknown user') : null;
    const created = new Date(r.created_at);
    const disabled = busy === r.id;
    return (
      <li key={r.id} className="p-3 rounded-lg border border-border bg-nexus-darkest/60 space-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
          <Flag className="w-3.5 h-3.5 text-nexus-red" />
          <span>Reported by <strong className="text-foreground">{nameOf(r.reporter_id) ?? 'Unknown user'}</strong></span>
          <span aria-hidden>-</span>
          <time dateTime={r.created_at} title={format(created, 'MMM d, yyyy HH:mm:ss')}>{formatDistanceToNowStrict(created, { addSuffix: true })}</time>
          {channelNames[r.channel_id] && <span>in #{channelNames[r.channel_id]}</span>}
        </div>
        <p className="text-sm text-foreground break-words"><span className="text-[10px] uppercase tracking-wider text-muted-foreground mr-1.5">Reason</span>{r.reason}</p>
        <blockquote className="border-l-2 border-primary/50 pl-3 text-sm text-foreground/90 break-words">
          {msg === undefined ? (
            <span className="text-muted-foreground">Loading message...</span>
          ) : msg === null ? (
            <span className="text-muted-foreground italic">This message is no longer available.</span>
          ) : (
            <>
              <span className="block text-[11px] text-muted-foreground">{authorName}</span>
              {excerpt(msg.content) || <span className="italic text-muted-foreground">(no text)</span>}
            </>
          )}
        </blockquote>
        <div className="flex flex-wrap items-center gap-2">
          {canDeleteMessages && msg && (
            <button disabled={disabled} onClick={() => void run(r.id, () => deleteMessage(r))} className={`${btn} border-nexus-red/50 text-nexus-red hover:bg-nexus-red/10`}>
              <Trash2 className="w-3.5 h-3.5" /> Delete message
            </button>
          )}
          <button disabled={disabled} onClick={() => void run(r.id, () => setStatus(r.id, 'dismissed'))} className={`${btn} border-border text-muted-foreground hover:text-foreground`}>
            <EyeOff className="w-3.5 h-3.5" /> Dismiss
          </button>
          <button disabled={disabled} onClick={() => void run(r.id, () => setStatus(r.id, 'resolved'))} className={`${btn} border-primary/50 text-primary hover:bg-primary/10`}>
            <Check className="w-3.5 h-3.5" /> Mark resolved
          </button>
          {authorId && canModerateUser(authorId) && (
            <>
              <TimeoutDropdown serverId={serverId} userId={authorId} username={authorName ?? 'author'} timedOut={false} />
              <button disabled={disabled} onClick={() => setBanTarget({ userId: authorId, name: authorName ?? 'author' })} className={`${btn} border-border text-muted-foreground hover:text-nexus-red hover:border-nexus-red/50`}>
                <Gavel className="w-3.5 h-3.5" /> Ban author
              </button>
            </>
          )}
        </div>
      </li>
    );
  };

  return (
    <section role="tabpanel" id="spanel-reports" aria-labelledby="stab-reports" className="space-y-5">
      <header>
        <h3 className="text-xl font-bold text-foreground">Reports</h3>
        <p className="text-sm text-muted-foreground">Messages reported by members. {reports.length} open.</p>
      </header>

      {error && (
        <div className="flex items-center gap-2 text-sm text-nexus-red" role="alert">
          <AlertCircle className="w-4 h-4" /> {error}
          <button onClick={() => void reload()} className="underline ml-1">Retry</button>
        </div>
      )}

      {loading && reports.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading reports...
        </div>
      ) : reports.length === 0 && !error ? (
        <div className="text-center py-10 border border-dashed border-border rounded-lg">
          <Flag className="w-8 h-8 mx-auto text-muted-foreground/50 mb-2" />
          <p className="text-sm font-medium text-foreground">No open reports</p>
        </div>
      ) : (
        <ul className="space-y-3">{reports.map(renderItem)}</ul>
      )}

      {banTarget && (
        <BanMemberDialog
          open
          onOpenChange={o => { if (!o) setBanTarget(null); }}
          serverId={serverId}
          userId={banTarget.userId}
          username={banTarget.name}
        />
      )}
    </section>
  );
};

export default ReportsTab;
