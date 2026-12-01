import { describe, expect, it } from 'vitest';
import {
  callRoomId, groupSelectionId, isCallRoom, isFreshRing, pairConversationId, parseCancelMessage, parseRingMessage,
  parseSelection, ringTargetsMe, userRingTopic, type RingMessage,
} from './dmCall';
import { voiceTopic } from './protocol';

const ring = (over: Record<string, unknown> = {}) => ({
  t: 'ring', room: 'dm:a_b', kind: 'dm', from: { id: 'a', username: 'Alice', avatarUrl: null }, groupId: null, groupName: null, ts: 1000, ...over,
});

describe('room ids', () => {
  it('is the same on both devices regardless of order', () => {
    expect(pairConversationId('b', 'a')).toBe('a_b');
    expect(pairConversationId('a', 'b')).toBe(pairConversationId('b', 'a'));
    expect(callRoomId(pairConversationId('b', 'a'))).toBe('dm:a_b');
  });
  it('maps to a voice topic that cannot collide with a channel id', () => {
    expect(voiceTopic(callRoomId('g1'))).toBe('voice:dm:g1');
    expect(isCallRoom('dm:g1')).toBe(true);
    expect(isCallRoom('3f2a-uuid')).toBe(false);
    expect(isCallRoom(null)).toBe(false);
    expect(userRingTopic('u1')).toBe('user:u1');
  });
});

describe('parseRingMessage', () => {
  it('accepts a 1:1 ring and a group ring', () => {
    expect(parseRingMessage(ring())?.from.username).toBe('Alice');
    const g = parseRingMessage(ring({ kind: 'group', room: 'dm:g1', groupId: 'g1', groupName: ' Squad ' }));
    expect(g?.groupName).toBe('Squad');
  });
  it('rejects malformed payloads', () => {
    for (const bad of [
      null, 3, 'x', {}, ring({ t: 'nope' }), ring({ room: 'voice-channel' }), ring({ room: 7 }), ring({ kind: 'x' }),
      ring({ ts: 'now' }), ring({ ts: NaN }), ring({ from: null }), ring({ from: { id: 'a b', username: 'x' } }),
      ring({ from: { id: 'a', username: '   ' } }), ring({ kind: 'group', groupId: null }), ring({ room: `dm:${'x'.repeat(200)}` }),
    ]) expect(parseRingMessage(bad)).toBeNull();
  });
  it('drops non-https avatars and caps text', () => {
    const m = parseRingMessage(ring({ from: { id: 'a', username: 'n'.repeat(200), avatarUrl: 'javascript:1' } }));
    expect(m?.from.avatarUrl).toBeNull();
    expect(m?.from.username).toHaveLength(64);
  });
});

describe('parseCancelMessage / freshness', () => {
  it('validates cancel', () => {
    expect(parseCancelMessage({ t: 'cancel', room: 'dm:a_b', from: 'a', ts: 1 })).toEqual({ t: 'cancel', room: 'dm:a_b', from: 'a', ts: 1 });
    expect(parseCancelMessage({ t: 'cancel', room: 'x', from: 'a', ts: 1 })).toBeNull();
    expect(parseCancelMessage({ t: 'ring', room: 'dm:x', from: 'a', ts: 1 })).toBeNull();
  });
  it('rejects stale messages', () => {
    expect(isFreshRing({ ts: 1000 }, 1000 + 59_000)).toBe(true);
    expect(isFreshRing({ ts: 1000 }, 1000 + 61_000)).toBe(false);
  });
});

describe('ringTargetsMe', () => {
  const groups = new Set(['g1']);
  const dm = parseRingMessage(ring()) as RingMessage;
  it('1:1 only when the room is the pair room with me', () => {
    expect(ringTargetsMe(dm, 'b', groups)).toBe(true);
    expect(ringTargetsMe(dm, 'c', groups)).toBe(false);
    expect(ringTargetsMe(dm, 'a', groups)).toBe(false);
  });
  it('group only for groups I belong to with a matching room', () => {
    const g = parseRingMessage(ring({ kind: 'group', room: 'dm:g1', groupId: 'g1' })) as RingMessage;
    expect(ringTargetsMe(g, 'b', groups)).toBe(true);
    expect(ringTargetsMe(g, 'b', new Set())).toBe(false);
    expect(ringTargetsMe({ ...g, room: 'dm:other' }, 'b', groups)).toBe(false);
  });
});

describe('selection key', () => {
  it('distinguishes users and groups', () => {
    expect(parseSelection('u1')).toEqual({ kind: 'dm', userId: 'u1' });
    expect(parseSelection(groupSelectionId('g1'))).toEqual({ kind: 'group', groupId: 'g1' });
    expect(parseSelection(null)).toBeNull();
  });
});
