import React, { useState } from 'react';
import { Plus, Users, PanelLeft } from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { useServers } from '@/hooks/useServers';
import { useInitialSetup } from '@/hooks/useInitialSetup';
import { useAuth } from '@/contexts/AuthContext';
import { useDMConversations } from '@/hooks/useDirectMessages';
import { useFriends } from '@/hooks/useFriends';
import { useUnread } from '@/hooks/useUnread';
import NexusLogo from './NexusLogo';
import CreateServerModal from './CreateServerModal';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';
import { getInitials, getAvatarColor } from '@/data/mockData';

interface ServerSidebarProps {
  onOpenSettings: () => void;
  /** Small screens only: toggles the channel drawer. */
  onToggleChannels?: () => void;
  channelsOpen?: boolean;
}

/** Shared styles for a rail item (44px squircle). */
const itemBase =
  'relative w-11 h-11 flex items-center justify-center overflow-hidden rounded-[14px] border transition-all duration-200 ease-out nexus-press';
const itemIdle =
  'bg-nexus-raised border-border text-muted-foreground hover:text-primary hover:border-primary/50 hover:rounded-[18px] hover:shadow-[0_0_14px_hsl(var(--primary)/0.25)]';
const itemActive =
  'bg-primary/15 border-primary/70 text-primary rounded-[18px] nexus-glow-sm';

const Pill: React.FC<{ active: boolean }> = ({ active }) => (
  <span
    aria-hidden
    className={`nexus-pill -left-3 ${active ? 'h-8 opacity-100' : 'h-0 opacity-0 group-hover:h-4 group-hover:opacity-70'}`}
  />
);

const Badge: React.FC<{ count: number }> = ({ count }) => (
  <span className="absolute -bottom-0.5 -right-0.5 min-w-4 h-4 px-1 bg-nexus-red rounded-full flex items-center justify-center nexus-mono text-[9px] font-semibold text-white border-2 border-nexus-darkest animate-nexus-pop">
    {count > 99 ? '99+' : count > 9 ? '9+' : count}
  </span>
);

const ServerSidebar: React.FC<ServerSidebarProps> = ({ onOpenSettings, onToggleChannels, channelsOpen }) => {
  const { selectedServerId, setSelectedServer, appView, setAppView, currentUserProfile } = useApp();
  const { user } = useAuth();
  const { servers, loading, createServer, refetch: refetchServers } = useServers();
  const { totalMentions } = useUnread(appView === 'channels' ? selectedServerId : null);
  const { totalUnread: dmUnread } = useDMConversations();
  const { pendingRequests } = useFriends();
  const [showCreate, setShowCreate] = useState(false);

  useInitialSetup(servers, loading, createServer);

  const friendPendingCount = pendingRequests.incoming.length;

  return (
    <nav
      aria-label="Servers"
      className="nexus-panel nexus-panel-enter w-[68px] min-w-[68px] flex flex-col items-center py-3 gap-2.5 !overflow-visible"
    >
      {/* Home / DMs */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={() => setAppView('dms')}
            aria-label="Direct Messages"
            aria-current={appView === 'dms' ? 'page' : undefined}
            className="group relative rounded-[14px] nexus-press"
          >
            <Pill active={appView === 'dms'} />
            <div className={`transition-all duration-200 rounded-[14px] ${appView === 'dms' ? 'nexus-glow' : 'opacity-80 group-hover:opacity-100 group-hover:nexus-glow-sm'}`}>
              <NexusLogo size={44} />
            </div>
            {dmUnread > 0 && <Badge count={dmUnread} />}
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Direct Messages</TooltipContent>
      </Tooltip>

      {/* Friends */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={() => setAppView('friends')}
            aria-label="Friends"
            aria-current={appView === 'friends' ? 'page' : undefined}
            className="group relative rounded-[14px]"
          >
            <Pill active={appView === 'friends'} />
            <div className={`${itemBase} ${appView === 'friends' ? itemActive : itemIdle}`}>
              <Users className="w-5 h-5" />
            </div>
            {friendPendingCount > 0 && <Badge count={friendPendingCount} />}
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Friends</TooltipContent>
      </Tooltip>

      <div className="w-6 h-px bg-gradient-to-r from-transparent via-border to-transparent my-0.5" />

      {/* Server icons */}
      <div className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-visible flex flex-col items-center gap-2.5 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="w-11 h-11 rounded-[14px] flex-shrink-0" />
          ))
        ) : (
          servers.map((server, idx) => {
            const isActive = appView === 'channels' && selectedServerId === server.id;
            return (
              <Tooltip key={server.id}>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setSelectedServer(server.id)}
                    aria-label={server.name}
                    aria-current={isActive ? 'page' : undefined}
                    className="relative group flex-shrink-0 rounded-[14px] animate-nexus-pop"
                    style={{ animationDelay: `${Math.min(idx, 8) * 40}ms`, animationFillMode: 'backwards' }}
                  >
                    <Pill active={isActive} />
                    {server.icon_url ? (
                      <img
                        src={server.icon_url}
                        alt=""
                        className={`w-11 h-11 object-cover border transition-all duration-200 nexus-press ${isActive ? 'rounded-[18px] border-primary/70 nexus-glow-sm' : 'rounded-[14px] border-border group-hover:rounded-[18px] group-hover:border-primary/50'}`}
                      />
                    ) : (
                      <div className={`${itemBase} font-display font-semibold text-sm ${isActive ? itemActive : itemIdle}`}>
                        {getInitials(server.name)}
                      </div>
                    )}
                    {isActive && totalMentions > 0 && <Badge count={totalMentions} />}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">{server.name}</TooltipContent>
              </Tooltip>
            );
          })
        )}
      </div>

      {/* Add server */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={() => setShowCreate(true)}
            aria-label="Add a server"
            className={`${itemBase} border-dashed border-border/80 bg-transparent text-primary/80 hover:text-primary hover:border-primary hover:border-solid hover:bg-primary/10 hover:rounded-[18px] hover:shadow-[0_0_14px_hsl(var(--primary)/0.25)] flex-shrink-0`}
          >
            <Plus className="w-5 h-5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Add a server</TooltipContent>
      </Tooltip>

      {/* Small screens: channel drawer toggle */}
      {onToggleChannels && appView === 'channels' && (
        <button
          onClick={onToggleChannels}
          aria-label="Toggle channels"
          aria-pressed={channelsOpen}
          className={`lg:hidden ${itemBase} ${channelsOpen ? itemActive : itemIdle} flex-shrink-0`}
        >
          <PanelLeft className="w-5 h-5" />
        </button>
      )}

      {/* User avatar -> settings */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={onOpenSettings}
            aria-label="User settings"
            className="relative w-11 h-11 rounded-full overflow-hidden border border-border hover:border-nexus-violet/70 hover:shadow-[0_0_14px_hsl(var(--nexus-violet)/0.35)] transition-all duration-200 nexus-press flex-shrink-0"
          >
            {currentUserProfile?.avatar_url ? (
              <img src={currentUserProfile.avatar_url} alt="" className="w-full h-full object-cover" />
            ) : (
              <div
                className="w-full h-full flex items-center justify-center text-sm font-bold text-primary-foreground"
                style={{ background: getAvatarColor(user?.id ?? '') }}
              >
                {getInitials(currentUserProfile?.username ?? user?.username ?? '?')}
              </div>
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">User settings</TooltipContent>
      </Tooltip>

      <CreateServerModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        createServer={createServer}
        refetchServers={refetchServers}
      />
    </nav>
  );
};

export default ServerSidebar;
