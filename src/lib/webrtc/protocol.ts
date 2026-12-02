import { safeHttpsUrl } from '@/lib/safeUrl';

/** Signaling message schema (Supabase Realtime broadcast, event "sig") and presence metadata. */

export type VideoKind = 'camera' | 'screen';

export interface SessionDescriptionInit {
  type: 'offer' | 'answer';
  sdp: string;
}

export interface IceCandidateInit {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

interface Base { from: string }

/** "Please (re)start a link with me" - sent by a non-initiator that is waiting for an offer. */
export interface HelloMessage extends Base { t: 'hello'; to?: string }
export interface OfferMessage extends Base { t: 'offer'; to: string; sid: string; description: SessionDescriptionInit }
export interface AnswerMessage extends Base { t: 'answer'; to: string; sid: string; description: SessionDescriptionInit }
export interface CandidateMessage extends Base { t: 'candidate'; to: string; sid: string; candidate: IceCandidateInit }
export interface ByeMessage extends Base { t: 'bye' }

export type VoiceMessage = HelloMessage | OfferMessage | AnswerMessage | CandidateMessage | ByeMessage;

export interface PresenceMeta {
  userId: string;
  username: string;
  avatarUrl: string | null;
  muted: boolean;
  deafened: boolean;
  video: VideoKind | null;
  joinedAt: number;
}

/** Hard limits on untrusted fields: anyone can join a `voice:<id>` topic and send anything. */
export const MAX_ID_LENGTH = 80;
export const MAX_SDP_LENGTH = 64 * 1024;
export const MAX_CANDIDATE_LENGTH = 2048;
export const MAX_NAME_LENGTH = 64;
export const MAX_AVATAR_URL_LENGTH = 500;
/** Peer connections one client will open in a room; presence entries beyond it are ignored (a flood of fake members would otherwise create a WebRTC link each). */
export const MAX_PEERS = 24;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= MAX_ID_LENGTH;

/** Display text from a remote peer: control and bidi-override characters removed, whitespace collapsed, bounded. */
export function cleanPeerText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const t = v.slice(0, max * 4).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  return t || null;
}

function isDescription(v: unknown): v is SessionDescriptionInit {
  return isObj(v) && (v.type === 'offer' || v.type === 'answer') && typeof v.sdp === 'string' && v.sdp.length <= MAX_SDP_LENGTH;
}

function isCandidate(v: unknown): v is IceCandidateInit {
  return isObj(v) && typeof v.candidate === 'string' && v.candidate.length <= MAX_CANDIDATE_LENGTH;
}

/** Validates an untrusted broadcast payload. Returns null when malformed. */
export function parseVoiceMessage(raw: unknown): VoiceMessage | null {
  if (!isObj(raw) || !isStr(raw.from)) return null;
  const from = raw.from;
  switch (raw.t) {
    case 'hello':
      return { t: 'hello', from, to: isStr(raw.to) ? raw.to : undefined };
    case 'bye':
      return { t: 'bye', from };
    case 'offer':
    case 'answer':
      if (!isStr(raw.to) || !isStr(raw.sid) || !isDescription(raw.description)) return null;
      if (raw.description.type !== raw.t) return null;
      return { t: raw.t, from, to: raw.to, sid: raw.sid, description: raw.description } as VoiceMessage;
    case 'candidate':
      if (!isStr(raw.to) || !isStr(raw.sid) || !isCandidate(raw.candidate)) return null;
      return { t: 'candidate', from, to: raw.to, sid: raw.sid, candidate: raw.candidate };
    default:
      return null;
  }
}

/** True when a message is meant for `selfId` (broadcast hello/bye reach everyone). */
export function isAddressedTo(msg: VoiceMessage, selfId: string): boolean {
  if (msg.from === selfId) return false;
  if (msg.t === 'bye') return true;
  if (msg.t === 'hello') return msg.to === undefined || msg.to === selfId;
  return msg.to === selfId;
}

export function parsePresenceMeta(raw: unknown): PresenceMeta | null {
  if (!isObj(raw) || !isStr(raw.userId)) return null;
  return {
    userId: raw.userId,
    username: cleanPeerText(raw.username, MAX_NAME_LENGTH) ?? 'User',
    avatarUrl: typeof raw.avatarUrl === 'string' && raw.avatarUrl.length <= MAX_AVATAR_URL_LENGTH ? safeHttpsUrl(raw.avatarUrl) : null,
    muted: raw.muted === true,
    deafened: raw.deafened === true,
    video: raw.video === 'camera' || raw.video === 'screen' ? raw.video : null,
    joinedAt: typeof raw.joinedAt === 'number' && Number.isFinite(raw.joinedAt) ? raw.joinedAt : 0,
  };
}

export const voiceTopic = (channelId: string) => `voice:${channelId}`;
