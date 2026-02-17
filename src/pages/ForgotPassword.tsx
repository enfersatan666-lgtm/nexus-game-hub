import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import NexusLogo from '@/components/NexusLogo';
import { Mail, ArrowLeft } from 'lucide-react';

const ForgotPassword: React.FC = () => {
  return (
    <div className="min-h-screen flex items-center justify-center bg-nexus-darkest relative overflow-hidden">
      <div className="absolute inset-0">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 rounded-full bg-primary/5 blur-3xl" />
      </div>
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="relative z-10 w-full max-w-md mx-4">
        <div className="bg-card rounded-xl p-8 shadow-2xl border border-border/50">
          <div className="flex flex-col items-center mb-6">
            <NexusLogo size={56} className="mb-4" />
            <h1 className="text-2xl font-bold text-foreground">Reset Your Password</h1>
            <p className="text-muted-foreground text-sm mt-1">We'll send you a reset link</p>
          </div>
          <form className="space-y-4" onSubmit={e => e.preventDefault()}>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Email</label>
              <div className="relative mt-1">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input type="email" className="w-full bg-nexus-darkest border border-border rounded-lg pl-10 pr-4 py-2.5 text-foreground text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all" placeholder="you@example.com" required />
              </div>
            </div>
            <button type="submit" className="w-full nexus-gradient text-primary-foreground font-semibold py-2.5 rounded-lg hover:opacity-90 active:scale-[0.98] transition-all nexus-glow-sm">
              Send Reset Link
            </button>
          </form>
          <Link to="/login" className="flex items-center justify-center gap-1 text-sm text-primary hover:underline mt-5">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Login
          </Link>
        </div>
      </motion.div>
    </div>
  );
};

export default ForgotPassword;
