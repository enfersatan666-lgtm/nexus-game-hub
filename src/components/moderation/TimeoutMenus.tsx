import React from 'react';
import { Clock } from 'lucide-react';
import {
  ContextMenuItem, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger,
} from '@/components/ui/context-menu';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { timeoutMember } from '@/hooks/useModeration';
import { TIMEOUT_OPTIONS } from './moderationUtils';

interface Props {
  serverId: string;
  userId: string;
  username: string;
  timedOut: boolean;
}

/** "Timeout" submenu for a ContextMenu (member sidebar). */
export const TimeoutContextSub: React.FC<Props> = ({ serverId, userId, timedOut }) => (
  <ContextMenuSub>
    <ContextMenuSubTrigger>Timeout</ContextMenuSubTrigger>
    <ContextMenuSubContent className="bg-nexus-darkest border-border/50">
      {TIMEOUT_OPTIONS.map(o => (
        <ContextMenuItem key={o.minutes} onSelect={() => { void timeoutMember(serverId, userId, o.minutes); }}>
          {o.label}
        </ContextMenuItem>
      ))}
      {timedOut && (
        <ContextMenuItem onSelect={() => { void timeoutMember(serverId, userId, 0); }}>Remove timeout</ContextMenuItem>
      )}
    </ContextMenuSubContent>
  </ContextMenuSub>
);

/** "Timeout" dropdown button for the Members tab. */
export const TimeoutDropdown: React.FC<Props> = ({ serverId, userId, username, timedOut }) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button
        aria-label={`Timeout ${username}`}
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-nexus-yellow transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
      >
        <Clock className="w-3.5 h-3.5" /> Timeout
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="bg-nexus-darkest border-border/50">
      <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">Timeout {username}</DropdownMenuLabel>
      {TIMEOUT_OPTIONS.map(o => (
        <DropdownMenuItem key={o.minutes} onSelect={() => { void timeoutMember(serverId, userId, o.minutes); }}>{o.label}</DropdownMenuItem>
      ))}
      {timedOut && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => { void timeoutMember(serverId, userId, 0); }}>Remove timeout</DropdownMenuItem>
        </>
      )}
    </DropdownMenuContent>
  </DropdownMenu>
);
