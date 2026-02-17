import React from 'react';
import { Plus, Compass, MessageCircle } from 'lucide-react';
import { servers } from '@/data/mockData';
import { useApp } from '@/contexts/AppContext';
import NexusLogo from './NexusLogo';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const ServerSidebar: React.FC = () => {
  const { activeServerId, setActiveServer } = useApp();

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
      {servers.map(server => {
        const isActive = activeServerId === server.id;
        return (
          <Tooltip key={server.id}>
            <TooltipTrigger asChild>
              <button
                onClick={() => setActiveServer(server.id)}
                className="relative group"
              >
                {/* Active indicator */}
                <div className={`absolute -left-3 top-1/2 -translate-y-1/2 w-1 rounded-r-full bg-foreground transition-all duration-200 ${isActive ? 'h-10' : 'h-0 group-hover:h-5'}`} />
                <div
                  className={`w-12 h-12 flex items-center justify-center font-bold text-lg transition-all duration-200 ${isActive ? 'rounded-2xl bg-primary text-primary-foreground nexus-glow-sm' : 'rounded-[24px] bg-nexus-darker text-muted-foreground hover:rounded-2xl hover:bg-primary hover:text-primary-foreground'}`}
                >
                  {server.icon}
                </div>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">{server.name}</TooltipContent>
          </Tooltip>
        );
      })}

      <div className="w-8 h-0.5 rounded-full bg-border my-1" />

      {/* Add server */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button className="w-12 h-12 rounded-[24px] bg-nexus-darker flex items-center justify-center text-nexus-green hover:rounded-2xl hover:bg-nexus-green hover:text-primary-foreground transition-all duration-200">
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
    </div>
  );
};

export default ServerSidebar;
