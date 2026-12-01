import { PEER_TIMING } from './config';
import type { IceCandidateInit, SessionDescriptionInit } from './protocol';
import { decideIncomingOffer, derivePeerStatus, type PeerStatus } from './negotiation';
import { applyPolicyToParameters, extractOutboundVideo, policySignature, type OutboundVideoStats, type VideoSendPolicy } from './videoQuality';

export interface PeerLinkOptions {
  peerId: string;
  /** Session id chosen by the initiator; every message of this link carries it. */
  sid: string;
  initiator: boolean;
  createPeerConnection: () => RTCPeerConnection;
  sendDescription: (description: SessionDescriptionInit) => void;
  sendCandidate: (candidate: IceCandidateInit) => void;
  /** Non-initiator only: no offer arrived in time, ask the initiator to (re)start. */
  requestOffer: () => void;
  onStatus: (status: PeerStatus) => void;
  onTrack: (track: MediaStreamTrack) => void;
  audioTrack: MediaStreamTrack | null;
  videoTrack: MediaStreamTrack | null;
}

/**
 * One RTCPeerConnection to one remote participant, with perfect negotiation.
 *
 * Audio and video use two permanent transceivers; mic / camera / screen changes are done with
 * RTCRtpSender.replaceTrack (no renegotiation). Real renegotiation (onnegotiationneeded) is still
 * handled for robustness (ICE restart, future extra tracks).
 *
 * The initiator creates the transceivers (=> first offer). The polite side waits for that offer and
 * then adopts the transceivers created by it, so the initial exchange can never glare.
 */
export class PeerLink {
  readonly sid: string;
  readonly peerId: string;
  readonly pc: RTCPeerConnection;
  status: PeerStatus = 'connecting';

  private readonly opts: PeerLinkOptions;
  private readonly polite: boolean;
  private makingOffer = false;
  private ignoreOffer = false;
  private hasRemote = false;
  private wasConnected = false;
  private closed = false;
  private autoRestarts = 0;
  private audioSender: RTCRtpSender | null = null;
  private videoSender: RTCRtpSender | null = null;
  private audioTrack: MediaStreamTrack | null;
  private videoTrack: MediaStreamTrack | null;
  private chain: Promise<void> = Promise.resolve();
  private policy: VideoSendPolicy | null = null;
  private appliedSig = '';
  private paramChain: Promise<void> = Promise.resolve();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private graceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: PeerLinkOptions) {
    this.opts = opts;
    this.sid = opts.sid;
    this.peerId = opts.peerId;
    this.polite = !opts.initiator;
    this.audioTrack = opts.audioTrack;
    this.videoTrack = opts.videoTrack;
    this.pc = opts.createPeerConnection();

    this.pc.onnegotiationneeded = () => { void this.negotiate(); };
    this.pc.onicecandidate = e => {
      if (e.candidate) opts.sendCandidate(e.candidate.toJSON() as IceCandidateInit);
    };
    this.pc.ontrack = e => opts.onTrack(e.track);
    this.pc.onconnectionstatechange = () => this.refreshStatus();
    this.pc.oniceconnectionstatechange = () => this.refreshStatus();

    this.later(PEER_TIMING.connectTimeoutMs, () => {
      if (this.status !== 'connected') this.setStatus('failed');
    });

    if (opts.initiator) {
      const a = this.pc.addTransceiver('audio', { direction: 'sendrecv' });
      const v = this.pc.addTransceiver('video', { direction: 'sendrecv' });
      this.audioSender = a.sender;
      this.videoSender = v.sender;
      if (this.audioTrack) void a.sender.replaceTrack(this.audioTrack).catch(() => {});
      if (this.videoTrack) void v.sender.replaceTrack(this.videoTrack).catch(() => {});
    } else {
      // Polite side: if the initiator's offer never shows up, ask for it.
      this.later(PEER_TIMING.helloRetryMs, () => { if (!this.hasRemote) opts.requestOffer(); });
    }
  }

  /** Queue an incoming description; processed strictly in order. */
  handleDescription(description: SessionDescriptionInit): void {
    this.enqueue(() => this.applyDescription(description));
  }

  handleCandidate(candidate: IceCandidateInit): void {
    this.enqueue(async () => {
      try {
        await this.pc.addIceCandidate(candidate);
      } catch (err) {
        if (!this.ignoreOffer) throw err;
      }
    });
  }

  setAudioTrack(track: MediaStreamTrack | null): void {
    this.audioTrack = track;
    if (this.audioSender) void this.audioSender.replaceTrack(track).catch(() => {});
  }

  setVideoTrack(track: MediaStreamTrack | null): void {
    this.videoTrack = track;
    this.appliedSig = '';
    if (this.videoSender) {
      void this.videoSender.replaceTrack(track).catch(() => {}).then(() => this.applyPolicy());
    }
  }

  /** Limits enforced on the outgoing video sender (bitrate, frame rate, downscale). null = none. */
  setVideoPolicy(policy: VideoSendPolicy | null): void {
    this.policy = policy;
    this.appliedSig = '';
    void this.applyPolicy();
  }

  /** Re-check the sender against the policy (cheap: skipped when nothing changed). */
  applyPolicy(): Promise<void> {
    this.paramChain = this.paramChain.then(() => this.doApplyPolicy()).catch(() => { /* sender gone / unsupported */ });
    return this.paramChain;
  }

  private async doApplyPolicy(): Promise<void> {
    const sender = this.videoSender;
    const track = this.videoTrack;
    const policy = this.policy;
    if (this.closed || !sender || !track || !policy || typeof sender.getParameters !== 'function') return;
    const settings = typeof track.getSettings === 'function' ? track.getSettings() : {};
    const size = { width: settings.width, height: settings.height };
    const sig = policySignature(policy, size);
    if (sig === this.appliedSig) return;
    const params = sender.getParameters();
    // Before the first negotiation the encodings may be empty: applying then would be lost.
    if (!params.encodings || params.encodings.length === 0) { if (this.pc.signalingState !== 'stable') return; }
    applyPolicyToParameters(params, policy, size);
    await sender.setParameters(params);
    this.appliedSig = sig;
  }

  /** Raw outbound video stats of this link (for the settings stats line). */
  async getVideoStats(): Promise<OutboundVideoStats | null> {
    const sender = this.videoSender;
    if (!sender || !this.videoTrack || typeof sender.getStats !== 'function') return null;
    try { return extractOutboundVideo(await sender.getStats()); } catch { return null; }
  }

  restartIce(): void {
    if (this.closed) return;
    try { this.pc.restartIce(); } catch { /* not supported: manual retry will rebuild the link */ }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.pc.onnegotiationneeded = null;
    this.pc.onicecandidate = null;
    this.pc.ontrack = null;
    this.pc.onconnectionstatechange = null;
    this.pc.oniceconnectionstatechange = null;
    try { this.pc.close(); } catch { /* ignore */ }
  }

  // ---- internals ----

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => { this.timers.delete(t); if (!this.closed) fn(); }, ms);
    this.timers.add(t);
  }

  private enqueue(job: () => Promise<void>): void {
    this.chain = this.chain.then(() => (this.closed ? undefined : job())).catch(() => {
      /* a bad message must not break the queue; connection state reports real failures */
    });
  }

  private async negotiate(): Promise<void> {
    // The polite side lets the initiator's first offer define the m-lines.
    if (this.closed || (this.polite && !this.hasRemote)) return;
    try {
      this.makingOffer = true;
      await this.pc.setLocalDescription();
      const d = this.pc.localDescription;
      if (d && (d.type === 'offer' || d.type === 'answer')) this.opts.sendDescription({ type: d.type, sdp: d.sdp });
    } catch {
      /* negotiation will be retried by the browser or by a manual retry */
    } finally {
      this.makingOffer = false;
    }
  }

  private async applyDescription(description: SessionDescriptionInit): Promise<void> {
    if (description.type === 'offer') {
      const verdict = decideIncomingOffer({
        polite: this.polite, makingOffer: this.makingOffer, signalingState: this.pc.signalingState,
      });
      this.ignoreOffer = verdict === 'ignore';
      if (this.ignoreOffer) return;
    }
    await this.pc.setRemoteDescription(description);
    this.hasRemote = true;
    if (description.type === 'offer') {
      this.adoptTransceivers();
      await this.pc.setLocalDescription();
      const d = this.pc.localDescription;
      if (d && (d.type === 'answer' || d.type === 'offer')) this.opts.sendDescription({ type: d.type, sdp: d.sdp });
    }
  }

  /** Polite side: take the transceivers created by the remote offer and attach our tracks. */
  private adoptTransceivers(): void {
    if (this.audioSender && this.videoSender) return;
    for (const t of this.pc.getTransceivers()) {
      const kind = t.receiver.track.kind;
      if (kind === 'audio' && !this.audioSender) {
        this.audioSender = t.sender;
        t.direction = 'sendrecv';
        if (this.audioTrack) void t.sender.replaceTrack(this.audioTrack).catch(() => {});
      } else if (kind === 'video' && !this.videoSender) {
        this.videoSender = t.sender;
        t.direction = 'sendrecv';
        if (this.videoTrack) void t.sender.replaceTrack(this.videoTrack).catch(() => {}).then(() => this.applyPolicy());
      }
    }
  }

  private refreshStatus(): void {
    if (this.closed) return;
    let next = derivePeerStatus(this.pc.connectionState, this.pc.iceConnectionState, this.wasConnected);
    if (next === 'connected') {
      this.wasConnected = true;
      this.autoRestarts = 0;
      this.appliedSig = '';
      void this.applyPolicy();
      if (this.graceTimer) { clearTimeout(this.graceTimer); this.graceTimer = null; }
    } else if (next === 'reconnecting' && !this.graceTimer) {
      this.graceTimer = setTimeout(() => {
        this.graceTimer = null;
        if (!this.closed && this.status === 'reconnecting') this.autoRestart();
      }, PEER_TIMING.disconnectGraceMs);
    } else if (next === 'failed' && this.canAutoRestart()) {
      this.autoRestart();
      next = 'reconnecting';
    }
    this.setStatus(next);
  }

  private canAutoRestart(): boolean {
    return this.wasConnected && this.autoRestarts < PEER_TIMING.maxAutoRestarts;
  }

  private autoRestart(): void {
    if (!this.canAutoRestart()) return;
    this.autoRestarts++;
    this.restartIce();
  }

  private setStatus(status: PeerStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.opts.onStatus(status);
  }
}
