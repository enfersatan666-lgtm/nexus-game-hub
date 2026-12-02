import { AUDIO_CONSTRAINTS, SIGNAL_EVENT, SPEAKING } from './config';
import { LevelMonitor, type AudioContextLike } from './levelMonitor';
import { CAMERA_MESSAGES, MIC_MESSAGES, SCREEN_ERROR, classifyMediaError } from './mediaErrors';
import { isInitiator, newSessionId, type PeerStatus } from './negotiation';
import { PeerLink } from './peerLink';
import type { Tier } from '@/lib/entitlements';
import {
  BANDWIDTH_NOTICE, DEFAULT_VIDEO_QUALITY, buildSendPolicy, buildVideoConstraints, resolveEffective,
  type ContentHint, type OutboundVideoStats, type SavedVideoQuality, type VideoSendPolicy, type VideoSource,
} from './videoQuality';
import {
  MAX_PEERS, isAddressedTo, parsePresenceMeta, parseVoiceMessage,
  type PresenceMeta, type VideoKind, type VoiceMessage,
} from './protocol';

export { SIGNAL_EVENT };

export interface SignalingHandlers {
  onMessage: (raw: unknown) => void;
  onPresence: (metas: unknown[]) => void;
  onStatus: (status: 'connected' | 'error' | 'closed') => void;
}

/** Thin abstraction over the Supabase Realtime channel `voice:<channelId>`. */
export interface SignalingChannel {
  join(handlers: SignalingHandlers): void;
  track(meta: PresenceMeta): Promise<void>;
  send(msg: VoiceMessage): Promise<void>;
  leave(): void;
}

export interface MediaDevicesLike {
  getUserMedia(c: MediaStreamConstraints): Promise<MediaStream>;
  getDisplayMedia?(c?: DisplayMediaStreamOptions): Promise<MediaStream>;
  enumerateDevices(): Promise<MediaDeviceInfo[]>;
  addEventListener?(type: 'devicechange', listener: () => void): void;
  removeEventListener?(type: 'devicechange', listener: () => void): void;
}

export interface VoiceSessionDeps {
  createSignaling: (channelId: string, selfId: string) => SignalingChannel;
  createPeerConnection: () => RTCPeerConnection;
  media: MediaDevicesLike;
  createAudioContext: () => AudioContextLike;
  createAudioElement: () => HTMLAudioElement;
  createMediaStream: (tracks?: MediaStreamTrack[]) => MediaStream;
  now?: () => number;
}

export type MicStatus = 'off' | 'requesting' | 'ready' | 'denied' | 'not-found' | 'error';
export type Phase = 'idle' | 'connecting' | 'joined' | 'error';

export interface ParticipantInfo extends PresenceMeta {
  isSelf: boolean;
}

export interface DeviceOption { id: string; label: string }

export interface VoiceSessionState {
  channelId: string | null;
  phase: Phase;
  signalingError: string | null;
  micStatus: MicStatus;
  micError: string | null;
  cameraOn: boolean;
  screenOn: boolean;
  mediaError: string | null;
  /** One-line notice when outgoing screen share was lowered because of the number of peers. */
  bandwidthNotice: string | null;
  /** Effective mute state broadcast to others (user mute, missing permission or no mic). */
  muted: boolean;
  deafened: boolean;
  participants: ParticipantInfo[];
  peerStatus: Record<string, PeerStatus>;
  speaking: Set<string>;
  /** Video streams by userId (local + remote). Only meaningful when the participant's `video` is set. */
  videos: Record<string, MediaStream>;
  inputs: DeviceOption[];
  outputs: DeviceOption[];
  inputDeviceId: string;
  outputDeviceId: string;
  canSetOutput: boolean;
}

export interface JoinParams { channelId: string; userId: string; username: string; avatarUrl: string | null }

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

interface PeerMedia {
  audioStream: MediaStream;
  videoStream: MediaStream;
  audioEl: SinkAudio | null;
}

const EMPTY_SET: Set<string> = new Set();

const initialState = (): VoiceSessionState => ({
  channelId: null, phase: 'idle', signalingError: null,
  micStatus: 'off', micError: null, cameraOn: false, screenOn: false, mediaError: null, bandwidthNotice: null,
  muted: false, deafened: false, participants: [], peerStatus: {}, speaking: EMPTY_SET, videos: {},
  inputs: [], outputs: [], inputDeviceId: '', outputDeviceId: '', canSetOutput: false,
});

export class VoiceSession {
  private state: VoiceSessionState = initialState();
  private listeners = new Set<() => void>();
  private readonly now: () => number;

  // user intent (survives leave/join)
  private wantMuted = false;
  private wantDeafened = false;
  private canSpeak = true;
  private canVideo = true;
  private inputDeviceId = '';
  private outputDeviceId = '';
  private quality: SavedVideoQuality & { tier: Tier } = { ...DEFAULT_VIDEO_QUALITY, tier: 'free' };

  // per-call
  private self: JoinParams | null = null;
  private joinedAt = 0;
  private epoch = 0;
  private signaling: SignalingChannel | null = null;
  private signalingReady = false;
  private links = new Map<string, PeerLink>();
  private linkBorn = new Map<string, number>();
  private peerMedia = new Map<string, PeerMedia>();
  private remoteMetas = new Map<string, PresenceMeta>();
  private lastTracked = '';
  private monitor: LevelMonitor | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private speakingSet = new Set<string>();
  private micStream: MediaStream | null = null;
  private cameraStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;
  private localVideoStream: MediaStream | null = null;
  private deviceListener: (() => void) | null = null;
  private policyTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: VoiceSessionDeps) {
    this.now = deps.now ?? Date.now;
    this.state.canSetOutput = typeof (deps.createAudioElement() as SinkAudio).setSinkId === 'function';
  }

  // ---------- store ----------
  subscribe = (l: () => void): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getState = (): VoiceSessionState => this.state;
  private set(patch: Partial<VoiceSessionState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(l => l());
  }

  get channelId(): string | null { return this.state.channelId; }
  get userId(): string | null { return this.self?.userId ?? null; }
  /** Live local mic RMS (0..1) for the level meter. Cheap, no re-render. */
  getLocalLevel(): number { return this.self && this.monitor ? this.monitor.getRms(this.self.userId) : 0; }

  // ---------- user intent ----------
  setControls(c: { muted: boolean; deafened: boolean }): void {
    this.wantMuted = c.muted;
    this.wantDeafened = c.deafened;
    this.applyControls();
  }

  setPermissions(p: { canSpeak: boolean; canVideo: boolean }): void {
    const speakChanged = p.canSpeak !== this.canSpeak;
    this.canSpeak = p.canSpeak;
    this.canVideo = p.canVideo;
    if (!this.self) return;
    if (speakChanged) {
      if (p.canSpeak) void this.startMic();
      else this.stopMic('off');
    }
    if (!p.canVideo) { this.stopCamera(); this.stopScreen(); }
    this.applyControls();
  }

  private effectiveMuted(): boolean {
    return this.wantMuted || !this.canSpeak || this.state.micStatus !== 'ready';
  }

  private applyControls(): void {
    const muted = this.effectiveMuted();
    this.micStream?.getAudioTracks().forEach(t => { t.enabled = !muted && !this.wantDeafened; });
    this.peerMedia.forEach(m => { if (m.audioEl) m.audioEl.muted = this.wantDeafened; });
    this.set({ muted, deafened: this.wantDeafened });
    this.rebuildParticipants();
    this.publishPresence();
  }

  // ---------- join / leave ----------
  join(p: JoinParams): void {
    if (this.self && this.state.channelId === p.channelId && this.state.phase !== 'error') return;
    if (this.self) this.leave();
    const epoch = ++this.epoch;
    this.self = p;
    this.joinedAt = this.now();
    this.lastTracked = '';
    this.signalingReady = false;
    this.set({ ...initialState(), channelId: p.channelId, phase: 'connecting',
      inputs: this.state.inputs, outputs: this.state.outputs, canSetOutput: this.state.canSetOutput,
      inputDeviceId: this.inputDeviceId, outputDeviceId: this.outputDeviceId,
      muted: this.effectiveMuted(), deafened: this.wantDeafened });

    this.monitor = new LevelMonitor(this.deps.createAudioContext, (id, speaking) => this.onSpeaking(id, speaking));
    this.tickTimer = setInterval(() => this.tick(), SPEAKING.tickMs);

    const sig = this.deps.createSignaling(p.channelId, p.userId);
    this.signaling = sig;
    sig.join({
      onMessage: raw => { if (epoch === this.epoch) this.onMessage(raw); },
      onPresence: metas => { if (epoch === this.epoch) this.onPresence(metas); },
      onStatus: status => { if (epoch === this.epoch) this.onSignalingStatus(status); },
    });

    this.rebuildParticipants();
    if (this.canSpeak) void this.startMic(); else this.set({ micStatus: 'off' });
    void this.refreshDevices();
    if (this.deps.media.addEventListener) {
      this.deviceListener = () => { void this.refreshDevices(); };
      this.deps.media.addEventListener('devicechange', this.deviceListener);
    }
  }

  /** Re-run the join after a signaling error. */
  retryConnection(): void {
    const p = this.self;
    if (!p) return;
    this.leave();
    this.join(p);
  }

  leave(): void {
    if (!this.self) return;
    const me = this.self;
    this.epoch++;
    const sig = this.signaling;
    if (sig && this.signalingReady) void sig.send({ t: 'bye', from: me.userId }).catch(() => {});
    // Same-topic channels are de-duplicated by supabase-js, so the channel must be released now
    // (the bye is queued first; peers also notice through the presence leave).
    sig?.leave();
    this.signaling = null;
    this.signalingReady = false;
    for (const id of [...this.links.keys()]) this.removeLink(id);
    this.peerMedia.forEach(m => this.disposeMedia(m));
    this.peerMedia.clear();
    this.stopTracks(this.micStream); this.micStream = null;
    this.stopTracks(this.cameraStream); this.cameraStream = null;
    this.stopTracks(this.screenStream); this.screenStream = null;
    this.localVideoStream = null;
    this.syncPolicyTimer();
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = null;
    this.monitor?.dispose();
    this.monitor = null;
    if (this.deviceListener) this.deps.media.removeEventListener?.('devicechange', this.deviceListener);
    this.deviceListener = null;
    this.remoteMetas.clear();
    this.speakingSet = new Set();
    this.self = null;
    const { inputs, outputs, canSetOutput } = this.state;
    this.set({ ...initialState(), inputs, outputs, canSetOutput,
      inputDeviceId: this.inputDeviceId, outputDeviceId: this.outputDeviceId });
  }

  // ---------- signaling ----------
  private onSignalingStatus(status: 'connected' | 'error' | 'closed'): void {
    if (status === 'connected') {
      this.signalingReady = true;
      this.set({ phase: 'joined', signalingError: null });
      this.publishPresence(true);
    } else if (status === 'error') {
      this.signalingReady = false;
      this.set({ phase: 'error', signalingError: 'Could not reach the voice signaling server.' });
    }
  }

  private selfMeta(): PresenceMeta {
    const me = this.self!;
    return {
      userId: me.userId, username: me.username, avatarUrl: me.avatarUrl,
      muted: this.effectiveMuted(), deafened: this.wantDeafened,
      video: this.currentVideoKind(), joinedAt: this.joinedAt,
    };
  }

  private publishPresence(force = false): void {
    if (!this.self || !this.signaling || !this.signalingReady) return;
    const meta = this.selfMeta();
    const key = JSON.stringify(meta);
    if (!force && key === this.lastTracked) return;
    this.lastTracked = key;
    void this.signaling.track(meta).catch(() => { this.lastTracked = ''; });
  }

  private onPresence(rawMetas: unknown[]): void {
    const me = this.self;
    if (!me) return;
    const next = new Map<string, PresenceMeta>();
    for (const raw of rawMetas) {
      const m = parsePresenceMeta(raw);
      if (m && m.userId !== me.userId) next.set(m.userId, m);
    }
    if (next.size > MAX_PEERS) {
      // Flood protection: keep the longest-present members (and anyone we are already linked with).
      const keep = [...next.values()]
        .sort((a, b) => Number(this.links.has(b.userId)) - Number(this.links.has(a.userId)) || a.joinedAt - b.joinedAt)
        .slice(0, MAX_PEERS);
      next.clear();
      for (const m of keep) next.set(m.userId, m);
    }
    this.remoteMetas = next;
    for (const id of [...this.links.keys()]) if (!next.has(id)) this.removeLink(id);
    for (const id of next.keys()) if (!this.links.has(id)) this.createLink(id, isInitiator(me.userId, id) ? newSessionId() : '');
    this.rebuildParticipants();
  }

  private send(msg: VoiceMessage): void {
    if (this.signaling && this.signalingReady) void this.signaling.send(msg).catch(() => {});
  }

  private onMessage(raw: unknown): void {
    const me = this.self;
    const msg = parseVoiceMessage(raw);
    if (!me || !msg || !isAddressedTo(msg, me.userId)) return;
    const from = msg.from;
    const link = this.links.get(from);
    switch (msg.t) {
      case 'bye':
        this.removeLink(from);
        break;
      case 'hello': {
        if (!isInitiator(me.userId, from)) return;
        const age = this.now() - (this.linkBorn.get(from) ?? 0);
        if (!link || (link.status !== 'connected' && age > 2000)) this.createLink(from, newSessionId());
        break;
      }
      case 'offer': {
        let l = link;
        if (!l || l.sid !== msg.sid) l = this.createLink(from, msg.sid);
        l.handleDescription(msg.description);
        break;
      }
      case 'answer':
        if (link && link.sid === msg.sid) link.handleDescription(msg.description);
        break;
      case 'candidate':
        if (link && link.sid === msg.sid) link.handleCandidate(msg.candidate);
        break;
    }
  }

  // ---------- peer links ----------
  private createLink(peerId: string, sid: string): PeerLink {
    const me = this.self!;
    if (this.links.has(peerId)) this.removeLink(peerId);
    const initiator = isInitiator(me.userId, peerId);
    const link: PeerLink = new PeerLink({
      peerId, sid, initiator,
      createPeerConnection: this.deps.createPeerConnection,
      sendDescription: d => this.send({ t: d.type, from: me.userId, to: peerId, sid, description: d } as VoiceMessage),
      sendCandidate: c => this.send({ t: 'candidate', from: me.userId, to: peerId, sid, candidate: c }),
      requestOffer: () => this.send({ t: 'hello', from: me.userId, to: peerId }),
      onStatus: s => { if (this.links.get(peerId) === link) this.set({ peerStatus: { ...this.state.peerStatus, [peerId]: s } }); },
      onTrack: t => { if (this.links.get(peerId) === link) this.onRemoteTrack(peerId, t); },
      audioTrack: this.micTrack(),
      videoTrack: this.videoTrack(),
    });
    this.links.set(peerId, link);
    this.linkBorn.set(peerId, this.now());
    this.pushVideoPolicy();
    this.set({ peerStatus: { ...this.state.peerStatus, [peerId]: 'connecting' } });
    return link;
  }

  private removeLink(peerId: string): void {
    const link = this.links.get(peerId);
    link?.close();
    this.links.delete(peerId);
    this.linkBorn.delete(peerId);
    const media = this.peerMedia.get(peerId);
    if (media) { this.disposeMedia(media); this.peerMedia.delete(peerId); }
    this.monitor?.remove(peerId);
    const peerStatus = { ...this.state.peerStatus }; delete peerStatus[peerId];
    const videos = { ...this.state.videos }; delete videos[peerId];
    this.set({ peerStatus, videos });
    this.pushVideoPolicy();
  }

  /** Manual retry button: rebuild the link from scratch. */
  retryPeer(peerId: string): void {
    const me = this.self;
    if (!me || !this.remoteMetas.has(peerId)) return;
    if (isInitiator(me.userId, peerId)) this.createLink(peerId, newSessionId());
    else { this.createLink(peerId, ''); this.send({ t: 'hello', from: me.userId, to: peerId }); }
  }

  private onRemoteTrack(peerId: string, track: MediaStreamTrack): void {
    let m = this.peerMedia.get(peerId);
    if (!m) {
      m = { audioStream: this.deps.createMediaStream(), videoStream: this.deps.createMediaStream(), audioEl: null };
      this.peerMedia.set(peerId, m);
    }
    if (track.kind === 'audio') {
      m.audioStream.addTrack(track);
      if (!m.audioEl) {
        const el = this.deps.createAudioElement() as SinkAudio;
        el.autoplay = true;
        el.muted = this.wantDeafened;
        el.srcObject = m.audioStream;
        if (this.outputDeviceId && el.setSinkId) void el.setSinkId(this.outputDeviceId).catch(() => {});
        void el.play?.()?.catch?.(() => {});
        m.audioEl = el;
      }
      this.monitor?.add(peerId, m.audioStream);
    } else {
      m.videoStream.addTrack(track);
      this.set({ videos: { ...this.state.videos, [peerId]: m.videoStream } });
    }
  }

  private disposeMedia(m: PeerMedia): void {
    if (m.audioEl) { m.audioEl.pause?.(); m.audioEl.srcObject = null; m.audioEl = null; }
  }

  // ---------- speaking ----------
  private tick(): void {
    const me = this.self;
    if (!me || !this.monitor) return;
    this.monitor.tick(this.now(), id => id === me.userId ? !this.effectiveMuted() && !this.wantDeafened : !this.remoteMetas.get(id)?.muted);
  }

  private onSpeaking(id: string, speaking: boolean): void {
    if (speaking === this.speakingSet.has(id)) return;
    const next = new Set(this.speakingSet);
    if (speaking) next.add(id); else next.delete(id);
    this.speakingSet = next;
    this.set({ speaking: next });
  }

  // ---------- microphone ----------
  private micTrack(): MediaStreamTrack | null {
    return this.micStream?.getAudioTracks()[0] ?? null;
  }

  /** (Re)acquire the microphone. Safe to call to retry after an error. */
  async startMic(): Promise<void> {
    const me = this.self;
    if (!me || !this.canSpeak || this.state.micStatus === 'requesting') return;
    const epoch = this.epoch;
    this.stopMic('requesting');
    let stream: MediaStream;
    try {
      stream = await this.getAudio(this.inputDeviceId);
    } catch (err) {
      if (epoch !== this.epoch) return;
      const kind = classifyMediaError(err);
      const k = kind === 'overconstrained' || kind === 'cancelled' ? 'error' : kind;
      this.set({ micStatus: k === 'denied' ? 'denied' : k === 'not-found' ? 'not-found' : 'error', micError: MIC_MESSAGES[k] });
      this.applyControls();
      return;
    }
    if (epoch !== this.epoch || !this.canSpeak) { this.stopTracks(stream); return; }
    this.micStream = stream;
    const track = stream.getAudioTracks()[0];
    track.onended = () => {
      if (this.micStream !== stream) return;
      this.stopMic('error');
      this.set({ micError: 'The microphone was disconnected.' });
      this.applyControls();
    };
    this.monitor?.add(me.userId, stream);
    this.links.forEach(l => l.setAudioTrack(track));
    this.set({ micStatus: 'ready', micError: null });
    this.applyControls();
    void this.refreshDevices();
  }

  private async getAudio(deviceId: string): Promise<MediaStream> {
    const audio: MediaTrackConstraints = { ...AUDIO_CONSTRAINTS, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) };
    try {
      return await this.deps.media.getUserMedia({ audio, video: false });
    } catch (err) {
      if (deviceId && classifyMediaError(err) === 'overconstrained') {
        this.inputDeviceId = '';
        this.set({ inputDeviceId: '' });
        return this.deps.media.getUserMedia({ audio: AUDIO_CONSTRAINTS, video: false });
      }
      throw err;
    }
  }

  private stopMic(status: MicStatus): void {
    const me = this.self;
    if (this.micStream) { this.stopTracks(this.micStream); this.micStream = null; }
    if (me) this.monitor?.remove(me.userId);
    this.links.forEach(l => l.setAudioTrack(null));
    this.set({ micStatus: status, micError: status === 'off' ? null : this.state.micError });
    if (status !== 'requesting') this.applyControls();
  }

  setInputDevice(id: string): void {
    this.inputDeviceId = id;
    this.set({ inputDeviceId: id });
    if (this.self && this.canSpeak) void this.startMic();
  }

  setOutputDevice(id: string): void {
    this.outputDeviceId = id;
    this.set({ outputDeviceId: id });
    this.peerMedia.forEach(m => { if (m.audioEl?.setSinkId) void m.audioEl.setSinkId(id).catch(() => {}); });
  }

  async refreshDevices(): Promise<void> {
    try {
      const all = await this.deps.media.enumerateDevices();
      const pick = (kind: MediaDeviceKind, fallback: string): DeviceOption[] =>
        all.filter(d => d.kind === kind && d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || `${fallback} ${i + 1}` }));
      this.set({ inputs: pick('audioinput', 'Microphone'), outputs: pick('audiooutput', 'Speaker') });
    } catch { /* enumeration unavailable */ }
  }

  // ---------- video ----------
  private currentVideoKind(): VideoKind | null {
    return this.screenStream ? 'screen' : this.cameraStream ? 'camera' : null;
  }

  private videoTrack(): MediaStreamTrack | null {
    return (this.screenStream ?? this.cameraStream)?.getVideoTracks()[0] ?? null;
  }

  private updateVideoSource(): void {
    const me = this.self;
    const track = this.videoTrack();
    this.links.forEach(l => l.setVideoTrack(track));
    this.pushVideoPolicy();
    this.syncPolicyTimer();
    this.localVideoStream = track ? this.deps.createMediaStream([track]) : null;
    const videos = { ...this.state.videos };
    if (me) { if (this.localVideoStream) videos[me.userId] = this.localVideoStream; else delete videos[me.userId]; }
    this.set({ videos, cameraOn: !!this.cameraStream, screenOn: !!this.screenStream });
    this.publishPresence();
    this.rebuildParticipants();
  }

  async toggleCamera(): Promise<void> {
    if (this.cameraStream) { this.stopCamera(); return; }
    if (!this.self || !this.canVideo) return;
    const epoch = this.epoch;
    try {
      const { camera, limits } = resolveEffective(this.quality.tier, this.quality);
      const stream = await this.deps.media.getUserMedia({ video: buildVideoConstraints(camera, limits), audio: false });
      if (epoch !== this.epoch || !this.canVideo) { this.stopTracks(stream); return; }
      stream.getVideoTracks()[0].onended = () => { if (this.cameraStream === stream) this.stopCamera(); };
      this.cameraStream = stream;
      this.set({ mediaError: null });
      this.updateVideoSource();
    } catch (err) {
      if (epoch !== this.epoch) return;
      const k = classifyMediaError(err);
      this.set({ mediaError: CAMERA_MESSAGES[k === 'overconstrained' || k === 'cancelled' ? 'error' : k] });
    }
  }

  private stopCamera(): void {
    if (!this.cameraStream) return;
    this.stopTracks(this.cameraStream);
    this.cameraStream = null;
    this.updateVideoSource();
  }

  async toggleScreen(): Promise<void> {
    if (this.screenStream) { this.stopScreen(); return; }
    if (!this.self || !this.canVideo) return;
    const epoch = this.epoch;
    if (!this.deps.media.getDisplayMedia) { this.set({ mediaError: 'Screen sharing is not supported here.' }); return; }
    try {
      const { screen, limits } = resolveEffective(this.quality.tier, this.quality);
      const stream = await this.deps.media.getDisplayMedia({ video: buildVideoConstraints(screen, limits), audio: false });
      if (epoch !== this.epoch || !this.canVideo) { this.stopTracks(stream); return; }
      this.setContentHint(stream.getVideoTracks()[0], this.quality.screenHint);
      // "Stop sharing" in the OS / browser UI ends the track
      stream.getVideoTracks()[0].onended = () => { if (this.screenStream === stream) this.stopScreen(); };
      this.screenStream = stream;
      this.set({ mediaError: null });
      this.updateVideoSource();
    } catch (err) {
      if (epoch !== this.epoch) return;
      // The user dismissing the picker is a NotAllowedError: not worth an error message.
      if (classifyMediaError(err) !== 'denied') this.set({ mediaError: SCREEN_ERROR });
    }
  }

  private stopScreen(): void {
    if (!this.screenStream) return;
    this.stopTracks(this.screenStream);
    this.screenStream = null;
    this.updateVideoSource();
  }

  // ---------- video quality (tier limits) ----------
  /** Tier + saved selection. Clamped to the tier here, so a downgraded user falls back by itself. */
  setVideoQuality(q: SavedVideoQuality & { tier: Tier }): void {
    const prev = this.quality;
    this.quality = q;
    const eff = resolveEffective(q.tier, q);
    const changed = (src: VideoSource, stream: MediaStream | null) => {
      const track = stream?.getVideoTracks()[0];
      if (!track) return;
      if (src === 'screen') this.setContentHint(track, q.screenHint);
      if (typeof track.applyConstraints !== 'function') return;
      const c = buildVideoConstraints(src === 'camera' ? eff.camera : eff.screen, eff.limits);
      void track.applyConstraints(c).catch(() => {}).then(() => this.pushVideoPolicy());
    };
    if (prev.tier !== q.tier || prev.cameraId !== q.cameraId) changed('camera', this.cameraStream);
    if (prev.tier !== q.tier || prev.screenId !== q.screenId || prev.screenHint !== q.screenHint) changed('screen', this.screenStream);
    this.pushVideoPolicy();
  }

  private setContentHint(track: MediaStreamTrack | undefined, hint: ContentHint): void {
    if (!track) return;
    try { (track as MediaStreamTrack & { contentHint?: string }).contentHint = hint; } catch { /* unsupported */ }
  }

  private currentPolicy(): { policy: VideoSendPolicy | null; meshCapped: boolean } {
    const kind = this.currentVideoKind();
    if (!kind) return { policy: null, meshCapped: false };
    const eff = resolveEffective(this.quality.tier, this.quality);
    const { policy, meshCapped } = buildSendPolicy({
      source: kind, preset: kind === 'screen' ? eff.screen : eff.camera, limits: eff.limits,
      peerCount: this.links.size, hint: this.quality.screenHint,
    });
    return { policy, meshCapped };
  }

  /** Enforce the policy on every sender (bitrate, fps, scaleResolutionDownBy) and refresh the mesh notice. */
  private pushVideoPolicy(): void {
    const { policy, meshCapped } = this.currentPolicy();
    this.links.forEach(l => l.setVideoPolicy(policy));
    const notice = meshCapped ? BANDWIDTH_NOTICE : null;
    if (notice !== this.state.bandwidthNotice) this.set({ bandwidthNotice: notice });
  }

  /** The shared screen can change size at any time: re-check the senders every few seconds while sharing. */
  private syncPolicyTimer(): void {
    const active = !!this.self && !!this.currentVideoKind();
    if (active && !this.policyTimer) this.policyTimer = setInterval(() => this.links.forEach(l => void l.applyPolicy()), 4000);
    else if (!active && this.policyTimer) { clearInterval(this.policyTimer); this.policyTimer = null; }
  }

  /** Raw stats of the outgoing video of the first peer that has some (null when nothing is sent). */
  async getOutgoingVideoStats(): Promise<(OutboundVideoStats & { peers: number }) | null> {
    for (const l of this.links.values()) {
      const s = await l.getVideoStats();
      if (s) return { ...s, peers: this.links.size };
    }
    return null;
  }

  dismissMediaError(): void { this.set({ mediaError: null }); }

  // ---------- helpers ----------
  private stopTracks(s: MediaStream | null): void {
    s?.getTracks().forEach(t => { t.onended = null; try { t.stop(); } catch { /* ignore */ } });
  }

  private rebuildParticipants(): void {
    const me = this.self;
    if (!me) { if (this.state.participants.length) this.set({ participants: [] }); return; }
    const list: ParticipantInfo[] = [{ ...this.selfMeta(), isSelf: true }];
    this.remoteMetas.forEach(m => list.push({ ...m, isSelf: false }));
    list.sort((a, b) => a.joinedAt - b.joinedAt || a.userId.localeCompare(b.userId));
    this.set({ participants: list });
  }
}
