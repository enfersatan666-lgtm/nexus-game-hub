import { format, isSameDay } from 'date-fns';

/** Max gap between two messages of the same author for them to be visually grouped. */
export const GROUP_WINDOW_MS = 5 * 60 * 1000;

export interface GroupableMessage {
  id: string;
  user_id: string;
  created_at: string;
}

export type TimelineItem<T extends GroupableMessage> =
  | { type: 'day'; key: string; label: string; date: Date }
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
  return content
    .replace(/\r\n?/g, '\n')
    .replace(/^(?:[ \t]*\n)+/, '')
    .replace(/\s+$/, '');
}

/**
 * Builds the display timeline: day separators + messages. A message is "grouped" with the
 * previous one when same author, same calendar day and less than 5 minutes apart
 * (measured from the immediately preceding message).
 */
export function groupMessages<T extends GroupableMessage>(
  messages: readonly T[],
  options: { now?: Date; groupConsecutive?: boolean } = {},
): TimelineItem<T>[] {
  const { now = new Date(), groupConsecutive = true } = options;
  const items: TimelineItem<T>[] = [];
  let prev: T | null = null;

  for (const message of messages) {
    const date = new Date(message.created_at);
    const prevDate = prev ? new Date(prev.created_at) : null;
    const newDay = !prevDate || !isSameDay(prevDate, date);

    if (newDay) {
      items.push({ type: 'day', key: `day-${format(date, 'yyyy-MM-dd')}`, label: dayLabel(date, now), date });
    }

    const grouped =
      groupConsecutive &&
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
