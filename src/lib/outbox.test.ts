import { describe, it, expect } from 'vitest';
import {
  OUTBOX_MAX, enqueue, flushQueue, itemsForScope, loadOutbox, outboxKey, removeItem, sanitizeOutbox, saveOutbox, sortedOutbox,
  type OutboxItem, type SendOutcome,
} from './outbox';

const item = (id: string, over: Partial<OutboxItem> = {}): OutboxItem => ({
  clientId: id, channelId: 'c1', threadRootId: null, replyTo: null, content: `msg ${id}`, createdAt: Number(id.replace(/\D/g, '')) || 0, ...over,
});

function fakeStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => { data[k] = v; },
    removeItem: (k: string) => { delete data[k]; },
  };
}

describe('sanitizeOutbox', () => {
  it('rejects non arrays and malformed entries', () => {
    expect(sanitizeOutbox(null)).toEqual([]);
    expect(sanitizeOutbox({})).toEqual([]);
    expect(sanitizeOutbox([null, 1, 'x', {}, { clientId: 'a' }, { clientId: 'a', channelId: 'c', content: '', createdAt: 1 }])).toEqual([]);
  });

  it('keeps only the whitelisted fields (no attachments / tokens leak)', () => {
    const [it1] = sanitizeOutbox([{ ...item('t1'), attachments: [{ url: 'x' }], access_token: 'secret', profiles: {} }]);
    expect(Object.keys(it1).sort()).toEqual(['channelId', 'clientId', 'content', 'createdAt', 'replyTo', 'threadRootId']);
  });

  it('drops duplicates and caps at OUTBOX_MAX', () => {
    expect(sanitizeOutbox([item('t1'), item('t1')])).toHaveLength(1);
    const many = Array.from({ length: OUTBOX_MAX + 20 }, (_, i) => item(`t${i + 1}`));
    expect(sanitizeOutbox(many)).toHaveLength(OUTBOX_MAX);
  });
});

describe('queue operations', () => {
  it('enqueue refuses beyond the cap and duplicates', () => {
    let items: OutboxItem[] = [];
    for (let i = 1; i <= OUTBOX_MAX; i++) items = enqueue(items, item(`t${i}`)).items;
    expect(items).toHaveLength(OUTBOX_MAX);
    const full = enqueue(items, item('t999'));
    expect(full.accepted).toBe(false);
    expect(full.items).toHaveLength(OUTBOX_MAX);
    expect(enqueue([item('t1')], item('t1')).accepted).toBe(false);
  });

  it('enqueue does not mutate its input', () => {
    const base = [item('t1')];
    const res = enqueue(base, item('t2'));
    expect(base).toHaveLength(1);
    expect(res.items).toHaveLength(2);
    expect(res.accepted).toBe(true);
  });

  it('removeItem and itemsForScope', () => {
    const items = [item('t3'), item('t1', { channelId: 'c2' }), item('t2', { threadRootId: 'root' }), item('t4')];
    expect(removeItem(items, 't3').map(i => i.clientId)).toEqual(['t1', 't2', 't4']);
    expect(itemsForScope(items, 'c1', null).map(i => i.clientId)).toEqual(['t3', 't4']);
    expect(itemsForScope(items, 'c1', 'root').map(i => i.clientId)).toEqual(['t2']);
  });

  it('sortedOutbox orders by time, stable on ties', () => {
    const items = [item('a', { createdAt: 5 }), item('b', { createdAt: 1 }), item('c', { createdAt: 5 })];
    expect(sortedOutbox(items).map(i => i.clientId)).toEqual(['b', 'a', 'c']);
  });
});

describe('storage', () => {
  it('round-trips per user and isolates users', () => {
    const st = fakeStorage();
    saveOutbox('u1', [item('t1')], st);
    expect(loadOutbox('u1', st)).toHaveLength(1);
    expect(loadOutbox('u2', st)).toEqual([]);
    expect(outboxKey('u1')).not.toBe(outboxKey('u2'));
  });

  it('removes the key when the queue is empty', () => {
    const st = fakeStorage();
    saveOutbox('u1', [item('t1')], st);
    saveOutbox('u1', [], st);
    expect(Object.keys(st.data)).toEqual([]);
  });

  it('survives corrupt JSON and throwing storage', () => {
    expect(loadOutbox('u1', fakeStorage({ [outboxKey('u1')]: '{not json' }))).toEqual([]);
    const boom = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => { throw new Error('x'); } };
    expect(loadOutbox('u1', boom)).toEqual([]);
    expect(() => saveOutbox('u1', [item('t1')], boom)).not.toThrow();
    expect(loadOutbox('u1', null)).toEqual([]);
  });
});

describe('flushQueue', () => {
  const outcomes = (map: Record<string, SendOutcome>, calls: string[]) => async (i: OutboxItem) => {
    calls.push(i.clientId);
    return map[i.clientId] ?? 'sent';
  };

  it('sends everything in order', async () => {
    const calls: string[] = [];
    const flushed = new Set<string>();
    const res = await flushQueue([item('t3'), item('t1'), item('t2')], outcomes({}, calls), flushed);
    expect(calls).toEqual(['t1', 't2', 't3']);
    expect(res.sent).toEqual(['t1', 't2', 't3']);
    expect(res.remaining).toEqual([]);
    expect([...flushed]).toEqual(['t1', 't2', 't3']);
  });

  it('stops at the first network failure and keeps the rest in order', async () => {
    const calls: string[] = [];
    const res = await flushQueue([item('t1'), item('t2'), item('t3')], outcomes({ t2: 'network' }, calls), new Set());
    expect(calls).toEqual(['t1', 't2']);
    expect(res.sent).toEqual(['t1']);
    expect(res.remaining.map(i => i.clientId)).toEqual(['t2', 't3']);
  });

  it('drops rejected items but keeps going', async () => {
    const calls: string[] = [];
    const flushed = new Set<string>();
    const res = await flushQueue([item('t1'), item('t2'), item('t3')], outcomes({ t2: 'rejected' }, calls), flushed);
    expect(res.rejected).toEqual(['t2']);
    expect(res.sent).toEqual(['t1', 't3']);
    expect(flushed.has('t2')).toBe(false);
    expect(res.remaining).toEqual([]);
  });

  it('never resends an item already flushed', async () => {
    const calls: string[] = [];
    const flushed = new Set<string>(['t1']);
    const res = await flushQueue([item('t1'), item('t2')], outcomes({}, calls), flushed);
    expect(calls).toEqual(['t2']);
    expect(res.sent).toEqual(['t2']);
  });

  it('is idempotent across two consecutive flushes of the same queue', async () => {
    const calls: string[] = [];
    const flushed = new Set<string>();
    const queue = [item('t1'), item('t2')];
    await flushQueue(queue, outcomes({}, calls), flushed);
    await flushQueue(queue, outcomes({}, calls), flushed);
    expect(calls).toEqual(['t1', 't2']);
  });

  it('treats a throwing sender as a network failure', async () => {
    const res = await flushQueue([item('t1'), item('t2')], async () => { throw new Error('boom'); }, new Set());
    expect(res.sent).toEqual([]);
    expect(res.remaining.map(i => i.clientId)).toEqual(['t1', 't2']);
  });

  it('retries a failed item on the next flush', async () => {
    const flushed = new Set<string>();
    const queue = [item('t1'), item('t2')];
    const first = await flushQueue(queue, async i => (i.clientId === 't1' ? 'network' : 'sent'), flushed);
    expect(first.remaining).toHaveLength(2);
    const second = await flushQueue(first.remaining, async () => 'sent', flushed);
    expect(second.sent).toEqual(['t1', 't2']);
  });
});
