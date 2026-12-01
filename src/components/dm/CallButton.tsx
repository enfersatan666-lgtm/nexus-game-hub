import React, { useState } from 'react';
import { Phone, PhoneCall } from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { useVoiceSession } from '@/components/voice/useVoiceSession';
import { callRoomId } from '@/lib/webrtc/dmCall';
import { startCall, type CallTarget } from './callActions';

/** Header button of a DM / group conversation: starts a private voice call (disabled while already in that call). */
export const CallButton: React.FC<{ target: CallTarget }> = ({ target }) => {
  const { user } = useAuth();
  const { currentUserProfile, activeVoiceChannelId, setActiveVoiceChannel } = useApp();
  const s = useVoiceSession();
  const [starting, setStarting] = useState(false);
  const inCall = s.channelId === callRoomId(target.conversationId);
  if (!user) return null;

  const handle = async () => {
    if (inCall || starting) return;
    setStarting(true);
    try {
      await startCall(
        target,
        { id: user.id, username: currentUserProfile?.username ?? user.username, avatarUrl: currentUserProfile?.avatar_url ?? user.avatarUrl ?? null },
        !!activeVoiceChannelId,
        () => setActiveVoiceChannel(null),
      );
    } finally {
      setStarting(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handle()}
      disabled={inCall || starting || target.targets.length === 0}
      aria-label={inCall ? 'In call' : 'Start voice call'}
      title={inCall ? 'You are in this call' : 'Start voice call'}
      className={`ml-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium transition-colors nexus-press focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed ${
        inCall ? 'border-primary/50 text-primary bg-primary/10' : 'border-border text-muted-foreground hover:text-primary hover:border-primary/50 disabled:opacity-40'
      }`}
    >
      {inCall ? <PhoneCall className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
      <span className="hidden sm:inline">{inCall ? 'In call' : 'Call'}</span>
    </button>
  );
};
