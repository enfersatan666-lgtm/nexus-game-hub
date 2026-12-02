import { describe, it, expect } from 'vitest';
import {
  groupMessages, dayLabel, trimMessageContent, GROUP_WINDOW_MS, buildThreadSummaries, bumpThreadSummary,
  computeUnreadDivider, isMainChannelMessage, typingLabel, replyCountLabel, replyExcerpt, resolveReplyPreview,
} from './messageGrouping';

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
    expect(items.map(i => (i.type === 'day' ? `day:${i.label}` : i.type === 'unread' ? 'unread' : `m${i.message.id}${i.grouped ? '+' : ''}`))).toEqual([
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

describe('reply grouping', () => {
  it('never groups a reply with the previous message', () => {
    const items = groupMessages(
      [msg('1', 'a', at(1, 10, 0)), { ...msg('2', 'a', at(1, 10, 1)), reply_to: '1' }, msg('3', 'a', at(1, 10, 2))],
      { now: NOW },
    );
    expect(items.filter(i => i.type === 'message').map(i => i.type === 'message' && i.grouped)).toEqual([false, false, true]);
  });
});

describe('unread divider in the timeline', () => {
  it('is inserted before the first unread message and breaks grouping', () => {
    const items = groupMessages(
      [msg('1', 'a', at(1, 10, 0)), msg('2', 'a', at(1, 10, 1))], { now: NOW, unreadBeforeId: '2' });
    expect(items.map(i => i.type)).toEqual(['day', 'message', 'unread', 'message']);
    const last = items[3];
    expect(last.type === 'message' && last.grouped).toBe(false);
  });
});

describe('threads', () => {
  it('filters thread replies out of the main list', () => {
    expect(isMainChannelMessage({ thread_root_id: null })).toBe(true);
    expect(isMainChannelMessage({})).toBe(true);
    expect(isMainChannelMessage({ thread_root_id: 'r' })).toBe(false);
  });
  it('summarises counts and last reply per root, in any order', () => {
    const map = buildThreadSummaries([
      { thread_root_id: 'r1', created_at: '2026-12-01T10:00:00Z' },
      { thread_root_id: 'r2', created_at: '2026-12-01T09:00:00Z' },
      { thread_root_id: 'r1', created_at: '2026-12-01T12:00:00Z' },
      { thread_root_id: null, created_at: '2026-12-01T13:00:00Z' },
    ]);
    expect(map.get('r1')).toEqual({ count: 2, lastAt: '2026-12-01T12:00:00Z' });
    expect(map.get('r2')).toEqual({ count: 1, lastAt: '2026-12-01T09:00:00Z' });
    expect(map.size).toBe(2);
  });
  it('bumps a summary immutably', () => {
    const base = buildThreadSummaries([{ thread_root_id: 'r1', created_at: '2026-12-01T10:00:00Z' }]);
    const next = bumpThreadSummary(base, 'r1', '2026-12-01T11:00:00Z');
    expect(next.get('r1')).toEqual({ count: 2, lastAt: '2026-12-01T11:00:00Z' });
    expect(base.get('r1')?.count).toBe(1);
    expect(bumpThreadSummary(base, 'r9', '2026-12-01T11:00:00Z').get('r9')).toEqual({ count: 1, lastAt: '2026-12-01T11:00:00Z' });
  });
  it('labels counts', () => {
    expect(replyCountLabel(1)).toBe('1 reply');
    expect(replyCountLabel(3)).toBe('3 replies');
  });
});

describe('reply previews', () => {
  const src = { id: 'o', user_id: 'u', content: 'hello\n\nworld', username: 'Alice' };
  it('is null without a reply', () => {
    expect(resolveReplyPreview({ reply_to: null }, () => undefined)).toBeNull();
  });
  it('resolves the original with a one-line excerpt', () => {
    expect(resolveReplyPreview({ reply_to: 'o' }, () => src)).toEqual({ state: 'ok', id: 'o', userId: 'u', username: 'Alice', excerpt: 'hello world' });
  });
  it('reports deleted (missing or locally gone) and loading', () => {
    expect(resolveReplyPreview({ reply_to: 'o' }, () => 'missing')).toEqual({ state: 'deleted' });
    expect(resolveReplyPreview({ reply_to: null, reply_gone: true }, () => undefined)).toEqual({ state: 'deleted' });
    expect(resolveReplyPreview({ reply_to: 'o' }, () => undefined)).toEqual({ state: 'loading' });
  });
  it('truncates long excerpts', () => {
    const e = replyExcerpt('x'.repeat(300), 50);
    expect(e).toHaveLength(50);
    expect(e.endsWith('\u2026')).toBe(true);
  });
});

describe('computeUnreadDivider', () => {
  const list = [
    { id: '1', user_id: 'a', created_at: '2026-12-01T10:00:00Z' },
    { id: '2', user_id: 'me', created_at: '2026-12-01T10:05:00Z' },
    { id: '3', user_id: 'b', created_at: '2026-12-01T10:10:00Z' },
    { id: '4', user_id: 'a', created_at: '2026-12-01T10:20:00Z' },
  ];
  it('finds the first message from others after last_read_at', () => {
    expect(computeUnreadDivider(list, '2026-12-01T10:02:00Z', 'me')).toEqual({ firstUnreadId: '3', unreadCount: 2 });
  });
  it('ignores my own messages and returns null when all are read', () => {
    expect(computeUnreadDivider(list, '2026-12-01T10:30:00Z', 'me')).toBeNull();
    expect(computeUnreadDivider([list[1]], '2026-12-01T09:00:00Z', 'me')).toBeNull();
  });
  it('a message exactly at last_read_at is read', () => {
    expect(computeUnreadDivider(list, '2026-12-01T10:10:00Z', 'me')).toEqual({ firstUnreadId: '4', unreadCount: 1 });
  });
  it('never-read channels only show a divider when asked to', () => {
    expect(computeUnreadDivider(list, null, 'me')).toBeNull();
    expect(computeUnreadDivider(list, null, 'me', { treatNeverReadAsUnread: true })).toEqual({ firstUnreadId: '1', unreadCount: 3 });
  });
});

describe('typingLabel', () => {
  it('formats one, two and many typers', () => {
    expect(typingLabel([])).toBe('');
    expect(typingLabel([{ username: 'Alice' }])).toBe('Alice is typing\u2026');
    expect(typingLabel([{ username: 'Alice' }, { username: 'Bob' }])).toBe('Alice and Bob are typing\u2026');
    expect(typingLabel([{ username: 'A' }, { username: 'B' }, { username: 'C' }])).toBe('Several people are typing\u2026');
  });
});
