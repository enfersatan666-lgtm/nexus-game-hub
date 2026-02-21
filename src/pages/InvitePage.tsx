import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { toast } from 'sonner';
import { Users, ArrowRight, AlertCircle } from 'lucide-react';

interface InviteData {
  id: string;
  code: string;
  server_id: string;
  expires_at: string | null;
  max_uses: number | null;
  uses: number;
  server?: { id: string; name: string; icon_url: string | null };
}

const InvitePage: React.FC = () => {
  const { code } = useParams<{ code: string }>();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [invite, setInvite] = useState<InviteData | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [memberCount, setMemberCount] = useState(0);

  useEffect(() => {
    if (!code) return;
    (async () => {
      setLoading(true);
      const { data, error: err } = await supabase
        .from('server_invites')
        .select('*, server:server_id(id, name, icon_url)')
        .eq('code', code)
        .maybeSingle();

      if (err || !data) {
        setError('Invite not found or is invalid.');
        setLoading(false);
        return;
      }

      const inv = data as any as InviteData;

      if (inv.expires_at && new Date(inv.expires_at) < new Date()) {
        setError('This invite has expired.');
        setLoading(false);
        return;
      }
      if (inv.max_uses && inv.uses >= inv.max_uses) {
        setError('This invite has reached its maximum number of uses.');
        setLoading(false);
        return;
      }

      setInvite(inv);

      // Get member count
      const { count } = await supabase
        .from('server_members')
        .select('*', { count: 'exact', head: true })
        .eq('server_id', inv.server_id);
      setMemberCount(count ?? 0);

      setLoading(false);
    })();
  }, [code]);

  const handleJoin = async () => {
    if (!invite || !user) return;
    setJoining(true);
    try {
      // Check if already a member
      const { data: existing } = await supabase
        .from('server_members')
        .select('id')
        .eq('server_id', invite.server_id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (existing) {
        toast.info("You're already a member of this server!");
        navigate('/channels');
        return;
      }

      // Join
      const { error: joinErr } = await supabase
        .from('server_members')
        .insert({ server_id: invite.server_id, user_id: user.id, role: 'member' });
      if (joinErr) throw joinErr;

      // Increment uses
      await supabase
        .from('server_invites')
        .update({ uses: invite.uses + 1 })
        .eq('id', invite.id);

      toast.success(`Joined ${invite.server?.name}!`);
      navigate('/channels');
    } catch {
      toast.error('Failed to join server');
    } finally {
      setJoining(false);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-nexus-darkest">
        <div className="text-muted-foreground animate-pulse">Loading invite...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-nexus-darkest">
        <div className="text-center space-y-4">
          <AlertCircle className="w-16 h-16 text-destructive/40 mx-auto" />
          <p className="text-lg font-semibold text-foreground">{error}</p>
          <button onClick={() => navigate('/channels')} className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm hover:bg-primary/90 transition-colors">
            Go Home
          </button>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-nexus-darkest">
        <div className="text-center space-y-4 max-w-sm">
          <div className="w-20 h-20 rounded-full mx-auto flex items-center justify-center text-2xl font-bold text-primary-foreground" style={{ background: getAvatarColor(invite?.server_id ?? '') }}>
            {invite?.server?.icon_url ? (
              <img src={invite.server.icon_url} alt="" className="w-full h-full rounded-full object-cover" />
            ) : (
              getInitials(invite?.server?.name ?? '?')
            )}
          </div>
          <p className="text-sm text-muted-foreground">You've been invited to join</p>
          <h1 className="text-2xl font-bold text-foreground">{invite?.server?.name}</h1>
          <p className="text-sm text-muted-foreground">Please log in or register to accept this invite.</p>
          <div className="flex gap-3 justify-center">
            <button onClick={() => navigate('/login')} className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm hover:bg-primary/90 transition-colors">
              Log In
            </button>
            <button onClick={() => navigate('/register')} className="px-4 py-2 bg-nexus-light text-foreground rounded-md text-sm hover:bg-nexus-light/80 transition-colors">
              Register
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex items-center justify-center bg-nexus-darkest">
      <div className="text-center space-y-5 max-w-sm">
        <div className="w-20 h-20 rounded-full mx-auto flex items-center justify-center text-2xl font-bold text-primary-foreground" style={{ background: getAvatarColor(invite?.server_id ?? '') }}>
          {invite?.server?.icon_url ? (
            <img src={invite.server.icon_url} alt="" className="w-full h-full rounded-full object-cover" />
          ) : (
            getInitials(invite?.server?.name ?? '?')
          )}
        </div>
        <div>
          <p className="text-sm text-muted-foreground mb-1">You've been invited to join</p>
          <h1 className="text-2xl font-bold text-foreground">{invite?.server?.name}</h1>
        </div>
        <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Users className="w-4 h-4" />
          <span>{memberCount} member{memberCount !== 1 ? 's' : ''}</span>
        </div>
        <button
          onClick={handleJoin}
          disabled={joining}
          className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
        >
          {joining ? 'Joining…' : 'Accept Invite'}
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export default InvitePage;
