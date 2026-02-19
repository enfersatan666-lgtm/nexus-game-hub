import React, { useRef, useEffect } from 'react';
import { JitsiMeeting } from '@jitsi/react-sdk';
import { PhoneOff, Mic, Video, Monitor } from 'lucide-react';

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
  const apiRef = useRef<any>(null);
  const roomName = `nexus-${channelId}`;

  return (
    <div className="flex-1 flex flex-col bg-background min-w-0 min-h-0">
      {/* Voice header */}
      <div className="h-12 min-h-[48px] px-4 flex items-center gap-3 border-b border-border/50 shadow-sm flex-shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-nexus-green animate-pulse" />
          <span className="font-semibold text-foreground text-sm">🔊 {channelName}</span>
        </div>
        <span className="text-xs text-muted-foreground">Voice Connected</span>
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={onLeave}
            className="flex items-center gap-1.5 bg-destructive/90 hover:bg-destructive text-destructive-foreground text-xs px-3 py-1.5 rounded-md transition-colors font-medium"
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
            startWithAudioMuted: false,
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
