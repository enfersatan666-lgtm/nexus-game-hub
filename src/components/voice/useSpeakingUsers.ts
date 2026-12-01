import { useSyncExternalStore } from 'react';
import { voiceSession } from './voiceSession';

const EMPTY: Set<string> = new Set();
const getSpeaking = () => voiceSession.getState().speaking;
const getChannel = () => voiceSession.getState().channelId;

/**
 * Ids of the users currently speaking in `channelId`.
 * Only populated while THIS client is connected to that channel (we cannot hear anyone else);
 * returns a stable empty set otherwise.
 */
export function useSpeakingUsers(channelId: string | null | undefined): Set<string> {
  const speaking = useSyncExternalStore(voiceSession.subscribe, getSpeaking);
  const current = useSyncExternalStore(voiceSession.subscribe, getChannel);
  return channelId && current === channelId ? speaking : EMPTY;
}
