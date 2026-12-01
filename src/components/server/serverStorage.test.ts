import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadCollapsed, saveCollapsed, hasSeenWelcome, markWelcomeSeen, welcomeSeenKey } from './serverStorage';

describe('serverStorage', () => {
  beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

  it('round-trips collapsed categories per server', () => {
    saveCollapsed('s1', new Set(['a', 'b']));
    expect([...loadCollapsed('s1')].sort()).toEqual(['a', 'b']);
    expect(loadCollapsed('s2').size).toBe(0);
  });
  it('ignores corrupted data', () => {
    localStorage.setItem('nexus:collapsed-categories:s1', '{oops');
    expect(loadCollapsed('s1').size).toBe(0);
    localStorage.setItem('nexus:collapsed-categories:s1', '[1,"x"]');
    expect([...loadCollapsed('s1')]).toEqual(['x']);
  });
  it('tracks the welcome screen per server and user', () => {
    expect(hasSeenWelcome('s', 'u')).toBe(false);
    markWelcomeSeen('s', 'u');
    expect(hasSeenWelcome('s', 'u')).toBe(true);
    expect(hasSeenWelcome('s', 'other')).toBe(false);
    expect(welcomeSeenKey('s', 'u')).toContain('s:u');
  });
  it('never throws when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    expect(loadCollapsed('s').size).toBe(0);
    expect(hasSeenWelcome('s', 'u')).toBe(false);
    expect(() => { saveCollapsed('s', new Set(['a'])); markWelcomeSeen('s', 'u'); }).not.toThrow();
  });
});
