import { describe, it, expect } from 'vitest';
import { friendlyAuthError, validateUsername, passwordStrength } from './authMessages';

describe('friendlyAuthError', () => {
  it('maps common Supabase errors to English copy', () => {
    expect(friendlyAuthError('Invalid login credentials')).toMatch(/incorrect email or password/i);
    expect(friendlyAuthError('User already registered')).toMatch(/already exists/i);
    expect(friendlyAuthError('Password should be at least 6 characters')).toMatch(/too weak/i);
    expect(friendlyAuthError('email rate limit exceeded')).toMatch(/too many attempts/i);
    expect(friendlyAuthError('Email logins are disabled')).toMatch(/disabled/i);
  });
  it('falls back to a generic message', () => {
    expect(friendlyAuthError('???')).toMatch(/something went wrong/i);
  });
});

describe('validateUsername', () => {
  it('enforces 2-32 characters', () => {
    expect(validateUsername('a')).not.toBeNull();
    expect(validateUsername('ab')).toBeNull();
    expect(validateUsername('x'.repeat(33))).not.toBeNull();
    expect(validateUsername('x'.repeat(32))).toBeNull();
  });
});

describe('passwordStrength', () => {
  it('scores passwords', () => {
    expect(passwordStrength('').score).toBe(0);
    expect(passwordStrength('abc').score).toBe(1);
    expect(passwordStrength('Abcdef12!x').score).toBe(4);
  });
});
