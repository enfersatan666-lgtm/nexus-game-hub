import { useSyncExternalStore } from 'react';

/* Shared mute / deafen state (channel sidebar footer, voice panel and the voice session). */
interface VoiceControls { muted: boolean; deafened: boolean }

let controls: VoiceControls = { muted: false, deafened: false };
let mutedBeforeDeafen = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export const voiceControlsStore = {
  getState: () => controls,
  subscribe,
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
