import { format, isSameDay } from 'date-fns';
import { isPlaceholderContent } from '@/lib/attachments';

/** Max gap between two messages of the same author for them to be visually grouped. */
export const GROUP_WINDOW_MS = 5 * 60 * 1000;

export interface GroupableMessage {
  id: string;
  user_id: string;
  created_at: string;
  /** A reply shows a quote header, so it never continues the previous group. */
  reply_to?: string | null;
}

export type TimelineItem<T extends GroupableMessage> =
  | { type: 'day'; key: string; label: string; date: Date }
  | { type: 'unread'; key: string }
  | { type: 'message'; key: string; message: T; /** true => continuation: no avatar / name / time header */ grouped: boolean };

/** "Today", "Yesterday" or "December 1, 2026". */
export function dayLabel(date: Date, now: Date = new Date()): string {
  if (isSameDay(date, now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (isSameDay(date, yesterday)) return 'Yesterday';
  return format(date, 'MMMM d, yyyy');
}

/**
 * Normalises message text for display: unifies line endings and removes leading/trailing
 * blank lines and trailing whitespace, while preserving inner newlines and indentation.
 */
export function trimMessageContent(content: string): string {
  const trimmed = content
    .replace(/\r\n?/g, '\n')
    .replace(/^(?:[ \t]*\n)+/, '')
    .replace(/\s+$/, '');
  // Attachment-only messages store a zero-width placeholder (messages.content cannot be empty): show nothing
  return isPlaceholderContent(trimmed) ? '' : trimmed;
}

/**
 * Builds the display timeline: day separators + messages. A message is "grouped" with the
 * previous one when same author, same calendar day and less than 5 minutes apart
 * (measured from the immediately preceding message).
 */
export function groupMessages<T extends GroupableMessage>(
  messages: readonly T[],
  options: { now?: Date; groupConsecutive?: boolean; unreadBeforeId?: string | null } = {},
): TimelineItem<T>[] {
  const { now = new Date(), groupConsecutive = true, unreadBeforeId = null } = options;
  const items: TimelineItem<T>[] = [];
  let prev: T | null = null;

  for (const message of messages) {
    const date = new Date(message.created_at);
    const prevDate = prev ? new Date(prev.created_at) : null;
    const newDay = !prevDate || !isSameDay(prevDate, date);

    if (newDay) {
      items.push({ type: 'day', key: `day-${format(date, 'yyyy-MM-dd')}`, label: dayLabel(date, now), date });
    }

    const showUnread = unreadBeforeId !== null && message.id === unreadBeforeId;
    if (showUnread) items.push({ type: 'unread', key: 'unread-divider' });

    const grouped =
      groupConsecutive &&
      !showUnread &&
      !message.reply_to &&
      !newDay &&
      !!prev &&
      !!prevDate &&
      prev.user_id === message.user_id &&
      date.getTime() - prevDate.getTime() >= 0 &&
      date.getTime() - prevDate.getTime() < GROUP_WINDOW_MS;

    items.push({ type: 'message', key: message.id, message, grouped });
    prev = message;
  }
  return items;
}

// ── Threads ──────────────────────────────────────────────────────────────────

export interface ThreadSummary { count: number; lastAt: string }

/** Main channel list: thread replies live in the thread panel only. */
export function isMainChannelMessage(m: { thread_root_id?: string | null }): boolean {
  return !m.thread_root_id;
}

/** Aggregates thread reply rows (any order) into a count + latest reply time per root. */
export function buildThreadSummaries(
  rows: readonly { thread_root_id: string | null; created_at: string }[],
): Map<string, ThreadSummary> {
  const out = new Map<string, ThreadSummary>();
  for (const r of rows) {
    if (!r.thread_root_id) continue;
    const cur = out.get(r.thread_root_id);
    if (!cur) out.set(r.thread_root_id, { count: 1, lastAt: r.created_at });
    else out.set(r.thread_root_id, { count: cur.count + 1, lastAt: r.created_at > cur.lastAt ? r.created_at : cur.lastAt });
  }
  return out;
}

/** Adds one reply to a summary map (realtime INSERT), returning a new map. */
export function bumpThreadSummary(
  map: ReadonlyMap<string, ThreadSummary>, rootId: string, createdAt: string,
): Map<string, ThreadSummary> {
  const next = new Map(map);
  const cur = next.get(rootId);
  next.set(rootId, { count: (cur?.count ?? 0) + 1, lastAt: cur && cur.lastAt > createdAt ? cur.lastAt : createdAt });
  return next;
}

/** "1 reply" / "3 replies". */
export const replyCountLabel = (n: number) => `${n} ${n === 1 ? 'reply' : 'replies'}`;

// ── Replies ──────────────────────────────────────────────────────────────────

export interface ReplySource { id: string; user_id: string; content: string; username: string | null }

export type ReplyPreview =
  | { state: 'ok'; id: string; userId: string; username: string; excerpt: string }
  | { state: 'deleted' }
  | { state: 'loading' };

export const EXCERPT_MAX = 120;

/** One-line excerpt: collapses whitespace, drops code fences, truncates with an ellipsis. */
export function replyExcerpt(content: string, max = EXCERPT_MAX): string {
  const flat = trimMessageContent(content).replace(/```[A-Za-z0-9_+-]*\n?/g, '').replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).trimEnd()}\u2026`;
}

/**
 * Describes the quote shown above a reply. `lookup` returns the source message, 'missing' when it is
 * known not to exist any more, or undefined while it is not loaded yet. `gone` is set locally when we
 * saw the original being deleted (the database nulls reply_to in that case).
 */
export function resolveReplyPreview(
  message: { reply_to?: string | null; reply_gone?: boolean },
  lookup: (id: string) => ReplySource | 'missing' | undefined,
  excerptOf: (content: string) => string = replyExcerpt,
): ReplyPreview | null {
  if (!message.reply_to) return message.reply_gone ? { state: 'deleted' } : null;
  const src = lookup(message.reply_to);
  if (src === undefined) return { state: 'loading' };
  if (src === 'missing') return { state: 'deleted' };
  return { state: 'ok', id: src.id, userId: src.user_id, username: src.username ?? 'Unknown', excerpt: excerptOf(src.content) };
}

// ── Unread divider ───────────────────────────────────────────────────────────

/**
 * First message newer than `lastReadAt` that was written by someone else (own messages never count as
 * unread, matching unread_counts). Returns null when nothing is unread. `lastReadAt` null = never read:
 * the whole loaded history counts, but only when `treatNeverReadAsUnread` (a brand-new channel would
 * otherwise show a divider above message #1).
 */
export function computeUnreadDivider<T extends { id: string; user_id: string; created_at: string }>(
  messages: readonly T[],
  lastReadAt: string | null,
  currentUserId: string,
  options: { treatNeverReadAsUnread?: boolean } = {},
): { firstUnreadId: string; unreadCount: number } | null {
  if (lastReadAt === null && !options.treatNeverReadAsUnread) return null;
  let first: string | null = null;
  let count = 0;
  for (const m of messages) {
    if (m.id.startsWith('temp_') || m.user_id === currentUserId) continue;
    if (lastReadAt !== null && m.created_at <= lastReadAt) continue;
    if (!first) first = m.id;
    count += 1;
  }
  return first ? { firstUnreadId: first, unreadCount: count } : null;
}

// ── Typing indicator ─────────────────────────────────────────────────────────

/** "Alice is typing…", "Alice and Bob are typing…", "Several people are typing…". */
export function typingLabel(users: readonly { username: string }[]): string {
  if (users.length === 0) return '';
  if (users.length === 1) return `${users[0].username} is typing\u2026`;
  if (users.length === 2) return `${users[0].username} and ${users[1].username} are typing\u2026`;
  return 'Several people are typing\u2026';
}
