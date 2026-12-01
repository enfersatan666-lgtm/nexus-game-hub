/**
 * Pure ordering math for channels and categories (no React, no Supabase).
 *
 * Model: every channel has a `category_id` (null = uncategorized) and a `position`. Positions only
 * matter inside one bucket (a category or the uncategorized bucket); text and voice are mixed.
 * Every move returns ONLY the rows whose (category_id, position) changed, ready to be persisted.
 */
import type { ChannelRow } from '@/types/database';

/** ChannelRow plus the 0004 column (optional so older rows/types keep working). */
export type ChannelWithCategory = ChannelRow & { category_id?: string | null };

export interface CategoryRow {
  id: string;
  server_id: string;
  name: string;
  position: number;
  created_at?: string;
}

export interface ChannelPlacement { id: string; category_id: string | null; position: number }
export interface CategoryPlacement { id: string; position: number }

type Orderable = { id: string; position: number; created_at?: string };

const byPosition = (a: Orderable, b: Orderable) =>
  a.position - b.position || (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.id.localeCompare(b.id);

export function sortByPosition<T extends Orderable>(items: readonly T[]): T[] {
  return [...items].sort(byPosition);
}

export const categoryOf = (c: { category_id?: string | null }): string | null => c.category_id ?? null;

export interface ChannelGroups<C> {
  uncategorized: C[];
  groups: { category: CategoryRow; channels: C[] }[];
}

/** Splits channels by category. A channel pointing to an unknown category counts as uncategorized. */
export function groupChannels<C extends ChannelWithCategory>(channels: readonly C[], categories: readonly CategoryRow[]): ChannelGroups<C> {
  const sortedCats = sortByPosition(categories);
  const known = new Set(sortedCats.map(c => c.id));
  const sorted = sortByPosition(channels);
  return {
    uncategorized: sorted.filter(c => { const k = categoryOf(c); return k === null || !known.has(k); }),
    groups: sortedCats.map(category => ({ category, channels: sorted.filter(c => categoryOf(c) === category.id) })),
  };
}

/** Buckets keyed by category id ('' = uncategorized), each sorted by position. */
function buckets(channels: readonly ChannelWithCategory[], categories: readonly CategoryRow[]): Map<string, ChannelWithCategory[]> {
  const { uncategorized, groups } = groupChannels(channels, categories);
  const map = new Map<string, ChannelWithCategory[]>();
  map.set('', uncategorized);
  for (const g of groups) map.set(g.category.id, g.channels);
  return map;
}

/**
 * Moves a channel into `targetCategoryId` (null = uncategorized), right before `beforeId`
 * (null / unknown = at the end). Returns the changed placements (empty when nothing changes).
 */
export function moveChannel(
  channels: readonly ChannelWithCategory[],
  categories: readonly CategoryRow[],
  channelId: string,
  targetCategoryId: string | null,
  beforeId: string | null,
): ChannelPlacement[] {
  const moving = channels.find(c => c.id === channelId);
  if (!moving) return [];
  const target = targetCategoryId && categories.some(c => c.id === targetCategoryId) ? targetCategoryId : null;
  const map = buckets(channels, categories);
  const sourceKey = [...map.entries()].find(([, list]) => list.some(c => c.id === channelId))?.[0] ?? '';
  const targetKey = target ?? '';

  const nextBuckets = new Map<string, ChannelWithCategory[]>();
  for (const [k, list] of map) nextBuckets.set(k, list.filter(c => c.id !== channelId));
  const dest = nextBuckets.get(targetKey) ?? [];
  const at = beforeId ? dest.findIndex(c => c.id === beforeId) : -1;
  dest.splice(at === -1 ? dest.length : at, 0, moving);
  nextBuckets.set(targetKey, dest);

  const changed: ChannelPlacement[] = [];
  for (const key of new Set([sourceKey, targetKey])) {
    (nextBuckets.get(key) ?? []).forEach((c, position) => {
      const category_id = key === '' ? null : key;
      if (categoryOf(c) !== category_id || c.position !== position) changed.push({ id: c.id, category_id, position });
    });
  }
  return changed;
}

/** Keyboard alternative: move one step up (-1) or down (+1) inside the channel's own bucket. */
export function moveChannelByOffset(
  channels: readonly ChannelWithCategory[],
  categories: readonly CategoryRow[],
  channelId: string,
  delta: -1 | 1,
): ChannelPlacement[] {
  const ch = channels.find(c => c.id === channelId);
  if (!ch) return [];
  const known = categories.some(c => c.id === categoryOf(ch));
  const key = known ? categoryOf(ch) : null;
  const bucket = buckets(channels, categories).get(key ?? '') ?? [];
  const idx = bucket.findIndex(c => c.id === channelId);
  if (idx === -1) return [];
  const to = idx + delta;
  if (to < 0 || to >= bucket.length) return [];
  const beforeId = delta === -1 ? bucket[idx - 1].id : (bucket[idx + 2]?.id ?? null);
  return moveChannel(channels, categories, channelId, key, beforeId);
}

/** Moves a category right before `beforeId` (null = last). */
export function moveCategory(categories: readonly CategoryRow[], categoryId: string, beforeId: string | null): CategoryPlacement[] {
  const sorted = sortByPosition(categories);
  const moving = sorted.find(c => c.id === categoryId);
  if (!moving) return [];
  const rest = sorted.filter(c => c.id !== categoryId);
  const at = beforeId ? rest.findIndex(c => c.id === beforeId) : -1;
  rest.splice(at === -1 ? rest.length : at, 0, moving);
  const changed: CategoryPlacement[] = [];
  rest.forEach((c, position) => { if (c.position !== position) changed.push({ id: c.id, position }); });
  return changed;
}

export function moveCategoryByOffset(categories: readonly CategoryRow[], categoryId: string, delta: -1 | 1): CategoryPlacement[] {
  const sorted = sortByPosition(categories);
  const idx = sorted.findIndex(c => c.id === categoryId);
  if (idx === -1) return [];
  const to = idx + delta;
  if (to < 0 || to >= sorted.length) return [];
  return moveCategory(categories, categoryId, delta === -1 ? sorted[idx - 1].id : (sorted[idx + 2]?.id ?? null));
}

export function applyChannelPlacements<C extends ChannelWithCategory>(channels: readonly C[], placements: readonly ChannelPlacement[]): C[] {
  if (placements.length === 0) return [...channels];
  const by = new Map(placements.map(p => [p.id, p]));
  return channels.map(c => {
    const p = by.get(c.id);
    return p ? { ...c, category_id: p.category_id, position: p.position } : c;
  });
}

export function applyCategoryPlacements<C extends { id: string; position: number }>(categories: readonly C[], placements: readonly CategoryPlacement[]): C[] {
  if (placements.length === 0) return [...categories];
  const by = new Map(placements.map(p => [p.id, p.position]));
  return categories.map(c => (by.has(c.id) ? { ...c, position: by.get(c.id) as number } : c));
}

/** Position for a new channel appended to a bucket. */
export function nextChannelPosition(channels: readonly ChannelWithCategory[], categoryId: string | null): number {
  return channels.filter(c => categoryOf(c) === categoryId).reduce((m, c) => Math.max(m, c.position), -1) + 1;
}

export function nextCategoryPosition(categories: readonly CategoryRow[]): number {
  return categories.reduce((m, c) => Math.max(m, c.position), -1) + 1;
}
