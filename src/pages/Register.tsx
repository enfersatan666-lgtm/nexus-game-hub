import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Lock, Eye, EyeOff, User, Check, X } from 'lucide-react';
import { motion } from 'framer-motion';
import NexusLogo from '@/components/NexusLogo';
import { useAuth } from '@/contexts/AuthContext';

const getStrength = (p: string) => {
  let s = 0;
  if (p.length >= 8) s++;
  if (/[A-Z]/.test(p)) s++;
  if (/[0-9]/.test(p)) s++;
  if (/[^A-Za-z0-9]/.test(p)) s++;
  return s;
};

const strengthLabels = ['', 'Weak', 'Fair', 'Good', 'Strong'];
const strengthColors = ['', 'bg-nexus-red', 'bg-nexus-yellow', 'bg-primary', 'bg-nexus-green'];

const Register: React.FC = () => {
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { register } = useAuth();
  const navigate = useNavigate();
  const strength = getStrength(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword || !agreed) return;
    setError('');
    setLoading(true);
    const result = await register(email, password, username);
    setLoading(false);
    if (result.error) {
      setError(result.error);
    } else {
      navigate('/channels');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-nexus-darkest relative overflow-hidden">
      <div className="absolute inset-0">
        <div className="absolute top-1/3 right-1/3 w-96 h-96 rounded-full bg-nexus-neon/5 blur-3xl animate-nexus-float" />
        <div className="absolute bottom-1/3 left-1/3 w-80 h-80 rounded-full bg-primary/5 blur-3xl animate-nexus-float" style={{ animationDelay: '1s' }} />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="relative z-10 w-full max-w-md mx-4"
      >
        <div className="bg-card rounded-xl p-8 shadow-2xl border border-border/50">
          <div className="flex flex-col items-center mb-6">
            <NexusLogo size={56} className="mb-4" />
            <h1 className="text-2xl font-bold text-foreground">Join NEXUS</h1>
            <p className="text-muted-foreground text-sm mt-1">Your gaming journey starts here</p>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-sm">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Email</label>
              <div className="relative mt-1">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input type="email" value={email} onChange={e => setEmail(e.target.value)} className="w-full bg-nexus-darkest border border-border rounded-lg pl-10 pr-4 py-2.5 text-foreground text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all" placeholder="you@example.com" required />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Username</label>
              <div className="relative mt-1">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input type="text" value={username} onChange={e => setUsername(e.target.value)} className="w-full bg-nexus-darkest border border-border rounded-lg pl-10 pr-10 py-2.5 text-foreground text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all" placeholder="CoolGamer2000" required />
                {username.length >= 3 && (
                  <Check className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-nexus-green" />
                )}
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Password</label>
              <div className="relative mt-1">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} className="w-full bg-nexus-darkest border border-border rounded-lg pl-10 pr-10 py-2.5 text-foreground text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all" placeholder="••••••••" required />
                <button type="button" onClick={() => setShowPassword(p => !p)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {password && (
                <div className="mt-2 space-y-1">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map(i => (
                      <div key={i} className={`h-1 flex-1 rounded-full transition-all ${i <= strength ? strengthColors[strength] : 'bg-border'}`} />
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">{strengthLabels[strength]}</p>
                </div>
              )}
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Confirm Password</label>
              <div className="relative mt-1">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} className="w-full bg-nexus-darkest border border-border rounded-lg pl-10 pr-10 py-2.5 text-foreground text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all" placeholder="••••••••" required />
                {confirmPassword && (
                  confirmPassword === password
                    ? <Check className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-nexus-green" />
                    : <X className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-nexus-red" />
                )}
              </div>
            </div>

            <label className="flex items-start gap-2 cursor-pointer pt-1">
              <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} className="w-4 h-4 mt-0.5 rounded border-border bg-nexus-darkest accent-primary" />
              <span className="text-xs text-muted-foreground">I agree to the Nexus <span className="text-primary cursor-pointer hover:underline">Terms of Service</span> and <span className="text-primary cursor-pointer hover:underline">Privacy Policy</span></span>
            </label>

            <button type="submit" disabled={!agreed || password !== confirmPassword || loading} className="w-full nexus-gradient text-primary-foreground font-semibold py-2.5 rounded-lg hover:opacity-90 active:scale-[0.98] transition-all nexus-glow-sm disabled:opacity-50 disabled:cursor-not-allowed">
              {loading ? 'Creating Account...' : 'Create Account'}
            </button>
          </form>

          <p className="text-center text-sm text-muted-foreground mt-5">
            Already on Nexus? <Link to="/login" className="text-primary hover:underline font-medium">Login</Link>
          </p>
        </div>
      </motion.div>
    </div>
  );
};

export default Register;
