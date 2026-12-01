import React, { useEffect, useState } from 'react';
import { Gavel, Loader2 } from 'lucide-react';
import { banMember } from '@/hooks/useModeration';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { MODERATION_REASON_MAX } from './moderationUtils';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverId: string;
  userId: string;
  username: string;
  onBanned?: () => void;
}

const BanMemberDialog: React.FC<Props> = ({ open, onOpenChange, serverId, userId, username, onBanned }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) { setReason(''); setBusy(false); } }, [open, userId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const ok = await banMember(serverId, userId, reason);
    setBusy(false);
    if (ok) { onOpenChange(false); onBanned?.(); }
  };

  return (
    <Dialog open={open} onOpenChange={v => { if (!busy) onOpenChange(v); }}>
      <DialogContent className="bg-nexus-darker border-border max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Gavel className="w-4 h-4 text-nexus-red" /> Ban {username}</DialogTitle>
            <DialogDescription>
              They are removed from the server and cannot rejoin with an invite until you unban them.
            </DialogDescription>
          </DialogHeader>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="ban-reason" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Reason (optional)</label>
              <span className="text-[11px] tabular-nums text-muted-foreground">{reason.length}/{MODERATION_REASON_MAX}</span>
            </div>
            <textarea
              id="ban-reason"
              value={reason}
              onChange={e => setReason(e.target.value.slice(0, MODERATION_REASON_MAX))}
              rows={3}
              className="w-full bg-nexus-darkest border border-border rounded-md px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/60 resize-none"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <button type="button" onClick={() => onOpenChange(false)} disabled={busy} className="px-3 py-2 rounded-md text-sm text-muted-foreground hover:text-foreground transition-colors">Cancel</button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-sm font-semibold bg-nexus-red text-white hover:bg-nexus-red/90 disabled:opacity-40 transition-colors"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Ban {username}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default BanMemberDialog;
