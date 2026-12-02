import { describe, it, expect, beforeEach, vi } from 'vitest';
import { REDUCE_EFFECTS_KEY, applyReduceEffects, getReduceEffects, setReduceEffects } from './appearance';

const mockMedia = (matching: string[]) =>
  vi.spyOn(window, 'matchMedia').mockImplementation(((q: string) => ({ matches: matching.includes(q), media: q })) as never);

describe('appearance', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('nexus-lite');
    vi.restoreAllMocks();
  });

  it('defaults to off without system preference', () => {
    mockMedia([]);
    expect(getReduceEffects()).toBe(false);
  });

  it('stays off for prefers-reduced-motion (it must never flatten the UI silently), on for prefers-reduced-data', () => {
    mockMedia(['(prefers-reduced-motion: reduce)']);
    expect(getReduceEffects()).toBe(false);
    vi.restoreAllMocks();
    mockMedia(['(prefers-reduced-data: reduce)']);
    expect(getReduceEffects()).toBe(true);
  });

  it('an explicit stored choice wins over the system preference', () => {
    mockMedia(['(prefers-reduced-motion: reduce)']);
    localStorage.setItem(REDUCE_EFFECTS_KEY, '0');
    expect(getReduceEffects()).toBe(false);
    localStorage.setItem(REDUCE_EFFECTS_KEY, '1');
    mockMedia([]);
    expect(getReduceEffects()).toBe(true);
  });

  it('setReduceEffects persists and toggles the class', () => {
    setReduceEffects(true);
    expect(document.documentElement.classList.contains('nexus-lite')).toBe(true);
    expect(localStorage.getItem(REDUCE_EFFECTS_KEY)).toBe('1');
    setReduceEffects(false);
    expect(document.documentElement.classList.contains('nexus-lite')).toBe(false);
    expect(localStorage.getItem(REDUCE_EFFECTS_KEY)).toBe('0');
  });

  it('applyReduceEffects does not touch storage', () => {
    applyReduceEffects(true);
    expect(localStorage.getItem(REDUCE_EFFECTS_KEY)).toBeNull();
  });
});
