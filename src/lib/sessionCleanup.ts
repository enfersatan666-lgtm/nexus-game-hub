/**
 * What must not survive a sign-out on a shared computer (RGPD: personal data left behind in the browser profile).
 * Pure, storage injected for tests. Device preferences (theme, reduced effects, notification on/off, video quality) are kept.
 */

/** localStorage key prefixes holding per-user content or activity. */
export const USER_DATA_KEY_PREFIXES = [
  'nexus:outbox:v1:', // unsent message drafts (plain text)
  'nexus.groupSeen.', // group conversation read markers
  'nexus:welcome-seen:', // which servers' welcome screen this account dismissed
] as const;

type StorageLike = Pick<Storage, 'length' | 'key' | 'removeItem'>;

/** Removes every per-user key. Returns how many were removed. Never throws. */
export function purgeUserLocalData(storage?: StorageLike | null): number {
  let store: StorageLike | null | undefined = storage;
  if (store === undefined) {
    try { store = typeof localStorage === 'undefined' ? null : localStorage; } catch { store = null; }
  }
  if (!store) return 0;
  try {
    const doomed: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k && USER_DATA_KEY_PREFIXES.some(p => k.startsWith(p))) doomed.push(k);
    }
    doomed.forEach(k => store!.removeItem(k));
    return doomed.length;
  } catch {
    return 0;
  }
}
