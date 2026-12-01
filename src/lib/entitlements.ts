/**
 * Subscription tiers and what each one unlocks.
 *
 * No payment system exists yet: the tier will come from an optional `tier` column on `profiles`
 * ('free' | 'plus' | 'pro'). Anything missing or unknown is treated as 'free'.
 */
export type Tier = 'free' | 'plus' | 'pro';

export const TIERS: readonly Tier[] = ['free', 'plus', 'pro'];

export const TIER_LABEL: Record<Tier, string> = { free: 'Free', plus: 'Nexus Plus', pro: 'Nexus Pro' };

/** Video bitrate ceilings (kbps). Screen share gets more headroom (text / game motion). */
export const FREE_VIDEO_KBPS = 1500;
export const FREE_SCREEN_KBPS = 2500;
export const PLUS_VIDEO_KBPS = 6000;
export const PLUS_SCREEN_KBPS = 8000;
export const PRO_VIDEO_KBPS = 9000;
export const PRO_SCREEN_KBPS = 12000;

export interface TierLimits {
  /** Max outgoing video height in pixels (camera and screen share). */
  maxHeight: number;
  /** Max outgoing frame rate. */
  maxFps: number;
  maxVideoBitrateKbps: number;
  maxScreenBitrateKbps: number;
  animatedAvatar: boolean;
  maxUploadMb: number;
  customEmojiSlots: number;
}

const LIMITS: Record<Tier, TierLimits> = {
  free: {
    maxHeight: 720, maxFps: 30, maxVideoBitrateKbps: FREE_VIDEO_KBPS, maxScreenBitrateKbps: FREE_SCREEN_KBPS,
    animatedAvatar: false, maxUploadMb: 10, customEmojiSlots: 50,
  },
  plus: {
    maxHeight: 1080, maxFps: 60, maxVideoBitrateKbps: PLUS_VIDEO_KBPS, maxScreenBitrateKbps: PLUS_SCREEN_KBPS,
    animatedAvatar: true, maxUploadMb: 50, customEmojiSlots: 150,
  },
  pro: {
    maxHeight: 1440, maxFps: 60, maxVideoBitrateKbps: PRO_VIDEO_KBPS, maxScreenBitrateKbps: PRO_SCREEN_KBPS,
    animatedAvatar: true, maxUploadMb: 100, customEmojiSlots: 250,
  },
};

/** Normalise any value (e.g. a DB column that may not exist yet) to a Tier. Never throws. */
export function parseTier(value: unknown): Tier {
  return value === 'plus' || value === 'pro' ? value : 'free';
}

export function getLimits(tier: Tier): TierLimits {
  return { ...LIMITS[parseTier(tier)] };
}

/** Lowest tier whose limits allow the given resolution / frame rate. */
export function minTierFor(height: number, fps: number): Tier {
  return TIERS.find(t => LIMITS[t].maxHeight >= height && LIMITS[t].maxFps >= fps) ?? 'pro';
}
