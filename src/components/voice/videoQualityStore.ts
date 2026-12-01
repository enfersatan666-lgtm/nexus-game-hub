import { useSyncExternalStore } from 'react';
import type { Tier } from '@/lib/entitlements';
import {
  loadVideoQuality, saveVideoQuality, type ContentHint, type SavedVideoQuality,
} from '@/lib/webrtc/videoQuality';

/* Shared video-quality selection (persisted) + current tier. The voice session clamps it to the tier at use time. */
export interface VideoQualityState extends SavedVideoQuality { tier: Tier }

let state: VideoQualityState = { ...loadVideoQuality(), tier: 'free' };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

const update = (patch: Partial<VideoQualityState>, persist: boolean) => {
  state = { ...state, ...patch };
  if (persist) saveVideoQuality({ cameraId: state.cameraId, screenId: state.screenId, screenHint: state.screenHint });
  emit();
};

export const videoQualityStore = {
  getState: () => state,
  subscribe,
  setTier: (tier: Tier) => { if (tier !== state.tier) update({ tier }, false); },
  setCamera: (cameraId: string) => update({ cameraId }, true),
  setScreen: (screenId: string) => update({ screenId }, true),
  setScreenHint: (screenHint: ContentHint) => update({ screenHint }, true),
};

export const useVideoQuality = (): VideoQualityState => useSyncExternalStore(subscribe, videoQualityStore.getState);
