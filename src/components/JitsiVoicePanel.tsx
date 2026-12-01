/**
 * Compatibility shim. The Jitsi iframe was replaced by a native WebRTC implementation
 * (see src/components/voice and src/lib/webrtc). Existing imports keep working:
 *   import { JitsiVoicePanel, useVoiceControls, voiceControlsStore } from '@/components/JitsiVoicePanel'
 */
/* eslint-disable react-refresh/only-export-components */
export { VoicePanel, VoicePanel as JitsiVoicePanel } from '@/components/voice/VoicePanel';
export { useVoiceControls, voiceControlsStore } from '@/components/voice/voiceControls';
export { SpeakingRing } from '@/components/voice/SpeakingRing';
export { useSpeakingUsers } from '@/components/voice/useSpeakingUsers';
