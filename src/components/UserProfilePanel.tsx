import React, { useState, useEffect } from 'react';
import { Edit, Eye, LogOut, Copy, Sparkles, ChevronRight } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useApp } from '@/contexts/AppContext';
import { supabase } from '@/lib/supabase';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { toast } from 'sonner';
import { format } from 'date-fns';

interface UserProfilePanelProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
}

const UserProfilePanel: React.FC<UserProfilePanelProps> = ({ isOpen, onClose, onOpenSettings }) => {
  const { user, logout } = useAuth();
  const { currentUserProfile } = useApp();
  const [serverCount, setServerCount] = useState(0);

  useEffect(() => {
    if (!isOpen || !user) return;
    supabase
      .from('server_members')
      .select('server_id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .then(({ count }) => setServerCount(count ?? 0));
  }, [isOpen, user]);

  const profile = currentUserProfile;
  const displayName = profile?.username ?? user?.username ?? 'User';
  const discriminator = profile?.discriminator ?? '0000';
  const userId = user?.id ?? '';
  const status = profile?.status ?? 'online';

  const statusColors: Record<string, string> = {
    online: 'bg-nexus-green',
    idle: 'bg-nexus-yellow',
    dnd: 'bg-nexus-red',
    offline: 'bg-muted-foreground',
  };

  return (
    <>
      {/* Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 z-[999] bg-black/60 transition-opacity duration-300"
          onClick={onClose}
        />
      )}

      {/* Panel */}
      <div
        className={`fixed top-0 left-0 z-[1000] h-full w-[340px] bg-nexus-darkest shadow-2xl transition-transform duration-300 ease-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        onClick={e => e.stopPropagation()}
      >
        <div className="h-full overflow-y-auto">
          {/* Banner */}
          <div
            className="h-[120px] relative"
            style={{
              background: profile?.banner_url
                ? `url(${profile.banner_url}) center/cover`
                : 'linear-gradient(135deg, hsl(var(--primary)), hsl(var(--nexus-neon)))',
            }}
          />

          {/* Avatar */}
          <div className="px-4 -mt-10 relative z-10">
            <div className="relative inline-block">
              {profile?.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt={displayName}
                  className="w-20 h-20 rounded-full object-cover border-[6px] border-nexus-darkest"
                />
              ) : (
                <div
                  className="w-20 h-20 rounded-full flex items-center justify-center text-2xl font-bold text-primary-foreground border-[6px] border-nexus-darkest"
                  style={{ background: getAvatarColor(userId) }}
                >
                  {getInitials(displayName)}
                </div>
              )}
              <div
                className={`absolute bottom-1 right-1 w-5 h-5 rounded-full border-[3px] border-nexus-darkest ${statusColors[status]}`}
              />
            </div>
          </div>

          {/* User info */}
          <div className="px-4 pt-2 pb-3">
            <h3 className="text-xl font-bold text-foreground">{displayName}</h3>
            <p className="text-sm text-muted-foreground">
              {displayName}#{discriminator}
            </p>
            {profile?.pronouns && (
              <p className="text-xs text-muted-foreground mt-0.5">{profile.pronouns}</p>
            )}
          </div>

          {/* Custom status */}
          {profile?.custom_status && (
            <div className="mx-4 mb-3 px-3 py-2 bg-nexus-darker rounded-lg">
              <p className="text-sm text-foreground">{profile.custom_status}</p>
            </div>
          )}

          <div className="mx-4 h-px bg-border/50" />

          {/* About me */}
          {profile?.bio && (
            <>
              <div className="px-4 py-3">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                  À propos de moi
                </h4>
                <p className="text-sm text-foreground leading-relaxed">{profile.bio}</p>
              </div>
              <div className="mx-4 h-px bg-border/50" />
            </>
          )}

          {/* Member since */}
          <div className="px-4 py-3">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
              Créé le
            </h4>
            <p className="text-sm text-foreground">
              {profile?.created_at
                ? format(new Date(profile.created_at), 'd MMM yyyy')
                : '—'}
            </p>
          </div>

          <div className="mx-4 h-px bg-border/50" />

          {/* Mutual servers */}
          <button className="w-full px-4 py-3 flex items-center justify-between hover:bg-nexus-darker/50 transition-colors">
            <span className="text-sm text-foreground">
              Serveurs en commun — {serverCount}
            </span>
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          </button>

          <div className="mx-4 h-px bg-border/50" />

          {/* Boost CTA */}
          <div className="mx-4 my-3 p-3 rounded-lg bg-nexus-yellow/20">
            <div className="flex items-center gap-2 mb-2">
              <Sparkles className="w-5 h-5 text-nexus-yellow" />
              <span className="font-bold text-sm text-foreground">Booste ton profil</span>
            </div>
            <div className="flex gap-2">
              <button className="px-3 py-1.5 bg-foreground/10 hover:bg-foreground/20 rounded text-xs font-medium text-foreground transition-colors">
                Voir les avantages
              </button>
              <button className="px-3 py-1.5 bg-foreground/10 hover:bg-foreground/20 rounded text-xs font-medium text-foreground transition-colors">
                Boutique
              </button>
            </div>
          </div>

          <div className="mx-4 h-px bg-border/50" />

          {/* Actions */}
          <div className="px-4 py-3 space-y-0.5">
            <button
              onClick={() => { onClose(); onOpenSettings(); }}
              className="w-full flex items-center gap-3 px-2 py-2 text-sm text-foreground hover:bg-nexus-darker rounded-md transition-colors"
            >
              <Edit className="w-4 h-4 text-muted-foreground" />
              Modifier le profil
            </button>
            <button className="w-full flex items-center gap-3 px-2 py-2 text-sm text-foreground hover:bg-nexus-darker rounded-md transition-colors">
              <Eye className="w-4 h-4 text-muted-foreground" />
              Invisible
            </button>
            <button
              onClick={async () => { await logout(); onClose(); }}
              className="w-full flex items-center gap-3 px-2 py-2 text-sm text-foreground hover:bg-nexus-darker rounded-md transition-colors"
            >
              <LogOut className="w-4 h-4 text-muted-foreground" />
              Changer de compte
            </button>
            <button
              onClick={() => {
                navigator.clipboard.writeText(userId);
                toast.success('ID copié !');
              }}
              className="w-full flex items-center gap-3 px-2 py-2 text-sm text-foreground hover:bg-nexus-darker rounded-md transition-colors"
            >
              <Copy className="w-4 h-4 text-muted-foreground" />
              Copier l'identifiant
            </button>
          </div>
        </div>
      </div>
    </>
  );
};

export default UserProfilePanel;
