import React, { useState } from 'react';
import { Hash, Volume2, Megaphone, ChevronDown, Plus, Settings, Search, Mic, Headphones, X } from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { users, getInitials, getAvatarColor } from '@/data/mockData';
import type { Channel } from '@/data/mockData';

const ChannelIcon: React.FC<{ type: Channel['type']; className?: string }> = ({ type, className = 'w-4 h-4' }) => {
  if (type === 'voice') return <Volume2 className={className} />;
  if (type === 'announcement') return <Megaphone className={className} />;
  return <Hash className={className} />;
};

const ChannelSidebar: React.FC = () => {
  const { activeChannelId, setActiveChannel, getActiveServer } = useApp();
  const { user: authUser, logout } = useAuth();
  const server = getActiveServer();
  const [textOpen, setTextOpen] = useState(true);
  const [voiceOpen, setVoiceOpen] = useState(true);

  if (!server) return null;

  const textChannels = server.channels.filter(c => c.type === 'text' || c.type === 'announcement');
  const voiceChannels = server.channels.filter(c => c.type === 'voice');

  return (
    <div className="w-60 min-w-[240px] bg-nexus-darker flex flex-col">
      {/* Server header */}
      <button className="h-12 px-4 flex items-center justify-between border-b border-border/50 hover:bg-nexus-light/30 transition-colors">
        <span className="font-semibold text-foreground text-sm truncate">{server.name}</span>
        <ChevronDown className="w-4 h-4 text-muted-foreground" />
      </button>

      {/* Search */}
      <div className="px-2 py-2">
        <div className="flex items-center gap-2 bg-nexus-darkest rounded-md px-2 py-1.5">
          <Search className="w-3.5 h-3.5 text-muted-foreground" />
          <span className="text-xs text-muted-foreground">Search</span>
        </div>
      </div>

      {/* Channels */}
      <div className="flex-1 overflow-y-auto px-2 space-y-4">
        {/* Text channels */}
        <div>
          <button onClick={() => setTextOpen(p => !p)} className="flex items-center gap-0.5 w-full px-1 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground transition-colors">
            <ChevronDown className={`w-3 h-3 transition-transform ${textOpen ? '' : '-rotate-90'}`} />
            <span>Text Channels</span>
            <Plus className="w-3.5 h-3.5 ml-auto hover:text-foreground" />
          </button>
          {textOpen && textChannels.map(ch => {
            const active = ch.id === activeChannelId;
            return (
              <button
                key={ch.id}
                onClick={() => setActiveChannel(ch.id)}
                className={`group w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-sm transition-colors ${active ? 'bg-nexus-light text-foreground' : 'text-muted-foreground hover:bg-nexus-light/30 hover:text-secondary-foreground'}`}
              >
                <ChannelIcon type={ch.type} className="w-4 h-4 flex-shrink-0" />
                <span className="truncate">{ch.name}</span>
                {ch.mentionCount ? (
                  <span className="ml-auto bg-nexus-red text-primary-foreground text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">{ch.mentionCount}</span>
                ) : ch.unread ? (
                  <span className="ml-auto w-2 h-2 rounded-full bg-foreground" />
                ) : null}
                <Settings className="w-3.5 h-3.5 ml-auto opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground transition-opacity" />
              </button>
            );
          })}
        </div>

        {/* Voice channels */}
        <div>
          <button onClick={() => setVoiceOpen(p => !p)} className="flex items-center gap-0.5 w-full px-1 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground transition-colors">
            <ChevronDown className={`w-3 h-3 transition-transform ${voiceOpen ? '' : '-rotate-90'}`} />
            <span>Voice Channels</span>
            <Plus className="w-3.5 h-3.5 ml-auto hover:text-foreground" />
          </button>
          {voiceOpen && voiceChannels.map(ch => (
            <button
              key={ch.id}
              className="group w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-sm text-muted-foreground hover:bg-nexus-light/30 hover:text-secondary-foreground transition-colors"
            >
              <ChannelIcon type={ch.type} className="w-4 h-4 flex-shrink-0" />
              <span className="truncate">{ch.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* User panel */}
      <div className="h-[52px] bg-nexus-darkest/80 px-2 flex items-center gap-2 border-t border-border/30">
        <div className="relative">
          <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground" style={{ background: getAvatarColor(authUser?.id ?? '0') }}>
            {getInitials(authUser?.username ?? 'U')}
          </div>
          <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-nexus-darkest bg-nexus-green" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold text-foreground truncate">{authUser?.username ?? 'User'}</p>
          <p className="text-[10px] text-muted-foreground truncate">{authUser?.email ?? ''}</p>
        </div>
        <div className="flex items-center gap-1">
          <button className="p-1 text-muted-foreground hover:text-foreground transition-colors"><Mic className="w-4 h-4" /></button>
          <button className="p-1 text-muted-foreground hover:text-foreground transition-colors"><Headphones className="w-4 h-4" /></button>
          <button className="p-1 text-muted-foreground hover:text-foreground transition-colors"><Settings className="w-4 h-4" /></button>
        </div>
      </div>
    </div>
  );
};

export default ChannelSidebar;
