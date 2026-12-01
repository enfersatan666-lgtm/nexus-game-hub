import { describe, expect, it } from 'vitest';
import { getLimits } from '@/lib/entitlements';
import {
  BANDWIDTH_NOTICE, CAMERA_PRESETS, SCREEN_PRESETS, VIDEO_QUALITY_STORAGE_KEY, applyPolicyToParameters, bitrateKbps,
  buildSendPolicy, buildVideoConstraints, clampPreset, computeScaleDown, extractOutboundVideo, formatOutboundStats,
  loadVideoQuality, parseSavedVideoQuality, policySignature, presetAllowed, presetBitrateKbps, saveVideoQuality,
  splitBitrateKbps, type StorageLike,
} from './videoQuality';

const free = getLimits('free');
const plus = getLimits('plus');
const pro = getLimits('pro');
const byId = (list: readonly { id: string }[], id: string) => list.find(p => p.id === id)! as (typeof CAMERA_PRESETS)[number];

describe('presets', () => {
  it('tiers gate presets', () => {
    expect(byId(CAMERA_PRESETS, '720p30').minTier).toBe('free');
    expect(byId(CAMERA_PRESETS, '1080p60').minTier).toBe('plus');
    expect(byId(SCREEN_PRESETS, '1440p60').minTier).toBe('pro');
    expect(presetAllowed(byId(CAMERA_PRESETS, '1080p30'), free)).toBe(false);
    expect(presetAllowed(byId(CAMERA_PRESETS, '1080p60'), plus)).toBe(true);
  });
  it('clamp: keeps allowed, defaults unknown, downgrades fall back', () => {
    expect(clampPreset('camera', '480p30', free).id).toBe('480p30');
    expect(clampPreset('camera', 'nope', free).id).toBe('720p30');
    expect(clampPreset('camera', undefined, plus).id).toBe('720p30');
    expect(clampPreset('camera', '1440p60', free).id).toBe('720p30');
    expect(clampPreset('camera', '1440p60', plus).id).toBe('1080p60');
    expect(clampPreset('screen', '1080p60', free).id).toBe('720p30');
    expect(clampPreset('screen', '1440p60', pro).id).toBe('1440p60');
  });
});

describe('constraints', () => {
  it('uses ideal sizes and capped frameRate', () => {
    expect(buildVideoConstraints(byId(CAMERA_PRESETS, '720p30'), free)).toEqual({
      width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 },
    });
  });
  it('never exceeds the tier even if the preset does', () => {
    const c = buildVideoConstraints(byId(CAMERA_PRESETS, '1440p60'), free) as { height: { ideal: number }; frameRate: { ideal: number; max: number } };
    expect(c.height.ideal).toBe(720);
    expect(c.frameRate).toEqual({ ideal: 30, max: 30 });
  });
});

describe('bitrates', () => {
  it('free 720p30 is in the 1500-2500 range, never above the tier', () => {
    expect(presetBitrateKbps(byId(CAMERA_PRESETS, '720p30'), 'camera', free)).toBe(1500);
    const s = presetBitrateKbps(byId(SCREEN_PRESETS, '720p30'), 'screen', free);
    expect(s).toBeGreaterThanOrEqual(1500);
    expect(s).toBeLessThanOrEqual(2500);
  });
  it('1080p60 ~6000 and 1440p60 capped at 9000 for camera', () => {
    expect(presetBitrateKbps(byId(CAMERA_PRESETS, '1080p60'), 'camera', plus)).toBe(6000);
    expect(presetBitrateKbps(byId(CAMERA_PRESETS, '1440p60'), 'camera', pro)).toBe(9000);
  });
  it('screen share has more headroom than camera', () => {
    expect(presetBitrateKbps(byId(SCREEN_PRESETS, '1440p60'), 'screen', pro)).toBeGreaterThan(9000);
  });
});

describe('computeScaleDown', () => {
  it('is 1 when the track fits or is unknown', () => {
    expect(computeScaleDown(1280, 720, 720)).toBe(1);
    expect(computeScaleDown(640, 360, 720)).toBe(1);
    expect(computeScaleDown(undefined, undefined, 720)).toBe(1);
  });
  it('scales 1080p down to 720p', () => { expect(computeScaleDown(1920, 1080, 720)).toBe(1.5); });
  it('scales 4K down to 1080p', () => { expect(computeScaleDown(3840, 2160, 1080)).toBe(2); });
  it('also bounds ultra-wide width', () => { expect(computeScaleDown(3440, 1440, 1080)).toBeGreaterThan(1.7); });
});

describe('mesh split', () => {
  it('full quality up to 4 peers', () => {
    expect(splitBitrateKbps(8000, 1)).toBe(8000);
    expect(splitBitrateKbps(8000, 4)).toBe(8000);
  });
  it('lowers per-peer bitrate above 4 peers, with a floor', () => {
    expect(splitBitrateKbps(8000, 8)).toBe(4000);
    expect(splitBitrateKbps(2500, 5)).toBe(2000);
    expect(splitBitrateKbps(1000, 50)).toBe(400);
    expect(splitBitrateKbps(300, 50)).toBe(300);
  });
});

describe('buildSendPolicy', () => {
  const screen = byId(SCREEN_PRESETS, '1080p60');
  it('screen motion maintains framerate, detail maintains resolution', () => {
    expect(buildSendPolicy({ source: 'screen', preset: screen, limits: plus, peerCount: 1, hint: 'motion' }).policy.degradation).toBe('maintain-framerate');
    expect(buildSendPolicy({ source: 'screen', preset: screen, limits: plus, peerCount: 1, hint: 'detail' }).policy.degradation).toBe('maintain-resolution');
  });
  it('flags mesh capping only for screen share with many peers', () => {
    expect(buildSendPolicy({ source: 'screen', preset: screen, limits: plus, peerCount: 6, hint: 'motion' }).meshCapped).toBe(true);
    expect(buildSendPolicy({ source: 'screen', preset: screen, limits: plus, peerCount: 4, hint: 'motion' }).meshCapped).toBe(false);
    expect(buildSendPolicy({ source: 'camera', preset: byId(CAMERA_PRESETS, '720p30'), limits: free, peerCount: 9, hint: 'motion' }).meshCapped).toBe(false);
    expect(BANDWIDTH_NOTICE.length).toBeGreaterThan(0);
  });
  it('clamps to tier even with an oversized preset', () => {
    const { policy } = buildSendPolicy({ source: 'screen', preset: byId(SCREEN_PRESETS, '1440p60'), limits: free, peerCount: 1, hint: 'motion' });
    expect(policy.maxHeight).toBe(720);
    expect(policy.maxFramerate).toBe(30);
    expect(policy.maxBitrateKbps).toBeLessThanOrEqual(free.maxScreenBitrateKbps);
  });
});

describe('applyPolicyToParameters', () => {
  const policy = { maxBitrateKbps: 2000, maxFramerate: 30, maxHeight: 720, degradation: 'maintain-framerate' as const };
  it('creates the encoding and sets bitrate, fps and scale from the track', () => {
    const p = applyPolicyToParameters({ encodings: [] as object[], degradationPreference: 'balanced' }, policy, { width: 1920, height: 1080 });
    expect(p.encodings[0]).toEqual({ maxBitrate: 2_000_000, maxFramerate: 30, scaleResolutionDownBy: 1.5 });
    expect(p.degradationPreference).toBe('maintain-framerate');
  });
  it('leaves degradationPreference alone when unsupported', () => {
    const p = applyPolicyToParameters({ encodings: [{}] }, policy, { height: 720 });
    expect('degradationPreference' in p).toBe(false);
  });
  it('signature changes with track size', () => {
    expect(policySignature(policy, { height: 720 })).not.toBe(policySignature(policy, { height: 1080 }));
  });
});

describe('persistence', () => {
  const mem = (initial?: string): StorageLike & { v: string | null } => {
    const s = { v: initial ?? null, getItem: () => s.v, setItem: (_k: string, v: string) => { s.v = v; } };
    return s;
  };
  it('round-trips and rejects garbage', () => {
    const s = mem();
    saveVideoQuality({ cameraId: '480p30', screenId: '1080p60', screenHint: 'detail' }, s);
    expect(loadVideoQuality(s)).toEqual({ cameraId: '480p30', screenId: '1080p60', screenHint: 'detail' });
    expect(parseSavedVideoQuality('{{bad')).toEqual({ cameraId: '720p30', screenId: '720p30', screenHint: 'motion' });
    expect(parseSavedVideoQuality({ cameraId: 'x', screenId: '480p15', screenHint: 'zzz' })).toEqual({ cameraId: '720p30', screenId: '480p15', screenHint: 'motion' });
    expect(VIDEO_QUALITY_STORAGE_KEY).toContain('videoQuality');
  });
  it('never throws when storage throws', () => {
    const bad: StorageLike = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(loadVideoQuality(bad).cameraId).toBe('720p30');
    expect(() => saveVideoQuality(loadVideoQuality(bad), bad)).not.toThrow();
  });
});

describe('stats', () => {
  const report = new Map<string, Record<string, unknown>>([
    ['a', { type: 'outbound-rtp', kind: 'audio', bytesSent: 1 }],
    ['b', { type: 'outbound-rtp', kind: 'video', timestamp: 2000, bytesSent: 500_000, frameWidth: 1280, frameHeight: 720, framesPerSecond: 29.6, qualityLimitationReason: 'bandwidth' }],
  ]);
  it('extracts the video entry', () => {
    const s = extractOutboundVideo(report as unknown as { forEach(cb: (v: Record<string, unknown>) => void): void })!;
    expect([s.width, s.height, s.limitation]).toEqual([1280, 720, 'bandwidth']);
    expect(extractOutboundVideo(null)).toBeNull();
  });
  it('computes kbps from two samples', () => {
    expect(bitrateKbps({ timestamp: 0, bytesSent: 0 }, { timestamp: 2000, bytesSent: 500_000 })).toBe(2000);
    expect(bitrateKbps(null, { timestamp: 1, bytesSent: 1 })).toBeNull();
    expect(bitrateKbps({ timestamp: 5, bytesSent: 9 }, { timestamp: 5, bytesSent: 9 })).toBeNull();
  });
  it('formats', () => {
    expect(formatOutboundStats(null, null)).toBe('No outgoing video.');
    expect(formatOutboundStats({ timestamp: 0, bytesSent: 0, width: 1280, height: 720, fps: 29.6, limitation: 'none' }, 1850)).toBe('1280x720 · 30 fps · 1850 kbps');
    expect(formatOutboundStats({ timestamp: 0, bytesSent: 0, width: 0, height: 0, fps: 0, limitation: 'cpu' }, null)).toContain('limited by cpu');
  });
});
