import { describe, expect, it } from 'vitest';
import { STUN_URLS, buildIceServers } from './config';
import { classifyMediaError, MIC_MESSAGES } from './mediaErrors';

describe('buildIceServers', () => {
  it('always includes both Google STUN servers', () => {
    const s = buildIceServers({});
    expect(s.map(x => x.urls)).toEqual(STUN_URLS);
    expect(STUN_URLS).toContain('stun:stun.l.google.com:19302');
    expect(STUN_URLS).toContain('stun:stun1.l.google.com:19302');
  });
  it('adds a TURN entry from env', () => {
    const s = buildIceServers({ VITE_TURN_URL: 'turn:a:3478, turns:b:5349', VITE_TURN_USERNAME: 'u', VITE_TURN_CREDENTIAL: 'p' });
    expect(s[s.length - 1]).toEqual({ urls: ['turn:a:3478', 'turns:b:5349'], username: 'u', credential: 'p' });
  });
});

describe('classifyMediaError', () => {
  it('maps DOMException names', () => {
    expect(classifyMediaError({ name: 'NotAllowedError' })).toBe('denied');
    expect(classifyMediaError({ name: 'NotFoundError' })).toBe('not-found');
    expect(classifyMediaError({ name: 'NotReadableError' })).toBe('in-use');
    expect(classifyMediaError({ name: 'OverconstrainedError' })).toBe('overconstrained');
    expect(classifyMediaError(new Error('x'))).toBe('error');
    expect(classifyMediaError(null)).toBe('error');
  });
  it('uses the documented English messages', () => {
    expect(MIC_MESSAGES.denied).toBe('Microphone access was denied. Allow it in your system settings.');
    expect(MIC_MESSAGES['not-found']).toMatch(/No microphone found/);
  });
});
