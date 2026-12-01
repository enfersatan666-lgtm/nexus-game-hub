import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { toast } from 'sonner';
import { Users, ArrowRight, LinkIcon, WifiOff, RefreshCw } from 'lucide-react';
import NexusLogo from '@/components/NexusLogo';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/errors';

interface InviteData {
  server_id: string;
  name: string;
  icon_url: string | null;
  member_count: number;
}

type LoadState = 'loading' | 'ready' | 'invalid' | 'error';

const Frame: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="relative min-h-screen w-full flex items-center justify-center bg-nexus-darkest px-4 overflow-hidden">
    <div aria-hidden className="absolute top-1/4 left-1/3 w-96 h-96 rounded-full bg-primary/10 blur-[110px] animate-nexus-float" />
    <div aria-hidden className="absolute bottom-1/4 right-1/4 w-80 h-80 rounded-full bg-nexus-neon/10 blur-[110px] animate-nexus-float" style={{ animationDelay: '1.5s' }} />
    <div className="relative z-10 w-full max-w-sm">
      <div className="flex items-center justify-center gap-2.5 mb-6">
        <NexusLogo size={32} />
        <span className="font-display font-bold tracking-[0.2em] text-sm text-foreground">NEXUS</span>
      </div>
      <div className="rounded-xl border border-border bg-card/80 backdrop-blur-xl p-8 shadow-2xl nexus-glow-sm text-center">{children}</div>
    </div>
  </div>
);

const ServerBadge: React.FC<{ invite: InviteData }> = ({ invite }) => (
  <div
    className="w-20 h-20 rounded-2xl mx-auto flex items-center justify-center text-2xl font-bold text-primary-foreground overflow-hidden ring-1 ring-border nexus-glow-sm"
    style={{ background: getAvatarColor(invite.server_id) }}
  >
    {invite.icon_url ? <img src={invite.icon_url} alt="" className="w-full h-full object-cover" /> : getInitials(invite.name)}
  </div>
);

const primaryBtn = 'w-full flex items-center justify-center gap-2 px-6 py-2.5 nexus-gradient text-primary-foreground rounded-lg text-sm font-semibold hover:opacity-90 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition-all nexus-glow-sm';
const secondaryBtn = 'w-full flex items-center justify-center gap-2 px-6 py-2.5 bg-transparent border border-border text-foreground rounded-lg text-sm font-medium hover:bg-nexus-light/30 transition-colors';

function joinErrorMessage(err: unknown): string {
  const m = errorMessage(err, '').toLowerCase();
  if (m.includes('invalide') || m.includes('expir') || m.includes('invalid')) return 'This invite is no longer valid.';
  if (m.includes('authentifi') || m.includes('jwt')) return 'Please log in to accept this invite.';
  return 'Failed to join the server. Please try again.';
}

const InvitePage: React.FC = () => {
  const { code } = useParams<{ code: string }>();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [invite, setInvite] = useState<InviteData | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [joining, setJoining] = useState(false);

  const loadInvite = useCallback(async () => {
    if (!code) { setState('invalid'); return; }
    setState('loading');
    const { data, error } = await supabase.rpc('get_invite_preview', { p_code: code });
    if (error) { setState('error'); return; }
    const row = (data as InviteData[] | null)?.[0];
    if (!row) { setState('invalid'); return; }
    setInvite({ ...row, member_count: Number(row.member_count) });
    setState('ready');
  }, [code]);

  useEffect(() => { void loadInvite(); }, [loadInvite]);

  const handleJoin = async () => {
    if (!invite || !code || joining) return;
    setJoining(true);
    // Membership check, insertion and use counter are atomic server-side.
    const { error } = await supabase.rpc('join_server_with_invite', { p_code: code });
    setJoining(false);
    if (error) {
      const msg = joinErrorMessage(error);
      toast.error(msg);
      if (msg.includes('no longer valid')) setState('invalid');
      return;
    }
    toast.success(`Welcome to ${invite.name}!`);
    navigate('/channels');
  };

  if (authLoading || state === 'loading') {
    return (
      <Frame>
        <div role="status" aria-label="Loading invite" className="space-y-4 flex flex-col items-center">
          <Skeleton className="w-20 h-20 rounded-2xl" />
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-9 w-full rounded-lg mt-2" />
        </div>
      </Frame>
    );
  }

  if (state === 'invalid') {
    return (
      <Frame>
        <div className="w-14 h-14 rounded-full bg-destructive/10 border border-destructive/30 mx-auto flex items-center justify-center mb-4">
          <LinkIcon className="w-6 h-6 text-destructive" />
        </div>
        <h1 className="font-display text-xl font-bold text-foreground">Invite invalid or expired</h1>
        <p className="text-sm text-muted-foreground mt-2 mb-6">
          This invite link doesn't exist, has expired, or reached its maximum number of uses. Ask for a fresh one.
        </p>
        <Link to="/" className={secondaryBtn}>Go to Nexus</Link>
      </Frame>
    );
  }

  if (state === 'error' || !invite) {
    return (
      <Frame>
        <div className="w-14 h-14 rounded-full bg-nexus-yellow/10 border border-nexus-yellow/30 mx-auto flex items-center justify-center mb-4">
          <WifiOff className="w-6 h-6 text-nexus-yellow" />
        </div>
        <h1 className="font-display text-xl font-bold text-foreground">Couldn't load this invite</h1>
        <p className="text-sm text-muted-foreground mt-2 mb-6">Something went wrong while contacting the server. Check your connection and try again.</p>
        <button onClick={() => void loadInvite()} className={primaryBtn}><RefreshCw className="w-4 h-4" /> Try again</button>
      </Frame>
    );
  }

  const here = `/invite/${code}`;

  return (
    <Frame>
      <ServerBadge invite={invite} />
      <p className="text-xs uppercase tracking-wider text-muted-foreground mt-5">You've been invited to join</p>
      <h1 className="font-display text-2xl font-bold text-foreground mt-1 break-words">{invite.name}</h1>
      <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground mt-3 mb-6">
        <Users className="w-4 h-4" />
        <span>{invite.member_count} member{invite.member_count !== 1 ? 's' : ''}</span>
      </div>

      {isAuthenticated ? (
        <button onClick={handleJoin} disabled={joining} className={primaryBtn}>
          {joining ? 'Joining…' : 'Accept invite'}
          {!joining && <ArrowRight className="w-4 h-4" />}
        </button>
      ) : (
        <div className="space-y-2.5">
          <p className="text-sm text-muted-foreground mb-3">Log in or create an account to accept this invite.</p>
          <button onClick={() => navigate('/login', { state: { from: here } })} className={primaryBtn}>Log in</button>
          <button onClick={() => navigate('/register', { state: { from: here } })} className={secondaryBtn}>Create an account</button>
        </div>
      )}
    </Frame>
  );
};

export default InvitePage;
