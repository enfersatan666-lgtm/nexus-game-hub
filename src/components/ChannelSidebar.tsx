import React, { useState, useRef, useEffect } from 'react';
import {
  Hash, Volume2, Megaphone, ChevronDown, Plus, Settings, Search, Mic, Headphones,
  PhoneOff, Users, UserPlus, Trash2, Rocket, Bell, Shield, Edit, EyeOff, FolderPlus,
  ChevronRight,
} from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { useChannels } from '@/hooks/useChannels';
import { useVoicePresenceCounts, joinVoiceChannel, leaveVoiceChannel } from '@/hooks/useVoicePresence';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { Skeleton } from '@/components/ui/skeleton';
import UserProfilePanel from '@/components/UserProfilePanel';
import type { ChannelRow } from '@/types/database';

const ChannelIcon: React.FC<{ type: ChannelRow['type']; className?: string }> = ({ type, className = 'w-4 h-4' }) => {
  if (type === 'voice') return <Volume2 className={className} />;
  if (type === 'announcement') return <Megaphone className={className} />;
  return <Hash className={className} />;
};

interface ChannelSidebarProps {
  onOpenSettings?: () => void;
  onOpenServerSettings?: () => void;
}

const ChannelSidebar: React.FC<ChannelSidebarProps> = ({ onOpenSettings, onOpenServerSettings }) => {
  const { selectedServerId, selectedChannelId, setSelectedChannel, currentUserProfile, toggleMembersSidebar, activeVoiceChannelId, setActiveVoiceChannel } = useApp();
  const { user: authUser, logout } = useAuth();
  const { channels, loading, createChannel } = useChannels(selectedServerId);
  const { counts: voiceCounts } = useVoicePresenceCounts(selectedServerId);
  const [textOpen, setTextOpen] = useState(true);
  const [voiceOpen, setVoiceOpen] = useState(true);
  const [serverName, setServerName] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [profilePanelOpen, setProfilePanelOpen] = useState(false);
  const [hideMuted, setHideMuted] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Fetch server name
  React.useEffect(() => {
    if (!selectedServerId) return;
    import('@/lib/supabase').then(({ supabase }) => {
      supabase.from('servers').select('name').eq('id', selectedServerId).maybeSingle().then(({ data }) => {
        if (data) setServerName(data.name);
      });
    });
  }, [selectedServerId]);

  const textChannels = channels.filter(c => c.type === 'text' || c.type === 'announcement');
  const voiceChannels = channels.filter(c => c.type === 'voice');

  const displayName = currentUserProfile?.username ?? authUser?.username ?? 'User';
  const displayEmail = authUser?.email ?? '';
  const userId = authUser?.id ?? '0';
  const status = currentUserProfile?.status ?? 'online';
  const discriminator = currentUserProfile?.discriminator ?? '0000';

  const statusColors: Record<string, string> = {
    online: 'bg-nexus-green',
    idle: 'bg-nexus-yellow',
    dnd: 'bg-nexus-red',
    offline: 'bg-muted-foreground',
  };

  const handleJoinVoice = async (ch: ChannelRow) => {
    if (!authUser) return;
    if (activeVoiceChannelId === ch.id) {
      await leaveVoiceChannel(authUser.id);
      setActiveVoiceChannel(null);
    } else {
      await joinVoiceChannel(ch.id, authUser.id, displayName, currentUserProfile?.avatar_url ?? null);
      setActiveVoiceChannel(ch.id);
      setSelectedChannel(ch.id);
    }
  };

  // Discord-style dropdown menu items
  const dropdownItems = [
    {
      label: 'Boost de serveur',
      icon: <Rocket className="w-4 h-4 text-pink-400" />,
      onClick: () => setDropdownOpen(false),
    },
    { separator: true },
    {
      label: 'Inviter sur le serveur',
      icon: <UserPlus className="w-4 h-4" />,
      onClick: () => { setDropdownOpen(false); onOpenServerSettings?.(); },
    },
    {
      label: 'Paramètres du serveur',
      icon: <Settings className="w-4 h-4" />,
      onClick: () => { setDropdownOpen(false); onOpenServerSettings?.(); },
    },
    {
      label: 'Créer un salon',
      icon: <Hash className="w-4 h-4" />,
      onClick: () => { setDropdownOpen(false); createChannel('new-channel', 'text'); },
    },
    {
      label: 'Créer une catégorie',
      icon: <FolderPlus className="w-4 h-4" />,
      onClick: () => setDropdownOpen(false),
    },
    { separator: true },
    {
      label: 'Notifications du serveur',
      icon: <Bell className="w-4 h-4" />,
      suffix: <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />,
      onClick: () => setDropdownOpen(false),
    },
    {
      label: 'Paramètres de confidentialité',
      icon: <Shield className="w-4 h-4" />,
      suffix: <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />,
      onClick: () => setDropdownOpen(false),
    },
    { separator: true },
    {
      label: 'Modifier le profil du serveur',
      icon: <Edit className="w-4 h-4" />,
      suffix: <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />,
      onClick: () => setDropdownOpen(false),
    },
    {
      label: 'Masquer les salons muets',
      icon: <EyeOff className="w-4 h-4" />,
      toggle: true,
      toggled: hideMuted,
      onClick: () => setHideMuted(p => !p),
    },
  ];

  return (
    <>
      <div className="w-60 min-w-[240px] bg-nexus-darker flex flex-col">
        {/* Server header with dropdown */}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setDropdownOpen(p => !p)}
            className="w-full h-12 px-4 flex items-center justify-between border-b border-border/50 hover:bg-nexus-light/30 transition-colors"
          >
            <span className="font-semibold text-foreground text-sm truncate">{serverName || 'Select a Server'}</span>
            <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform duration-200 ${dropdownOpen ? 'rotate-180' : ''}`} />
          </button>

          {dropdownOpen && (
            <div className="absolute top-[52px] left-2 right-2 bg-nexus-darkest border border-border/50 rounded-lg shadow-xl z-30 py-1.5 animate-scale-in">
              {dropdownItems.map((item, i) => {
                if ('separator' in item && item.separator) {
                  return <div key={i} className="h-px bg-border/40 mx-2 my-1" />;
                }
                const menuItem = item as { label: string; icon: React.ReactNode; onClick: () => void; suffix?: React.ReactNode; toggle?: boolean; toggled?: boolean };
                return (
                  <button
                    key={i}
                    onClick={menuItem.onClick}
                    className="w-full flex items-center gap-2.5 px-2.5 py-1.5 mx-0.5 rounded text-[13px] text-muted-foreground hover:bg-primary hover:text-primary-foreground transition-colors group"
                  >
                    <span className="flex-shrink-0">{menuItem.icon}</span>
                    <span className="flex-1 text-left truncate">{menuItem.label}</span>
                    {menuItem.suffix && <span className="flex-shrink-0">{menuItem.suffix}</span>}
                    {menuItem.toggle && (
                      <div className={`w-7 h-4 rounded-full flex-shrink-0 relative transition-colors ${menuItem.toggled ? 'bg-nexus-green' : 'bg-nexus-light'}`}>
                        <div className={`w-3 h-3 bg-white rounded-full absolute top-0.5 transition-all ${menuItem.toggled ? 'right-0.5' : 'left-0.5'}`} />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Search */}
        <div className="px-2 py-2">
          <div className="flex items-center gap-2 bg-nexus-darkest rounded-md px-2 py-1.5">
            <Search className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">Search</span>
          </div>
        </div>

        {/* Channels */}
        <div className="flex-1 overflow-y-auto px-2 space-y-4">
          {loading ? (
            <div className="space-y-2 pt-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full rounded-md" />
              ))}
            </div>
          ) : (
            <>
              {/* Text channels */}
              <div>
                <button
                  onClick={() => setTextOpen(p => !p)}
                  className="flex items-center gap-0.5 w-full px-1 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground transition-colors"
                >
                  <ChevronDown className={`w-3 h-3 transition-transform ${textOpen ? '' : '-rotate-90'}`} />
                  <span>Text Channels</span>
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); createChannel('new-channel', 'text'); }}
                    className="w-3.5 h-3.5 ml-auto hover:text-foreground"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </button>
                {textOpen && textChannels.map(ch => {
                  const active = ch.id === selectedChannelId;
                  return (
                    <button
                      key={ch.id}
                      onClick={() => setSelectedChannel(ch.id)}
                      className={`group w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-sm transition-colors ${active ? 'bg-nexus-light text-foreground' : 'text-muted-foreground hover:bg-nexus-light/30 hover:text-secondary-foreground'}`}
                    >
                      <ChannelIcon type={ch.type} className="w-4 h-4 flex-shrink-0" />
                      <span className="truncate">{ch.name}</span>
                      <Settings className="w-3.5 h-3.5 ml-auto opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground transition-opacity" />
                    </button>
                  );
                })}
              </div>

              {/* Voice channels */}
              <div>
                <button
                  onClick={() => setVoiceOpen(p => !p)}
                  className="flex items-center gap-0.5 w-full px-1 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground transition-colors"
                >
                  <ChevronDown className={`w-3 h-3 transition-transform ${voiceOpen ? '' : '-rotate-90'}`} />
                  <span>Voice Channels</span>
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); createChannel('New Voice', 'voice'); }}
                    className="w-3.5 h-3.5 ml-auto hover:text-foreground"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </button>
                {voiceOpen && voiceChannels.map(ch => {
                  const isActive = activeVoiceChannelId === ch.id;
                  const count = voiceCounts[ch.id] ?? 0;
                  return (
                    <button
                      key={ch.id}
                      onClick={() => handleJoinVoice(ch)}
                      className={`group w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-sm transition-colors ${isActive ? 'bg-nexus-green/20 text-nexus-green' : 'text-muted-foreground hover:bg-nexus-light/30 hover:text-secondary-foreground'}`}
                    >
                      <ChannelIcon type={ch.type} className="w-4 h-4 flex-shrink-0" />
                      <span className="truncate flex-1 text-left">{ch.name}</span>
                      {isActive && <div className="w-2 h-2 rounded-full bg-nexus-green animate-pulse flex-shrink-0" />}
                      {count > 0 && (
                        <span className="flex items-center gap-0.5 text-[10px] text-muted-foreground">
                          <Users className="w-3 h-3" />{count}
                        </span>
                      )}
                      <span className={`text-[10px] opacity-0 group-hover:opacity-100 transition-opacity ${isActive ? 'text-nexus-red' : 'text-nexus-green'}`}>
                        {isActive ? 'Leave' : 'Join'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Voice connected banner */}
        {activeVoiceChannelId && (
          <div className="mx-2 mb-1 px-2 py-1.5 bg-nexus-green/10 border border-nexus-green/30 rounded-md flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-nexus-green animate-pulse flex-shrink-0" />
            <span className="text-[11px] text-nexus-green truncate flex-1">Voice Connected</span>
            <button
              onClick={async () => {
                if (authUser) await leaveVoiceChannel(authUser.id);
                setActiveVoiceChannel(null);
              }}
              className="text-nexus-red hover:text-destructive transition-colors flex-shrink-0"
              title="Disconnect"
            >
              <PhoneOff className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* User panel */}
        <div className="h-[52px] bg-nexus-darkest/80 px-2 flex items-center gap-2 border-t border-border/30">
          <button
            className="relative flex-shrink-0"
            onClick={() => setProfilePanelOpen(true)}
          >
            {currentUserProfile?.avatar_url ? (
              <img src={currentUserProfile.avatar_url} alt={displayName} className={`w-8 h-8 rounded-full object-cover cursor-pointer hover:opacity-80 transition-opacity ${activeVoiceChannelId ? 'ring-2 ring-nexus-green ring-offset-1 ring-offset-nexus-darkest' : ''}`} />
            ) : (
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground cursor-pointer hover:opacity-80 transition-opacity ${activeVoiceChannelId ? 'ring-2 ring-nexus-green ring-offset-1 ring-offset-nexus-darkest' : ''}`}
                style={{ background: getAvatarColor(userId) }}
              >
                {getInitials(displayName)}
              </div>
            )}
            <div className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-nexus-darkest ${statusColors[status]}`} />
          </button>
          <button
            className="flex-1 min-w-0 text-left"
            onClick={() => setProfilePanelOpen(true)}
          >
            <p className="text-xs font-semibold text-foreground truncate">{displayName}<span className="text-muted-foreground font-normal">#{discriminator}</span></p>
            <p className="text-[10px] text-muted-foreground truncate">{displayEmail}</p>
          </button>
          <div className="flex items-center gap-1">
            <button className="p-1 text-muted-foreground hover:text-foreground transition-colors"><Mic className="w-4 h-4" /></button>
            <button className="p-1 text-muted-foreground hover:text-foreground transition-colors"><Headphones className="w-4 h-4" /></button>
            <button onClick={onOpenSettings} className="p-1 text-muted-foreground hover:text-foreground transition-colors" title="User Settings">
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* User Profile Panel */}
      <UserProfilePanel
        isOpen={profilePanelOpen}
        onClose={() => setProfilePanelOpen(false)}
        onOpenSettings={() => { setProfilePanelOpen(false); onOpenSettings?.(); }}
      />
    </>
  );
};

export default ChannelSidebar;
