/** "Reduce visual effects": toggles the `nexus-lite` class on <html>, persisted in localStorage. */

export const REDUCE_EFFECTS_KEY = 'nexus-reduce-effects';
export const LITE_CLASS = 'nexus-lite';

/**
 * True only when the OS / browser asks for less DATA. prefers-reduced-motion is NOT used here: many Windows PCs report it
 * without the user knowing, and it silently flattened the whole UI (and removed the speaking ring). Motion is already
 * toned down by the global prefers-reduced-motion rules in index.css.
 */
export function systemPrefersLite(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-data: reduce)').matches;
  } catch {
    return false;
  }
}

/** Stored choice when there is one, otherwise ON only when the system asks for reduced data. */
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
