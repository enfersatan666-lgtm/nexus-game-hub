/**
 * "Just start typing": a printable key pressed while nothing editable has focus should land in the message composer.
 * Pure decision logic (the caller does the focusing / inserting), so it can be unit-tested without a browser.
 */

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
}

/** Elements the user is already typing into (or operating): never steal their keys. */
export function isEditableTarget(el: Element | null | undefined): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  const h = el as HTMLElement;
  const ce = el.getAttribute('contenteditable');
  if (h.isContentEditable || (ce !== null && ce !== 'false')) return true;
  const role = el.getAttribute('role');
  return role === 'textbox' || role === 'combobox' || role === 'searchbox' || role === 'spinbutton' || role === 'listbox' || role === 'menu' || role === 'menuitem' || role === 'slider';
}

/** True while a modal / popover / menu is open: typing belongs to it, not to the chat. */
export function isOverlayOpen(doc: Document): boolean {
  return !!doc.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [aria-modal="true"]:not([aria-hidden="true"]), [data-radix-popper-content-wrapper]',
  );
}

/** Should this keydown be redirected into the composer? */
export function shouldCaptureKey(e: KeyLike, active: Element | null, doc: Document): boolean {
  if (e.defaultPrevented || e.isComposing) return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  // one printable character (letters, digits, punctuation, accented letters, emoji); Space/Enter keep their button behavior
  if (e.key.length === 0 || [...e.key].length !== 1) return false;
  if (e.key === ' ' || e.key === '\n' || e.key === '\r') return false;
  if (isEditableTarget(active)) return false;
  if (isOverlayOpen(doc)) return false;
  return true;
}
