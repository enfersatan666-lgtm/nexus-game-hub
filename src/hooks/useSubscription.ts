import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useEntitlements } from '@/hooks/useEntitlements';
import type { Tier } from '@/lib/entitlements';
import type { PaidTier } from '@/lib/billing';

/** Realtime topics must be unique per hook instance: supabase-js hands back the SAME channel for a repeated topic, and removing it on unmount would silence the other instances. */
let rtCounter = 0;

export interface SubscriptionRow {
  user_id: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  tier: PaidTier;
  status: string;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  updated_at: string;
}

export type BillingErrorCode = 'not_configured' | 'already_subscribed' | 'unauthorized' | 'no_customer' | 'failed';

export class BillingError extends Error {
  constructor(public code: BillingErrorCode, message: string) { super(message); }
}

const REFRESH_EVENT = 'nexus:subscription-refresh';

/** Ask every mounted useSubscription() to refetch (used after returning from Stripe). */
export function requestSubscriptionRefresh(): void {
  window.dispatchEvent(new Event(REFRESH_EVENT));
}

function isTauri(): boolean {
  return typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
}

/**
 * Open an external (Stripe) URL.
 * Web: same-tab navigation (most reliable after an await, popup blockers cannot interfere).
 * Tauri: window.open(_blank). The desktop shell (src-tauri/src/lib.rs) answers on_new_window / on_navigation by
 * handing http(s) / mailto links to the default browser and refusing everything else, so a remote page never loads
 * inside the app window. The location.assign fallback goes through the same on_navigation guard.
 */
export function openExternal(url: string): void {
  if (isTauri()) {
    const w = window.open(url, '_blank', 'noopener,noreferrer');
    if (!w) window.location.assign(url);
    return;
  }
  window.location.assign(url);
}

async function callFunction(name: 'create-checkout-session' | 'create-portal-session', body?: Record<string, unknown>): Promise<string> {
  const { data, error } = await supabase.functions.invoke(name, { body: body ?? {} });
  if (error) {
    const res = (error as { context?: Response }).context;
    let code: string | undefined;
    let status: number | undefined;
    if (res && typeof res.json === 'function') {
      status = res.status;
      code = (await res.clone().json().catch(() => null))?.error;
    }
    if (code === 'already_subscribed') throw new BillingError('already_subscribed', 'You already have an active subscription. Use "Manage subscription" to change plan.');
    if (code === 'unauthorized' || status === 401) throw new BillingError('unauthorized', 'Please sign in again and retry.');
    if (code === 'no_customer') throw new BillingError('no_customer', 'No subscription found for this account.');
    // 404 = function not deployed, 5xx = not configured or Stripe down
    if (code === 'not_configured' || status === 404 || (status !== undefined && status >= 500) || status === undefined) {
      throw new BillingError('not_configured', 'Payments are not configured yet.');
    }
    throw new BillingError('failed', 'Something went wrong. Please try again.');
  }
  const url = (data as { url?: unknown } | null)?.url;
  if (typeof url !== 'string' || !/^https:\/\//i.test(url)) throw new BillingError('failed', 'Something went wrong. Please try again.');
  return url;
}

export function useSubscription(): {
  subscription: SubscriptionRow | null;
  tier: Tier;
  loading: boolean;
  refetch: () => Promise<void>;
  startCheckout: (tier: PaidTier) => Promise<void>;
  openPortal: () => Promise<void>;
} {
  const { user, refreshProfile } = useAuth();
  const { tier } = useEntitlements();
  const userId = user?.id ?? null;
  const [subscription, setSubscription] = useState<SubscriptionRow | null>(null);
  const [loading, setLoading] = useState(!!userId);

  const refetch = useCallback(async () => {
    if (!userId) { setSubscription(null); setLoading(false); return; }
    const { data, error } = await supabase.from('subscriptions').select('*').eq('user_id', userId).maybeSingle();
    // table may not exist yet (migration not applied): behave as "no subscription"
    setSubscription(error ? null : (data as SubscriptionRow | null));
    setLoading(false);
    void refreshProfile().catch(() => undefined); // profiles.tier is maintained by a trigger
  }, [userId, refreshProfile]);

  useEffect(() => {
    setLoading(!!userId);
    void refetch();
    if (!userId) return;
    const channel = supabase
      .channel(`subscription:${userId}:${++rtCounter}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions', filter: `user_id=eq.${userId}` }, () => { void refetch(); })
      .subscribe();
    const onRefresh = () => { void refetch(); };
    window.addEventListener(REFRESH_EVENT, onRefresh);
    window.addEventListener('focus', onRefresh);
    return () => {
      window.removeEventListener(REFRESH_EVENT, onRefresh);
      window.removeEventListener('focus', onRefresh);
      void supabase.removeChannel(channel);
    };
  }, [userId, refetch]);

  const startCheckout = useCallback(async (target: PaidTier) => {
    openExternal(await callFunction('create-checkout-session', { tier: target }));
  }, []);

  const openPortal = useCallback(async () => {
    openExternal(await callFunction('create-portal-session'));
  }, []);

  return { subscription, tier, loading, refetch, startCheckout, openPortal };
}
