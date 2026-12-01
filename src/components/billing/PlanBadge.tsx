import { Sparkles } from 'lucide-react';
import { TIER_LABEL, parseTier, type Tier } from '@/lib/entitlements';

const STYLE: Record<Tier, string> = {
  free: 'border-border bg-nexus-raised text-muted-foreground',
  plus: 'border-primary/50 bg-primary/10 text-primary',
  pro: 'border-nexus-violet/60 bg-nexus-violet/10 text-nexus-violet',
};

/** Small pill showing the plan name. */
export const PlanBadge: React.FC<{ tier: Tier; className?: string }> = ({ tier, className = '' }) => {
  const t = parseTier(tier);
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-mono uppercase tracking-wide ${STYLE[t]} ${className}`}>
      {t !== 'free' && <Sparkles className="w-3 h-3" aria-hidden="true" />}
      {TIER_LABEL[t]}
    </span>
  );
};

export default PlanBadge;
