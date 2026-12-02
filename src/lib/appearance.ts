/** "Reduce visual effects": toggles the `nexus-lite` class on <html>, persisted in localStorage. */

export const REDUCE_EFFECTS_KEY = 'nexus-reduce-effects';
export const LITE_CLASS = 'nexus-lite';

/** True when the OS / browser asks for less motion or less data. */
export function systemPrefersLite(): boolean {
  try {
    return (
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      window.matchMedia('(prefers-reduced-data: reduce)').matches
    );
  } catch {
    return false;
  }
}

/** Stored choice when there is one, otherwise ON when the system asks for reduced motion / data. */
export function getReduceEffects(): boolean {
  try {
    const v = localStorage.getItem(REDUCE_EFFECTS_KEY);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch { /* storage unavailable: fall back to the system preference */ }
  return systemPrefersLite();
}

export function applyReduceEffects(on: boolean): void {
  document.documentElement.classList.toggle(LITE_CLASS, on);
}

export function setReduceEffects(on: boolean): void {
  try { localStorage.setItem(REDUCE_EFFECTS_KEY, on ? '1' : '0'); } catch { /* applied for this session only */ }
  applyReduceEffects(on);
}
