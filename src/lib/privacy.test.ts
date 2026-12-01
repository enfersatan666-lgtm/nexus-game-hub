import { describe, it, expect } from 'vitest';
import { maskEmail } from './privacy';

describe('maskEmail', () => {
  it('keeps the first letter and the domain only', () => {
    expect(maskEmail('hugo.martin@gmail.com')).toBe('h••••••••@gmail.com');
    expect(maskEmail('hugo@gmail.com')).toBe('h•••@gmail.com');
  });
  it('never leaks short local parts and handles empty values', () => {
    expect(maskEmail('a@b.io')).toBe('a•••@b.io');
    expect(maskEmail('')).toBe('');
    expect(maskEmail(null)).toBe('');
    expect(maskEmail('weird')).not.toContain('weird');
  });
});
