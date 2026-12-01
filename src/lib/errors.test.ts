import { describe, it, expect } from 'vitest';
import { errorMessage } from './errors';

describe('errorMessage', () => {
  it('lit Error, objet {message}, string, et fallback', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage({ message: 'pg error', code: '42501' })).toBe('pg error');
    expect(errorMessage('plain')).toBe('plain');
    expect(errorMessage(null)).toBe('Unknown error');
    expect(errorMessage(42, 'x')).toBe('x');
  });
});
