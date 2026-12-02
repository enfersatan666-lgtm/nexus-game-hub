import React from 'react';
import { MessageSquare, PhoneCall, PhoneOff, Volume2 } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

const NO_CONNECT = 'You do not have permission to connect to this channel';

/** Hover / focus / touch visibility shared by the row actions (always visible when the pointer cannot hover). */
const REVEAL = 'opacity-0 pointer-events-none group-hover/vrow:opacity-100 group-hover/vrow:pointer-events-auto group-focus-within/vrow:opacity-100 group-focus-within/vrow:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto';

const iconBtn = 'relative w-6 h-6 rounded-md flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary disabled:opacity-40 disabled:cursor-not-allowed';

interface VoiceRowActionsProps {
  channelName: string;
  connected: boolean;
  canConnect: boolean;
  unread: number;
  mentions: number;
  /** Leaves extra room on the right (e.g. for the manage gear). */
  offsetClass?: string;
  onToggleVoice: () => void;
  onOpenChat: () => void;
}

/** Two labelled icon buttons on the right of a voice row: join / leave the call, and open its text chat without joining. */
export const VoiceRowActions: React.FC<VoiceRowActionsProps> = ({
  channelName, connected, canConnect, unread, mentions, offsetClass = 'right-1.5', onToggleVoice, onOpenChat,
}) => {
  const blocked = !connected && !canConnect;
  const voiceLabel = connected ? 'Leave voice' : 'Join voice';
  const badge = mentions > 0 ? mentions : unread;
  return (
    <TooltipProvider delayDuration={300}>
      <div
        className={`absolute ${offsetClass} top-1/2 -translate-y-1/2 flex items-center gap-0.5 rounded-md bg-nexus-darkest/95 px-0.5 transition-opacity ${REVEAL}`}
        data-testid={`voice-row-actions-${channelName}`}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onOpenChat}
              aria-label="Open text chat"
              className={`${iconBtn} text-muted-foreground hover:text-primary hover:bg-primary/10`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              {badge > 0 && (
                <span
                  className={`absolute -top-1 -right-1 min-w-3.5 h-3.5 px-0.5 rounded-full flex items-center justify-center nexus-mono text-[9px] font-semibold ${mentions > 0 ? 'bg-nexus-red text-white' : 'bg-primary text-primary-foreground'}`}
                  aria-label={`${badge > 99 ? 'More than 99' : badge} unread`}
                >
                  {badge > 99 ? '99+' : badge}
                </span>
              )}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">Open text chat</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onToggleVoice}
              disabled={blocked}
              aria-label={voiceLabel}
              className={`${iconBtn} ${connected ? 'text-nexus-red hover:bg-nexus-red/10' : 'text-muted-foreground hover:text-primary hover:bg-primary/10'}`}
            >
              {connected ? <PhoneOff className="w-3.5 h-3.5" /> : <PhoneCall className="w-3.5 h-3.5" />}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">{blocked ? NO_CONNECT : voiceLabel}</TooltipContent>
        </Tooltip>
      </div>
    </TooltipProvider>
  );
};

interface VoiceChannelBannerProps {
  count: number;
  connectedHere: boolean;
  canConnect: boolean;
  onJoin: () => void;
  onReturn: () => void;
  onLeave: () => void;
}

const bannerBtn = 'h-7 px-3 rounded-md text-xs font-medium transition-colors nexus-press focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary';

/** Slim strip under the header of a voice channel's text chat. */
export const VoiceChannelBanner: React.FC<VoiceChannelBannerProps> = ({ count, connectedHere, canConnect, onJoin, onReturn, onLeave }) => (
  <div
    role="region"
    aria-label="Voice channel"
    data-testid="voice-banner"
    className="flex items-center gap-2 px-4 py-1.5 border-b border-border bg-nexus-raised/40 flex-shrink-0"
  >
    <Volume2 className="w-4 h-4 text-primary flex-shrink-0" aria-hidden="true" />
    {connectedHere ? (
      <>
        <span className="text-xs text-foreground flex-1 min-w-0 truncate">You are in this call</span>
        <button type="button" onClick={onReturn} className={`${bannerBtn} bg-primary text-primary-foreground hover:bg-primary/90`}>Return to call</button>
        <button type="button" onClick={onLeave} className={`${bannerBtn} border border-destructive/50 bg-destructive/15 text-destructive hover:bg-destructive hover:text-destructive-foreground`}>Leave</button>
      </>
    ) : (
      <>
        <span className="text-xs text-muted-foreground flex-1 min-w-0 truncate">Voice channel — {count} in call</span>
        <TooltipProvider delayDuration={300}>
          <Tooltip>
            <TooltipTrigger asChild>
              {/* span wrapper: a disabled button does not fire pointer events, so the tooltip would never show */}
              <span tabIndex={canConnect ? -1 : 0} className="inline-flex">
                <button
                  type="button"
                  onClick={onJoin}
                  disabled={!canConnect}
                  className={`${bannerBtn} bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed`}
                >
                  Join voice
                </button>
              </span>
            </TooltipTrigger>
            {!canConnect && <TooltipContent side="bottom">{NO_CONNECT}</TooltipContent>}
          </Tooltip>
        </TooltipProvider>
      </>
    )}
  </div>
);

interface VoiceViewToggleProps {
  view: 'call' | 'chat';
  onChange: (v: 'call' | 'chat') => void;
  unread: boolean;
}

/** Segmented Call / Chat switch shown while connected to the selected voice channel. */
export const VoiceViewToggle: React.FC<VoiceViewToggleProps> = ({ view, onChange, unread }) => {
  const seg = (active: boolean) =>
    `relative h-7 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary ${active ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground'}`;
  return (
    <div role="group" aria-label="Call or chat view" className="flex items-center rounded-md border border-border overflow-hidden flex-shrink-0">
      <button type="button" aria-pressed={view === 'call'} onClick={() => onChange('call')} className={seg(view === 'call')}>Call</button>
      <button type="button" aria-pressed={view === 'chat'} onClick={() => onChange('chat')} className={seg(view === 'chat')}>
        Chat
        {unread && view !== 'chat' && (
          <>
            <span aria-hidden className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-nexus-red" />
            <span className="sr-only">(unread messages)</span>
          </>
        )}
      </button>
    </div>
  );
};
