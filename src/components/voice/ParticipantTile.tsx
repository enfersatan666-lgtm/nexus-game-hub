import React from 'react';
import { Headphones, Loader2, MicOff, Monitor, Pin, RefreshCw, TriangleAlert, VideoOff } from 'lucide-react';
import UserAvatar from '@/components/UserAvatar';
import { PEER_STATUS_LABEL, type ParticipantInfo, type PeerStatus } from '@/lib/webrtc';
import { SpeakingRing } from './SpeakingRing';
import { StreamVideo } from './StreamVideo';

interface Props {
  participant: ParticipantInfo;
  channelId: string;
  status?: PeerStatus;
  stream?: MediaStream;
  speaking: boolean;
  pinned: boolean;
  compact?: boolean;
  onTogglePin: (userId: string) => void;
  onRetry: (userId: string) => void;
}

const FRAME_GLOW = '0 0 0 2px #2ee6d0, 0 0 18px 2px rgba(46, 230, 208, 0.5)';

export const ParticipantTile: React.FC<Props> = ({
  participant: p, channelId, status, stream, speaking, pinned, compact = false, onTogglePin, onRetry,
}) => {
  const showVideo = !!p.video && !!stream;
  const avatarSize = compact ? 44 : 84;
  const connecting = !p.isSelf && (status === 'connecting' || status === 'reconnecting');
  const failed = !p.isSelf && status === 'failed';

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={pinned}
      aria-label={`${p.username}${p.isSelf ? ' (you)' : ''}${speaking ? ', speaking' : ''}. ${pinned ? 'Unpin' : 'Focus'} this tile`}
      onClick={() => onTogglePin(p.userId)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTogglePin(p.userId); } }}
      className="relative w-full h-full min-h-0 rounded-xl overflow-hidden bg-nexus-raised border border-border cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-primary transition-shadow duration-150 group"
      style={{ boxShadow: speaking ? FRAME_GLOW : undefined }}
    >
      {showVideo ? (
        <StreamVideo stream={stream} mirrored={p.isSelf && p.video === 'camera'} fit={p.video === 'screen' ? 'contain' : 'cover'} className={p.video === 'screen' ? 'bg-black' : ''} />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="relative rounded-full">
            <UserAvatar profile={{ id: p.userId, username: p.username, avatar_url: p.avatarUrl }} size={avatarSize} />
            <SpeakingRing userId={p.userId} channelId={channelId} />
          </div>
        </div>
      )}

      {/* bottom label */}
      <div className="absolute left-2 bottom-2 right-2 flex items-center gap-1.5 min-w-0">
        <span className="flex items-center gap-1.5 max-w-full min-w-0 bg-background/80 backdrop-blur px-2 py-1 rounded-md text-xs text-foreground">
          {p.video === 'screen' && <Monitor className="w-3 h-3 text-primary flex-shrink-0" aria-label="Sharing screen" />}
          <span className="truncate">{p.username}{p.isSelf ? ' (you)' : ''}</span>
          {p.deafened ? <Headphones className="w-3 h-3 text-destructive flex-shrink-0" aria-label="Deafened" />
            : p.muted ? <MicOff className="w-3 h-3 text-destructive flex-shrink-0" aria-label="Muted" /> : null}
        </span>
      </div>

      {/* top-right: pin + connection state */}
      <div className="absolute right-2 top-2 flex items-center gap-1.5">
        {pinned && <span className="bg-background/80 rounded-md p-1" title="Focused"><Pin className="w-3 h-3 text-primary" /></span>}
        {connecting && (
          <span className="flex items-center gap-1 bg-background/80 rounded-md px-1.5 py-1 text-[10px] text-muted-foreground">
            <Loader2 className="w-3 h-3 animate-spin" />{!compact && PEER_STATUS_LABEL[status!]}
          </span>
        )}
        {failed && (
          <button
            type="button"
            onClick={e => { e.stopPropagation(); onRetry(p.userId); }}
            className="flex items-center gap-1 bg-destructive/20 border border-destructive/50 text-destructive hover:bg-destructive hover:text-destructive-foreground rounded-md px-1.5 py-1 text-[10px] font-medium transition-colors"
            title="Connection failed. Click to retry."
          >
            <TriangleAlert className="w-3 h-3" />{!compact && 'Failed'}<RefreshCw className="w-3 h-3" /><span className="sr-only">Retry connection</span>
          </button>
        )}
      </div>
      {p.isSelf && !p.video && !compact && (
        <VideoOff className="absolute left-2 top-2 w-3.5 h-3.5 text-muted-foreground/40 opacity-0 group-hover:opacity-100" aria-hidden />
      )}
    </div>
  );
};
