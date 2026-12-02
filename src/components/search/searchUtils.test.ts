import { describe, it, expect } from 'vitest';
import {
  fuzzyScore, fuzzyFilter, splitHighlight, snippetAround, groupHitsByChannel, mergeHits, wrapIndex, type SearchHit,
} from './searchUtils';

const hit = (id: string, channel_id: string): SearchHit =>
  ({ id, channel_id, user_id: 'u', content: id, created_at: '2025-01-01', username: 'bob', avatar_url: null });

describe('fuzzy', () => {
  it('matches subsequences and rejects others', () => {
    expect(fuzzyScore('gnl', 'general')).not.toBeNull();
    expect(fuzzyScore('xyz', 'general')).toBeNull();
    expect(fuzzyScore('', 'anything')).toBe(0);
  });
  it('ignores case and accents', () => {
    expect(fuzzyScore('GEN', 'Général')).not.toBeNull();
  });
  it('ranks prefix/contiguous matches first', () => {
    const r = fuzzyFilter(['off-topic', 'general', 'gaming-news'], 'gen', s => s);
    expect(r[0]).toBe('general');
    expect(fuzzyFilter(['b', 'a'], '', s => s)).toEqual(['b', 'a']);
  });
});

describe('splitHighlight', () => {
  it('flags every case-insensitive occurrence', () => {
    expect(splitHighlight('Hello hello', 'hel')).toEqual([
      { text: 'Hel', match: true }, { text: 'lo ', match: false }, { text: 'hel', match: true }, { text: 'lo', match: false },
    ]);
  });
  it('treats regex characters literally and handles empty query', () => {
    expect(splitHighlight('a.b', '.')).toEqual([{ text: 'a', match: false }, { text: '.', match: true }, { text: 'b', match: false }]);
    expect(splitHighlight('abc', ' ')).toEqual([{ text: 'abc', match: false }]);
  });
});

describe('snippetAround', () => {
  it('keeps short content and trims long content around the match', () => {
    expect(snippetAround('short  text', 'text')).toBe('short text');
    const long = 'x'.repeat(300) + ' needle ' + 'y'.repeat(300);
    const s = snippetAround(long, 'needle', 20);
    expect(s).toContain('needle');
    expect(s.startsWith('…') && s.endsWith('…')).toBe(true);
    expect(s.length).toBeLessThan(80);
  });
});

describe('grouping and paging', () => {
  it('groups by channel in order of first appearance', () => {
    const g = groupHitsByChannel([hit('1', 'a'), hit('2', 'b'), hit('3', 'a')]);
    expect(g.map(x => [x.channelId, x.hits.map(h => h.id)])).toEqual([['a', ['1', '3']], ['b', ['2']]]);
  });
  it('merges pages without duplicates', () => {
    expect(mergeHits([hit('1', 'a')], [hit('1', 'a'), hit('2', 'a')]).map(h => h.id)).toEqual(['1', '2']);
  });
  it('wraps indexes', () => {
    expect(wrapIndex(-1, 3)).toBe(2);
    expect(wrapIndex(3, 3)).toBe(0);
    expect(wrapIndex(1, 0)).toBe(0);
  });
});
