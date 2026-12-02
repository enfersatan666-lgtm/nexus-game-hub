import { describe, expect, it } from 'vitest';
import {
  MAX_CANDIDATE_LENGTH, MAX_ID_LENGTH, MAX_NAME_LENGTH, MAX_PEERS, MAX_SDP_LENGTH, isAddressedTo, parsePresenceMeta, parseVoiceMessage, voiceTopic,
} from './protocol';

const desc = (type: 'offer' | 'answer') => ({ type, sdp: 'v=0' });

describe('parseVoiceMessage', () => {
  it('accepts well-formed messages', () => {
    expect(parseVoiceMessage({ t: 'hello', from: 'a' })).toEqual({ t: 'hello', from: 'a', to: undefined });
    expect(parseVoiceMessage({ t: 'hello', from: 'a', to: 'b' })?.t).toBe('hello');
    expect(parseVoiceMessage({ t: 'bye', from: 'a' })).toEqual({ t: 'bye', from: 'a' });
    expect(parseVoiceMessage({ t: 'offer', from: 'a', to: 'b', sid: 's', description: desc('offer') })?.t).toBe('offer');
    expect(parseVoiceMessage({ t: 'answer', from: 'a', to: 'b', sid: 's', description: desc('answer') })?.t).toBe('answer');
    expect(parseVoiceMessage({ t: 'candidate', from: 'a', to: 'b', sid: 's', candidate: { candidate: 'x' } })?.t).toBe('candidate');
  });

  it('rejects garbage', () => {
    for (const bad of [null, undefined, 3, 'x', {}, { t: 'hello' }, { t: 'nope', from: 'a' }, { t: 'hello', from: '' }]) {
      expect(parseVoiceMessage(bad)).toBeNull();
    }
  });

  it('rejects offers/answers with a missing target, sid or mismatching description type', () => {
    expect(parseVoiceMessage({ t: 'offer', from: 'a', sid: 's', description: desc('offer') })).toBeNull();
    expect(parseVoiceMessage({ t: 'offer', from: 'a', to: 'b', description: desc('offer') })).toBeNull();
    expect(parseVoiceMessage({ t: 'offer', from: 'a', to: 'b', sid: 's', description: desc('answer') })).toBeNull();
    expect(parseVoiceMessage({ t: 'offer', from: 'a', to: 'b', sid: 's', description: { type: 'offer' } })).toBeNull();
    expect(parseVoiceMessage({ t: 'candidate', from: 'a', to: 'b', sid: 's', candidate: {} })).toBeNull();
  });
});

describe('isAddressedTo', () => {
  it('filters by recipient and ignores own messages', () => {
    const offer = parseVoiceMessage({ t: 'offer', from: 'a', to: 'b', sid: 's', description: desc('offer') })!;
    expect(isAddressedTo(offer, 'b')).toBe(true);
    expect(isAddressedTo(offer, 'c')).toBe(false);
    expect(isAddressedTo(offer, 'a')).toBe(false);
    expect(isAddressedTo({ t: 'bye', from: 'a' }, 'c')).toBe(true);
    expect(isAddressedTo({ t: 'hello', from: 'a' }, 'c')).toBe(true);
    expect(isAddressedTo({ t: 'hello', from: 'a', to: 'b' }, 'c')).toBe(false);
  });
});

describe('size limits on untrusted signaling', () => {
  it('refuses oversized sdp, candidates and ids', () => {
    const big = 'a'.repeat(MAX_SDP_LENGTH + 1);
    expect(parseVoiceMessage({ t: 'offer', from: 'a', to: 'b', sid: 's', description: { type: 'offer', sdp: big } })).toBeNull();
    expect(parseVoiceMessage({ t: 'offer', from: 'a', to: 'b', sid: 's', description: { type: 'offer', sdp: 'v=0' } })).not.toBeNull();
    expect(parseVoiceMessage({ t: 'candidate', from: 'a', to: 'b', sid: 's', candidate: { candidate: 'c'.repeat(MAX_CANDIDATE_LENGTH + 1) } })).toBeNull();
    expect(parseVoiceMessage({ t: 'bye', from: 'f'.repeat(MAX_ID_LENGTH + 1) })).toBeNull();
    expect(parseVoiceMessage({ t: 'hello', from: 'a', to: 't'.repeat(MAX_ID_LENGTH + 1) })?.t).toBe('hello');
  });
  it('caps how many peers one client links with', () => { expect(MAX_PEERS).toBeGreaterThan(1); expect(MAX_PEERS).toBeLessThanOrEqual(50); });
});

describe('parsePresenceMeta', () => {
  it('normalises fields and rejects entries without userId', () => {
    expect(parsePresenceMeta({})).toBeNull();
    expect(parsePresenceMeta({ userId: 'u', video: 'weird', muted: 'yes' })).toEqual({
      userId: 'u', username: 'User', avatarUrl: null, muted: false, deafened: false, video: null, joinedAt: 0,
    });
    expect(parsePresenceMeta({ userId: 'u', username: 'Zed', muted: true, video: 'screen', joinedAt: 5, avatarUrl: 'https://cdn.example/a.png' }))
      .toMatchObject({ username: 'Zed', muted: true, video: 'screen', joinedAt: 5, avatarUrl: 'https://cdn.example/a.png' });
  });
  it('sanitises hostile peer fields', () => {
    const m = parsePresenceMeta({ userId: 'u', username: `  Admin\u202e\u0000\n  (official) ${'z'.repeat(500)}`, avatarUrl: 'javascript:alert(1)', joinedAt: Infinity });
    expect(m?.username.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
    // eslint-disable-next-line no-control-regex
    expect(m?.username).not.toMatch(/[\u202e\u0000\n]/);
    expect(m?.avatarUrl).toBeNull();
    expect(m?.joinedAt).toBe(0);
    expect(parsePresenceMeta({ userId: 'u', avatarUrl: 'http://a.example/x.png' })?.avatarUrl).toBeNull();
    expect(parsePresenceMeta({ userId: 'u', avatarUrl: `https://a.example/${'x'.repeat(600)}` })?.avatarUrl).toBeNull();
    expect(parsePresenceMeta({ userId: 'x'.repeat(MAX_ID_LENGTH + 1) })).toBeNull();
  });
  it('builds the channel topic', () => { expect(voiceTopic('c1')).toBe('voice:c1'); });
});
