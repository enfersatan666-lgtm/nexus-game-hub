import { SpeakingDetector, rmsFromByteSamples } from './speaking';

export interface AnalyserLike {
  fftSize: number;
  smoothingTimeConstant: number;
  readonly fftSize_?: never;
  getByteTimeDomainData(array: Uint8Array<ArrayBuffer>): void;
}

export interface AudioContextLike {
  state: string;
  createAnalyser(): AnalyserLike;
  createMediaStreamSource(stream: MediaStream): { connect(node: unknown): void; disconnect(): void };
  resume(): Promise<void>;
  close(): Promise<void>;
}

interface Entry {
  analyser: AnalyserLike;
  source: { disconnect(): void };
  detector: SpeakingDetector;
  buf: Uint8Array<ArrayBuffer>;
  level: number;
}

/** One analyser + hysteresis detector per stream id, driven by an external tick. */
export class LevelMonitor {
  private ctx: AudioContextLike | null = null;
  private entries = new Map<string, Entry>();

  constructor(
    private readonly createContext: () => AudioContextLike,
    private readonly onSpeakingChange: (id: string, speaking: boolean) => void,
  ) {}

  private getCtx(): AudioContextLike {
    if (!this.ctx) this.ctx = this.createContext();
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  add(id: string, stream: MediaStream): void {
    this.remove(id);
    try {
      const ctx = this.getCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.2;
      const source = ctx.createMediaStreamSource(stream);
      source.connect(analyser); // not connected to destination: analysis only, no echo
      this.entries.set(id, {
        analyser, source, detector: new SpeakingDetector(),
        buf: new Uint8Array(new ArrayBuffer(analyser.fftSize)), level: 0,
      });
    } catch {
      /* AudioContext unavailable: speaking indicator is simply disabled */
    }
  }

  remove(id: string): void {
    const e = this.entries.get(id);
    if (!e) return;
    try { e.source.disconnect(); } catch { /* already disconnected */ }
    this.entries.delete(id);
    if (e.detector.reset()) this.onSpeakingChange(id, false);
  }

  /** Last measured RMS for `id` (0 when unknown). */
  getRms(id: string): number { return this.entries.get(id)?.level ?? 0; }

  /** `gate(id)` returning false forces silence for that id (e.g. muted user). */
  tick(nowMs: number, gate?: (id: string) => boolean): void {
    for (const [id, e] of this.entries) {
      e.analyser.getByteTimeDomainData(e.buf);
      e.level = rmsFromByteSamples(e.buf);
      const level = gate && !gate(id) ? 0 : e.level;
      if (e.detector.update(level, nowMs)) this.onSpeakingChange(id, e.detector.isSpeaking);
    }
  }

  dispose(): void {
    for (const id of [...this.entries.keys()]) this.remove(id);
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) void ctx.close().catch(() => {});
  }
}
