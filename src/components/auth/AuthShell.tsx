import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Hash, Mic, MessageCircle, ShieldCheck } from 'lucide-react';
import NexusLogo from '@/components/NexusLogo';
import LegalLinks from '@/components/auth/LegalLinks';

const VIOLET = 'hsl(var(--nexus-violet, 265 85% 66%))';
const TEAL = 'hsl(var(--nexus-accent))';
const NEON = 'hsl(var(--nexus-neon))';

const features = [
  { icon: Hash, title: 'Text channels', text: 'Organized servers, threads of ideas, zero noise.' },
  { icon: Mic, title: 'Crystal-clear voice', text: 'Drop into a room and talk, no setup needed.' },
  { icon: MessageCircle, title: 'Friends & DMs', text: 'Private conversations with realtime delivery.' },
  { icon: ShieldCheck, title: 'Secure by design', text: 'Row-level security on every table.' },
];

const MeshBackground: React.FC = () => {
  const reduce = useReducedMotion();
  const drift = (x: number[], y: number[], d: number) =>
    reduce ? {} : { animate: { x, y }, transition: { duration: d, repeat: Infinity, repeatType: 'mirror' as const, ease: 'easeInOut' as const } };
  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden">
      <motion.div className="absolute -top-32 -left-24 w-[34rem] h-[34rem] rounded-full blur-[110px] opacity-40"
        style={{ background: TEAL }} {...drift([0, 90, 20], [0, 60, 120], 14)} />
      <motion.div className="absolute top-1/3 -right-32 w-[30rem] h-[30rem] rounded-full blur-[120px] opacity-35"
        style={{ background: VIOLET }} {...drift([0, -80, -20], [0, 70, -40], 17)} />
      <motion.div className="absolute -bottom-40 left-1/4 w-[28rem] h-[28rem] rounded-full blur-[110px] opacity-25"
        style={{ background: NEON }} {...drift([0, 60, -40], [0, -50, 20], 19)} />
      <div
        className="absolute inset-0 opacity-[0.18]"
        style={{
          backgroundImage:
            'linear-gradient(hsl(var(--border)) 1px, transparent 1px), linear-gradient(90deg, hsl(var(--border)) 1px, transparent 1px)',
          backgroundSize: '44px 44px',
          maskImage: 'radial-gradient(ellipse at 30% 40%, black 20%, transparent 75%)',
          WebkitMaskImage: 'radial-gradient(ellipse at 30% 40%, black 20%, transparent 75%)',
        }}
      />
    </div>
  );
};

interface AuthShellProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

/** Split layout: animated neon mesh + product pitch on the left, glass form card on the right. */
const AuthShell: React.FC<AuthShellProps> = ({ title, subtitle, children, footer }) => (
  <div className="min-h-screen grid lg:grid-cols-[1.1fr_1fr] bg-nexus-darkest text-foreground">
    <aside className="relative hidden lg:flex flex-col justify-between p-12 xl:p-16 overflow-hidden border-r border-border/60">
      <MeshBackground />
      <div className="relative z-10 flex items-center gap-3">
        <NexusLogo size={40} className="nexus-glow-sm" />
        <span className="font-display text-xl font-bold tracking-[0.2em]">NEXUS</span>
      </div>

      <div className="relative z-10 max-w-xl">
        <p className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium text-primary mb-6 font-mono">
          <span className="w-1.5 h-1.5 rounded-full bg-primary animate-nexus-pulse" /> realtime chat for squads
        </p>
        <h2 className="font-display text-4xl xl:text-5xl font-bold leading-[1.1] tracking-tight">
          Your crew. <span className="nexus-gradient-text">One signal.</span>
        </h2>
        <p className="mt-5 text-base text-muted-foreground max-w-md leading-relaxed">
          Nexus brings text, voice and friends into a single fast, dark and distraction-free hub.
        </p>
        <ul className="mt-10 grid sm:grid-cols-2 gap-4">
          {features.map(f => (
            <li key={f.title} className="flex gap-3 rounded-lg border border-border/70 bg-card/40 backdrop-blur-sm p-4">
              <f.icon className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold">{f.title}</p>
                <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{f.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <p className="relative z-10 text-xs text-muted-foreground font-mono">&copy; {new Date().getFullYear()} Nexus</p>
    </aside>

    <main className="relative flex items-center justify-center px-4 py-10 overflow-hidden">
      <div className="lg:hidden absolute inset-0"><MeshBackground /></div>
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
        className="relative z-10 w-full max-w-md"
      >
        <div className="lg:hidden flex items-center justify-center gap-3 mb-6">
          <NexusLogo size={40} className="nexus-glow-sm" />
          <span className="font-display text-xl font-bold tracking-[0.2em]">NEXUS</span>
        </div>
        <div className="rounded-xl border border-border bg-card/80 backdrop-blur-xl p-7 sm:p-8 shadow-2xl nexus-glow-sm">
          <h1 className="font-display text-2xl font-bold tracking-tight">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground mt-1.5 mb-6">{subtitle}</p>}
          {!subtitle && <div className="mb-6" />}
          {children}
        </div>
        <div className="text-center text-sm text-muted-foreground mt-6">
          {footer}
          <LegalLinks />
        </div>
      </motion.div>
    </main>
  </div>
);

export default AuthShell;
