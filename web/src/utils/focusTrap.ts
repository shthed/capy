/**
 * Pure DOM and LIFO stack utilities for accessible modal keyboard focus trapping.
 * Kept React-free so deterministic edge-case tests run directly in Node via Vite SSR.
 */

export const TABBABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'details > summary:first-of-type',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
  'audio[controls]',
  'video[controls]',
  'iframe',
].join(', ');

export interface FocusTrapSiblingLike {
  tagName?: string;
  previousElementSibling?: FocusTrapSiblingLike | null;
}

export interface FocusTrapElementLike {
  focus(options?: { preventScroll?: boolean }): void;
  isConnected?: boolean;
  tabIndex?: number;
  tagName?: string;
  hidden?: boolean | string;
  inert?: boolean;
  disabled?: boolean;
  type?: string;
  open?: boolean;
  style?: {
    display?: string;
    visibility?: string;
  };
  parentElement?: FocusTrapElementLike | null;
  children?: ArrayLike<unknown>;
  firstElementChild?: FocusTrapSiblingLike | null;
  previousElementSibling?: FocusTrapSiblingLike | null;
  getAttribute?(name: string): string | null;
  hasAttribute?(name: string): boolean;
  getClientRects?(): { length: number };
  compareDocumentPosition?(other: never): number;
}

export interface FocusTrapContainerLike extends FocusTrapElementLike {
  contains(other: never): boolean;
  querySelectorAll(selector: string): ArrayLike<unknown>;
}

export interface FocusTrapKeyboardEventLike {
  key: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  defaultPrevented?: boolean;
  preventDefault(): void;
}

export interface FocusTrapStackEntry {
  id: symbol;
  getContainer: () => FocusTrapContainerLike | null;
  isPaused: () => boolean;
}

const DOCUMENT_POSITION_PRECEDING = 2;
const DOCUMENT_POSITION_FOLLOWING = 4;

const activeFocusTrapStack: FocusTrapStackEntry[] = [];

/**
 * Safely focuses an element, defaulting to `preventScroll: true` to avoid mobile
 * viewport or dock scroll jumps, with a legacy `.focus()` fallback for older WebViews.
 */
export function focusElementSafely(
  element: FocusTrapElementLike | null | undefined,
  preventScroll: boolean = true
): boolean {
  if (!element || typeof element.focus !== 'function' || element.isConnected === false) {
    return false;
  }
  try {
    element.focus({ preventScroll });
    return true;
  } catch (err) {
    void err;
    try {
      element.focus();
      return true;
    } catch (fallbackErr) {
      void fallbackErr;
      return false;
    }
  }
}

const FIELDSET_DISABLED_TAGS = new Set([
  'BUTTON',
  'INPUT',
  'SELECT',
  'TEXTAREA',
  'FIELDSET',
  'OBJECT',
]);

function getTagName(el: { tagName?: string }): string {
  return typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
}

function getEffectiveTabIndex(el: FocusTrapElementLike): number {
  const rawAttr = el.getAttribute?.('tabindex');
  if (rawAttr !== null && rawAttr !== undefined && rawAttr !== '') {
    const parsed = Number.parseInt(rawAttr, 10);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  return typeof el.tabIndex === 'number' ? el.tabIndex : 0;
}

function isDetailsOpen(el: FocusTrapElementLike): boolean {
  if (typeof el.open === 'boolean') return el.open;
  return el.hasAttribute?.('open') === true;
}

function getComputedStyleSafe(node: FocusTrapElementLike): CSSStyleDeclaration | null {
  if (
    typeof window !== 'undefined' &&
    typeof window.getComputedStyle === 'function' &&
    typeof Element !== 'undefined' &&
    node instanceof Element
  ) {
    try {
      return window.getComputedStyle(node);
    } catch (err) {
      void err;
    }
  }
  return null;
}

function isNodeStrictlyHiddenOrInert(node: FocusTrapElementLike): boolean {
  if (Boolean(node.hidden) || node.hasAttribute?.('hidden') === true) {
    return true;
  }
  if (node.inert === true || node.hasAttribute?.('inert') === true) {
    return true;
  }
  if (node.style?.display?.trim().toLowerCase() === 'none') {
    return true;
  }
  const computed = getComputedStyleSafe(node);
  if (computed && computed.display === 'none') {
    return true;
  }
  return false;
}

function isElementVisibilityHidden(
  el: FocusTrapElementLike,
  container: FocusTrapContainerLike
): boolean {
  const computed = getComputedStyleSafe(el);
  if (computed && computed.visibility) {
    const vis = computed.visibility.trim().toLowerCase();
    return vis === 'hidden' || vis === 'collapse';
  }
  let current: FocusTrapElementLike | null | undefined = el;
  while (current) {
    const inlineVis = current.style?.visibility?.trim().toLowerCase();
    if (inlineVis === 'visible') {
      return false;
    }
    if (inlineVis === 'hidden' || inlineVis === 'collapse') {
      return true;
    }
    if (current === container) break;
    current = current.parentElement ?? null;
  }
  return false;
}

function isFirstDirectChildOfTag(
  child: FocusTrapElementLike,
  parent: FocusTrapElementLike,
  tagName: string
): boolean {
  if (getTagName(child) !== tagName) {
    return false;
  }
  const siblings = parent.children;
  if (siblings && typeof siblings.length === 'number') {
    for (let i = 0; i < siblings.length; i += 1) {
      const sibling = siblings[i] as FocusTrapSiblingLike | null | undefined;
      if (sibling && getTagName(sibling) === tagName) {
        return sibling === child;
      }
    }
  }
  if (child.previousElementSibling !== undefined) {
    let prev: FocusTrapSiblingLike | null = child.previousElementSibling;
    while (prev) {
      if (getTagName(prev) === tagName) {
        return false;
      }
      prev = prev.previousElementSibling ?? null;
    }
    return true;
  }
  if (parent.firstElementChild && getTagName(parent.firstElementChild) === tagName) {
    return parent.firstElementChild === child;
  }
  return true;
}

function hasDisabledFieldsetAncestor(
  el: FocusTrapElementLike,
  container: FocusTrapContainerLike
): boolean {
  if (!FIELDSET_DISABLED_TAGS.has(getTagName(el))) {
    return false;
  }
  let child: FocusTrapElementLike = el;
  let parent = el.parentElement ?? null;
  while (parent) {
    if (
      getTagName(parent) === 'FIELDSET' &&
      (parent.disabled === true || parent.hasAttribute?.('disabled') === true)
    ) {
      if (!isFirstDirectChildOfTag(child, parent, 'LEGEND')) {
        return true;
      }
    }
    if (parent === container) break;
    child = parent;
    parent = parent.parentElement ?? null;
  }
  return false;
}

/**
 * Checks whether an element or any ancestor up to `container` is hidden, inert,
 * or inside a collapsed `<details>` body (preserving its first direct `<summary>`),
 * while respecting CSS `visibility: visible` overrides on descendants.
 */
export function isElementHiddenOrInert(
  el: FocusTrapElementLike,
  container: FocusTrapContainerLike
): boolean {
  if (isElementVisibilityHidden(el, container)) {
    return true;
  }
  let prev: FocusTrapElementLike | null = null;
  let current: FocusTrapElementLike | null | undefined = el;
  while (current) {
    if (isNodeStrictlyHiddenOrInert(current)) {
      return true;
    }
    if (prev !== null && getTagName(current) === 'DETAILS' && !isDetailsOpen(current)) {
      if (!isFirstDirectChildOfTag(prev, current, 'SUMMARY')) {
        return true;
      }
    }
    if (current === container) break;
    prev = current;
    current = current.parentElement ?? null;
  }
  return false;
}

/**
 * Returns true if `el` is connected, enabled, visible, non-inert, and keyboard-tabbable
 * within `container`. Preserves screen-reader-only inputs (`sr-only`, `1px x 1px` rect).
 */
export function isElementTabbable(
  el: FocusTrapElementLike,
  container: FocusTrapContainerLike
): boolean {
  if (!el || el.isConnected === false || typeof el.focus !== 'function') {
    return false;
  }
  if (el.disabled === true || el.hasAttribute?.('disabled') === true) {
    return false;
  }
  if (
    getTagName(el) === 'INPUT' &&
    (el.type === 'hidden' || el.getAttribute?.('type')?.toLowerCase() === 'hidden')
  ) {
    return false;
  }
  if (getEffectiveTabIndex(el) < 0) {
    return false;
  }
  if (hasDisabledFieldsetAncestor(el, container)) {
    return false;
  }
  if (isElementHiddenOrInert(el, container)) {
    return false;
  }
  if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) {
    return false;
  }
  return true;
}

/**
 * Dynamically queries all currently tabbable descendants of `container`, ordering
 * positive `tabindex` values ascending before `tabindex === 0` in DOM order.
 */
export function getTabbableElements(
  container: FocusTrapContainerLike
): FocusTrapElementLike[] {
  const candidates = container.querySelectorAll(TABBABLE_SELECTOR);
  const indexed: Array<{ el: FocusTrapElementLike; tabIndex: number; order: number }> = [];
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i] as FocusTrapElementLike | null | undefined;
    if (!candidate || !isElementTabbable(candidate, container)) continue;
    indexed.push({
      el: candidate,
      tabIndex: getEffectiveTabIndex(candidate),
      order: i,
    });
  }
  indexed.sort((a, b) => {
    const aPos = a.tabIndex > 0;
    const bPos = b.tabIndex > 0;
    if (aPos && bPos) {
      return a.tabIndex !== b.tabIndex ? a.tabIndex - b.tabIndex : a.order - b.order;
    }
    if (aPos !== bPos) {
      return aPos ? -1 : 1;
    }
    return a.order - b.order;
  });
  return indexed.map((item) => item.el);
}

function compareElementPosition(a: FocusTrapElementLike, b: FocusTrapElementLike): number {
  const fn = a.compareDocumentPosition as ((other: FocusTrapElementLike) => number) | undefined;
  return typeof fn === 'function' ? fn.call(a, b) : 0;
}

function containerContains(
  container: FocusTrapContainerLike,
  node: FocusTrapElementLike | null
): boolean {
  const fn = container.contains as (other: FocusTrapElementLike | null) => boolean;
  return fn.call(container, node);
}

function handleNonTabbableActiveElement(
  active: FocusTrapElementLike,
  tabbables: FocusTrapElementLike[],
  event: FocusTrapKeyboardEventLike
): boolean {
  const first = tabbables[0];
  const last = tabbables[tabbables.length - 1];
  const shiftKey = Boolean(event.shiftKey);
  if (typeof active.compareDocumentPosition !== 'function') {
    event.preventDefault();
    focusElementSafely(shiftKey ? last : first, false);
    return true;
  }

  let firstZero: FocusTrapElementLike | null = null;
  let lastZero: FocusTrapElementLike | null = null;
  for (let i = 0; i < tabbables.length; i += 1) {
    if (getEffectiveTabIndex(tabbables[i]) === 0) {
      if (firstZero === null) {
        firstZero = tabbables[i];
      }
      lastZero = tabbables[i];
    }
  }

  if (firstZero === null || lastZero === null) {
    event.preventDefault();
    focusElementSafely(shiftKey ? last : first, false);
    return true;
  }
  if (shiftKey && (compareElementPosition(active, firstZero) & DOCUMENT_POSITION_FOLLOWING) !== 0) {
    event.preventDefault();
    focusElementSafely(last, false);
    return true;
  }
  if (!shiftKey && (compareElementPosition(active, lastZero) & DOCUMENT_POSITION_PRECEDING) !== 0) {
    event.preventDefault();
    focusElementSafely(first, false);
    return true;
  }
  return false;
}

/**
 * Handles `Tab` and `Shift+Tab` keydown events for a trapped dialog container.
 * Returns `true` when focus was explicitly redirected (and `preventDefault()` called),
 * or `false` when native browser tabbing or unrelated keys should proceed untouched.
 */
export function handleFocusTrapKeyDown(
  container: FocusTrapContainerLike,
  event: FocusTrapKeyboardEventLike,
  activeElement?: FocusTrapElementLike | null
): boolean {
  if (
    event.key !== 'Tab' ||
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey
  ) {
    return false;
  }

  const tabbables = getTabbableElements(container);
  if (tabbables.length === 0) {
    event.preventDefault();
    focusElementSafely(container, true);
    return true;
  }
  if (tabbables.length === 1) {
    event.preventDefault();
    focusElementSafely(tabbables[0], true);
    return true;
  }

  const resolvedActive =
    activeElement !== undefined
      ? activeElement
      : typeof document !== 'undefined'
        ? (document.activeElement as FocusTrapElementLike | null)
        : null;
  const first = tabbables[0];
  const last = tabbables[tabbables.length - 1];
  const shiftKey = Boolean(event.shiftKey);

  if (
    !resolvedActive ||
    resolvedActive === container ||
    !containerContains(container, resolvedActive)
  ) {
    event.preventDefault();
    focusElementSafely(shiftKey ? last : first, false);
    return true;
  }

  const currentIndex = tabbables.indexOf(resolvedActive);
  if (currentIndex === -1) {
    return handleNonTabbableActiveElement(resolvedActive, tabbables, event);
  }
  if (shiftKey && currentIndex === 0) {
    event.preventDefault();
    focusElementSafely(last, false);
    return true;
  }
  if (!shiftKey && currentIndex === tabbables.length - 1) {
    event.preventDefault();
    focusElementSafely(first, false);
    return true;
  }
  return false;
}

/**
 * Registers a modal focus-trap entry on the module-scoped LIFO stack.
 * Returns an idempotent unregister callback.
 */
export function registerFocusTrap(entry: FocusTrapStackEntry): () => void {
  activeFocusTrapStack.push(entry);
  return () => {
    const idx = activeFocusTrapStack.findIndex((item) => item.id === entry.id);
    if (idx !== -1) {
      activeFocusTrapStack.splice(idx, 1);
    }
  };
}

/**
 * Returns true if `id` is the topmost non-paused focus trap with a live, connected
 * container on the LIFO stack.
 */
export function isTopmostActiveFocusTrap(id: symbol): boolean {
  for (let i = activeFocusTrapStack.length - 1; i >= 0; i -= 1) {
    const entry = activeFocusTrapStack[i];
    if (!entry.isPaused()) {
      const container = entry.getContainer();
      if (container && container.isConnected !== false) {
        return entry.id === id;
      }
    }
  }
  return false;
}

/**
 * Returns true if any focus trap registered above `id` on the LIFO stack
 * still has a live, connected container in the DOM.
 */
export function hasHigherConnectedFocusTrap(id: symbol): boolean {
  const idx = activeFocusTrapStack.findIndex((item) => item.id === id);
  if (idx === -1) {
    return getTopmostActiveFocusTrapContainer() !== null;
  }
  for (let i = activeFocusTrapStack.length - 1; i > idx; i -= 1) {
    const container = activeFocusTrapStack[i].getContainer();
    if (container && container.isConnected !== false) {
      return true;
    }
  }
  return false;
}

/**
 * Returns the container of the topmost remaining trap on the stack (preferring an
 * active non-paused trap, or falling back to the top connected trap if temporarily paused).
 */
export function getTopmostActiveFocusTrapContainer(): FocusTrapContainerLike | null {
  for (let i = activeFocusTrapStack.length - 1; i >= 0; i -= 1) {
    const entry = activeFocusTrapStack[i];
    if (!entry.isPaused()) {
      const container = entry.getContainer();
      if (container && container.isConnected !== false) {
        return container;
      }
    }
  }
  for (let i = activeFocusTrapStack.length - 1; i >= 0; i -= 1) {
    const container = activeFocusTrapStack[i].getContainer();
    if (container && container.isConnected !== false) {
      return container;
    }
  }
  return null;
}

export function getActiveFocusTrapCountForTesting(): number {
  return activeFocusTrapStack.length;
}

export function resetFocusTrapStackForTesting(): void {
  activeFocusTrapStack.length = 0;
}
