import { useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { useSubscription } from '@/hooks/useSubscription';
import { TIER_LABEL } from '@/lib/entitlements';
import { PLAN_PRICE_EUR, isPaidTier } from '@/lib/billing';
import { PlanBadge } from './PlanBadge';
import UpgradeDialog from './UpgradeDialog';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background';

function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Account-tab section: current plan, renewal date, manage / upgrade. */
const SubscriptionPanel: React.FC = () => {
  const { subscription, tier, loading, openPortal } = useSubscription();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const paid = isPaidTier(tier);
  const end = formatDate(subscription?.current_period_end);
  const cancelling = subscription?.cancel_at_period_end === true;
  const pastDue = subscription?.status === 'past_due' || subscription?.status === 'unpaid';

  const manage = async () => {
    setBusy(true); setError(null);
    try { await openPortal(); setTimeout(() => setBusy(false), 4000); }
    catch (e) { setBusy(false); setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.'); }
  };

  return (
    <section className="grid gap-3 rounded-lg border border-border bg-nexus-raised/30 p-4" aria-labelledby="subscription-title">
      <div className="flex items-center gap-2">
        <h3 id="subscription-title" className="nexus-tag">Subscription</h3>
        {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" aria-label="Loading" /> : <PlanBadge tier={tier} className="ml-auto" />}
      </div>

      {!loading && (
        <div className="text-sm text-muted-foreground grid gap-1">
          {paid ? (
            <>
              <p><span className="text-foreground">{TIER_LABEL[tier]}</span> · {PLAN_PRICE_EUR[tier]} € / month</p>
              {end && <p>{cancelling ? `Ends on ${end}. You keep your benefits until then.` : `Renews on ${end}.`}</p>}
              {cancelling && <p className="text-amber-400">Your subscription will not renew.</p>}
              {pastDue && <p className="text-amber-400" role="status">Your last payment failed. Update your payment method to keep your plan.</p>}
            </>
          ) : (
            <p>You are on the Free plan. Upgrade for sharper video, bigger uploads, more emoji and an animated avatar.</p>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {paid && (
          <button type="button" onClick={manage} disabled={busy}
            className={`min-h-11 px-4 rounded-md border border-border bg-nexus-raised text-sm text-foreground hover:border-primary/50 hover:text-primary transition-colors nexus-press disabled:opacity-60 ${FOCUS}`}>
            {busy ? 'Opening…' : 'Manage subscription'}
          </button>
        )}
        <button type="button" onClick={() => setDialogOpen(true)}
          className={`min-h-11 px-4 rounded-md border border-primary/50 bg-primary/10 text-sm text-primary hover:bg-primary/20 transition-colors nexus-press flex items-center gap-1.5 ${FOCUS}`}>
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />{paid ? 'Compare plans' : 'Upgrade'}
        </button>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <UpgradeDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </section>
  );
};

export default SubscriptionPanel;
