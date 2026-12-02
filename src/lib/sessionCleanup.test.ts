import { describe, expect, it } from 'vitest';
import { purgeUserLocalData } from './sessionCleanup';

function fakeStorage(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries));
  return {
    map,
    get length() { return map.size; },
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
  };
}

describe('purgeUserLocalData', () => {
  it('removes drafts and per-user markers, keeps device preferences', () => {
    const s = fakeStorage({
      'nexus:outbox:v1:u1': '[{"content":"secret draft"}]',
      'nexus:outbox:v1:u2': '[]',
      'nexus.groupSeen.u1': '{}',
      'nexus:welcome-seen:s1:u1': '1',
      'nexus-reduce-effects': '1',
      'nexus:notifications:enabled': 'true',
      'sb-x-auth-token': 'kept: supabase signOut removes it',
    });
    expect(purgeUserLocalData(s)).toBe(4);
    expect([...s.map.keys()].sort()).toEqual(['nexus-reduce-effects', 'nexus:notifications:enabled', 'sb-x-auth-token']);
  });
  it('never throws', () => {
    expect(purgeUserLocalData({ length: 1, key: () => { throw new Error('boom'); }, removeItem: () => {} })).toBe(0);
    expect(purgeUserLocalData(null)).toBe(0);
  });
});
