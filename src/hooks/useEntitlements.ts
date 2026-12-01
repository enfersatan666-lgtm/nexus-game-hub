import { useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { getLimits, parseTier, type Tier, type TierLimits } from '@/lib/entitlements';

/**
 * Current user's tier. Reads the OPTIONAL `tier` column of the `profiles` row (not in the DB yet):
 * undefined / unknown means 'free'. Never throws.
 */
export function useEntitlements(): { tier: Tier; limits: TierLimits } {
  const { profile } = useAuth();
  const raw = (profile as { tier?: unknown } | null | undefined)?.tier;
  const tier = parseTier(raw);
  return useMemo(() => ({ tier, limits: getLimits(tier) }), [tier]);
}
