import { describe, expect, it, beforeEach } from 'vitest';
import { isEditableTarget, shouldCaptureKey, type KeyLike } from './typeToFocus';

const key = (k: string, extra: Partial<KeyLike> = {}): KeyLike => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, ...extra });

describe('typeToFocus', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('captures plain printable keys when nothing editable is focused', () => {
    for (const k of ['a', 'Z', '7', '?', 'é', '/', '😀']) expect(shouldCaptureKey(key(k), document.body, document)).toBe(true);
  });

  it('ignores shortcuts, navigation keys, space and enter', () => {
    expect(shouldCaptureKey(key('k', { ctrlKey: true }), document.body, document)).toBe(false);
    expect(shouldCaptureKey(key('c', { metaKey: true }), document.body, document)).toBe(false);
    expect(shouldCaptureKey(key('x', { altKey: true }), document.body, document)).toBe(false);
    for (const k of ['Enter', 'Tab', 'Escape', 'ArrowDown', 'Backspace', 'F5', 'Dead', 'Process', ' ']) {
      expect(shouldCaptureKey(key(k), document.body, document)).toBe(false);
    }
  });

  it('never steals keys from inputs, textareas, selects and contenteditable', () => {
    document.body.innerHTML = '<input id="i"><textarea id="t"></textarea><select id="s"></select><div id="c" contenteditable="true"></div><div id="r" role="textbox"></div>';
    for (const id of ['i', 't', 's', 'c', 'r']) {
      const el = document.getElementById(id)!;
      expect(isEditableTarget(el)).toBe(true);
      expect(shouldCaptureKey(key('a'), el, document)).toBe(false);
    }
  });

  it('captures when a plain button (e.g. a channel row) has the focus', () => {
    document.body.innerHTML = '<button id="b">general</button>';
    expect(shouldCaptureKey(key('h'), document.getElementById('b'), document)).toBe(true);
  });

  it('does nothing while a dialog or menu is open', () => {
    document.body.innerHTML = '<div role="dialog" data-state="open"></div>';
    expect(shouldCaptureKey(key('a'), document.body, document)).toBe(false);
    document.body.innerHTML = '<div aria-modal="true"></div>';
    expect(shouldCaptureKey(key('a'), document.body, document)).toBe(false);
    document.body.innerHTML = '<div role="dialog" data-state="closed"></div>';
    expect(shouldCaptureKey(key('a'), document.body, document)).toBe(true);
    // a panel kept in the DOM but hidden (aria-hidden) must not block typing
    document.body.innerHTML = '<div role="dialog" aria-modal="true" aria-hidden="true"></div>';
    expect(shouldCaptureKey(key('a'), document.body, document)).toBe(true);
  });

  it('ignores composition (IME) and already handled events', () => {
    expect(shouldCaptureKey(key('a', { isComposing: true }), document.body, document)).toBe(false);
    expect(shouldCaptureKey(key('a', { defaultPrevented: true }), document.body, document)).toBe(false);
  });
});
