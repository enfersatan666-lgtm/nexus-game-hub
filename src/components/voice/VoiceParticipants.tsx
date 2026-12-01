import React from 'react';
import { useVoicePresence } from '@/hooks/useVoicePresence';
import UserAvatar from '@/components/UserAvatar';
import SpeakingRing from './SpeakingRing';

/** Compact list of who is in a voice channel, shown under the channel row, with a ring around whoever is speaking. */
const VoiceParticipants: React.FC<{ channelId: string }> = ({ channelId }) => {
  const { participants } = useVoicePresence(channelId);
  if (participants.length === 0) return null;
  return (
    <ul className="ml-6 mt-0.5 mb-1 space-y-0.5" aria-label="Voice channel participants">
      {participants.map((p) => (
        <li key={p.user_id} className="flex items-center gap-2 px-1.5 py-0.5 rounded-md text-xs text-muted-foreground">
          <SpeakingRing userId={p.user_id} channelId={channelId}>
            <UserAvatar profile={{ id: p.user_id, username: p.username, avatar_url: p.avatar_url }} size={20} />
          </SpeakingRing>
          <span className="truncate">{p.username}</span>
        </li>
      ))}
    </ul>
  );
};

export default VoiceParticipants;
