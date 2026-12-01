import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, LinkIcon } from 'lucide-react';
import { toast } from 'sonner';
import AuthShell from '@/components/auth/AuthShell';
import { PasswordField, ErrorBanner, SubmitButton } from '@/components/auth/AuthField';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { friendlyAuthError, passwordStrength, PASSWORD_MIN } from '@/lib/authMessages';

const strengthColors = ['bg-border', 'bg-nexus-red', 'bg-nexus-yellow', 'bg-primary', 'bg-nexus-green'];

/**
 * Landing page of the password-recovery email. Supabase exchanges the link for a
 * temporary session (detectSessionInUrl); we then let the user choose a new password.
 */
const ResetPassword: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const strength = passwordStrength(password);
  const mismatch = confirm && confirm !== password ? 'Passwords do not match.' : null;
  const canSubmit = password.length >= PASSWORD_MIN && password === confirm;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || loading) return;
    setError('');
    setLoading(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (err) {
      setError(friendlyAuthError(err.message));
      return;
    }
    toast.success('Password updated. You are now logged in.');
    navigate('/channels', { replace: true });
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-nexus-darkest">
        <div className="w-8 h-8 rounded-full border-2 border-border border-t-primary animate-spin" role="status" aria-label="Loading" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <AuthShell
        title="Link expired"
        footer={<Link to="/login" className="inline-flex items-center gap-1 text-primary hover:underline font-medium"><ArrowLeft className="w-3.5 h-3.5" /> Back to login</Link>}
      >
        <div className="flex flex-col items-center text-center gap-4">
          <div className="w-14 h-14 rounded-full bg-destructive/10 border border-destructive/30 flex items-center justify-center">
            <LinkIcon className="w-6 h-6 text-destructive" />
          </div>
          <p className="text-sm text-muted-foreground">This reset link is invalid or has expired. Request a new one to continue.</p>
          <Link to="/forgot-password" className="w-full text-center nexus-gradient text-primary-foreground font-semibold py-2.5 rounded-lg hover:opacity-90 transition-all nexus-glow-sm">
            Request a new link
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" subtitle="Pick something strong you haven't used elsewhere.">
      {error && <ErrorBanner message={error} />}
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <PasswordField
            label="New password" name="new-password" autoComplete="new-password" autoFocus required
            placeholder={`At least ${PASSWORD_MIN} characters`} value={password} onChange={e => setPassword(e.target.value)}
          />
          {password && (
            <div className="mt-2 space-y-1" aria-live="polite">
              <div className="flex gap-1">
                {[1, 2, 3, 4].map(i => (
                  <div key={i} className={`h-1 flex-1 rounded-full transition-colors ${i <= strength.score ? strengthColors[strength.score] : 'bg-border'}`} />
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Strength: <span className="text-foreground">{strength.label}</span></p>
            </div>
          )}
        </div>
        <PasswordField
          label="Confirm new password" name="confirm-password" autoComplete="new-password" required showToggle={false}
          placeholder="Repeat your password" value={confirm} onChange={e => setConfirm(e.target.value)} error={mismatch}
        />
        <SubmitButton loading={loading} loadingText="Updating…" disabled={!canSubmit}>Update password</SubmitButton>
      </form>
    </AuthShell>
  );
};

export default ResetPassword;
