import { RefObject, useEffect } from 'react';
import {
  FocusTrapContainerLike,
  FocusTrapElementLike,
  focusElementSafely,
  getTopmostActiveFocusTrapContainer,
  handleFocusTrapKeyDown,
  hasHigherConnectedFocusTrap,
  isTopmostActiveFocusTrap,
  registerFocusTrap,
} from '../utils/focusTrap';
import { useLatest } from './useLatest';

export interface UseFocusTrapOptions {
  isOpen: boolean;
  paused?: boolean;
  initialFocus?: boolean;
  restoreFocus?: boolean;
}

export interface FocusTrapEffectRuntime {
  getContainer: () => FocusTrapContainerLike | null;
  isPaused: () => boolean;
  initialFocus: boolean;
  restoreFocus: boolean;
  getActiveElement?: () => FocusTrapElementLike | null;
  addKeyDownListener?: (listener: (event: KeyboardEvent) => void) => void;
  removeKeyDownListener?: (listener: (event: KeyboardEvent) => void) => void;
  scheduleAnimationFrame?: (cb: () => void) => number | null;
  cancelAnimationFrame?: (id: number) => void;
}

/**
 * Pure lifecycle runner executed inside `useFocusTrap`'s `useEffect`.
 * Registers the dialog on the LIFO focus-trap stack, handles optional initial focus
 * (with rAF fallback), dispatches `Tab`/`Shift+Tab`, and returns the cleanup callback
 * with guarded focus restoration and parent-container fallback.
 */
export function attachFocusTrapEffect(runtime: FocusTrapEffectRuntime): () => void {
  const {
    getContainer,
    isPaused,
    initialFocus,
    restoreFocus,
    getActiveElement,
    addKeyDownListener = (listener) => {
      if (typeof window !== 'undefined') {
        window.addEventListener('keydown', listener);
      }
    },
    removeKeyDownListener = (listener) => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', listener);
      }
    },
    scheduleAnimationFrame = (cb) =>
      typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame(cb)
        : null,
    cancelAnimationFrame = (id) => {
      if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(id);
      }
    },
  } = runtime;

  const resolveActiveElement = (): FocusTrapElementLike | null => {
    if (getActiveElement) {
      return getActiveElement();
    }
    if (
      typeof document !== 'undefined' &&
      typeof HTMLElement !== 'undefined' &&
      document.activeElement instanceof HTMLElement
    ) {
      return document.activeElement;
    }
    return null;
  };

  const prevFocused = resolveActiveElement();
  const entryId = Symbol('focus-trap');
  const unregister = registerFocusTrap({
    id: entryId,
    getContainer,
    isPaused,
  });

  let rafId: number | null = null;
  let cancelled = false;

  const focusContainerIfNeeded = () => {
    if (cancelled || isPaused()) return;
    const el = getContainer();
    if (!el) return;
    const currentActive = getActiveElement
      ? getActiveElement()
      : typeof document !== 'undefined'
        ? document.activeElement
        : null;
    const contains = el.contains as ((other: unknown) => boolean) | undefined;
    if (typeof contains !== 'function' || !contains.call(el, currentActive)) {
      focusElementSafely(el, true);
    }
  };

  if (initialFocus) {
    if (getContainer()) {
      focusContainerIfNeeded();
    } else {
      rafId = scheduleAnimationFrame(() => {
        rafId = null;
        focusContainerIfNeeded();
      });
    }
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (!isTopmostActiveFocusTrap(entryId)) return;
    const container = getContainer();
    if (!container) return;
    handleFocusTrapKeyDown(container, event, getActiveElement ? getActiveElement() : undefined);
  };

  addKeyDownListener(handleKeyDown);

  return () => {
    cancelled = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
    }
    removeKeyDownListener(handleKeyDown);
    const hasHigherModal = hasHigherConnectedFocusTrap(entryId);
    const wasTopmost = isTopmostActiveFocusTrap(entryId);
    unregister();

    if (!restoreFocus) {
      return;
    }

    const remainingContainer = getTopmostActiveFocusTrapContainer();
    // Do not steal focus from a higher connected modal that remains open above this trap,
    // or when a paused trap closes while another active modal remains connected.
    if (hasHigherModal || (!wasTopmost && isPaused() && remainingContainer !== null)) {
      return;
    }

    const restoredToPrev =
      Boolean(prevFocused && prevFocused.isConnected !== false) &&
      focusElementSafely(prevFocused, true) &&
      resolveActiveElement() === prevFocused;

    if (!restoredToPrev && remainingContainer) {
      focusElementSafely(remainingContainer, true);
    }
  };
}

/**
 * Traps keyboard `Tab` and `Shift+Tab` navigation inside an open modal dialog container,
 * coordinates stacked dialogs via a LIFO stack, and restores focus cleanly on close.
 *
 * `paused` is mirrored via `useLatest` (intentionally excluded from the open/close effect
 * dependency array) so pausing a parent modal when a child dialog opens never prematurely
 * restores focus or overwrites the parent modal's saved trigger element.
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  options: UseFocusTrapOptions
): void {
  const { isOpen, paused = false, initialFocus = true, restoreFocus = true } = options;
  const pausedRef = useLatest(Boolean(paused));

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    return attachFocusTrapEffect({
      getContainer: () => containerRef.current,
      isPaused: () => pausedRef.current,
      initialFocus,
      restoreFocus,
    });
  }, [isOpen, containerRef, initialFocus, restoreFocus, pausedRef]);
}
