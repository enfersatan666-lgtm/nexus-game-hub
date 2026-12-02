import { describe, expect, it } from 'vitest';
import { TYPING_MAX_USERS, sanitizeTypingName } from './useTyping';

describe('sanitizeTypingName (typing broadcasts are sent by anyone who knows the channel id)', () => {
  it('keeps a normal name', () => { expect(sanitizeTypingName('  Alice  ')).toBe('Alice'); });
  it('strips control and bidi-override characters', () => {
    expect(sanitizeTypingName('Admin‮\u0000\n(mod)')).toBe('Admin (mod)');
  });
  it('bounds the length, even for a megabyte string', () => {
    expect(sanitizeTypingName('x'.repeat(1_000_000))?.length).toBe(40);
  });
  it('rejects empty and non-string values', () => {
    expect(sanitizeTypingName('​​ ')).toBeNull();
    expect(sanitizeTypingName(42)).toBeNull();
    expect(sanitizeTypingName({ toString: () => 'x' })).toBeNull();
  });
  it('limits the number of simultaneous typers', () => { expect(TYPING_MAX_USERS).toBeLessThanOrEqual(50); });
});
