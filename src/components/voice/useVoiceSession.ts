import { useSyncExternalStore } from 'react';
import type { VoiceSessionState } from '@/lib/webrtc';
import { voiceSession } from './voiceSession';

export function useVoiceSession(): VoiceSessionState {
  return useSyncExternalStore(voiceSession.subscribe, voiceSession.getState);
}
