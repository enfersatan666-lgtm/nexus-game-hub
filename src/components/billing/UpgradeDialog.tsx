import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, Minus, Sparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getLimits, TIER_LABEL, type Tier, type TierLimits } from '@/lib/entitlements';
import { PLAN_PRICE_EUR, type PaidTier } from '@/lib/billing';
import { BillingError, useSubscription } from '@/hooks/useSubscription';
import { PlanBadge } from './PlanBadge';

export type UpgradeHighlight = 'video' | 'emoji' | 'upload' | 'avatar';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  highlight?: UpgradeHighlight;
}

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background';
const TIER_ORDER: Tier[] = ['free', 'plus', 'pro'];

interface Row { key: UpgradeHighlight | 'badge'; label: string; value: (l: TierLimits, t: Tier) => string | boolean }

const ROWS: Row[] = [
  { key: 'video', label: 'Video quality', value: l => `${l.maxHeight}p ${l.maxFps} fps` },
  { key: 'upload', label: 'Upload size', value: l => `${l.maxUploadMb} MB` },
  { key: 'emoji', label: 'Custom emoji slots', value: l => String(l.customEmojiSlots) },
  { key: 'avatar', label: 'Animated avatar', value: l => l.animatedAvatar },
  { key: 'badge', label: 'Plan badge', value: (_l, t) => t !== 'free' },
];

const PLAN_BLURB: Record<PaidTier, string> = {
  plus: 'Sharper calls and room to express yourself.',
  pro: 'The full Nexus experience, no compromises.',
};

const UpgradeDialog: React.FC<Props> = ({ open, onOpenChange, highlight }) => {
  const { tier, subscription, startCheckout, openPortal } = useSubscription();
  const [busy, setBusy] = useState<PaidTier | 'portal' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => { if (open) { setError(null); setBusy(null); } }, [open]);

  const run = async (kind: PaidTier | 'portal') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'portal') await openPortal();
      else await startCheckout(kind);
      // Navigation / browser hand-off is in progress; keep the spinner briefly, then release in case it was a new window.
      setTimeout(() => setBusy(null), 4000);
    } catch (e) {
      setBusy(null);
      if (e instanceof BillingError && e.code === 'not_configured') setUnavailable(true);
      else setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    }
  };

  const subscribed = tier !== 'free' || (subscription?.status === 'active' || subscription?.status === 'trialing');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />Upgrade your Nexus</DialogTitle>
          <DialogDescription>
            Pick the plan that fits you. You are on <span className="text-foreground">{TIER_LABEL[tier]}</span>.
          </DialogDescription>
        </DialogHeader>

        {unavailable ? (
          <div role="status" className="rounded-lg border border-border bg-nexus-raised/40 p-4 text-sm text-muted-foreground">
            <p className="text-foreground font-medium">Payments are not configured yet</p>
            <p className="mt-1">Subscriptions are not available right now. Please check back soon.</p>
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {(['plus', 'pro'] as const).map(p => {
                const current = tier === p;
                const lowerThanCurrent = tier === 'pro' && p === 'plus';
                return (
                  <div key={p} className={`rounded-xl border p-4 grid gap-2 content-start ${p === 'pro' ? 'border-nexus-violet/50 bg-nexus-violet/5' : 'border-primary/40 bg-primary/5'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-foreground">{TIER_LABEL[p]}</h3>
                      {current && <PlanBadge tier={p} />}
                    </div>
                    <p className="text-2xl font-semibold text-foreground">
                      {PLAN_PRICE_EUR[p]} €<span className="text-sm font-normal text-muted-foreground"> / month</span>
                    </p>
                    <p className="text-xs text-muted-foreground">{PLAN_BLURB[p]}</p>
                    {current ? (
                      <button type="button" disabled className="min-h-11 rounded-md border border-border bg-nexus-raised text-sm text-muted-foreground">Current plan</button>
                    ) : subscribed ? (
                      <button type="button" onClick={() => run('portal')} disabled={busy !== null}
                        className={`min-h-11 rounded-md border border-border bg-nexus-raised text-sm text-foreground hover:border-primary/50 hover:text-primary transition-colors nexus-press disabled:opacity-60 ${FOCUS}`}>
                        {busy === 'portal' ? <Loader2 className="w-4 h-4 animate-spin mx-auto" aria-label="Loading" /> : lowerThanCurrent ? 'Change plan' : `Switch to ${TIER_LABEL[p]}`}
                      </button>
                    ) : (
                      <button type="button" onClick={() => run(p)} disabled={busy !== null}
                        className={`min-h-11 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors nexus-press disabled:opacity-60 ${FOCUS}`}>
                        {busy === p ? <Loader2 className="w-4 h-4 animate-spin mx-auto" aria-label="Loading" /> : `Subscribe to ${TIER_LABEL[p]}`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground border-b border-border">
                    <th className="p-2 font-normal"><span className="sr-only">Feature</span></th>
                    {TIER_ORDER.map(t => <th key={t} className={`p-2 font-medium ${t === tier ? 'text-primary' : ''}`}>{TIER_LABEL[t]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map(r => (
                    <tr key={r.key} className={`border-b border-border last:border-0 ${highlight === r.key ? 'bg-primary/10' : ''}`}>
                      <th scope="row" className="p-2 text-left font-normal text-muted-foreground">{r.label}</th>
                      {TIER_ORDER.map(t => {
                        const v = r.value(getLimits(t), t);
                        return (
                          <td key={t} className="p-2 text-foreground">
                            {typeof v === 'boolean'
                              ? (v ? <Check className="w-4 h-4 text-primary" aria-label="Included" /> : <Minus className="w-4 h-4 text-muted-foreground" aria-label="Not included" />)
                              : v}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {subscribed && (
              <button type="button" onClick={() => run('portal')} disabled={busy !== null}
                className={`min-h-11 rounded-md border border-border bg-nexus-raised text-sm text-foreground hover:border-primary/50 hover:text-primary transition-colors nexus-press disabled:opacity-60 ${FOCUS}`}>
                {busy === 'portal' ? <Loader2 className="w-4 h-4 animate-spin mx-auto" aria-label="Loading" /> : 'Manage subscription'}
              </button>
            )}
          </>
        )}

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <p className="text-xs text-muted-foreground">
          Payments are processed by Stripe. Cancel anytime.{' '}
          <Link to="/legal/terms" onClick={() => onOpenChange(false)} className={`underline hover:text-primary ${FOCUS}`}>Terms</Link>
          {' · '}
          <Link to="/legal/refunds" onClick={() => onOpenChange(false)} className={`underline hover:text-primary ${FOCUS}`}>Refund policy</Link>
        </p>
      </DialogContent>
    </Dialog>
  );
};

export default UpgradeDialog;
