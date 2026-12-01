import { describe, it, expect } from 'vitest';
import {
  searchEmojis, searchCustomEmojis, extractShortcodes, findShortcodeQuery, applyShortcodeCompletion,
  aggregateReactions, formatReactors, isUnicodeEmojiOnly, pushRecent, validateEmojiFile,
  validateEmojiDimensions, isValidEmojiName, customReactionKey, isCustomReaction, customReactionId,
  type EmojiEntry, type CustomEmoji, type ReactionRow,
} from './emoji';
import { EMOJIS, EMOJI_CATEGORIES } from '@/components/emoji/emojiData';

const e = (char: string, name: string, keywords: string[] = []): EmojiEntry => ({ char, name, keywords, category: 'x' });

describe('emoji dataset', () => {
  it('has at least 600 emojis, all in a known category', () => {
    expect(EMOJIS.length).toBeGreaterThanOrEqual(600);
    const cats = new Set(EMOJI_CATEGORIES.map(c => c.id));
    expect(EMOJIS.every(x => cats.has(x.category) && x.char && x.name)).toBe(true);
  });
});

describe('searchEmojis', () => {
  const list = [e('😄', 'smile', ['happy']), e('🙂', 'slight_smile'), e('😀', 'grinning', ['smile', 'happy']), e('👍', 'thumbsup', ['like'])];
  it('ranks exact > prefix > contains > keyword', () => {
    expect(searchEmojis(list, 'smile').map(x => x.char)).toEqual(['😄', '🙂', '😀']);
  });
  it('matches keywords and ignores a leading/trailing colon and case', () => {
    expect(searchEmojis(list, ':LIKE:').map(x => x.char)).toEqual(['👍']);
  });
  it('returns nothing for an empty query and respects the limit', () => {
    expect(searchEmojis(list, '  ')).toEqual([]);
    expect(searchEmojis(list, 'smile', 1)).toHaveLength(1);
  });
  it('finds real data', () => {
    expect(searchEmojis(EMOJIS, 'fire')[0].char).toBe('🔥');
  });
  it('searches custom emojis by name', () => {
    const c = (name: string): CustomEmoji => ({ id: name, server_id: 's', name, image_url: 'u', created_by: null, created_at: '' });
    expect(searchCustomEmojis([c('sadpepe'), c('pepe'), c('x')], 'pepe').map(x => x.name)).toEqual(['pepe', 'sadpepe']);
  });
});

describe('shortcodes', () => {
  it('validates names', () => {
    expect(isValidEmojiName('pepe_1')).toBe(true);
    expect(isValidEmojiName('a')).toBe(false);
    expect(isValidEmojiName('Pepe')).toBe(false);
    expect(isValidEmojiName('a'.repeat(33))).toBe(false);
  });
  it('extracts distinct names, including adjacent ones', () => {
    expect(extractShortcodes('hi :pepe: and :pepe::blob_ok: x')).toEqual(['pepe', 'blob_ok']);
  });
  it('detects the autocomplete query before the caret', () => {
    expect(findShortcodeQuery('hello :pe', 9)).toEqual({ start: 6, query: 'pe' });
    expect(findShortcodeQuery(':PEp', 4)).toEqual({ start: 0, query: 'pep' });
    expect(findShortcodeQuery('hello :p', 8)).toBeNull();
    expect(findShortcodeQuery('a:pe', 4)).toBeNull();
    expect(findShortcodeQuery('12:30', 5)).toBeNull();
  });
  it('applies a completion at the caret', () => {
    expect(applyShortcodeCompletion('x :pe tail', 2, 5, ':pepe:')).toEqual({ text: 'x :pepe:  tail', caret: 9 });
  });
});

describe('reactions', () => {
  const row = (id: string, user: string, emoji: string, at: string, username = user): ReactionRow =>
    ({ id, message_id: 'm', user_id: user, emoji, created_at: at, username });
  it('aggregates counts, mine flag and ordering by first use', () => {
    const rows = [
      row('3', 'bob', '🔥', '2024-01-01T00:00:03Z'),
      row('1', 'me', '👍', '2024-01-01T00:00:01Z'),
      row('2', 'bob', '👍', '2024-01-01T00:00:02Z'),
    ];
    const g = aggregateReactions(rows, 'me');
    expect(g.map(x => [x.emoji, x.count, x.mine])).toEqual([['👍', 2, true], ['🔥', 1, false]]);
    expect(g[0].usernames).toEqual(['me', 'bob']);
  });
  it('ignores duplicate (user, emoji) rows and handles no user', () => {
    const g = aggregateReactions([row('1', 'a', '👍', '1'), row('2', 'a', '👍', '2')], null);
    expect(g).toHaveLength(1);
    expect(g[0].count).toBe(1);
    expect(g[0].mine).toBe(false);
  });
  it('formats reactor lists', () => {
    expect(formatReactors([])).toBe('');
    expect(formatReactors(['a'])).toBe('a');
    expect(formatReactors(['a', 'b', 'c'])).toBe('a, b and c');
    expect(formatReactors(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe('a, b, c, d, e and 2 others');
  });
  it('handles custom reaction keys', () => {
    const k = customReactionKey('abc');
    expect(k).toBe('custom:abc');
    expect(isCustomReaction(k)).toBe(true);
    expect(isCustomReaction('👍')).toBe(false);
    expect(customReactionId(k)).toBe('abc');
  });
});

describe('misc', () => {
  it('detects unicode emoji-only text', () => {
    expect(isUnicodeEmojiOnly('🔥')).toBe(true);
    expect(isUnicodeEmojiOnly('🔥 👍🏽 ❤️')).toBe(true);
    expect(isUnicodeEmojiOnly('🧑‍💻')).toBe(true);
    expect(isUnicodeEmojiOnly('hi 🔥')).toBe(false);
    expect(isUnicodeEmojiOnly('123')).toBe(false);
    expect(isUnicodeEmojiOnly('')).toBe(false);
  });
  it('keeps recents unique, most recent first, capped', () => {
    expect(pushRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    expect(pushRecent(['a', 'b'], 'z', 2)).toEqual(['z', 'a']);
  });
  it('validates upload files', () => {
    expect(validateEmojiFile({ type: 'image/png', size: 1000 })).toBeNull();
    expect(validateEmojiFile({ type: 'image/svg+xml', size: 1000 })).toMatch(/Unsupported/);
    expect(validateEmojiFile({ type: 'image/png', size: 300 * 1024 })).toMatch(/256 KB/);
    expect(validateEmojiFile({ type: 'image/gif', size: 0 })).toMatch(/empty/);
    expect(validateEmojiDimensions(128, 128)).toBeNull();
    expect(validateEmojiDimensions(128, 150)).toBeNull();
    expect(validateEmojiDimensions(400, 100)).toMatch(/square/);
    expect(validateEmojiDimensions(0, 0)).toMatch(/dimensions/);
  });
});
