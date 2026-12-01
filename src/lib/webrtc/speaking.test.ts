import { describe, expect, it } from 'vitest';
import { SpeakingDetector, meterFromRms, rmsFromByteSamples } from './speaking';

const det = () => new SpeakingDetector({ onThreshold: 0.04, offThreshold: 0.02, holdMs: 150 });

describe('SpeakingDetector', () => {
  it('turns on above the on-threshold and reports the change once', () => {
    const d = det();
    expect(d.update(0.01, 0)).toBe(false);
    expect(d.isSpeaking).toBe(false);
    expect(d.update(0.05, 50)).toBe(true);
    expect(d.update(0.06, 100)).toBe(false);
    expect(d.isSpeaking).toBe(true);
  });

  it('holds for 150ms after the level drops', () => {
    const d = det();
    d.update(0.1, 0);
    expect(d.update(0.0, 100)).toBe(false);
    expect(d.isSpeaking).toBe(true);
    expect(d.update(0.0, 149)).toBe(false);
    expect(d.isSpeaking).toBe(true);
    expect(d.update(0.0, 150)).toBe(true);
    expect(d.isSpeaking).toBe(false);
  });

  it('hysteresis: a level between off and on thresholds keeps speaking but does not start it', () => {
    const d = det();
    d.update(0.03, 0);
    expect(d.isSpeaking).toBe(false);
    d.update(0.1, 10);
    d.update(0.03, 100);
    d.update(0.03, 200);
    d.update(0.03, 400);
    expect(d.isSpeaking).toBe(true);
    d.update(0.0, 450);
    expect(d.isSpeaking).toBe(true);
    d.update(0.0, 560);
    expect(d.isSpeaking).toBe(false);
  });

  it('bridges short gaps between words (no flicker)', () => {
    const d = det();
    let changes = 0;
    const feed = (l: number, t: number) => { if (d.update(l, t)) changes++; };
    feed(0.1, 0); feed(0, 50); feed(0, 100); feed(0.1, 140); feed(0, 190);
    expect(changes).toBe(1);
  });

  it('reset clears the state', () => {
    const d = det();
    d.update(0.1, 0);
    expect(d.reset()).toBe(true);
    expect(d.isSpeaking).toBe(false);
    expect(d.reset()).toBe(false);
  });
});

describe('level helpers', () => {
  it('rms of silence is 0 and of a full-scale square wave is 1', () => {
    expect(rmsFromByteSamples(new Uint8Array(64).fill(128))).toBe(0);
    expect(rmsFromByteSamples([])).toBe(0);
    const sq = Array.from({ length: 64 }, (_, i) => (i % 2 ? 0 : 255));
    expect(rmsFromByteSamples(sq)).toBeGreaterThan(0.99);
  });
  it('meter is clamped to 0..1', () => {
    expect(meterFromRms(0)).toBe(0);
    expect(meterFromRms(5)).toBe(1);
    expect(meterFromRms(0.1)).toBeCloseTo(0.35);
  });
});
