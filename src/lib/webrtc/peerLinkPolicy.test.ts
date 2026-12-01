import { describe, expect, it, vi } from 'vitest';
import { PeerLink } from './peerLink';
import type { VideoSendPolicy } from './videoQuality';

function setup(trackSize: { width: number; height: number }) {
  const params = { encodings: [{}] as Record<string, unknown>[], degradationPreference: 'balanced' };
  const sender = {
    replaceTrack: vi.fn(async () => {}),
    getParameters: vi.fn(() => params),
    setParameters: vi.fn(async () => {}),
  };
  const transceiver = { sender, receiver: { track: { kind: 'video' } }, direction: 'sendrecv' };
  const pc = {
    signalingState: 'stable', connectionState: 'new', iceConnectionState: 'new', localDescription: null,
    addTransceiver: () => transceiver, getTransceivers: () => [transceiver], close: () => {},
  };
  const track = { kind: 'video', getSettings: () => trackSize } as unknown as MediaStreamTrack;
  const link = new PeerLink({
    peerId: 'b', sid: 's', initiator: true, createPeerConnection: () => pc as unknown as RTCPeerConnection,
    sendDescription: () => {}, sendCandidate: () => {}, requestOffer: () => {}, onStatus: () => {}, onTrack: () => {},
    audioTrack: null, videoTrack: track,
  });
  return { link, sender, params };
}

const policy: VideoSendPolicy = { maxBitrateKbps: 2000, maxFramerate: 30, maxHeight: 720, degradation: 'maintain-framerate' };

describe('PeerLink video policy', () => {
  it('enforces bitrate, fps and downscale on the sender', async () => {
    const { link, sender, params } = setup({ width: 1920, height: 1080 });
    link.setVideoPolicy(policy);
    await link.applyPolicy();
    expect(sender.setParameters).toHaveBeenCalledTimes(1);
    expect(params.encodings[0]).toEqual({ maxBitrate: 2_000_000, maxFramerate: 30, scaleResolutionDownBy: 1.5 });
    expect(params.degradationPreference).toBe('maintain-framerate');
  });
  it('skips identical re-applies and re-applies when the policy changes', async () => {
    const { link, sender } = setup({ width: 1280, height: 720 });
    link.setVideoPolicy(policy);
    await link.applyPolicy();
    await link.applyPolicy();
    expect(sender.setParameters).toHaveBeenCalledTimes(1);
    link.setVideoPolicy({ ...policy, maxBitrateKbps: 1000 });
    await link.applyPolicy();
    expect(sender.setParameters).toHaveBeenCalledTimes(2);
  });
  it('does nothing without a policy and survives setParameters failures', async () => {
    const { link, sender } = setup({ width: 1280, height: 720 });
    await link.applyPolicy();
    expect(sender.setParameters).not.toHaveBeenCalled();
    sender.setParameters.mockRejectedValueOnce(new Error('InvalidModificationError'));
    link.setVideoPolicy(policy);
    await expect(link.applyPolicy()).resolves.toBeUndefined();
  });
});
