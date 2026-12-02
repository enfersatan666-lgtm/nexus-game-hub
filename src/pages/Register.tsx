import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Mail, User, MailCheck } from 'lucide-react';
import AuthShell from '@/components/auth/AuthShell';
import { AuthField, PasswordField, ErrorBanner, SubmitButton } from '@/components/auth/AuthField';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { safeRedirectPath } from '@/lib/safeUrl';
import { friendlyAuthError, validateUsername, passwordStrength, EMAIL_RE, PASSWORD_MIN, USERNAME_MAX } from '@/lib/authMessages';
import { setRememberChoice } from '@/lib/sessionPolicy';

const strengthColors = ['bg-border', 'bg-nexus-red', 'bg-nexus-yellow', 'bg-primary', 'bg-nexus-green'];

const Register: React.FC = () => {
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const { register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = safeRedirectPath((location.state as { from?: string } | null)?.from);

  const strength = passwordStrength(password);
  const usernameError = touched.username || username ? validateUsername(username) : null;
  const emailError = touched.email && email && !EMAIL_RE.test(email.trim()) ? 'Enter a valid email address.' : null;
  const passwordError = touched.password && password && password.length < PASSWORD_MIN ? `Use at least ${PASSWORD_MIN} characters.` : null;
  const confirmError = confirmPassword && confirmPassword !== password ? 'Passwords do not match.' : null;
  const touch = (k: string) => () => setTouched(t => ({ ...t, [k]: true }));

  const canSubmit =
    EMAIL_RE.test(email.trim()) && !validateUsername(username) && password.length >= PASSWORD_MIN && password === confirmPassword && agreed;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || loading) return;
    setError('');
    setLoading(true);
    setRememberChoice(true);
    const result = await register(email.trim(), password, username.trim());
    if (result.error) {
      setLoading(false);
      setError(friendlyAuthError(result.error));
      return;
    }
    const { data } = await supabase.auth.getSession();
    setLoading(false);
    if (data.session) navigate(from, { replace: true });
    else setNeedsConfirmation(true);
  };

  if (needsConfirmation) {
    return (
      <AuthShell title="Check your inbox" footer={<Link to="/login" state={location.state} className="text-primary hover:underline font-medium">Back to login</Link>}>
        <div className="flex flex-col items-center text-center gap-3 py-2">
          <div className="w-14 h-14 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center nexus-glow-sm">
            <MailCheck className="w-7 h-7 text-primary" />
          </div>
          <p className="text-sm text-muted-foreground">
            We sent a confirmation link to <span className="text-foreground font-medium">{email.trim()}</span>.
            Open it to activate your account, then log in.
          </p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Join Nexus in under a minute."
      footer={<>Already on Nexus? <Link to="/login" state={location.state} className="text-primary hover:underline font-medium">Log in</Link></>}
    >
      {error && <ErrorBanner message={error} />}
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <AuthField
          label="Email" icon={Mail} type="email" name="email" autoComplete="email" inputMode="email" autoFocus required
          placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} onBlur={touch('email')} error={emailError}
        />
        <AuthField
          label="Username" icon={User} type="text" name="username" autoComplete="username" required maxLength={USERNAME_MAX + 8}
          placeholder="CoolGamer" value={username} onChange={e => setUsername(e.target.value)} onBlur={touch('username')}
          error={usernameError} hint={`2–${USERNAME_MAX} characters. A 4-digit tag (#0000) is added automatically.`}
        />
        <div>
          <PasswordField
            label="Password" name="new-password" autoComplete="new-password" required placeholder={`At least ${PASSWORD_MIN} characters`}
            value={password} onChange={e => setPassword(e.target.value)} onBlur={touch('password')} error={passwordError}
          />
          {password && (
            <div className="mt-2 space-y-1" aria-live="polite">
              <div className="flex gap-1" role="meter" aria-label="Password strength" aria-valuemin={0} aria-valuemax={4} aria-valuenow={strength.score}>
                {[1, 2, 3, 4].map(i => (
                  <div key={i} className={`h-1 flex-1 rounded-full transition-colors ${i <= strength.score ? strengthColors[strength.score] : 'bg-border'}`} />
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Strength: <span className="text-foreground">{strength.label}</span></p>
            </div>
          )}
        </div>
        <PasswordField
          label="Confirm password" name="confirm-password" autoComplete="new-password" required placeholder="Repeat your password"
          showToggle={false} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} error={confirmError}
        />
        <label className="flex items-start gap-2 cursor-pointer select-none">
          <input type="checkbox" required aria-required="true" checked={agreed} onChange={e => setAgreed(e.target.checked)} className="w-4 h-4 mt-0.5 rounded border-border bg-nexus-darkest accent-primary" />
          <span className="text-xs text-muted-foreground">
            I am at least 15 years old and agree to the{' '}
            <Link to="/legal/terms" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Terms of Service</Link>
            {' '}and{' '}
            <Link to="/legal/privacy" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Privacy Policy</Link>
          </span>
        </label>
        <SubmitButton loading={loading} loadingText="Creating account…" disabled={!canSubmit}>Create account</SubmitButton>
      </form>
    </AuthShell>
  );
};

export default Register;
