import React, { useState } from 'react';
import { Plus, Compass } from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { useServers } from '@/hooks/useServers';
import { useInitialSetup } from '@/hooks/useInitialSetup';
import NexusLogo from './NexusLogo';
import CreateServerModal from './CreateServerModal';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';
import { getInitials } from '@/data/mockData';

const ServerSidebar: React.FC = () => {
  const { selectedServerId, setSelectedServer } = useApp();
  const { servers, loading, createServer } = useServers();
  const [showCreate, setShowCreate] = useState(false);

  useInitialSetup(servers, loading, createServer);

  return (
    <div className="w-[72px] min-w-[72px] bg-nexus-darkest flex flex-col items-center py-3 gap-2 overflow-y-auto">
      {/* Home / DMs */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button className="group relative mb-1">
            <NexusLogo size={48} className="transition-all duration-200 group-hover:rounded-xl" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Direct Messages</TooltipContent>
      </Tooltip>

      <div className="w-8 h-0.5 rounded-full bg-border mb-1" />

      {/* Server icons */}
      {loading ? (
        Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="w-12 h-12 rounded-[24px]" />
        ))
      ) : (
        servers.map(server => {
          const isActive = selectedServerId === server.id;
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

      <CreateServerModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        createServer={createServer}
      />
    </div>
  );
};

export default ServerSidebar;
