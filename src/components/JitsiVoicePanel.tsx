import React, { useRef, useEffect, useSyncExternalStore } from 'react';
import { JitsiMeeting } from '@jitsi/react-sdk';
import { PhoneOff, Mic, MicOff, Headphones, VolumeX, Volume2 } from 'lucide-react';

/* ---- Shared mute / deafen state (used by the channel panel footer and this panel) ---- */
interface VoiceControls { muted: boolean; deafened: boolean }
let controls: VoiceControls = { muted: false, deafened: false };
let mutedBeforeDeafen = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

// Minimal typing of the Jitsi external API surface we use.
interface JitsiApi {
  executeCommand: (command: string, ...args: unknown[]) => void;
  isAudioMuted: () => Promise<boolean>;
  getParticipantsInfo: () => object[];
  addListener: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener: (event: string, listener: (...args: unknown[]) => void) => void;
}

export const voiceControlsStore = {
  getState: () => controls,
  toggleMute: () => {
    // Un-muting while deafened also undeafens (Discord behaviour)
    if (controls.deafened) controls = { muted: false, deafened: false };
    else controls = { ...controls, muted: !controls.muted };
    emit();
  },
  toggleDeafen: () => {
    if (controls.deafened) {
      controls = { muted: mutedBeforeDeafen, deafened: false };
    } else {
      mutedBeforeDeafen = controls.muted;
      controls = { muted: true, deafened: true };
    }
    emit();
  },
  setMuted: (muted: boolean) => {
    if (controls.muted === muted) return;
    controls = { ...controls, muted };
    emit();
  },
};

export function useVoiceControls() {
  const state = useSyncExternalStore(subscribe, voiceControlsStore.getState);
  return { ...state, toggleMute: voiceControlsStore.toggleMute, toggleDeafen: voiceControlsStore.toggleDeafen };
}

interface JitsiVoicePanelProps {
  channelId: string;
  channelName: string;
  username: string;
  onLeave: () => void;
}

export const JitsiVoicePanel: React.FC<JitsiVoicePanelProps> = ({
  channelId,
  channelName,
  username,
  onLeave,
}) => {
  const apiRef = useRef<JitsiApi | null>(null);
  const roomName = `nexus-${channelId}`;
  const { muted, deafened, toggleMute, toggleDeafen } = useVoiceControls();

  // Push mute state into the Jitsi room
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    api.isAudioMuted?.().then((isMuted: boolean) => {
      if (isMuted !== muted) api.executeCommand('toggleAudio');
    }).catch(() => {});
  }, [muted]);

  // Deafen: silence every remote participant
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    const apply = () => {
      try {
        const infos = api.getParticipantsInfo?.() ?? [];
        infos.forEach((p: { participantId: string }) => api.executeCommand('setParticipantVolume', p.participantId, deafened ? 0 : 1));
      } catch { /* ignore */ }
    };
    apply();
    api.addListener?.('participantJoined', apply);
    return () => { api.removeListener?.('participantJoined', apply); };
  }, [deafened]);

  return (
    <div className="flex-1 flex flex-col bg-background min-w-0 min-h-0 animate-nexus-fade-in">
      {/* Voice header */}
      <div className="h-14 min-h-[56px] px-4 flex items-center gap-3 border-b border-border flex-shrink-0 nexus-hairline">
        <div className="flex items-center gap-2 min-w-0">
          <Volume2 className="w-4 h-4 text-primary flex-shrink-0" />
          <span className="font-display font-semibold text-foreground text-sm truncate">{channelName}</span>
        </div>
        <span className="flex items-center gap-1.5 nexus-tag !text-primary">
          <span className="w-1.5 h-1.5 rounded-full bg-primary animate-nexus-glow-pulse" />
          Connected
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <button
            onClick={toggleMute}
            aria-pressed={muted}
            aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
            title={muted ? 'Unmute' : 'Mute'}
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-all nexus-press ${muted ? 'bg-destructive/15 border-destructive/50 text-destructive' : 'bg-nexus-raised border-border text-muted-foreground hover:text-primary hover:border-primary/50'}`}
          >
            {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <button
            onClick={toggleDeafen}
            aria-pressed={deafened}
            aria-label={deafened ? 'Undeafen' : 'Deafen'}
            title={deafened ? 'Undeafen' : 'Deafen'}
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-all nexus-press ${deafened ? 'bg-destructive/15 border-destructive/50 text-destructive' : 'bg-nexus-raised border-border text-muted-foreground hover:text-primary hover:border-primary/50'}`}
          >
            {deafened ? <VolumeX className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
          </button>
          <button
            onClick={onLeave}
            className="flex items-center gap-1.5 bg-destructive/15 hover:bg-destructive border border-destructive/50 text-destructive hover:text-destructive-foreground text-xs px-3 h-8 rounded-lg transition-all font-medium nexus-press"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            Disconnect
          </button>
        </div>
      </div>

      {/* Jitsi Meeting */}
      <div className="flex-1 min-h-0">
        <JitsiMeeting
          domain="meet.jit.si"
          roomName={roomName}
          configOverwrite={{
            startWithAudioMuted: voiceControlsStore.getState().muted,
            startWithVideoMuted: true,
            disableModeratorIndicator: false,
            startScreenSharing: false,
            enableEmailInStats: false,
            prejoinPageEnabled: false,
            disableDeepLinking: true,
            toolbarButtons: [
              'microphone',
              'camera',
              'desktop',
              'participants-pane',
              'chat',
              'tileview',
              'fullscreen',
              'settings',
            ],
          }}
          interfaceConfigOverwrite={{
            DISABLE_JOIN_LEAVE_NOTIFICATIONS: true,
            SHOW_JITSI_WATERMARK: false,
            SHOW_WATERMARK_FOR_GUESTS: false,
            SHOW_BRAND_WATERMARK: false,
            MOBILE_APP_PROMO: false,
          }}
          userInfo={{
            displayName: username,
            email: '',
          }}
          onApiReady={(externalApi) => {
            apiRef.current = externalApi;
            externalApi.addListener?.('audioMuteStatusChanged', (e: { muted: boolean }) => {
              voiceControlsStore.setMuted(e.muted);
            });
          }}
          onReadyToClose={onLeave}
          getIFrameRef={(iframeRef) => {
            iframeRef.style.height = '100%';
            iframeRef.style.width = '100%';
          }}
        />
      </div>
    </div>
  );
};
