import React, { useMemo, useState } from 'react';
import {
  Headphones, Loader2, Mic, MicOff, MonitorOff, MonitorUp, PhoneOff, RefreshCw, TriangleAlert, Video, VideoOff, Volume2, VolumeX, X,
} from 'lucide-react';
import { ParticipantTile } from '@/components/voice/ParticipantTile';
import { useVoiceSession } from '@/components/voice/useVoiceSession';
import { voiceSession } from '@/components/voice/voiceSession';
import { useVoiceControls } from '@/components/voice/voiceControls';
import { resolvePinned } from '@/lib/webrtc';
import { callRoomId } from '@/lib/webrtc/dmCall';
import { leaveCall } from './callActions';

interface Props {
  conversationId: string;
  title: string;
  selfId: string;
}

const ctrl = (active: boolean) =>
  `w-9 h-9 rounded-full border flex items-center justify-center transition-all nexus-press focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40 ${
    active ? 'bg-destructive/15 border-destructive/50 text-destructive' : 'bg-nexus-raised border-border text-muted-foreground hover:text-primary hover:border-primary/50'
  }`;

/** Call panel docked at the top of a DM / group conversation. Renders nothing unless I am in this conversation's room. */
export const DMCallPanel: React.FC<Props> = ({ conversationId, title, selfId }) => {
  const room = callRoomId(conversationId);
  const s = useVoiceSession();
  const { deafened, toggleMute, toggleDeafen } = useVoiceControls();
  const [pinnedRaw, setPinnedRaw] = useState<string | null>(null);

  const inRoom = s.channelId === room;
  const participants = useMemo(() => (inRoom ? s.participants : []), [inRoom, s.participants]);
  const pinned = resolvePinned(pinnedRaw, participants.map(p => p.userId));
  if (!inRoom) return null;

  const micProblem = s.micStatus === 'denied' || s.micStatus === 'not-found' || s.micStatus === 'error';
  const alone = participants.length <= 1;
  const connected = s.phase !== 'connecting' && s.phase !== 'error';

  return (
    <section aria-label={`Private call with ${title}`} className="flex-shrink-0 border-b border-primary/30 bg-nexus-darkest animate-nexus-fade-in">
      <div className="flex items-center gap-2 px-4 pt-2.5">
        <Volume2 className="w-4 h-4 text-primary" aria-hidden />
        <span className="text-xs font-semibold text-foreground truncate">Call with {title}</span>
        <span className="nexus-tag !text-primary flex items-center gap-1.5 ml-auto flex-shrink-0" role="status">
          {s.phase === 'error' ? <TriangleAlert className="w-3 h-3" /> : connected
            ? <span className="w-1.5 h-1.5 rounded-full bg-primary animate-nexus-glow-pulse" />
            : <Loader2 className="w-3 h-3 animate-spin" />}
          {s.phase === 'error' ? 'Connection error' : !connected ? 'Connecting...' : alone ? 'Waiting for others...' : `${participants.length} in call`}
        </span>
      </div>

      {(s.signalingError || (micProblem) || s.mediaError) && (
        <div className="px-4 pt-2 grid gap-1.5">
          {s.signalingError && (
            <div role="alert" className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-destructive/40 bg-destructive/10 text-xs">
              <TriangleAlert className="w-3.5 h-3.5 text-destructive flex-shrink-0" />
              <span className="flex-1 min-w-0">{s.signalingError}</span>
              <button type="button" onClick={() => voiceSession.retryConnection()} className="inline-flex items-center gap-1 h-6 px-2 rounded-md border border-border bg-nexus-raised hover:border-primary/50 text-[11px]">
                <RefreshCw className="w-3 h-3" />Retry
              </button>
            </div>
          )}
          {micProblem && (
            <div role="alert" className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-destructive/40 bg-destructive/10 text-xs">
              <TriangleAlert className="w-3.5 h-3.5 text-destructive flex-shrink-0" />
              <span className="flex-1 min-w-0">{s.micError} You can still listen.</span>
              <button type="button" onClick={() => void voiceSession.startMic()} className="inline-flex items-center gap-1 h-6 px-2 rounded-md border border-border bg-nexus-raised hover:border-primary/50 text-[11px]">
                <RefreshCw className="w-3 h-3" />Try again
              </button>
            </div>
          )}
          {s.mediaError && (
            <div role="alert" className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-destructive/40 bg-destructive/10 text-xs">
              <TriangleAlert className="w-3.5 h-3.5 text-destructive flex-shrink-0" />
              <span className="flex-1 min-w-0">{s.mediaError}</span>
              <button type="button" aria-label="Dismiss" onClick={() => voiceSession.dismissMediaError()} className="text-muted-foreground hover:text-foreground"><X className="w-3.5 h-3.5" /></button>
            </div>
          )}
        </div>
      )}

      <div className="flex gap-2 overflow-x-auto px-4 py-2.5">
        {participants.length === 0 ? (
          <div className="h-28 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" />Joining...</div>
        ) : participants.map(p => {
          const hasVideo = !!p.video && !!s.videos[p.userId];
          const size = p.userId === pinned ? 'w-80 h-52' : hasVideo ? 'w-72 h-44' : 'w-40 h-28';
          return (
            <div key={p.userId} className={`${size} flex-shrink-0`}>
              <ParticipantTile
                participant={p}
                channelId={room}
                status={s.peerStatus[p.userId]}
                stream={s.videos[p.userId]}
                speaking={s.speaking.has(p.userId)}
                pinned={p.userId === pinned}
                compact={!hasVideo && p.userId !== pinned}
                onTogglePin={id => setPinnedRaw(cur => (cur === id ? null : id))}
                onRetry={id => voiceSession.retryPeer(id)}
              />
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-center gap-2 px-4 pb-3" role="group" aria-label="Call controls">
        <button
          type="button"
          onClick={() => (micProblem ? void voiceSession.startMic() : toggleMute())}
          aria-pressed={s.muted}
          aria-label={micProblem ? 'Retry microphone' : s.muted ? 'Unmute microphone' : 'Mute microphone'}
          title={s.muted ? 'Unmute' : 'Mute'}
          className={ctrl(s.muted)}
        >
          {s.muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
        <button type="button" onClick={toggleDeafen} aria-pressed={deafened} aria-label={deafened ? 'Undeafen' : 'Deafen'} title={deafened ? 'Undeafen' : 'Deafen'} className={ctrl(deafened)}>
          {deafened ? <VolumeX className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => void voiceSession.toggleCamera()}
          aria-pressed={s.cameraOn}
          aria-label={s.cameraOn ? 'Turn camera off' : 'Turn camera on'}
          title={s.cameraOn ? 'Turn camera off' : 'Turn camera on'}
          className={`${ctrl(false)} ${s.cameraOn ? '!border-primary/60 !text-primary' : ''}`}
        >
          {s.cameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => void voiceSession.toggleScreen()}
          aria-pressed={s.screenOn}
          aria-label={s.screenOn ? 'Stop sharing screen' : 'Share screen'}
          title={s.screenOn ? 'Stop sharing' : 'Share screen'}
          className={`${ctrl(false)} ${s.screenOn ? '!border-primary/60 !text-primary' : ''}`}
        >
          {s.screenOn ? <MonitorOff className="w-4 h-4" /> : <MonitorUp className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => leaveCall(selfId)}
          aria-label="Leave call"
          title="Leave call"
          className="h-9 px-3.5 rounded-full flex items-center gap-1.5 bg-destructive/15 hover:bg-destructive border border-destructive/50 text-destructive hover:text-destructive-foreground text-xs font-medium transition-all nexus-press focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <PhoneOff className="w-4 h-4" /> Leave
        </button>
      </div>
    </section>
  );
};
