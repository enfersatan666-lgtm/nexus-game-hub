import React, { useEffect, useState } from 'react';
import { Flag, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { friendlyError } from '@/lib/errors';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { REPORT_PRESETS, REPORT_REASON_MAX, buildReportReason, type ReportPreset } from './moderationUtils';

export interface ReportMessageDialogProps {
  message: { id: string; channel_id: string };
  serverId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ReportMessageDialog: React.FC<ReportMessageDialogProps> = ({ message, serverId, open, onOpenChange }) => {
  const { user } = useAuth();
  const [preset, setPreset] = useState<ReportPreset | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) { setPreset(null); setDetails(''); setError(null); setBusy(false); }
  }, [open, message.id]);

  const maxDetails = REPORT_REASON_MAX - (preset && preset !== 'Other' ? preset.length + 2 : 0);
  const reason = buildReportReason(preset, details);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !reason || busy) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.from('message_reports').insert({
      message_id: message.id,
      channel_id: message.channel_id,
      server_id: serverId,
      reporter_id: user.id,
      reason,
    });
    setBusy(false);
    if (err) {
      if (err.code === '23505') {
        toast.info('You have already reported this message.');
        onOpenChange(false);
        return;
      }
      setError(friendlyError(err));
      return;
    }
    toast.success('Report sent. Thank you, the moderators will review it.');
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={v => { if (!busy) onOpenChange(v); }}>
      <DialogContent className="bg-nexus-darker border-border max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Flag className="w-4 h-4 text-nexus-red" /> Report message</DialogTitle>
            <DialogDescription>Tell the server moderators what is wrong with this message.</DialogDescription>
          </DialogHeader>

          <fieldset>
            <legend className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Reason</legend>
            <div role="radiogroup" aria-label="Report reason" className="flex flex-wrap gap-2">
              {REPORT_PRESETS.map(p => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={preset === p}
                  onClick={() => setPreset(p)}
                  className={`px-3 py-1.5 rounded-md text-sm border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    preset === p ? 'border-primary bg-primary/10 text-primary font-medium' : 'border-border text-muted-foreground hover:text-foreground hover:border-primary/50'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </fieldset>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="report-details" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Details{preset === 'Other' ? '' : ' (optional)'}
              </label>
              <span className="text-[11px] tabular-nums text-muted-foreground">{details.length}/{maxDetails}</span>
            </div>
            <textarea
              id="report-details"
              value={details}
              onChange={e => setDetails(e.target.value.slice(0, maxDetails))}
              rows={4}
              placeholder="Add context for the moderators"
              className="w-full bg-nexus-darkest border border-border rounded-md px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/60 resize-none"
            />
          </div>

          {error && <p role="alert" className="text-sm text-nexus-red">{error}</p>}

          <DialogFooter className="gap-2 sm:gap-0">
            <button type="button" onClick={() => onOpenChange(false)} disabled={busy} className="px-3 py-2 rounded-md text-sm text-muted-foreground hover:text-foreground transition-colors">
              Cancel
            </button>
            <button
              type="submit"
              disabled={!reason || busy}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-sm font-semibold bg-nexus-red text-white hover:bg-nexus-red/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Send report
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ReportMessageDialog;
