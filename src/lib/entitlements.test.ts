import { describe, expect, it } from 'vitest';
import { getLimits, minTierFor, parseTier } from './entitlements';

describe('entitlements', () => {
  it('free is 720p30', () => {
    const l = getLimits('free');
    expect([l.maxHeight, l.maxFps]).toEqual([720, 30]);
    expect(l.animatedAvatar).toBe(false);
  });
  it('plus is 1080p60 and pro is 1440p60', () => {
    expect([getLimits('plus').maxHeight, getLimits('plus').maxFps]).toEqual([1080, 60]);
    expect([getLimits('pro').maxHeight, getLimits('pro').maxFps]).toEqual([1440, 60]);
  });
  it('limits grow with the tier', () => {
    const [f, p, x] = (['free', 'plus', 'pro'] as const).map(getLimits);
    expect(f.maxVideoBitrateKbps).toBeLessThan(p.maxVideoBitrateKbps);
    expect(p.maxVideoBitrateKbps).toBeLessThan(x.maxVideoBitrateKbps);
    expect(x.maxScreenBitrateKbps).toBeGreaterThanOrEqual(x.maxVideoBitrateKbps);
    expect(f.maxUploadMb).toBeLessThan(x.maxUploadMb);
  });
  it('returns a copy', () => {
    const l = getLimits('free'); l.maxHeight = 9999;
    expect(getLimits('free').maxHeight).toBe(720);
  });
  it('parseTier falls back to free', () => {
    expect(parseTier(undefined)).toBe('free');
    expect(parseTier(null)).toBe('free');
    expect(parseTier('gold')).toBe('free');
    expect(parseTier(42)).toBe('free');
    expect(parseTier('plus')).toBe('plus');
    expect(parseTier('pro')).toBe('pro');
  });
  it('minTierFor', () => {
    expect(minTierFor(720, 30)).toBe('free');
    expect(minTierFor(1080, 30)).toBe('plus');
    expect(minTierFor(1080, 60)).toBe('plus');
    expect(minTierFor(1440, 60)).toBe('pro');
    expect(minTierFor(2160, 60)).toBe('pro');
  });
});
