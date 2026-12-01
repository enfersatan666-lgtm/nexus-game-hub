import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { toast } from 'sonner';
import { Users, ArrowRight, AlertCircle } from 'lucide-react';

interface InviteData {
  server_id: string;
  name: string;
  icon_url: string | null;
  member_count: number;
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
      const { data, error: err } = await supabase.rpc('get_invite_preview', { p_code: code });
      const row = (data as InviteData[] | null)?.[0];
      if (err || !row) {
        setError('Invite not found, expired, or has reached its maximum number of uses.');
        setLoading(false);
        return;
      }
      setInvite(row);
      setMemberCount(Number(row.member_count));
      setLoading(false);
    })();
  }, [code]);

  const handleJoin = async () => {
    if (!invite || !user || !code) return;
    setJoining(true);
    try {
      // Verification, insertion du membre et compteur d'utilisations : atomiques cote serveur
      const { error: joinErr } = await supabase.rpc('join_server_with_invite', { p_code: code });
      if (joinErr) throw joinErr;
      toast.success(`Joined ${invite.name}!`);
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
            {invite?.icon_url ? (
              <img src={invite.icon_url} alt="" className="w-full h-full rounded-full object-cover" />
            ) : (
              getInitials(invite?.name ?? '?')
            )}
          </div>
          <p className="text-sm text-muted-foreground">You've been invited to join</p>
          <h1 className="text-2xl font-bold text-foreground">{invite?.name}</h1>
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
          {invite?.icon_url ? (
            <img src={invite.icon_url} alt="" className="w-full h-full rounded-full object-cover" />
          ) : (
            getInitials(invite?.name ?? '?')
          )}
        </div>
        <div>
          <p className="text-sm text-muted-foreground mb-1">You've been invited to join</p>
          <h1 className="text-2xl font-bold text-foreground">{invite?.name}</h1>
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
