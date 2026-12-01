import { describe, it, expect } from 'vitest';
import { errorMessage, friendlyError, isNetworkError } from './errors';

describe('errorMessage', () => {
  it('lit Error, objet {message}, string, et fallback', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage({ message: 'pg error', code: '42501' })).toBe('pg error');
    expect(errorMessage('plain')).toBe('plain');
    expect(errorMessage(null)).toBe('Unknown error');
    expect(errorMessage(42, 'x')).toBe('x');
  });
});

describe('friendlyError / isNetworkError', () => {
  it('detects network failures', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError({ message: 'TypeError: NetworkError when attempting to fetch resource.' })).toBe(true);
    expect(isNetworkError(new Error('Load failed'))).toBe(true);
    expect(isNetworkError({ message: 'duplicate key', code: '23505' })).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });

  it('maps PostgREST / HTTP errors to plain English', () => {
    expect(friendlyError(new TypeError('Failed to fetch'))).toMatch(/network error/i);
    expect(friendlyError({ message: 'JWT expired', code: 'PGRST301' })).toMatch(/session has expired/i);
    expect(friendlyError({ message: 'x', code: 'PGRST116' })).toMatch(/could not find/i);
    expect(friendlyError({ message: 'x', code: '23503' })).toMatch(/no longer exists/i);
    expect(friendlyError({ message: 'canceling statement due to statement timeout', code: '57014' })).toMatch(/too long/i);
    expect(friendlyError({ message: 'oops', status: 503 })).toMatch(/server is having trouble/i);
    expect(friendlyError({ message: 'oops', status: 403 })).toMatch(/permission denied/i);
    expect(friendlyError({ message: 'oops', status: 429 })).toMatch(/too many requests/i);
  });

  it('keeps the raw message or the fallback otherwise', () => {
    expect(friendlyError(new Error('custom'))).toBe('custom');
    expect(friendlyError(null)).toBe('Something went wrong. Please try again.');
  });
});
