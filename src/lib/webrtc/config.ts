/**
 * WebRTC configuration. Everything tunable lives here.
 *
 * To add a TURN relay later (needed for peers behind symmetric NATs / strict firewalls),
 * set in .env:
 *   VITE_TURN_URL=turn:turn.example.com:3478   (comma-separated list allowed)
 *   VITE_TURN_USERNAME=...
 *   VITE_TURN_CREDENTIAL=...
 */

export const STUN_URLS = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];

export interface TurnEnv {
  VITE_TURN_URL?: string;
  VITE_TURN_USERNAME?: string;
  VITE_TURN_CREDENTIAL?: string;
}

export function buildIceServers(env: TurnEnv = {}): RTCIceServer[] {
  const servers: RTCIceServer[] = STUN_URLS.map(url => ({ urls: url }));
  const turnUrls = (env.VITE_TURN_URL ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (turnUrls.length > 0) {
    servers.push({
      urls: turnUrls,
      username: env.VITE_TURN_USERNAME || undefined,
      credential: env.VITE_TURN_CREDENTIAL || undefined,
    });
  }
  return servers;
}

export const ICE_SERVERS: RTCIceServer[] = buildIceServers(import.meta.env as TurnEnv);

export const RTC_CONFIG: RTCConfiguration = {
  iceServers: ICE_SERVERS,
  bundlePolicy: 'max-bundle',
};

export const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

export const VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30, max: 30 },
};

/** Speaking detection (RMS of the time-domain signal, 0..1). */
export const SPEAKING = {
  /** Level that switches "speaking" on. */
  onThreshold: 0.035,
  /** Level below which the hold timer starts (hysteresis: lower than onThreshold). */
  offThreshold: 0.02,
  /** Keep "speaking" for this long after the level dropped. */
  holdMs: 150,
  /** Analysis interval. */
  tickMs: 50,
} as const;

/** Peer connection timings. */
export const PEER_TIMING = {
  /** Non-initiator asks for an offer if none arrived after this delay. */
  helloRetryMs: 4000,
  /** A link that never connects within this delay is marked failed. */
  connectTimeoutMs: 20000,
  /** "disconnected" can recover on its own; wait this long before restarting ICE. */
  disconnectGraceMs: 4000,
  /** Automatic ICE restarts before giving up and showing the Retry button. */
  maxAutoRestarts: 2,
} as const;

export const SIGNAL_EVENT = 'sig';
