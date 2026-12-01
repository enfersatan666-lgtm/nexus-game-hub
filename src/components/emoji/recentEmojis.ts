import { pushRecent } from '@/lib/emoji';

const KEY = 'nexus-recent-emojis';

/** Recent emoji keys (unicode char or 'custom:<id>'), most recent first. Never throws. */
export function loadRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 24) : [];
  } catch {
    return [];
  }
}

export function rememberEmoji(key: string): string[] {
  const next = pushRecent(loadRecentEmojis(), key);
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  return next;
}
