import { AUDIO_CONSTRAINTS } from './config';
import { LevelMonitor, type AudioContextLike } from './levelMonitor';
import type { MediaDevicesLike } from './session';

/** Stand-alone mic level meter (before / without a call). */
export class MicTest {
  private stream: MediaStream | null = null;
  private monitor: LevelMonitor | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  active = false;

  constructor(private readonly media: MediaDevicesLike, private readonly createContext: () => AudioContextLike) {}

  async start(deviceId = ''): Promise<void> {
    this.stop();
    const audio = { ...AUDIO_CONSTRAINTS, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) };
    const stream = await this.media.getUserMedia({ audio, video: false });
    this.stream = stream;
    this.monitor = new LevelMonitor(this.createContext, () => {});
    this.monitor.add('test', stream);
    this.timer = setInterval(() => this.monitor?.tick(Date.now()), 50);
    this.active = true;
  }

  getLevel(): number { return this.monitor?.getRms('test') ?? 0; }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.monitor?.dispose();
    this.monitor = null;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.active = false;
  }
}
