import type { MediaDevicesLike } from '@/lib/webrtc/session';
import { supabase } from '@/lib/supabase';
import { createSupabaseSignaling, MicTest, RTC_CONFIG, VoiceSession } from '@/lib/webrtc';
import type { AudioContextLike } from '@/lib/webrtc/levelMonitor';
import { voiceControlsStore } from './voiceControls';
import { videoQualityStore } from './videoQualityStore';

// Looked up lazily: navigator.mediaDevices is undefined in insecure contexts and in tests.
const media: MediaDevicesLike = {
  getUserMedia: c => navigator.mediaDevices.getUserMedia(c),
  getDisplayMedia: c => navigator.mediaDevices.getDisplayMedia(c),
  enumerateDevices: () => navigator.mediaDevices.enumerateDevices(),
  addEventListener: (t, l) => navigator.mediaDevices?.addEventListener(t, l),
  removeEventListener: (t, l) => navigator.mediaDevices?.removeEventListener(t, l),
};

const createAudioContext = (): AudioContextLike => {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  return new Ctor() as unknown as AudioContextLike;
};

/** The one and only call of this window. Survives panel unmounts (navigating to a text channel keeps the call alive). */
export const voiceSession = new VoiceSession({
  createSignaling: (channelId, selfId) => createSupabaseSignaling(supabase, channelId, selfId),
  createPeerConnection: () => new RTCPeerConnection(RTC_CONFIG),
  media,
  createAudioContext,
  createAudioElement: () => {
    const el = document.createElement('audio');
    el.autoplay = true;
    return el;
  },
  createMediaStream: tracks => new MediaStream(tracks),
});

export const createMicTest = () => new MicTest(media, createAudioContext);

// mute / deafen buttons anywhere in the app drive the session, even when the panel is not mounted
const syncControls = () => voiceSession.setControls(voiceControlsStore.getState());
voiceControlsStore.subscribe(syncControls);
syncControls();

// tier / quality selection changes are enforced on the live call (constraints + sender parameters)
const syncVideoQuality = () => voiceSession.setVideoQuality(videoQualityStore.getState());
videoQualityStore.subscribe(syncVideoQuality);
syncVideoQuality();

// signing out must never leave a live call behind
supabase.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') voiceSession.leave(); });
