import React from 'react';
import { Phone, PhoneOff } from 'lucide-react';
import UserAvatar from '@/components/UserAvatar';
import { RING_TTL_MS, type RingMessage } from '@/lib/webrtc/dmCall';

interface Props {
  ring: RingMessage;
  onAccept: () => void;
  onDecline: () => void;
}

/** Incoming private call banner (rendered through sonner so it shows on every screen). Auto-dismissed after 30 s by the toast duration. */
export const IncomingCallToast: React.FC<Props> = ({ ring, onAccept, onDecline }) => {
  const who = ring.from.username;
  const text = ring.kind === 'group' ? `${who} is calling ${ring.groupName ?? 'your group'}` : `${who} is calling you`;
  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      aria-label={text}
      className="w-[344px] max-w-[calc(100vw-2rem)] rounded-xl border border-primary/50 bg-popover text-popover-foreground shadow-lg nexus-glow-sm overflow-hidden"
    >
      <div className="flex items-center gap-3 p-3">
        <div className="relative flex-shrink-0">
          <UserAvatar profile={{ id: ring.from.id, username: who, avatar_url: ring.from.avatarUrl }} size={44} />
          <span aria-hidden className="absolute inset-0 rounded-full ring-2 ring-primary/70 animate-ping" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground truncate">{text}</p>
          <p className="text-[11px] text-muted-foreground">Private voice call</p>
        </div>
      </div>
      <div className="flex gap-2 px-3 pb-3">
        <button
          type="button"
          onClick={onAccept}
          className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-lg bg-nexus-green/90 hover:bg-nexus-green text-white text-xs font-semibold transition-colors nexus-press focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Phone className="w-4 h-4" /> Accept
        </button>
        <button
          type="button"
          onClick={onDecline}
          className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-destructive/50 bg-destructive/15 hover:bg-destructive text-destructive hover:text-destructive-foreground text-xs font-semibold transition-colors nexus-press focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <PhoneOff className="w-4 h-4" /> Decline
        </button>
      </div>
      <div className="h-0.5 bg-border" aria-hidden>
        <div className="h-full bg-primary origin-left" style={{ animation: `nexus-ring-countdown ${RING_TTL_MS}ms linear forwards` }} />
      </div>
      <style>{'@keyframes nexus-ring-countdown{from{transform:scaleX(1)}to{transform:scaleX(0)}}@media (prefers-reduced-motion:reduce){.animate-ping{animation:none}}'}</style>
    </div>
  );
};
