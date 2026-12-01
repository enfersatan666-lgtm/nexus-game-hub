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

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

function isDescription(v: unknown): v is SessionDescriptionInit {
  return isObj(v) && (v.type === 'offer' || v.type === 'answer') && typeof v.sdp === 'string';
}

function isCandidate(v: unknown): v is IceCandidateInit {
  return isObj(v) && typeof v.candidate === 'string';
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
    username: typeof raw.username === 'string' && raw.username ? raw.username : 'User',
    avatarUrl: typeof raw.avatarUrl === 'string' ? raw.avatarUrl : null,
    muted: raw.muted === true,
    deafened: raw.deafened === true,
    video: raw.video === 'camera' || raw.video === 'screen' ? raw.video : null,
    joinedAt: typeof raw.joinedAt === 'number' ? raw.joinedAt : 0,
  };
}

export const voiceTopic = (channelId: string) => `voice:${channelId}`;
