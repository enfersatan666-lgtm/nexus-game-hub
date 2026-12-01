import React, { useState } from 'react';
import { Download, Loader2, TriangleAlert, Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';

const OWNS_SERVER_MSG = 'Transfer or delete the servers you own first';

/** Maps an RPC error to a message the user can act on. */
function friendlyAccountError(err: unknown): string {
  const raw = errorMessage(err, '');
  if (raw.toLowerCase().includes('transfer or delete the servers')) return OWNS_SERVER_MSG;
  return raw || 'Something went wrong. Please try again.';
}

/** Triggers a browser/webview download of the given JSON through a temporary <a download>. */
function downloadJson(data: unknown, fileName: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const inputCls =
  'w-full bg-nexus-darkest border border-border rounded-md px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 ' +
  'focus:outline-none focus:border-destructive focus:ring-1 focus:ring-destructive/60 transition-colors';

/** GDPR self-service: export my data (portability) and delete my account (erasure). */
const AccountDataPanel: React.FC = () => {
  const { profile, user, logout } = useAuth();
  const username = profile?.username ?? user?.username ?? '';

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exported, setExported] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typedName, setTypedName] = useState('');
  const [typedWord, setTypedWord] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const canDelete = !!username && typedName.trim() === username && typedWord === 'DELETE' && !deleting;

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true); setExportError(''); setExported(false);
    try {
      const { data, error } = await supabase.rpc('export_my_data');
      if (error) throw error;
      const stamp = new Date().toISOString().slice(0, 10);
      downloadJson(data, `nexus-data-export-${stamp}.json`);
      setExported(true);
    } catch (err) {
      setExportError(friendlyAccountError(err));
    } finally {
      setExporting(false);
    }
  };

  const handleDelete = async () => {
    if (!canDelete) return;
    setDeleting(true); setDeleteError('');
    try {
      const { error } = await supabase.rpc('delete_my_account');
      if (error) throw error;
    } catch (err) {
      setDeleteError(friendlyAccountError(err));
      setDeleting(false);
      return;
    }
    try { await logout(); } catch { /* the auth row is already gone; the redirect below is what matters */ }
    window.location.assign('/login');
  };

  return (
    <div className="space-y-6">
      <section aria-labelledby="export-title" className="rounded-lg border border-border bg-card/40 p-4">
        <h3 id="export-title" className="text-sm font-semibold">Export my data</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Download a JSON file with your profile, server memberships, messages (latest 10,000), direct messages, friends, reactions and settings.
        </p>
        <button type="button" onClick={handleExport} disabled={exporting}
          className="mt-3 inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60">
          {exporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
          {exporting ? 'Preparing export…' : 'Export my data'}
        </button>
        <div aria-live="polite">
          {exportError && <p role="alert" className="mt-2 text-xs text-destructive">{exportError}</p>}
          {exported && <p className="mt-2 text-xs text-nexus-green">Your export has been downloaded.</p>}
        </div>
      </section>

      <section aria-labelledby="delete-title" className="rounded-lg border border-destructive/50 bg-destructive/5 p-4">
        <h3 id="delete-title" className="flex items-center gap-2 text-sm font-semibold text-destructive">
          <TriangleAlert className="h-4 w-4" aria-hidden /> Danger zone: delete my account
        </h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
          <li>Your account, profile, friends, direct messages and memberships are permanently deleted.</li>
          <li>This cannot be undone. Export your data first if you want a copy.</li>
          <li>If you own servers, you must transfer or delete them first.</li>
          <li>An active paid subscription is not refunded automatically: cancel it first from the billing portal.</li>
        </ul>

        {!confirmOpen ? (
          <button type="button" onClick={() => setConfirmOpen(true)}
            className="mt-3 inline-flex items-center gap-2 rounded-md border border-destructive/60 px-3 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10">
            <Trash2 className="h-4 w-4" aria-hidden /> Delete my account
          </button>
        ) : (
          <form className="mt-3 space-y-3" onSubmit={e => { e.preventDefault(); void handleDelete(); }}>
            <div>
              <label htmlFor="del-username" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Type your username (<span className="font-mono normal-case text-foreground">{username}</span>)
              </label>
              <input id="del-username" className={inputCls} value={typedName} onChange={e => setTypedName(e.target.value)}
                autoComplete="off" spellCheck={false} disabled={deleting} />
            </div>
            <div>
              <label htmlFor="del-word" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Type <span className="font-mono normal-case text-foreground">DELETE</span> to confirm
              </label>
              <input id="del-word" className={inputCls} value={typedWord} onChange={e => setTypedWord(e.target.value)}
                autoComplete="off" spellCheck={false} disabled={deleting} />
            </div>
            <div aria-live="polite">
              {deleteError && <p role="alert" className="text-xs text-destructive">{deleteError}</p>}
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={!canDelete}
                className="inline-flex items-center gap-2 rounded-md bg-destructive px-3 py-2 text-sm font-medium text-destructive-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">
                {deleting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                {deleting ? 'Deleting…' : 'Permanently delete my account'}
              </button>
              <button type="button" disabled={deleting}
                onClick={() => { setConfirmOpen(false); setTypedName(''); setTypedWord(''); setDeleteError(''); }}
                className="rounded-md border border-border px-3 py-2 text-sm text-muted-foreground hover:text-foreground">
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
};

export default AccountDataPanel;
