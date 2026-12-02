import { useCallback } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { joinVoiceChannel, leaveVoiceChannel } from '@/hooks/useVoicePresence';

/** Join / leave a voice channel from anywhere (sidebar row, chat banner). Permission checks stay with the caller. */
export function useVoiceActions() {
  const { user } = useAuth();
  const { currentUserProfile, setActiveVoiceChannel, setSelectedChannel } = useApp();
  const username = currentUserProfile?.username ?? user?.username ?? 'User';
  const avatarUrl = currentUserProfile?.avatar_url ?? null;
  const userId = user?.id ?? null;

  const join = useCallback(async (channelId: string) => {
    if (!userId) return;
    await joinVoiceChannel(channelId, userId, username, avatarUrl);
    setActiveVoiceChannel(channelId);
    setSelectedChannel(channelId);
  }, [userId, username, avatarUrl, setActiveVoiceChannel, setSelectedChannel]);

  const leave = useCallback(async () => {
    if (userId) await leaveVoiceChannel(userId);
    setActiveVoiceChannel(null);
  }, [userId, setActiveVoiceChannel]);

  return { join, leave };
}
