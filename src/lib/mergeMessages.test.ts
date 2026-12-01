import { describe, it, expect } from 'vitest';
import { mergeLatestPage } from './mergeMessages';

const m = (id: string, t: number) => ({ id, created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, t)).toISOString() });
const ids = (l: { id: string }[]) => l.map(x => x.id);

describe('mergeLatestPage', () => {
  it('adds missed messages without duplicates', () => {
    const prev = [m('a', 1), m('b', 2)];
    const out = mergeLatestPage(prev, [m('a', 1), m('b', 2), m('c', 3)], false);
    expect(ids(out)).toEqual(['a', 'b', 'c']);
  });

  it('server rows replace local copies (edits)', () => {
    const edited = { ...m('a', 1), content: 'new' };
    const out = mergeLatestPage([{ ...m('a', 1), content: 'old' }], [edited], false);
    expect(out).toEqual([edited]);
  });

  it('keeps optimistic temp messages at the end', () => {
    const out = mergeLatestPage([m('a', 1), m('temp_1', 9)], [m('a', 1), m('b', 2)], false);
    expect(ids(out)).toEqual(['a', 'b', 'temp_1']);
  });

  it('drops in-window messages deleted meanwhile but keeps older history when the page is full', () => {
    const prev = [m('old', 1), m('y', 6), m('x', 8)];
    const out = mergeLatestPage(prev, [m('y', 6), m('z', 9)], true);
    expect(ids(out)).toEqual(['old', 'y', 'z']);
  });

  it('when the page is not full, everything missing is a deletion', () => {
    const out = mergeLatestPage([m('old', 1), m('x', 5)], [m('y', 6)], false);
    expect(ids(out)).toEqual(['y']);
  });

  it('handles an empty fetch', () => {
    expect(ids(mergeLatestPage([m('a', 1), m('temp_q', 2)], [], false))).toEqual(['temp_q']);
  });
});
