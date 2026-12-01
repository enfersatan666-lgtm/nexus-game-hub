import { getLimits, minTierFor, type Tier, type TierLimits } from '@/lib/entitlements';

/* Pure video-quality logic: presets, clamping to the tier, constraints, sender policy, stats formatting.
   No browser API is touched here (everything is injectable) so it is fully unit-testable. */

export type VideoSource = 'camera' | 'screen';
export type ContentHint = 'motion' | 'detail';

export interface QualityPreset {
  id: string;
  height: number;
  fps: number;
  /** "720p 30 fps" */
  label: string;
  /** Lowest tier that unlocks it. */
  minTier: Tier;
}

const preset = (height: number, fps: number): QualityPreset => ({
  id: `${height}p${fps}`, height, fps, label: `${height}p ${fps} fps`, minTier: minTierFor(height, fps),
});

export const CAMERA_PRESETS: readonly QualityPreset[] = [
  preset(360, 30), preset(480, 30), preset(720, 30), preset(1080, 30), preset(1080, 60), preset(1440, 60),
];
export const SCREEN_PRESETS: readonly QualityPreset[] = [
  preset(480, 15), preset(720, 30), preset(1080, 30), preset(1080, 60), preset(1440, 60),
];
export const DEFAULT_CAMERA_PRESET = '720p30';
export const DEFAULT_SCREEN_PRESET = '720p30';
export const DEFAULT_CONTENT_HINT: ContentHint = 'motion';

export const presetsFor = (source: VideoSource): readonly QualityPreset[] =>
  (source === 'camera' ? CAMERA_PRESETS : SCREEN_PRESETS);

const TIER_RANK: Record<Tier, number> = { free: 0, plus: 1, pro: 2 };
export const isTierAtLeast = (tier: Tier, needed: Tier): boolean => TIER_RANK[tier] >= TIER_RANK[needed];

export const presetAllowed = (p: QualityPreset, limits: TierLimits): boolean =>
  p.height <= limits.maxHeight && p.fps <= limits.maxFps;

/**
 * Resolve a saved preset id to a preset the tier allows. Unknown ids use the default; a preset above
 * the tier (e.g. after a downgrade) falls back to the best allowed preset not above the saved one.
 */
export function clampPreset(source: VideoSource, savedId: unknown, limits: TierLimits): QualityPreset {
  const list = presetsFor(source);
  const fallbackId = source === 'camera' ? DEFAULT_CAMERA_PRESET : DEFAULT_SCREEN_PRESET;
  const find = (id: unknown) => list.find(p => p.id === id);
  const wanted = find(savedId) ?? find(fallbackId)!;
  if (presetAllowed(wanted, limits)) return wanted;
  const allowed = list.filter(p => presetAllowed(p, limits) && p.height <= wanted.height && p.fps <= wanted.fps);
  if (allowed.length) return allowed[allowed.length - 1];
  const any = list.filter(p => presetAllowed(p, limits));
  return any[0] ?? list[0];
}

/** Rough bitrate for a resolution / frame rate, before the tier ceiling. */
export function baseBitrateKbps(height: number, fps: number): number {
  const at30 = height <= 360 ? 600 : height <= 480 ? 900 : height <= 720 ? 1800 : height <= 1080 ? 3500 : 6000;
  const factor = fps >= 60 ? 1.7 : fps <= 15 ? 0.6 : 1;
  return Math.round((at30 * factor) / 100) * 100;
}

/** Target bitrate for a preset, capped by the tier (screen share gets more headroom). */
export function presetBitrateKbps(p: QualityPreset, source: VideoSource, limits: TierLimits): number {
  const cap = source === 'screen' ? limits.maxScreenBitrateKbps : limits.maxVideoBitrateKbps;
  const base = baseBitrateKbps(p.height, p.fps) * (source === 'screen' ? 1.25 : 1);
  return Math.min(cap, Math.round(base / 100) * 100);
}

/** getUserMedia / getDisplayMedia video constraints: ideal size, frame rate capped with `max`. */
export function buildVideoConstraints(p: QualityPreset, limits: TierLimits): MediaTrackConstraints {
  const height = Math.min(p.height, limits.maxHeight);
  const fps = Math.min(p.fps, limits.maxFps);
  return {
    width: { ideal: Math.round((height * 16) / 9) },
    height: { ideal: height },
    frameRate: { ideal: fps, max: fps },
  };
}

/** Constraints for track.applyConstraints (same shape: re-asked on tier / selection change). */
export const buildApplyConstraints = buildVideoConstraints;

/** scaleResolutionDownBy (>= 1) so the encoded frame never exceeds maxHeight (and its 16:9 width). */
export function computeScaleDown(trackWidth: number | undefined, trackHeight: number | undefined, maxHeight: number): number {
  if (!trackHeight || trackHeight <= 0 || maxHeight <= 0) return 1;
  const maxWidth = Math.round((maxHeight * 16) / 9);
  const byHeight = trackHeight / maxHeight;
  const byWidth = trackWidth && trackWidth > 0 ? trackWidth / maxWidth : 1;
  const scale = Math.max(1, byHeight, byWidth);
  return Math.round(scale * 1000) / 1000;
}

/** Mesh: above this many peers the screen-share bitrate per peer is reduced. */
export const MESH_FULL_QUALITY_PEERS = 4;
export const MESH_MIN_SCREEN_KBPS = 400;

/** Per-peer bitrate so the total uplink stays what MESH_FULL_QUALITY_PEERS peers would use. */
export function splitBitrateKbps(baseKbps: number, peerCount: number): number {
  if (peerCount <= MESH_FULL_QUALITY_PEERS) return baseKbps;
  const share = Math.round((baseKbps * MESH_FULL_QUALITY_PEERS) / peerCount / 50) * 50;
  return Math.min(baseKbps, Math.max(MESH_MIN_SCREEN_KBPS, share));
}

export const BANDWIDTH_NOTICE = 'Many people in this channel: screen share quality was lowered to protect your upload speed.';

export interface VideoSendPolicy {
  maxBitrateKbps: number;
  maxFramerate: number;
  maxHeight: number;
  degradation?: 'maintain-framerate' | 'maintain-resolution';
}

export interface PolicyInput {
  source: VideoSource;
  preset: QualityPreset;
  limits: TierLimits;
  peerCount: number;
  hint: ContentHint;
}

export function buildSendPolicy(i: PolicyInput): { policy: VideoSendPolicy; meshCapped: boolean } {
  const full = presetBitrateKbps(i.preset, i.source, i.limits);
  const split = i.source === 'screen' ? splitBitrateKbps(full, i.peerCount) : full;
  return {
    meshCapped: split < full,
    policy: {
      maxBitrateKbps: split,
      maxFramerate: Math.min(i.preset.fps, i.limits.maxFps),
      maxHeight: Math.min(i.preset.height, i.limits.maxHeight),
      degradation: i.source === 'screen' ? (i.hint === 'detail' ? 'maintain-resolution' : 'maintain-framerate') : undefined,
    },
  };
}

export interface TrackSize { width?: number; height?: number }

type SendEncoding = { maxBitrate?: number; maxFramerate?: number; scaleResolutionDownBy?: number };
type SendParams = { encodings?: SendEncoding[]; degradationPreference?: string } & Record<string, unknown>;

/** Mutates RTCRtpSendParameters-like object in place and returns it. */
export function applyPolicyToParameters<T extends object>(params: T, policy: VideoSendPolicy, track: TrackSize): T {
  const p = params as unknown as SendParams;
  if (!p.encodings || p.encodings.length === 0) p.encodings = [{}];
  const scale = computeScaleDown(track.width, track.height, policy.maxHeight);
  for (const enc of p.encodings) {
    enc.maxBitrate = Math.round(policy.maxBitrateKbps * 1000);
    enc.maxFramerate = policy.maxFramerate;
    enc.scaleResolutionDownBy = scale;
  }
  if (policy.degradation && 'degradationPreference' in p) p.degradationPreference = policy.degradation;
  return params;
}

/** Stable key: re-applying identical parameters is skipped. */
export const policySignature = (policy: VideoSendPolicy, track: TrackSize): string =>
  [policy.maxBitrateKbps, policy.maxFramerate, policy.maxHeight, policy.degradation ?? '-',
    computeScaleDown(track.width, track.height, policy.maxHeight)].join('|');

// ---------- persistence ----------
export interface SavedVideoQuality { cameraId: string; screenId: string; screenHint: ContentHint }
export const DEFAULT_VIDEO_QUALITY: SavedVideoQuality = {
  cameraId: DEFAULT_CAMERA_PRESET, screenId: DEFAULT_SCREEN_PRESET, screenHint: DEFAULT_CONTENT_HINT,
};
export const VIDEO_QUALITY_STORAGE_KEY = 'nexus.voice.videoQuality';

export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

/** Parse a saved value; invalid entries become defaults. The tier clamp happens at use time. */
export function parseSavedVideoQuality(raw: unknown): SavedVideoQuality {
  let o: unknown = raw;
  if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch { o = null; } }
  const r = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
  const known = (list: readonly QualityPreset[], v: unknown, d: string) => (list.some(p => p.id === v) ? (v as string) : d);
  return {
    cameraId: known(CAMERA_PRESETS, r.cameraId, DEFAULT_CAMERA_PRESET),
    screenId: known(SCREEN_PRESETS, r.screenId, DEFAULT_SCREEN_PRESET),
    screenHint: r.screenHint === 'detail' ? 'detail' : 'motion',
  };
}

export function loadVideoQuality(storage?: StorageLike): SavedVideoQuality {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    return parseSavedVideoQuality(s?.getItem(VIDEO_QUALITY_STORAGE_KEY) ?? null);
  } catch { return { ...DEFAULT_VIDEO_QUALITY }; }
}

export function saveVideoQuality(q: SavedVideoQuality, storage?: StorageLike): void {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    s?.setItem(VIDEO_QUALITY_STORAGE_KEY, JSON.stringify(q));
  } catch { /* storage unavailable: selection just is not remembered */ }
}

export const resolveEffective = (tier: Tier, q: SavedVideoQuality) => {
  const limits = getLimits(tier);
  return { limits, camera: clampPreset('camera', q.cameraId, limits), screen: clampPreset('screen', q.screenId, limits) };
};

// ---------- stats ----------
export interface OutboundSample { timestamp: number; bytesSent: number }
export interface OutboundVideoStats extends OutboundSample {
  width: number; height: number; fps: number; limitation: string;
}

type StatLike = Record<string, unknown>;

/** Pick the video outbound-rtp entry of a sender's stats report. */
export function extractOutboundVideo(report: { forEach(cb: (v: StatLike) => void): void } | null | undefined): OutboundVideoStats | null {
  let found: OutboundVideoStats | null = null;
  report?.forEach(s => {
    if (found || s.type !== 'outbound-rtp' || (s.kind ?? s.mediaType) !== 'video') return;
    found = {
      timestamp: Number(s.timestamp) || 0,
      bytesSent: Number(s.bytesSent) || 0,
      width: Number(s.frameWidth) || 0,
      height: Number(s.frameHeight) || 0,
      fps: Number(s.framesPerSecond) || 0,
      limitation: typeof s.qualityLimitationReason === 'string' ? s.qualityLimitationReason : 'none',
    };
  });
  return found;
}

export function bitrateKbps(prev: OutboundSample | null, cur: OutboundSample): number | null {
  if (!prev || cur.timestamp <= prev.timestamp || cur.bytesSent < prev.bytesSent) return null;
  return Math.round(((cur.bytesSent - prev.bytesSent) * 8) / (cur.timestamp - prev.timestamp));
}

export function formatOutboundStats(cur: OutboundVideoStats | null, kbps: number | null): string {
  if (!cur) return 'No outgoing video.';
  const parts = [
    cur.width && cur.height ? `${cur.width}x${cur.height}` : 'size n/a',
    `${Math.round(cur.fps)} fps`,
    kbps == null ? 'measuring bitrate...' : `${kbps} kbps`,
  ];
  if (cur.limitation !== 'none') parts.push(`limited by ${cur.limitation}`);
  return parts.join(' · ');
}
