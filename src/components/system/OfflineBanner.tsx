import React from 'react';
import { WifiOff, RefreshCw, Wifi } from 'lucide-react';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

/** Small floating status pill: offline / reconnecting / briefly "Back online". Renders nothing when all is well. */
const OfflineBanner: React.FC = () => {
  const { phase } = useOnlineStatus();
  if (phase === 'online') return null;

  const config = {
    offline: {
      icon: <WifiOff className="h-4 w-4" aria-hidden="true" />,
      text: 'You are offline. Messages will be sent when you reconnect.',
      cls: 'border-nexus-yellow/50 text-nexus-yellow',
    },
    reconnecting: {
      icon: <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />,
      text: 'Reconnecting…',
      cls: 'border-primary/50 text-primary',
    },
    back: {
      icon: <Wifi className="h-4 w-4" aria-hidden="true" />,
      text: 'Back online',
      cls: 'border-nexus-green/50 text-nexus-green',
    },
  }[phase];

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-banner"
      className={`pointer-events-none fixed left-1/2 top-3 z-[60] flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-full border bg-nexus-darkest px-4 py-2 text-sm font-medium ${config.cls}`}
    >
      {config.icon}
      <span>{config.text}</span>
    </div>
  );
};

export default OfflineBanner;
