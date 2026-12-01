import { describe, expect, it, vi } from 'vitest';
import { LevelMonitor, type AudioContextLike } from './levelMonitor';

function fakeCtx(fill: { v: number }): AudioContextLike {
  return {
    state: 'running',
    createAnalyser: () => ({
      fftSize: 0, smoothingTimeConstant: 0,
      getByteTimeDomainData: (a: Uint8Array) => { for (let i = 0; i < a.length; i++) a[i] = i % 2 ? 128 - fill.v : 128 + fill.v; },
    }),
    createMediaStreamSource: () => ({ connect: () => {}, disconnect: () => {} }),
    resume: async () => {}, close: async () => {},
  };
}

describe('LevelMonitor', () => {
  it('reports speaking transitions per id, honours the gate and the hold time', () => {
    const fill = { v: 60 };
    const cb = vi.fn();
    const m = new LevelMonitor(() => fakeCtx(fill), cb);
    m.add('me', {} as MediaStream);
    m.add('them', {} as MediaStream);
    m.tick(0, id => id === 'me');
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith('me', true);
    expect(m.getRms('me')).toBeGreaterThan(0.4);

    fill.v = 0;
    m.tick(100, id => id === 'me');
    expect(cb).toHaveBeenCalledTimes(1);
    m.tick(200, id => id === 'me');
    expect(cb).toHaveBeenLastCalledWith('me', false);
  });

  it('remove() clears a speaking user and dispose() is safe', () => {
    const fill = { v: 60 };
    const cb = vi.fn();
    const m = new LevelMonitor(() => fakeCtx(fill), cb);
    m.add('a', {} as MediaStream);
    m.tick(0);
    m.remove('a');
    expect(cb).toHaveBeenLastCalledWith('a', false);
    m.dispose();
    m.tick(10);
  });
});
