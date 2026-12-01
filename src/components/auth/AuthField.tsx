import React, { useId, useState } from 'react';
import { Eye, EyeOff, Lock, type LucideIcon } from 'lucide-react';

interface AuthFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  icon: LucideIcon;
  error?: string | null;
  hint?: React.ReactNode;
  labelRight?: React.ReactNode;
  trailing?: React.ReactNode;
}

export const AuthField: React.FC<AuthFieldProps> = ({ label, icon: Icon, error, hint, labelRight, trailing, className = '', ...rest }) => {
  const id = useId();
  const descId = `${id}-desc`;
  return (
    <div>
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</label>
        {labelRight}
      </div>
      <div className="relative mt-1.5">
        <Icon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <input
          id={id}
          aria-invalid={!!error}
          aria-describedby={error || hint ? descId : undefined}
          className={`w-full bg-nexus-darkest border rounded-lg pl-10 pr-10 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 transition-all ${
            error ? 'border-destructive/60 focus:ring-destructive/30' : 'border-border focus:border-primary/60 focus:ring-primary/30'
          } ${className}`}
          {...rest}
        />
        {trailing && <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center">{trailing}</div>}
      </div>
      {(error || hint) && (
        <p id={descId} className={`text-xs mt-1.5 ${error ? 'text-destructive' : 'text-muted-foreground'}`}>{error ?? hint}</p>
      )}
    </div>
  );
};

type PasswordFieldProps = Omit<AuthFieldProps, 'icon' | 'type' | 'trailing'> & { showToggle?: boolean; visible?: boolean; onVisibleChange?: (v: boolean) => void };

export const PasswordField: React.FC<PasswordFieldProps> = ({ showToggle = true, visible, onVisibleChange, ...rest }) => {
  const [internal, setInternal] = useState(false);
  const shown = visible ?? internal;
  const toggle = () => (onVisibleChange ? onVisibleChange(!shown) : setInternal(s => !s));
  return (
    <AuthField
      {...rest}
      icon={Lock}
      type={shown ? 'text' : 'password'}
      trailing={showToggle ? (
        <button
          type="button"
          onClick={toggle}
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-pressed={shown}
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          {shown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      ) : undefined}
    />
  );
};

export const ErrorBanner: React.FC<{ message: string }> = ({ message }) => (
  <div role="alert" className="mb-4 p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-sm">{message}</div>
);

export const SubmitButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean; loadingText: string }> = ({ loading, loadingText, children, disabled, ...rest }) => (
  <button
    type="submit"
    disabled={disabled || loading}
    className="w-full nexus-gradient text-primary-foreground font-semibold py-2.5 rounded-lg hover:opacity-90 active:scale-[0.98] transition-all nexus-glow-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
    {...rest}
  >
    {loading && <span className="w-4 h-4 rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground animate-spin" aria-hidden />}
    {loading ? loadingText : children}
  </button>
);
