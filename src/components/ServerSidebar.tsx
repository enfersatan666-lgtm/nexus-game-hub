import React, { useState } from 'react';
import { Plus, Compass, Users, MessageCircle, Settings } from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { useServers } from '@/hooks/useServers';
import { useInitialSetup } from '@/hooks/useInitialSetup';
import { useAuth } from '@/contexts/AuthContext';
import { useDMConversations } from '@/hooks/useDirectMessages';
import { useFriends } from '@/hooks/useFriends';
import NexusLogo from './NexusLogo';
import CreateServerModal from './CreateServerModal';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';
import { getInitials, getAvatarColor } from '@/data/mockData';

interface ServerSidebarProps {
  onOpenSettings: () => void;
}

const ServerSidebar: React.FC<ServerSidebarProps> = ({ onOpenSettings }) => {
  const { selectedServerId, setSelectedServer, appView, setAppView, currentUserProfile } = useApp();
  const { user } = useAuth();
  const { servers, loading, createServer } = useServers();
  const { totalUnread: dmUnread } = useDMConversations();
  const { pendingRequests } = useFriends();
  const [showCreate, setShowCreate] = useState(false);

  useInitialSetup(servers, loading, createServer);

  const friendPendingCount = pendingRequests.incoming.length;

  return (
    <div className="w-[72px] min-w-[72px] bg-nexus-darkest flex flex-col items-center py-3 gap-2 overflow-y-auto">
      {/* Home / DMs */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={() => setAppView('dms')}
            className={`group relative mb-0 transition-all duration-200 ${appView === 'dms' ? 'rounded-2xl' : 'rounded-[24px] hover:rounded-2xl'}`}
          >
            <div className={`absolute -left-3 top-1/2 -translate-y-1/2 w-1 rounded-r-full bg-foreground transition-all duration-200 ${appView === 'dms' ? 'h-10' : 'h-0 group-hover:h-5'}`} />
            <div className={`w-12 h-12 flex items-center justify-center transition-all duration-200 ${
              appView === 'dms'
                ? 'rounded-2xl bg-primary text-primary-foreground nexus-glow-sm'
                : 'rounded-[24px] bg-nexus-darker text-muted-foreground hover:rounded-2xl hover:bg-primary hover:text-primary-foreground'
            }`}>
              <NexusLogo size={30} />
              {dmUnread > 0 && (
                <div className="absolute -bottom-1 -right-1 w-4 h-4 bg-nexus-red rounded-full flex items-center justify-center text-[9px] font-bold text-white border border-nexus-darkest">
                  {dmUnread > 9 ? '9+' : dmUnread}
                </div>
              )}
            </div>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Direct Messages</TooltipContent>
      </Tooltip>

      {/* Friends */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={() => setAppView('friends')}
            className="group relative"
          >
            <div className={`absolute -left-3 top-1/2 -translate-y-1/2 w-1 rounded-r-full bg-foreground transition-all duration-200 ${appView === 'friends' ? 'h-10' : 'h-0 group-hover:h-5'}`} />
            <div className={`w-12 h-12 flex items-center justify-center transition-all duration-200 ${
              appView === 'friends'
                ? 'rounded-2xl bg-primary text-primary-foreground nexus-glow-sm'
                : 'rounded-[24px] bg-nexus-darker text-muted-foreground hover:rounded-2xl hover:bg-primary hover:text-primary-foreground'
            }`}>
              <Users className="w-5 h-5" />
              {friendPendingCount > 0 && (
                <div className="absolute -bottom-1 -right-1 w-4 h-4 bg-nexus-red rounded-full flex items-center justify-center text-[9px] font-bold text-white border border-nexus-darkest">
                  {friendPendingCount}
                </div>
              )}
            </div>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Friends</TooltipContent>
      </Tooltip>

      <div className="w-8 h-0.5 rounded-full bg-border mb-1" />

      {/* Server icons */}
      {loading ? (
        Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="w-12 h-12 rounded-[24px]" />
        ))
      ) : (
        servers.map(server => {
          const isActive = appView === 'channels' && selectedServerId === server.id;
          return (
            <Tooltip key={server.id}>
              <TooltipTrigger asChild>
                <button
                  onClick={() => setSelectedServer(server.id)}
                  className="relative group"
                >
                  <div className={`absolute -left-3 top-1/2 -translate-y-1/2 w-1 rounded-r-full bg-foreground transition-all duration-200 ${isActive ? 'h-10' : 'h-0 group-hover:h-5'}`} />
                  {server.icon_url ? (
                    <img
                      src={server.icon_url}
                      alt={server.name}
                      className={`w-12 h-12 object-cover transition-all duration-200 ${isActive ? 'rounded-2xl nexus-glow-sm' : 'rounded-[24px] hover:rounded-2xl'}`}
                    />
                  ) : (
                    <div
                      className={`w-12 h-12 flex items-center justify-center font-bold text-lg transition-all duration-200 ${isActive ? 'rounded-2xl bg-primary text-primary-foreground nexus-glow-sm' : 'rounded-[24px] bg-nexus-darker text-muted-foreground hover:rounded-2xl hover:bg-primary hover:text-primary-foreground'}`}
                    >
                      {getInitials(server.name)}
                    </div>
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">{server.name}</TooltipContent>
            </Tooltip>
          );
        })
      )}

      <div className="w-8 h-0.5 rounded-full bg-border my-1" />

      {/* Add server */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={() => setShowCreate(true)}
            className="w-12 h-12 rounded-[24px] bg-nexus-darker flex items-center justify-center text-nexus-green hover:rounded-2xl hover:bg-nexus-green hover:text-primary-foreground transition-all duration-200"
          >
            <Plus className="w-5 h-5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Add a Server</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <button className="w-12 h-12 rounded-[24px] bg-nexus-darker flex items-center justify-center text-nexus-green hover:rounded-2xl hover:bg-nexus-green hover:text-primary-foreground transition-all duration-200">
            <Compass className="w-5 h-5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Explore Servers</TooltipContent>
      </Tooltip>

      {/* Spacer */}
      <div className="flex-1" />

      {/* User avatar + settings button at bottom */}
      <div className="flex flex-col items-center gap-2 mt-auto">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={onOpenSettings}
              className="w-12 h-12 rounded-[24px] bg-nexus-darker flex items-center justify-center text-muted-foreground hover:rounded-2xl hover:bg-nexus-light/30 hover:text-foreground transition-all duration-200 overflow-hidden"
            >
              {currentUserProfile?.avatar_url ? (
                <img src={currentUserProfile.avatar_url} alt="me" className="w-full h-full object-cover" />
              ) : (
                <div
                  className="w-full h-full rounded-[24px] flex items-center justify-center text-sm font-bold text-primary-foreground"
                  style={{ background: getAvatarColor(user?.id ?? '') }}
                >
                  {getInitials(currentUserProfile?.username ?? user?.username ?? '?')}
                </div>
              )}
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">User Settings</TooltipContent>
        </Tooltip>
      </div>

      <CreateServerModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        createServer={createServer}
      />
    </div>
  );
};

export default ServerSidebar;
