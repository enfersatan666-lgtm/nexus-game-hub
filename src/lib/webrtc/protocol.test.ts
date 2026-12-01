import { describe, expect, it } from 'vitest';
import { isAddressedTo, parsePresenceMeta, parseVoiceMessage, voiceTopic } from './protocol';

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

describe('parsePresenceMeta', () => {
  it('normalises fields and rejects entries without userId', () => {
    expect(parsePresenceMeta({})).toBeNull();
    expect(parsePresenceMeta({ userId: 'u', video: 'weird', muted: 'yes' })).toEqual({
      userId: 'u', username: 'User', avatarUrl: null, muted: false, deafened: false, video: null, joinedAt: 0,
    });
    expect(parsePresenceMeta({ userId: 'u', username: 'Zed', muted: true, video: 'screen', joinedAt: 5, avatarUrl: 'x' }))
      .toMatchObject({ username: 'Zed', muted: true, video: 'screen', joinedAt: 5, avatarUrl: 'x' });
  });
  it('builds the channel topic', () => { expect(voiceTopic('c1')).toBe('voice:c1'); });
});
