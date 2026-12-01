import { describe, it, expect } from 'vitest';
import { groupMessages, dayLabel, trimMessageContent, GROUP_WINDOW_MS } from './messageGrouping';

const NOW = new Date(2026, 11, 1, 15, 0, 0); // local time, Dec 1 2026
const at = (d: number, h: number, m: number, s = 0) => new Date(2026, d === 30 ? 10 : 11, d, h, m, s).toISOString();
const msg = (id: string, user_id: string, created_at: string) => ({ id, user_id, created_at });

describe('groupMessages', () => {
  it('groups same author within 5 minutes and keeps header only on the first', () => {
    const items = groupMessages(
      [msg('1', 'a', at(1, 10, 0)), msg('2', 'a', at(1, 10, 2)), msg('3', 'a', at(1, 10, 4, 59))],
      { now: NOW },
    );
    const flags = items.filter(i => i.type === 'message').map(i => i.type === 'message' && i.grouped);
    expect(flags).toEqual([false, true, true]);
  });

  it('breaks the group at exactly 5 minutes', () => {
    const items = groupMessages([msg('1', 'a', at(1, 10, 0)), msg('2', 'a', at(1, 10, 5))], { now: NOW });
    expect(items.filter(i => i.type === 'message').map(i => i.type === 'message' && i.grouped)).toEqual([false, false]);
    expect(GROUP_WINDOW_MS).toBe(300000);
  });

  it('measures the gap from the previous message, not the group head', () => {
    const items = groupMessages(
      [msg('1', 'a', at(1, 10, 0)), msg('2', 'a', at(1, 10, 4)), msg('3', 'a', at(1, 10, 8))],
      { now: NOW },
    );
    expect(items.filter(i => i.type === 'message').map(i => i.type === 'message' && i.grouped)).toEqual([false, true, true]);
  });

  it('does not group different authors, and regroups after interleaving', () => {
    const items = groupMessages(
      [msg('1', 'a', at(1, 10, 0)), msg('2', 'b', at(1, 10, 1)), msg('3', 'a', at(1, 10, 2))],
      { now: NOW },
    );
    expect(items.filter(i => i.type === 'message').map(i => i.type === 'message' && i.grouped)).toEqual([false, false, false]);
  });

  it('inserts day separators and never groups across days', () => {
    const items = groupMessages(
      [msg('1', 'a', at(30, 23, 59)), msg('2', 'a', at(1, 0, 1)), msg('3', 'a', at(1, 0, 2))],
      { now: NOW },
    );
    expect(items.map(i => (i.type === 'day' ? `day:${i.label}` : `m${i.message.id}${i.grouped ? '+' : ''}`))).toEqual([
      'day:Yesterday', 'm1', 'day:Today', 'm2', 'm3+',
    ]);
  });

  it('can disable grouping (search results)', () => {
    const items = groupMessages([msg('1', 'a', at(1, 10, 0)), msg('2', 'a', at(1, 10, 1))], { now: NOW, groupConsecutive: false });
    expect(items.filter(i => i.type === 'message').every(i => i.type === 'message' && !i.grouped)).toBe(true);
  });

  it('handles empty input', () => {
    expect(groupMessages([], { now: NOW })).toEqual([]);
  });
});

describe('dayLabel', () => {
  it('labels today, yesterday and older dates', () => {
    expect(dayLabel(new Date(2026, 11, 1, 8), NOW)).toBe('Today');
    expect(dayLabel(new Date(2026, 10, 30, 22), NOW)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 10, 3, 9), NOW)).toBe('November 3, 2026');
  });
});

describe('trimMessageContent', () => {
  it('removes leading/trailing blank lines but keeps inner newlines and indentation', () => {
    expect(trimMessageContent('\n\n  hello\n\nworld  \n\n\n')).toBe('  hello\n\nworld');
  });
  it('normalises CRLF', () => {
    expect(trimMessageContent('a\r\nb\r\n')).toBe('a\nb');
  });
});
