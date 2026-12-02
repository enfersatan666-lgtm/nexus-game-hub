import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Mail } from 'lucide-react';
import AuthShell from '@/components/auth/AuthShell';
import { AuthField, PasswordField, ErrorBanner, SubmitButton } from '@/components/auth/AuthField';
import { useAuth } from '@/contexts/AuthContext';
import { safeRedirectPath } from '@/lib/safeUrl';
import { friendlyAuthError, EMAIL_RE } from '@/lib/authMessages';
import { getRememberChoice, setRememberChoice } from '@/lib/sessionPolicy';

const Login: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(getRememberChoice);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = safeRedirectPath((location.state as { from?: string } | null)?.from);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    if (!EMAIL_RE.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    setLoading(true);
    setRememberChoice(remember);
    const result = await login(email.trim(), password);
    setLoading(false);
    if (result.error) {
      setError(friendlyAuthError(result.error));
    } else {
      navigate(from, { replace: true });
    }
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Log in to jump back into your servers."
      footer={<>New to Nexus? <Link to="/register" state={location.state} className="text-primary hover:underline font-medium">Create an account</Link></>}
    >
      {error && <ErrorBanner message={error} />}
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <AuthField
          label="Email" icon={Mail} type="email" name="email" autoComplete="email" inputMode="email"
          autoFocus required placeholder="you@example.com"
          value={email} onChange={e => setEmail(e.target.value)}
        />
        <PasswordField
          label="Password" name="password" autoComplete="current-password" required placeholder="Your password"
          value={password} onChange={e => setPassword(e.target.value)}
          labelRight={<Link to="/forgot-password" className="text-xs text-primary hover:underline normal-case tracking-normal font-medium">Forgot password?</Link>}
        />
        <label className="flex items-center gap-2 cursor-pointer select-none">
          <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} className="w-4 h-4 rounded border-border bg-nexus-darkest accent-primary" />
          <span className="text-xs text-muted-foreground">Keep me logged in on this device</span>
        </label>
        <SubmitButton loading={loading} loadingText="Logging in…" disabled={!email || !password}>Log in</SubmitButton>
      </form>
    </AuthShell>
  );
};

export default Login;
