/**
 * Private (DM / group) calls. A call is a voice room `dm:<conversationId>` run by the same VoiceSession as server voice
 * channels, signalled only over Supabase Realtime (`voice:dm:<id>`), never through the voice_presence table.
 * Ringing: broadcast 'ring' / 'cancel' on the callee's personal channel `user:<userId>`.
 */

export const RING_EVENT = 'ring';
export const CANCEL_EVENT = 'cancel';
/** A ring is shown for 30 s, then dismisses itself. */
export const RING_TTL_MS = 30_000;
/** Messages older than this (clock skew included) are ignored. */
export const RING_MAX_AGE_MS = 60_000;

export const userRingTopic = (userId: string) => `user:${userId}`;

/** Stable id of a 1:1 conversation: the two user ids sorted, joined by "_". Same value on both devices. */
export function pairConversationId(a: string, b: string): string {
  return [a, b].sort().join('_');
}

/** Room id handed to VoiceSession.join (realtime topic becomes `voice:dm:<conversationId>`). */
export const callRoomId = (conversationId: string) => `dm:${conversationId}`;
export const isCallRoom = (room: string | null | undefined): room is string => typeof room === 'string' && room.startsWith('dm:');

export interface RingFrom { id: string; username: string; avatarUrl: string | null }
export interface RingMessage {
  t: 'ring';
  room: string;
  kind: 'dm' | 'group';
  from: RingFrom;
  /** Group conversations only. */
  groupId: string | null;
  groupName: string | null;
  ts: number;
}
export interface CancelMessage { t: 'cancel'; room: string; from: string; ts: number }

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

const cleanText = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  let spaced = '';
  for (const ch of v) { const c = ch.charCodeAt(0); spaced += c < 32 || c === 127 ? ' ' : ch; }
  const t = spaced.replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};

/** Validates an untrusted broadcast payload. Returns null when malformed. */
export function parseRingMessage(raw: unknown): RingMessage | null {
  if (!isObj(raw) || raw.t !== 'ring') return null;
  if (typeof raw.room !== 'string' || raw.room.length > 120 || !isCallRoom(raw.room)) return null;
  if (raw.kind !== 'dm' && raw.kind !== 'group') return null;
  if (typeof raw.ts !== 'number' || !Number.isFinite(raw.ts)) return null;
  const from = raw.from;
  if (!isObj(from) || typeof from.id !== 'string' || !ID.test(from.id)) return null;
  const username = cleanText(from.username, 64);
  if (!username) return null;
  const avatarUrl = typeof from.avatarUrl === 'string' && /^https:\/\//i.test(from.avatarUrl) && from.avatarUrl.length <= 500 ? from.avatarUrl : null;
  let groupId: string | null = null;
  if (raw.kind === 'group') {
    if (typeof raw.groupId !== 'string' || !ID.test(raw.groupId)) return null;
    groupId = raw.groupId;
  }
  return {
    t: 'ring', room: raw.room, kind: raw.kind, from: { id: from.id, username, avatarUrl },
    groupId, groupName: cleanText(raw.groupName, 60), ts: raw.ts,
  };
}

export function parseCancelMessage(raw: unknown): CancelMessage | null {
  if (!isObj(raw) || raw.t !== 'cancel') return null;
  if (typeof raw.room !== 'string' || raw.room.length > 120 || !isCallRoom(raw.room)) return null;
  if (typeof raw.from !== 'string' || !ID.test(raw.from)) return null;
  if (typeof raw.ts !== 'number' || !Number.isFinite(raw.ts)) return null;
  return { t: 'cancel', room: raw.room, from: raw.from, ts: raw.ts };
}

export const isFreshRing = (m: { ts: number }, now: number): boolean => Math.abs(now - m.ts) <= RING_MAX_AGE_MS;

/**
 * Anti-spoofing: the room of a ring must be exactly the room we would compute ourselves.
 * 1:1 -> room of the sorted pair (caller, me). Group -> a group I belong to. Never rings for myself.
 */
export function ringTargetsMe(msg: RingMessage, selfId: string, myGroupIds: ReadonlySet<string>): boolean {
  if (msg.from.id === selfId) return false;
  if (msg.kind === 'dm') return msg.room === callRoomId(pairConversationId(msg.from.id, selfId));
  return !!msg.groupId && myGroupIds.has(msg.groupId) && msg.room === callRoomId(msg.groupId);
}

// ---------------------------------------------------------------- anti-spam

/** Rings shown at the same time (a stranger cannot bury the screen under call banners). */
export const RING_MAX_SIMULTANEOUS = 3;
/** One caller can ring me at most once per this delay (a decline does not reset it). */
export const RING_CALLER_COOLDOWN_MS = 15_000;
/** Rings accepted per minute, all callers together. */
export const RING_MAX_PER_MINUTE = 8;
const LIMITER_MAX_KEYS = 200;

export interface RingLimiter {
  /** True when this ring may be shown. `active` = rings currently on screen. Records the ring when it returns true. */
  allow(m: Pick<RingMessage, 'room' | 'ts'> & { from: { id: string } }, now: number, active: number): boolean;
}

/**
 * Anyone with an account can broadcast on `user:<id>`: a ring is NOT authenticated. This limiter bounds what a
 * stranger can do with it: replays of the same payload, one caller ringing again and again, too many banners at once.
 */
export function createRingLimiter(): RingLimiter {
  const lastByCaller = new Map<string, number>();
  const seen = new Map<string, number>();
  let recent: number[] = [];
  const trim = (map: Map<string, number>) => {
    while (map.size > LIMITER_MAX_KEYS) {
      const oldest = map.keys().next();
      if (oldest.done) break;
      map.delete(oldest.value);
    }
  };
  return {
    allow(m, now, active) {
      if (active >= RING_MAX_SIMULTANEOUS) return false;
      const key = `${m.room}:${m.ts}`;
      if (seen.has(key)) return false;
      const last = lastByCaller.get(m.from.id);
      if (last !== undefined && now - last < RING_CALLER_COOLDOWN_MS) return false;
      recent = recent.filter(t => now - t < 60_000);
      if (recent.length >= RING_MAX_PER_MINUTE) return false;
      seen.set(key, now);
      lastByCaller.delete(m.from.id);
      lastByCaller.set(m.from.id, now);
      recent.push(now);
      trim(seen);
      trim(lastByCaller);
      return true;
    },
  };
}

/** DirectMessages selection key: a user id for 1:1, "group:<id>" for a group conversation. */
export const GROUP_SELECTION_PREFIX = 'group:';
export const groupSelectionId = (groupId: string) => `${GROUP_SELECTION_PREFIX}${groupId}`;
export function parseSelection(sel: string | null): { kind: 'dm'; userId: string } | { kind: 'group'; groupId: string } | null {
  if (!sel) return null;
  return sel.startsWith(GROUP_SELECTION_PREFIX)
    ? { kind: 'group', groupId: sel.slice(GROUP_SELECTION_PREFIX.length) }
    : { kind: 'dm', userId: sel };
}
