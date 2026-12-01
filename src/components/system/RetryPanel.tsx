import React from 'react';
import { AlertCircle, RotateCw } from 'lucide-react';

interface RetryPanelProps {
  message: string;
  onRetry: () => void;
  /** Compact variant for narrow sidebars. */
  compact?: boolean;
  className?: string;
}

/** Inline "this failed to load" state with a Retry button. */
const RetryPanel: React.FC<RetryPanelProps> = ({ message, onRetry, compact = false, className = '' }) => (
  <div
    role="alert"
    data-testid="retry-panel"
    className={`flex flex-col items-center justify-center gap-2 text-center ${compact ? 'px-3 py-4' : 'px-6 py-10'} ${className}`}
  >
    <AlertCircle className={`${compact ? 'h-5 w-5' : 'h-7 w-7'} text-destructive`} aria-hidden="true" />
    <p className={`${compact ? 'text-xs' : 'text-sm'} text-muted-foreground`}>{message}</p>
    <button
      type="button"
      onClick={onRetry}
      className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
      Retry
    </button>
  </div>
);

export default RetryPanel;
