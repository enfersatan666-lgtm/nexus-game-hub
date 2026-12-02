import React, { useEffect, useMemo, useState } from 'react';
import {
  Headphones, Loader2, Mic, MicOff, MonitorOff, MonitorUp, PhoneOff, RefreshCw, Settings2, TriangleAlert,
  Video, VideoOff, VolumeX, Volume2, X,
} from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { useEntitlements } from '@/hooks/useEntitlements';
import { videoQualityStore } from './videoQualityStore';
import { useChannelPermissions } from '@/hooks/usePermissions';
import { PERM } from '@/lib/permissionBits';
import { gridColumns, resolvePinned } from '@/lib/webrtc';
import { ParticipantTile } from './ParticipantTile';
import { VoiceSettings } from './VoiceSettings';
import { useVoiceSession } from './useVoiceSession';
import { voiceSession } from './voiceSession';
import { useVoiceControls, voiceControlsStore } from './voiceControls';

interface VoicePanelProps {
  channelId: string;
  channelName: string;
  username: string;
  onLeave: () => void;
  /** Extra controls shown in the header (the Call / Chat toggle). */
  headerExtra?: React.ReactNode;
}

const ctrlBtn = (active: boolean, danger = false) =>
  `w-11 h-11 rounded-full border flex items-center justify-center transition-all nexus-press disabled:opacity-40 disabled:cursor-not-allowed ${
    danger || active
      ? 'bg-destructive/15 border-destructive/50 text-destructive'
      : 'bg-nexus-raised border-border text-muted-foreground hover:text-primary hover:border-primary/50'
  }`;

const Notice: React.FC<{ tone?: 'error' | 'info'; children: React.ReactNode; action?: React.ReactNode; onDismiss?: () => void }> = ({
  tone = 'error', children, action, onDismiss,
}) => (
  <div
    role={tone === 'error' ? 'alert' : 'status'}
    className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-xs ${
      tone === 'error' ? 'bg-destructive/10 border-destructive/40 text-foreground' : 'bg-nexus-raised border-border text-muted-foreground'
    }`}
  >
    <TriangleAlert className={`w-4 h-4 flex-shrink-0 mt-px ${tone === 'error' ? 'text-destructive' : 'text-primary'}`} />
    <span className="flex-1 min-w-0">{children}</span>
    {action}
    {onDismiss && (
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="text-muted-foreground hover:text-foreground"><X className="w-3.5 h-3.5" /></button>
    )}
  </div>
);

const noticeBtn = 'flex items-center gap-1 h-6 px-2 rounded-md border border-border bg-nexus-raised hover:border-primary/50 hover:text-primary text-[11px] flex-shrink-0 transition-colors';

export const VoicePanel: React.FC<VoicePanelProps> = ({ channelId, channelName, username, onLeave, headerExtra }) => {
  const { selectedServerId, currentUserProfile } = useApp();
  const { user } = useAuth();
  const perms = useChannelPermissions(selectedServerId, channelId);
  const canConnect = perms.can(PERM.CONNECT);
  const canSpeak = perms.can(PERM.SPEAK);
  const canVideo = perms.can(PERM.VIDEO);

  const s = useVoiceSession();
  const { tier } = useEntitlements();
  // The tier limits apply even when the settings panel is closed.
  useEffect(() => { videoQualityStore.setTier(tier); }, [tier]);
  const { muted: wantMuted, deafened, toggleMute, toggleDeafen } = useVoiceControls();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pinnedRaw, setPinnedRaw] = useState<string | null>(null);

  const userId = user?.id ?? null;
  const displayName = currentUserProfile?.username ?? username;
  const avatarUrl = currentUserProfile?.avatar_url ?? null;

  // Permissions first so the very first join already knows whether to ask for the microphone.
  useEffect(() => {
    if (perms.loading) return;
    voiceSession.setPermissions({ canSpeak, canVideo });
    if (!canSpeak) voiceControlsStore.setMuted(true);
  }, [perms.loading, canSpeak, canVideo]);

  // Join. No cleanup on unmount on purpose: the call must survive navigating to a text channel;
  // it is ended by the Disconnect buttons (leaveVoiceChannel), joining another channel, sign-out or closing the app.
  useEffect(() => {
    if (perms.loading || !userId) return;
    if (!canConnect) { if (voiceSession.channelId === channelId) voiceSession.leave(); return; }
    voiceSession.join({ channelId, userId, username: displayName, avatarUrl });
  }, [perms.loading, canConnect, channelId, userId, displayName, avatarUrl]);

  const handleLeave = () => { voiceSession.leave(); onLeave(); };

  const inThisChannel = s.channelId === channelId;
  const participants = useMemo(() => (inThisChannel ? s.participants : []), [inThisChannel, s.participants]);
  const pinned = resolvePinned(pinnedRaw, participants.map(p => p.userId));
  const togglePin = (id: string) => setPinnedRaw(cur => (cur === id ? null : id));
  const cols = gridColumns(participants.length);
  const others = useMemo(() => participants.filter(p => p.userId !== pinned), [participants, pinned]);
  const pinnedParticipant = participants.find(p => p.userId === pinned);

  const micProblem = s.micStatus === 'denied' || s.micStatus === 'not-found' || s.micStatus === 'error';

  const statusTag = !inThisChannel || s.phase === 'connecting' ? { text: 'Connecting...', pulse: false }
    : s.phase === 'error' ? { text: 'Connection error', pulse: false } : { text: 'Connected', pulse: true };

  const renderTile = (p: (typeof participants)[number], compact = false) => (
    <ParticipantTile
      key={p.userId}
      participant={p}
      channelId={channelId}
      status={s.peerStatus[p.userId]}
      stream={s.videos[p.userId]}
      speaking={s.speaking.has(p.userId)}
      pinned={p.userId === pinned}
      compact={compact}
      onTogglePin={togglePin}
      onRetry={id => voiceSession.retryPeer(id)}
    />
  );

  if (!perms.loading && !canConnect) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 bg-background text-muted-foreground p-6 text-center">
        <VolumeX className="w-12 h-12 opacity-30" />
        <p className="text-sm font-semibold text-foreground">You do not have permission to connect to this voice channel.</p>
        <button onClick={onLeave} className="h-8 px-3 rounded-lg border border-border bg-nexus-raised text-xs text-foreground hover:border-primary/50 hover:text-primary transition-colors nexus-press">
          Back
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-background min-w-0 min-h-0 animate-nexus-fade-in">
      {/* Header */}
      <div className="h-14 min-h-[56px] px-4 flex items-center gap-3 border-b border-border flex-shrink-0 nexus-hairline">
        <div className="flex items-center gap-2 min-w-0">
          <Volume2 className="w-4 h-4 text-primary flex-shrink-0" />
          <span className="font-display font-semibold text-foreground text-sm truncate">{channelName}</span>
        </div>
        <span className="flex items-center gap-1.5 nexus-tag !text-primary">
          {statusTag.pulse
            ? <span className="w-1.5 h-1.5 rounded-full bg-primary animate-nexus-glow-pulse" />
            : s.phase === 'error' ? <TriangleAlert className="w-3 h-3" /> : <Loader2 className="w-3 h-3 animate-spin" />}
          {statusTag.text}
        </span>
        <div className="ml-auto flex items-center gap-3">
          {headerExtra}
          <span className="nexus-tag">{participants.length} in channel</span>
        </div>
      </div>

      {/* Notices */}
      {(s.signalingError || micProblem || !canSpeak || s.mediaError || s.bandwidthNotice) && (
        <div className="px-4 pt-3 grid gap-2 flex-shrink-0">
          {s.signalingError && (
            <Notice action={<button type="button" onClick={() => voiceSession.retryConnection()} className={noticeBtn}><RefreshCw className="w-3 h-3" />Retry</button>}>
              {s.signalingError}
            </Notice>
          )}
          {canSpeak && micProblem && (
            <Notice action={<button type="button" onClick={() => void voiceSession.startMic()} className={noticeBtn}><RefreshCw className="w-3 h-3" />Try again</button>}>
              {s.micError} You can still listen to others.
            </Notice>
          )}
          {!canSpeak && (
            <Notice tone="info">You do not have permission to speak in this channel, so your microphone stays muted.</Notice>
          )}
          {s.bandwidthNotice && <Notice tone="info">{s.bandwidthNotice}</Notice>}
          {s.mediaError && <Notice onDismiss={() => voiceSession.dismissMediaError()}>{s.mediaError}</Notice>}
        </div>
      )}

      {/* Participants */}
      <div className="flex-1 min-h-0 p-4 flex flex-col gap-3 overflow-hidden">
        {participants.length === 0 ? (
          <div className="m-auto flex flex-col items-center gap-2 text-muted-foreground">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span className="text-xs">Joining voice...</span>
          </div>
        ) : pinnedParticipant ? (
          <>
            <div className="flex-1 min-h-0">{renderTile(pinnedParticipant)}</div>
            {others.length > 0 && (
              <div className="flex gap-2 overflow-x-auto h-28 flex-shrink-0 pb-1">
                {others.map(p => <div key={p.userId} className="w-44 h-full flex-shrink-0">{renderTile(p, true)}</div>)}
              </div>
            )}
          </>
        ) : (
          <div
            className={`grid gap-3 flex-1 min-h-0 w-full ${participants.length === 1 ? 'max-w-3xl mx-auto' : ''}`}
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: 'minmax(140px, 1fr)' }}
          >
            {participants.map(p => <div key={p.userId} className="min-h-0 min-w-0">{renderTile(p)}</div>)}
          </div>
        )}
      </div>

      {settingsOpen && <VoiceSettings />}

      {/* Controls */}
      <div className="h-[72px] px-4 flex items-center justify-center gap-2.5 border-t border-border flex-shrink-0 bg-nexus-raised/30">
        <button
          type="button"
          onClick={() => (micProblem ? void voiceSession.startMic() : toggleMute())}
          disabled={!canSpeak}
          aria-pressed={s.muted}
          aria-label={micProblem ? 'Retry microphone' : s.muted ? 'Unmute microphone' : 'Mute microphone'}
          title={!canSpeak ? 'You cannot speak in this channel' : micProblem ? 'Microphone unavailable. Click to retry.' : wantMuted ? 'Unmute' : 'Mute'}
          className={ctrlBtn(s.muted)}
        >
          {s.muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>
        <button
          type="button"
          onClick={toggleDeafen}
          aria-pressed={deafened}
          aria-label={deafened ? 'Undeafen' : 'Deafen'}
          title={deafened ? 'Undeafen' : 'Deafen'}
          className={ctrlBtn(deafened)}
        >
          {deafened ? <VolumeX className="w-5 h-5" /> : <Headphones className="w-5 h-5" />}
        </button>
        <button
          type="button"
          onClick={() => void voiceSession.toggleCamera()}
          disabled={!canVideo}
          aria-pressed={s.cameraOn}
          aria-label={s.cameraOn ? 'Turn camera off' : 'Turn camera on'}
          title={!canVideo ? 'You cannot use video in this channel' : s.cameraOn ? 'Turn camera off' : 'Turn camera on'}
          className={`${ctrlBtn(false)} ${s.cameraOn ? '!border-primary/60 !text-primary' : ''}`}
        >
          {s.cameraOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
        </button>
        <button
          type="button"
          onClick={() => void voiceSession.toggleScreen()}
          disabled={!canVideo}
          aria-pressed={s.screenOn}
          aria-label={s.screenOn ? 'Stop sharing screen' : 'Share screen'}
          title={!canVideo ? 'You cannot share your screen in this channel' : s.screenOn ? 'Stop sharing' : 'Share screen'}
          className={`${ctrlBtn(false)} ${s.screenOn ? '!border-primary/60 !text-primary' : ''}`}
        >
          {s.screenOn ? <MonitorOff className="w-5 h-5" /> : <MonitorUp className="w-5 h-5" />}
        </button>
        <button
          type="button"
          onClick={() => setSettingsOpen(o => !o)}
          aria-pressed={settingsOpen}
          aria-label="Voice settings"
          title="Voice settings"
          className={`${ctrlBtn(false)} ${settingsOpen ? '!border-primary/60 !text-primary' : ''}`}
        >
          <Settings2 className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={handleLeave}
          aria-label="Disconnect"
          title="Disconnect"
          className="h-11 px-4 rounded-full flex items-center gap-1.5 bg-destructive/15 hover:bg-destructive border border-destructive/50 text-destructive hover:text-destructive-foreground text-xs font-medium transition-all nexus-press"
        >
          <PhoneOff className="w-4 h-4" />
          Disconnect
        </button>
      </div>
    </div>
  );
};
