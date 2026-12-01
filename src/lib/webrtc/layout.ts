/** Number of grid columns for `n` participant tiles. */
export function gridColumns(n: number): number {
  if (n <= 1) return 1;
  if (n <= 4) return 2;
  if (n <= 9) return 3;
  return 4;
}

/** Keeps the pin only while the pinned participant is still in the call. */
export function resolvePinned(pinnedId: string | null, ids: readonly string[]): string | null {
  return pinnedId && ids.includes(pinnedId) ? pinnedId : null;
}
