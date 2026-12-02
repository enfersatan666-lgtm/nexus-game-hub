import { useEffect } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { requestSubscriptionRefresh } from '@/hooks/useSubscription';

/**
 * Handles `?billing=success|cancel` after Stripe redirects back. Shows a toast, refetches the subscription
 * (the webhook may land a few seconds after the redirect, so it retries briefly) and cleans the URL.
 * Mount once in the authenticated layout.
 */
export function useBillingReturn(): void {
  const { isAuthenticated } = useAuth();
  useEffect(() => {
    if (!isAuthenticated) return;
    const params = new URLSearchParams(window.location.search);
    const result = params.get('billing');
    if (result !== 'success' && result !== 'cancel') return;

    params.delete('billing');
    const qs = params.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);

    if (result === 'success') {
      toast.success('Payment received. Activating your plan…');
      requestSubscriptionRefresh();
      for (const ms of [3000, 8000, 15000]) window.setTimeout(requestSubscriptionRefresh, ms);
    } else {
      toast('Checkout cancelled. You have not been charged.');
    }
  }, [isAuthenticated]);
}

export default useBillingReturn;
