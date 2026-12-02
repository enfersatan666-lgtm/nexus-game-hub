/**
 * Outbox: pure logic for messages typed while offline (or whose send failed with a network error).
 *
 * What is persisted (localStorage, one key per user, at most OUTBOX_MAX items): channel id, thread / reply ids,
 * text content, creation time and a client id. NEVER attachments, tokens, profiles or anything else.
 *
 * The database generates message ids, so a client-side uuid cannot be used for idempotence. Instead a flushed
 * item is recorded in a `flushed` set and removed from the queue, so it is never sent twice by this client.
 */

export const OUTBOX_MAX = 50;
const STORAGE_PREFIX = 'nexus:outbox:v1:';

export interface OutboxItem {
  /** Client-generated id (also the local optimistic message id). */
  clientId: string;
  channelId: string;
  threadRootId: string | null;
  replyTo: string | null;
  content: string;
  /** Epoch ms when the user pressed send; defines the flush order. */
  createdAt: number;
}

export const outboxKey = (userId: string) => `${STORAGE_PREFIX}${userId}`;

const isString = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Keeps only well-formed items, with exactly the allowed fields (drops anything else), capped and de-duplicated. */
export function sanitizeOutbox(raw: unknown): OutboxItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: OutboxItem[] = [];
  for (const r of raw) {
    if (typeof r !== 'object' || r === null) continue;
    const o = r as Record<string, unknown>;
    if (!isString(o.clientId) || !isString(o.channelId) || !isString(o.content)) continue;
    if (typeof o.createdAt !== 'number' || !Number.isFinite(o.createdAt)) continue;
    if (seen.has(o.clientId)) continue;
    seen.add(o.clientId);
    out.push({
      clientId: o.clientId,
      channelId: o.channelId,
      threadRootId: isString(o.threadRootId) ? o.threadRootId : null,
      replyTo: isString(o.replyTo) ? o.replyTo : null,
      content: o.content,
      createdAt: o.createdAt,
    });
    if (out.length >= OUTBOX_MAX) break;
  }
  return out;
}

/** Sorted copy, oldest first (stable for equal timestamps). */
export function sortedOutbox(items: readonly OutboxItem[]): OutboxItem[] {
  return items.map((it, i) => ({ it, i })).sort((a, b) => a.it.createdAt - b.it.createdAt || a.i - b.i).map(x => x.it);
}

/** Adds an item. Returns `accepted: false` (queue unchanged) when it is full or the id already exists. */
export function enqueue(items: readonly OutboxItem[], item: OutboxItem): { items: OutboxItem[]; accepted: boolean } {
  if (items.length >= OUTBOX_MAX || items.some(i => i.clientId === item.clientId)) {
    return { items: items.slice(), accepted: false };
  }
  return { items: [...items, item], accepted: true };
}

export function removeItem(items: readonly OutboxItem[], clientId: string): OutboxItem[] {
  return items.filter(i => i.clientId !== clientId);
}

/** Items of one conversation scope (a channel's main list, or one thread), oldest first. */
export function itemsForScope(items: readonly OutboxItem[], channelId: string, threadRootId: string | null): OutboxItem[] {
  return sortedOutbox(items.filter(i => i.channelId === channelId && i.threadRootId === threadRootId));
}

// ------------------------------------------------------------------ storage (never throws)

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadOutbox(userId: string, storage: StorageLike | null = defaultStorage()): OutboxItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(outboxKey(userId));
    return raw ? sanitizeOutbox(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export function saveOutbox(userId: string, items: readonly OutboxItem[], storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    if (items.length === 0) storage.removeItem(outboxKey(userId));
    else storage.setItem(outboxKey(userId), JSON.stringify(sanitizeOutbox(items)));
  } catch { /* quota / privacy mode: the queue then lives in memory only */ }
}

// ------------------------------------------------------------------ flushing

/** 'sent': delivered. 'network': could not reach the server (stop, keep the rest). 'rejected': server refused it. */
export type SendOutcome = 'sent' | 'network' | 'rejected';

export interface FlushResult {
  sent: string[];
  rejected: string[];
  /** Still queued (the flush stopped on a network failure, or they were skipped). */
  remaining: OutboxItem[];
}

/**
 * Sends the queue in order. Stops at the first network failure so later messages never overtake earlier ones.
 * Rejected items are dropped from the queue (the caller shows them as failed). Items present in `flushed` are
 * never sent again; every success is added to it.
 */
export async function flushQueue(
  items: readonly OutboxItem[],
  send: (item: OutboxItem) => Promise<SendOutcome>,
  flushed: Set<string>,
): Promise<FlushResult> {
  const result: FlushResult = { sent: [], rejected: [], remaining: [] };
  const ordered = sortedOutbox(items);
  for (let i = 0; i < ordered.length; i++) {
    const item = ordered[i];
    if (flushed.has(item.clientId)) continue; // already delivered earlier: drop silently
    let outcome: SendOutcome;
    try {
      outcome = await send(item);
    } catch {
      outcome = 'network';
    }
    if (outcome === 'sent') {
      flushed.add(item.clientId);
      result.sent.push(item.clientId);
    } else if (outcome === 'rejected') {
      result.rejected.push(item.clientId);
    } else {
      result.remaining = ordered.slice(i).filter(it => !flushed.has(it.clientId));
      break;
    }
  }
  return result;
}
