import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceSession, type SignalingChannel, type SignalingHandlers, type VoiceSessionDeps } from './session';
import { MAX_PEERS, type PresenceMeta, type VoiceMessage } from './protocol';

class FakeSignaling implements SignalingChannel {
  handlers!: SignalingHandlers;
  sent: VoiceMessage[] = [];
  tracked: PresenceMeta[] = [];
  left = false;
  join(h: SignalingHandlers) { this.handlers = h; }
  async track(m: PresenceMeta) { this.tracked.push(m); }
  async send(m: VoiceMessage) { this.sent.push(m); }
  leave() { this.left = true; }
}

class FakePC {
  static all: FakePC[] = [];
  signalingState = 'stable';
  connectionState = 'new';
  iceConnectionState = 'new';
  localDescription: { type: string; sdp: string } | null = null;
  closed = false;
  pending = false;
  transceivers: unknown[] = [];
  onnegotiationneeded: (() => void) | null = null;
  onicecandidate = null; ontrack = null; onconnectionstatechange = null; oniceconnectionstatechange = null;
  constructor() { FakePC.all.push(this); }
  addTransceiver(kind: string) {
    const t = { sender: { replaceTrack: vi.fn(async () => {}) }, receiver: { track: { kind } }, direction: 'sendrecv' };
    this.transceivers.push(t);
    if (!this.pending) { this.pending = true; queueMicrotask(() => { this.pending = false; this.onnegotiationneeded?.(); }); } // browsers coalesce
    return t;
  }
  getTransceivers() { return this.transceivers; }
  async setLocalDescription() { this.localDescription = { type: 'offer', sdp: 'sdp-offer' }; }
  async setRemoteDescription() {}
  async addIceCandidate() {}
  restartIce() {}
  close() { this.closed = true; }
}

const fakeTrack = () => ({ kind: 'audio', enabled: true, stop: vi.fn(), onended: null });
const fakeStream = (tracks: unknown[] = []) => ({
  getTracks: () => tracks, getAudioTracks: () => tracks, getVideoTracks: () => [], addTrack: vi.fn(),
}) as unknown as MediaStream;

function setup(getUserMedia?: () => Promise<MediaStream>) {
  const sig = new FakeSignaling();
  const track = fakeTrack();
  const gum = vi.fn(getUserMedia ?? (async () => fakeStream([track])));
  const deps = {
    createSignaling: () => sig,
    createPeerConnection: () => new FakePC() as unknown as RTCPeerConnection,
    media: { getUserMedia: gum, enumerateDevices: async () => [] },
    createAudioContext: () => ({
      state: 'running', resume: async () => {}, close: async () => {},
      createAnalyser: () => ({ fftSize: 0, smoothingTimeConstant: 0, getByteTimeDomainData: () => {} }),
      createMediaStreamSource: () => ({ connect: () => {}, disconnect: () => {} }),
    }),
    createAudioElement: () => ({ pause: () => {}, play: async () => {} }) as unknown as HTMLAudioElement,
    createMediaStream: () => fakeStream(),
  } as unknown as VoiceSessionDeps;
  const session = new VoiceSession(deps);
  return { session, sig, gum, track };
}

const meta = (userId: string, extra: Partial<PresenceMeta> = {}): PresenceMeta => ({
  userId, username: userId, avatarUrl: null, muted: false, deafened: false, video: null, joinedAt: 1, ...extra,
});
const me = { channelId: 'c1', userId: 'm', username: 'Me', avatarUrl: null };
const flush = () => vi.advanceTimersByTimeAsync(0);

describe('VoiceSession', () => {
  beforeEach(() => { vi.useFakeTimers(); FakePC.all = []; });
  afterEach(() => { vi.useRealTimers(); });

  it('publishes presence once signaling is up and exposes the roster', async () => {
    const { session, sig } = setup();
    session.join(me);
    expect(session.getState().phase).toBe('connecting');
    sig.handlers.onStatus('connected');
    await flush();
    expect(session.getState().phase).toBe('joined');
    expect(sig.tracked[0]).toMatchObject({ userId: 'm', username: 'Me' });
    sig.handlers.onPresence([meta('m'), meta('z')]);
    expect(session.getState().participants.map(p => p.userId).sort()).toEqual(['m', 'z']);
  });

  it('never opens more than MAX_PEERS links, whatever the presence flood (anyone can join voice:<id>)', async () => {
    const { session, sig } = setup();
    session.join(me);
    sig.handlers.onStatus('connected');
    const flood = Array.from({ length: 500 }, (_, i) => meta(`x${String(i).padStart(3, '0')}`, { joinedAt: 1000 + i }));
    sig.handlers.onPresence([meta('m'), ...flood]);
    await flush();
    expect(FakePC.all.length).toBeLessThanOrEqual(MAX_PEERS);
    expect(session.getState().participants.length).toBeLessThanOrEqual(MAX_PEERS + 1);
  });

  it('the smaller userId offers; the larger one waits (then asks with hello)', async () => {
    const { session, sig } = setup();
    session.join(me); // 'm'
    sig.handlers.onStatus('connected');
    sig.handlers.onPresence([meta('m'), meta('z'), meta('a')]);
    await flush();
    const offers = sig.sent.filter(s => s.t === 'offer');
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ from: 'm', to: 'z' });
    expect(sig.sent.some(s => s.t === 'hello')).toBe(false);
    await vi.advanceTimersByTimeAsync(4100);
    expect(sig.sent.filter(s => s.t === 'hello')).toEqual([{ t: 'hello', from: 'm', to: 'a' }]);
  });

  it('closes the peer connection when a participant leaves or says bye', async () => {
    const { session, sig } = setup();
    session.join(me);
    sig.handlers.onStatus('connected');
    sig.handlers.onPresence([meta('m'), meta('z'), meta('y')]);
    await flush();
    expect(FakePC.all).toHaveLength(2);
    sig.handlers.onPresence([meta('m'), meta('z')]);
    expect(FakePC.all.filter(p => p.closed)).toHaveLength(1);
    sig.handlers.onMessage({ t: 'bye', from: 'z' });
    expect(FakePC.all.every(p => p.closed)).toBe(true);
    expect(Object.keys(session.getState().peerStatus)).toEqual([]);
  });

  it('leave() says bye, releases the channel, stops the mic and resets state', async () => {
    const { session, sig, track } = setup();
    session.join(me);
    sig.handlers.onStatus('connected');
    await flush();
    expect(session.getState().micStatus).toBe('ready');
    session.leave();
    expect(sig.sent.some(s => s.t === 'bye')).toBe(true);
    expect(sig.left).toBe(true);
    expect(track.stop).toHaveBeenCalled();
    expect(session.getState().phase).toBe('idle');
    expect(session.getState().channelId).toBeNull();
  });

  it('shows the permission error and stays muted when the mic is denied', async () => {
    const { session, sig } = setup(async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); });
    session.join(me);
    sig.handlers.onStatus('connected');
    await flush();
    const s = session.getState();
    expect(s.micStatus).toBe('denied');
    expect(s.micError).toBe('Microphone access was denied. Allow it in your system settings.');
    expect(s.muted).toBe(true);
  });

  it('reports a missing microphone', async () => {
    const { session } = setup(async () => { throw Object.assign(new Error('x'), { name: 'NotFoundError' }); });
    session.join(me);
    await flush();
    expect(session.getState().micStatus).toBe('not-found');
  });

  it('does not touch the microphone without the SPEAK permission', async () => {
    const { session, gum } = setup();
    session.setPermissions({ canSpeak: false, canVideo: true });
    session.join(me);
    await flush();
    expect(gum).not.toHaveBeenCalled();
    expect(session.getState().muted).toBe(true);
    session.setPermissions({ canSpeak: true, canVideo: true });
    await flush();
    expect(gum).toHaveBeenCalledTimes(1);
    expect(session.getState().micStatus).toBe('ready');
  });

  it('mute / deafen disable the outgoing track', async () => {
    const { session, track } = setup();
    session.join(me);
    await flush();
    expect(track.enabled).toBe(true);
    session.setControls({ muted: true, deafened: false });
    expect(track.enabled).toBe(false);
    session.setControls({ muted: false, deafened: true });
    expect(track.enabled).toBe(false);
    expect(session.getState().deafened).toBe(true);
    session.setControls({ muted: false, deafened: false });
    expect(track.enabled).toBe(true);
  });

  it('ignores stale or foreign signaling messages', async () => {
    const { session, sig } = setup();
    session.join(me);
    sig.handlers.onStatus('connected');
    sig.handlers.onPresence([meta('m'), meta('z')]);
    await flush();
    // answer for another session id, garbage, message for someone else: nothing must throw or create links
    sig.handlers.onMessage({ t: 'answer', from: 'z', to: 'm', sid: 'other', description: { type: 'answer', sdp: 'x' } });
    sig.handlers.onMessage({ nonsense: true });
    sig.handlers.onMessage({ t: 'candidate', from: 'z', to: 'someone-else', sid: 's', candidate: { candidate: 'c' } });
    expect(FakePC.all).toHaveLength(1);
  });

  it('only one voice channel at a time: joining another leaves the first', async () => {
    const { session, sig } = setup();
    session.join(me);
    session.join({ ...me, channelId: 'c2' });
    expect(sig.left).toBe(true);
    expect(session.getState().channelId).toBe('c2');
  });
});
