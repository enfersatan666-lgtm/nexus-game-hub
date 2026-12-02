import { describe, it, expect } from 'vitest';
import {
  groupChannels, moveChannel, moveChannelByOffset, moveCategory, moveCategoryByOffset,
  applyChannelPlacements, applyCategoryPlacements, nextChannelPosition, nextCategoryPosition,
  type ChannelWithCategory, type CategoryRow,
} from './channelOrder';

const ch = (id: string, position: number, category_id: string | null = null, type: ChannelWithCategory['type'] = 'text'): ChannelWithCategory =>
  ({ id, server_id: 's', name: id, type, topic: null, position, created_at: '', category_id });
const cat = (id: string, position: number): CategoryRow => ({ id, server_id: 's', name: id, position });

const cats = [cat('A', 0), cat('B', 1)];
const chans = [ch('u1', 0), ch('u2', 1, null, 'voice'), ch('a1', 0, 'A'), ch('a2', 1, 'A'), ch('b1', 0, 'B')];

describe('groupChannels', () => {
  it('splits by category, mixed types sorted by position, unknown category = uncategorized', () => {
    const g = groupChannels([...chans, ch('x', 5, 'ghost')], cats);
    expect(g.uncategorized.map(c => c.id)).toEqual(['u1', 'u2', 'x']);
    expect(g.groups.map(x => x.channels.map(c => c.id))).toEqual([['a1', 'a2'], ['b1']]);
  });
});

describe('moveChannel', () => {
  it('reorders inside a bucket', () => {
    expect(moveChannel(chans, cats, 'a2', 'A', 'a1')).toEqual([
      { id: 'a2', category_id: 'A', position: 0 },
      { id: 'a1', category_id: 'A', position: 1 },
    ]);
  });
  it('moves across categories and renumbers both buckets', () => {
    const r = moveChannel(chans, cats, 'a1', 'B', 'b1');
    expect(r).toContainEqual({ id: 'a1', category_id: 'B', position: 0 });
    expect(r).toContainEqual({ id: 'b1', category_id: 'B', position: 1 });
    expect(r).toContainEqual({ id: 'a2', category_id: 'A', position: 0 });
  });
  it('appends when beforeId is null and supports uncategorizing', () => {
    expect(moveChannel(chans, cats, 'a1', null, null)).toContainEqual({ id: 'a1', category_id: null, position: 2 });
  });
  it('returns nothing for a no-op or an unknown channel', () => {
    expect(moveChannel(chans, cats, 'a1', 'A', 'a2')).toEqual([]);
    expect(moveChannel(chans, cats, 'nope', 'A', null)).toEqual([]);
  });
  it('treats an unknown target category as uncategorized', () => {
    expect(moveChannel(chans, cats, 'a1', 'ghost', null).find(p => p.id === 'a1')?.category_id).toBeNull();
  });
  it('normalizes duplicated positions', () => {
    const dup = [ch('p', 0), ch('q', 0), ch('r', 0)];
    const r = moveChannel(dup, [], 'r', null, 'p');
    expect(applyChannelPlacements(dup, r).sort((a, b) => a.position - b.position).map(c => c.id)).toEqual(['r', 'p', 'q']);
  });
});

describe('moveChannelByOffset', () => {
  it('moves down and up within the bucket', () => {
    expect(moveChannelByOffset(chans, cats, 'u1', 1)).toEqual([
      { id: 'u2', category_id: null, position: 0 },
      { id: 'u1', category_id: null, position: 1 },
    ]);
    expect(moveChannelByOffset(chans, cats, 'a2', -1).map(p => p.id).sort()).toEqual(['a1', 'a2']);
  });
  it('does nothing at the edges', () => {
    expect(moveChannelByOffset(chans, cats, 'u1', -1)).toEqual([]);
    expect(moveChannelByOffset(chans, cats, 'a2', 1)).toEqual([]);
    expect(moveChannelByOffset(chans, cats, 'b1', 1)).toEqual([]);
  });
});

describe('categories', () => {
  it('moves a category', () => {
    expect(moveCategory(cats, 'B', 'A')).toEqual([{ id: 'B', position: 0 }, { id: 'A', position: 1 }]);
    expect(moveCategory(cats, 'A', null)).toEqual([{ id: 'B', position: 0 }, { id: 'A', position: 1 }]);
    expect(moveCategory(cats, 'A', 'B')).toEqual([]);
  });
  it('moves by offset with edge guards', () => {
    expect(moveCategoryByOffset(cats, 'A', 1)).toHaveLength(2);
    expect(moveCategoryByOffset(cats, 'A', -1)).toEqual([]);
    expect(moveCategoryByOffset(cats, 'B', 1)).toEqual([]);
  });
  it('applies placements', () => {
    expect(applyCategoryPlacements(cats, [{ id: 'A', position: 5 }]).find(c => c.id === 'A')?.position).toBe(5);
  });
});

describe('next positions', () => {
  it('appends after the last of the bucket', () => {
    expect(nextChannelPosition(chans, 'A')).toBe(2);
    expect(nextChannelPosition(chans, null)).toBe(2);
    expect(nextChannelPosition(chans, 'ghost')).toBe(0);
    expect(nextCategoryPosition(cats)).toBe(2);
    expect(nextCategoryPosition([])).toBe(0);
  });
});
