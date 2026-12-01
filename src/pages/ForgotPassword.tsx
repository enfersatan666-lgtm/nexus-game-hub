import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Mail, MailCheck } from 'lucide-react';
import AuthShell from '@/components/auth/AuthShell';
import { AuthField, ErrorBanner, SubmitButton } from '@/components/auth/AuthField';
import { supabase } from '@/lib/supabase';
import { friendlyAuthError, EMAIL_RE } from '@/lib/authMessages';

const COOLDOWN = 60;

const ForgotPassword: React.FC = () => {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const send = async () => {
    setError('');
    if (!EMAIL_RE.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    setLoading(true);
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setLoading(false);
    if (err) {
      setError(friendlyAuthError(err.message));
      return;
    }
    setSent(true);
    setCooldown(COOLDOWN);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!loading) void send();
  };

  const back = (
    <Link to="/login" className="inline-flex items-center gap-1 text-primary hover:underline font-medium">
      <ArrowLeft className="w-3.5 h-3.5" /> Back to login
    </Link>
  );

  if (sent) {
    return (
      <AuthShell title="Check your inbox" footer={back}>
        <div className="flex flex-col items-center text-center gap-3">
          <div className="w-14 h-14 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center nexus-glow-sm">
            <MailCheck className="w-7 h-7 text-primary" />
          </div>
          <p className="text-sm text-muted-foreground">
            If an account exists for <span className="text-foreground font-medium">{email.trim()}</span>, a reset link is on its way.
            It may take a minute to arrive.
          </p>
          {error && <ErrorBanner message={error} />}
          <button
            type="button"
            onClick={() => void send()}
            disabled={cooldown > 0 || loading}
            className="mt-2 text-sm text-primary hover:underline disabled:text-muted-foreground disabled:no-underline disabled:cursor-not-allowed"
          >
            {cooldown > 0 ? `Resend in ${cooldown}s` : loading ? 'Sending…' : 'Resend email'}
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Reset your password" subtitle="Enter your email and we'll send you a reset link." footer={back}>
      {error && <ErrorBanner message={error} />}
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <AuthField
          label="Email" icon={Mail} type="email" name="email" autoComplete="email" inputMode="email" autoFocus required
          placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)}
        />
        <SubmitButton loading={loading} loadingText="Sending…" disabled={!email}>Send reset link</SubmitButton>
      </form>
    </AuthShell>
  );
};

export default ForgotPassword;
