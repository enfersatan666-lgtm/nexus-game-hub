/**
 * Merges a freshly fetched "latest page" into the messages already loaded, without duplicates:
 *  - rows from the server win over local copies with the same id;
 *  - local optimistic messages (temp_ ids: sending / queued / failed) are kept;
 *  - loaded real messages inside the fetched time window but missing from it were deleted: dropped;
 *  - loaded real messages older than the fetched window are kept.
 * `fetched` is expected oldest -> newest and to be a full page when `windowIsFull` is true.
 */
export interface MergeableMessage { id: string; created_at: string }

export const isTempMessageId = (id: string) => id.startsWith('temp_');

export function mergeLatestPage<T extends MergeableMessage>(prev: readonly T[], fetched: readonly T[], windowIsFull: boolean): T[] {
  const byId = new Map(fetched.map(m => [m.id, m]));
  // Without a full page we saw everything: nothing older can exist outside it, so no lower bound applies.
  const oldestFetched = windowIsFull && fetched.length > 0 ? fetched[0].created_at : null;
  const kept = prev.filter(m => {
    if (byId.has(m.id)) return false; // replaced by the server row
    if (isTempMessageId(m.id)) return true;
    return oldestFetched !== null && m.created_at < oldestFetched; // older history stays; in-window orphan = deleted
  });
  const real = [...kept.filter(m => !isTempMessageId(m.id)), ...fetched]
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  const temps = kept.filter(m => isTempMessageId(m.id));
  return [...real, ...temps];
}
