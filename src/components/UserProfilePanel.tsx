import { cssUrl } from '@/lib/safeUrl';
import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Edit, LogOut, Copy, Server, X, Link2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useApp } from '@/contexts/AppContext';
import { supabase } from '@/lib/supabase';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { ActivityLine, ProfileBadges } from '@/components/dm/ProfileExtras';
import { parseStoredLinks, safeAccent, linkHost, type RichProfile } from '@/lib/profileLinks';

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

  const profile = currentUserProfile as RichProfile | null;
  const accent = safeAccent(profile?.accent_color);
  const links = parseStoredLinks(profile?.links);
  const displayName = profile?.username ?? user?.username ?? 'User';
  const discriminator = profile?.discriminator ?? '0000';
  const userId = user?.id ?? '';
  const status = profile?.status ?? 'online';

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const statusColors: Record<string, string> = {
    online: 'bg-nexus-green',
    idle: 'bg-nexus-yellow',
    dnd: 'bg-nexus-red',
    offline: 'bg-muted-foreground',
  };

  const actionClass = 'w-full flex items-center gap-3 px-3 py-2.5 text-sm text-foreground hover:bg-primary/10 hover:text-primary rounded-xl transition-colors nexus-press group';

  // Rendered in a portal on <body>: inside the sidebar the fixed panel was clipped and painted under the chat card.
  const ui = (
    <>
      {/* Overlay */}
      <div
        aria-hidden
        className={`fixed inset-0 z-[999] bg-black/60 backdrop-blur-sm transition-opacity duration-300 ${isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={onClose}
      />

      {/* Panel */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Your profile"
        aria-hidden={!isOpen}
        className={`fixed top-3 left-3 bottom-3 z-[1000] w-[340px] max-w-[calc(100vw-1.5rem)] bg-popover/95 backdrop-blur-xl border border-border rounded-[1.25rem] shadow-[0_24px_60px_-12px_hsl(232_60%_2%/0.9),0_0_40px_-12px_hsl(var(--primary)/0.3)] overflow-hidden transition-all duration-300 ease-out ${
          isOpen ? 'translate-x-0 opacity-100' : '-translate-x-[110%] opacity-0 pointer-events-none'
        }`}
        onClick={e => e.stopPropagation()}
      >
        <div className="h-full overflow-y-auto">
          {/* Banner */}
          <div
            className="h-[120px] relative nexus-grain"
            style={{
              background: cssUrl(profile?.banner_url)
                ? `${cssUrl(profile?.banner_url)} center/cover`
                : accent
                  ? `linear-gradient(135deg, ${accent}, ${accent}66)`
                  : 'linear-gradient(135deg, hsl(var(--primary) / 0.9), hsl(var(--nexus-violet) / 0.85))',
            }}
          >
            {accent && <span aria-hidden className="absolute inset-x-0 bottom-0 h-1" style={{ background: accent }} />}
            <button
              onClick={onClose}
              aria-label="Close profile"
              className="absolute top-2.5 right-2.5 z-10 w-8 h-8 rounded-full bg-black/40 backdrop-blur text-white/90 hover:bg-black/60 flex items-center justify-center transition-colors nexus-press"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Avatar */}
          <div className="px-4 -mt-10 relative z-10">
            <div className="relative inline-block">
              {profile?.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt={displayName}
                  className="w-20 h-20 rounded-full object-cover border-[5px] border-popover nexus-glow-sm"
                />
              ) : (
                <div
                  className="w-20 h-20 rounded-full flex items-center justify-center text-2xl font-display font-bold text-primary-foreground border-[5px] border-popover nexus-glow-sm"
                  style={{ background: getAvatarColor(userId) }}
                >
                  {getInitials(displayName)}
                </div>
              )}
              <div
                className={`absolute bottom-1 right-1 w-5 h-5 rounded-full border-[3px] border-popover ${statusColors[status]}`}
              />
            </div>
          </div>

          {/* User info */}
          <div className="px-4 pt-2 pb-3">
            <h3 className="text-xl font-display font-bold text-foreground">{displayName}</h3>
            <p className="nexus-mono text-xs text-muted-foreground">
              {displayName}#{discriminator}
            </p>
            {profile?.pronouns && (
              <p className="text-xs text-muted-foreground mt-0.5">{profile.pronouns}</p>
            )}
            <ActivityLine activity={profile?.activity} className="mt-0.5 !text-xs" />
            <ProfileBadges badges={profile?.badges} className="mt-2" />
          </div>

          {/* Custom status */}
          {profile?.custom_status && (
            <div className="mx-4 mb-3 px-3 py-2 bg-nexus-raised border border-border rounded-xl">
              <p className="text-sm text-foreground">{profile.custom_status}</p>
            </div>
          )}

          <div className="mx-4 h-px bg-border" />

          {/* About me */}
          {profile?.bio && (
            <>
              <div className="px-4 py-3">
                <h4 className="nexus-tag mb-1">About me</h4>
                <p className="text-sm text-foreground leading-relaxed">{profile.bio}</p>
              </div>
              <div className="mx-4 h-px bg-border" />
            </>
          )}

          {links.length > 0 && (
            <>
              <div className="px-4 py-3">
                <h4 className="nexus-tag mb-1.5">Links</h4>
                <ul className="flex flex-wrap gap-1.5">
                  {links.map(l => (
                    <li key={l.url} className="max-w-full">
                      <a
                        href={l.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        title={linkHost(l.url)}
                        className="inline-flex items-center gap-1 max-w-full px-2 py-1 rounded-md border bg-nexus-raised text-xs text-foreground hover:text-primary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        style={{ borderColor: accent ? `${accent}88` : undefined }}
                      >
                        <Link2 className="w-3 h-3 flex-shrink-0" />
                        <span className="truncate">{l.label}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mx-4 h-px bg-border" />
            </>
          )}

          {/* Member since */}
          <div className="px-4 py-3">
            <h4 className="nexus-tag mb-1">Member since</h4>
            <p className="nexus-mono text-sm text-foreground">
              {profile?.created_at
                ? format(new Date(profile.created_at), 'd MMM yyyy')
                : '—'}
            </p>
          </div>

          <div className="mx-4 h-px bg-border" />

          {/* Server count */}
          <div className="px-4 py-3 flex items-center gap-2">
            <Server className="w-4 h-4 text-nexus-violet" />
            <span className="text-sm text-foreground">
              Member of <span className="nexus-mono text-primary">{serverCount}</span> {serverCount === 1 ? 'server' : 'servers'}
            </span>
          </div>

          <div className="mx-4 h-px bg-border" />

          {/* Actions */}
          <div className="p-3 space-y-0.5">
            <button
              onClick={() => { onClose(); onOpenSettings(); }}
              className={actionClass}
            >
              <Edit className="w-4 h-4 text-muted-foreground group-hover:text-primary" />
              Edit profile
            </button>
            <button
              onClick={async () => { await logout(); onClose(); }}
              className={actionClass}
            >
              <LogOut className="w-4 h-4 text-muted-foreground group-hover:text-primary" />
              Switch account
            </button>
            <button
              onClick={() => {
                navigator.clipboard.writeText(userId);
                toast.success('ID copied!');
              }}
              className={actionClass}
            >
              <Copy className="w-4 h-4 text-muted-foreground group-hover:text-primary" />
              Copy user ID
            </button>
          </div>
        </div>
      </div>
    </>
  );
  return typeof document === 'undefined' ? ui : createPortal(ui, document.body);
};

export default UserProfilePanel;
