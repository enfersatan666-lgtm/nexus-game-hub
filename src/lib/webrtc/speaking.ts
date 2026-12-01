import { SPEAKING } from './config';

export interface SpeakingOptions {
  onThreshold: number;
  offThreshold: number;
  holdMs: number;
}

/**
 * Turns a stream of audio levels into a stable boolean.
 * - turns on when level >= onThreshold
 * - once on, stays on while level >= offThreshold (hysteresis)
 * - after the level drops below offThreshold, stays on for holdMs more (no flicker between words)
 */
export class SpeakingDetector {
  private speaking = false;
  private lastActive = -Infinity;
  private readonly opts: SpeakingOptions;

  constructor(opts: Partial<SpeakingOptions> = {}) {
    this.opts = { ...SPEAKING, ...opts };
  }

  get isSpeaking(): boolean { return this.speaking; }

  /** Feed a level (0..1) at time `nowMs`. Returns true when the speaking state changed. */
  update(level: number, nowMs: number): boolean {
    const was = this.speaking;
    if (level >= this.opts.onThreshold) {
      this.lastActive = nowMs;
      this.speaking = true;
    } else if (this.speaking) {
      if (level >= this.opts.offThreshold) this.lastActive = nowMs;
      else if (nowMs - this.lastActive >= this.opts.holdMs) this.speaking = false;
    }
    return was !== this.speaking;
  }

  reset(): boolean {
    const was = this.speaking;
    this.speaking = false;
    this.lastActive = -Infinity;
    return was;
  }
}

/** RMS (0..1) of unsigned 8-bit time-domain samples (128 = silence), as from getByteTimeDomainData. */
export function rmsFromByteSamples(samples: ArrayLike<number>): number {
  const n = samples.length;
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = (samples[i] - 128) / 128;
    sum += v * v;
  }
  return Math.sqrt(sum / n);
}

/** Maps an RMS value to a 0..1 meter position (speech sits around 0.05-0.3 RMS). */
export function meterFromRms(rms: number): number {
  return Math.max(0, Math.min(1, rms * 3.5));
}
