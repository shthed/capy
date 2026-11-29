import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

function createMockElement(opts = {}) {
  const attrs = new Map(Object.entries(opts.attrs || {}));
  const focusCalls = [];
  const el = {
    id: opts.id || 'el',
    tagName: (opts.tagName || 'BUTTON').toUpperCase(),
    isConnected: opts.isConnected ?? true,
    tabIndex: opts.tabIndex ?? 0,
    hidden: opts.hidden ?? false,
    inert: opts.inert ?? false,
    disabled: opts.disabled ?? false,
    type: opts.type,
    open: opts.open,
    style: {
      display: opts.display ?? '',
      visibility: opts.visibility ?? '',
    },
    parentElement: opts.parentElement ?? null,
    focusCalls,
    focus(options) {
      if (opts.throwOnFocusOptions && options !== undefined) {
        throw new TypeError('FocusOptions not supported');
      }
      focusCalls.push(options === undefined ? null : options);
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    hasAttribute(name) {
      return attrs.has(name);
    },
    getClientRects() {
      const count = opts.rectCount ?? 1;
      return { length: count };
    },
  };
  if (typeof opts.compareDocumentPosition === 'function') {
    el.compareDocumentPosition = opts.compareDocumentPosition;
  }
  return el;
}

function createMockContainer(candidates = [], opts = {}) {
  const containedSet = new Set(candidates);
  for (const extra of opts.extraContained || []) {
    containedSet.add(extra);
  }
  const container = createMockElement({
    id: opts.id || 'dialog-container',
    tagName: 'DIV',
    tabIndex: -1,
    isConnected: opts.isConnected ?? true,
  });
  for (const item of containedSet) {
    if (!item.parentElement) {
      item.parentElement = container;
    }
  }
  container.contains = (node) => Boolean(node && (node === container || containedSet.has(node)));
  container.querySelectorAll = () => candidates;
  return container;
}

function createMockKeyEvent(opts = {}) {
  let defaultPrevented = Boolean(opts.defaultPrevented);
  return {
    key: opts.key ?? 'Tab',
    shiftKey: Boolean(opts.shiftKey),
    altKey: Boolean(opts.altKey),
    ctrlKey: Boolean(opts.ctrlKey),
    metaKey: Boolean(opts.metaKey),
    get defaultPrevented() {
      return defaultPrevented;
    },
    preventDefault() {
      defaultPrevented = true;
    },
  };
}

export async function runFocusTrapTests(vite) {
  const focusTrapMod = await vite.ssrLoadModule('/src/utils/focusTrap.ts');
  const hookMod = await vite.ssrLoadModule('/src/hooks/useFocusTrap.ts');

  const {
    focusElementSafely,
    getTabbableElements,
    handleFocusTrapKeyDown,
    registerFocusTrap,
    isTopmostActiveFocusTrap,
    hasHigherConnectedFocusTrap,
    getTopmostActiveFocusTrapContainer,
    getActiveFocusTrapCountForTesting,
    resetFocusTrapStackForTesting,
  } = focusTrapMod;
  const { attachFocusTrapEffect, useFocusTrap } = hookMod;

  resetFocusTrapStackForTesting();

  try {
    // 1. Forward wrap (Tab) & middle element native pass-through
    {
      const first = createMockElement({ id: 'first' });
      const middle = createMockElement({ id: 'middle' });
      const last = createMockElement({ id: 'last' });
      const container = createMockContainer([first, middle, last]);

      const middleEv = createMockKeyEvent({ key: 'Tab', shiftKey: false });
      assert.equal(
        handleFocusTrapKeyDown(container, middleEv, middle),
        false,
        'Middle Tab must yield to native browser focus order'
      );
      assert.equal(middleEv.defaultPrevented, false);

      const wrapEv = createMockKeyEvent({ key: 'Tab', shiftKey: false });
      assert.equal(
        handleFocusTrapKeyDown(container, wrapEv, last),
        true,
        'Tab on last tabbable element must wrap to first'
      );
      assert.equal(wrapEv.defaultPrevented, true);
      assert.equal(first.focusCalls.length, 1);
      assert.deepEqual(first.focusCalls[0], { preventScroll: false });
    }

    // 2. Reverse wrap (Shift+Tab) & middle element pass-through
    {
      const first = createMockElement({ id: 'first' });
      const middle = createMockElement({ id: 'middle' });
      const last = createMockElement({ id: 'last' });
      const container = createMockContainer([first, middle, last]);

      const middleShiftEv = createMockKeyEvent({ key: 'Tab', shiftKey: true });
      assert.equal(
        handleFocusTrapKeyDown(container, middleShiftEv, middle),
        false,
        'Middle Shift+Tab must yield to native browser focus order'
      );
      assert.equal(middleShiftEv.defaultPrevented, false);

      const reverseWrapEv = createMockKeyEvent({ key: 'Tab', shiftKey: true });
      assert.equal(
        handleFocusTrapKeyDown(container, reverseWrapEv, first),
        true,
        'Shift+Tab on first tabbable element must wrap to last'
      );
      assert.equal(reverseWrapEv.defaultPrevented, true);
      assert.equal(last.focusCalls.length, 1);
      assert.deepEqual(last.focusCalls[0], { preventScroll: false });
    }

    // 3. Container / outside / non-tabbable activeElement handling
    {
      const first = createMockElement({ id: 'first' });
      const last = createMockElement({ id: 'last' });
      const outside = createMockElement({ id: 'outside' });
      const nonTabHeadingBefore = createMockElement({
        id: 'heading-before',
        tagName: 'H2',
        tabIndex: -1,
        compareDocumentPosition: (other) => (other === first ? 4 : 0),
      });
      const nonTabFooterAfter = createMockElement({
        id: 'footer-after',
        tagName: 'DIV',
        tabIndex: -1,
        compareDocumentPosition: (other) => (other === last ? 2 : 0),
      });
      const container = createMockContainer([first, last], {
        extraContained: [nonTabHeadingBefore, nonTabFooterAfter],
      });

      const fromContainerTab = createMockKeyEvent({ key: 'Tab' });
      assert.equal(handleFocusTrapKeyDown(container, fromContainerTab, container), true);
      assert.equal(fromContainerTab.defaultPrevented, true);
      assert.equal(first.focusCalls.length, 1);

      const fromContainerShift = createMockKeyEvent({ key: 'Tab', shiftKey: true });
      assert.equal(handleFocusTrapKeyDown(container, fromContainerShift, container), true);
      assert.equal(last.focusCalls.length, 1);

      const fromOutside = createMockKeyEvent({ key: 'Tab' });
      assert.equal(handleFocusTrapKeyDown(container, fromOutside, outside), true);
      assert.equal(first.focusCalls.length, 2);

      const headingShiftEv = createMockKeyEvent({ key: 'Tab', shiftKey: true });
      assert.equal(handleFocusTrapKeyDown(container, headingShiftEv, nonTabHeadingBefore), true);
      assert.equal(last.focusCalls.length, 2);

      const footerTabEv = createMockKeyEvent({ key: 'Tab', shiftKey: false });
      assert.equal(handleFocusTrapKeyDown(container, footerTabEv, nonTabFooterAfter), true);
      assert.equal(first.focusCalls.length, 3);
    }

    // 4. Disabled, hidden, inert, negative tabindex, honeypot, fieldset, closed <details>, sr-only & positive tabindex ordering
    {
      const hiddenAncestor = createMockElement({ id: 'hidden-parent', tagName: 'DIV', hidden: true });
      const inertAncestor = createMockElement({ id: 'inert-parent', tagName: 'DIV', inert: true });
      const displayNoneAncestor = createMockElement({
        id: 'none-parent',
        tagName: 'DIV',
        display: 'none',
      });
      const disabledFieldset = createMockElement({
        id: 'disabled-fs',
        tagName: 'FIELDSET',
        disabled: true,
      });
      const closedDetails = createMockElement({
        id: 'closed-details',
        tagName: 'DETAILS',
        open: false,
      });
      const openDetails = createMockElement({
        id: 'open-details',
        tagName: 'DETAILS',
        open: true,
      });

      const visibleFirst = createMockElement({ id: 'visible-0', tabIndex: 0 });
      const disabledBtn = createMockElement({ id: 'disabled-btn', disabled: true });
      const fieldsetBtn = createMockElement({
        id: 'fieldset-btn',
        parentElement: disabledFieldset,
      });
      const honeypotInput = createMockElement({
        id: 'honeypot',
        tagName: 'INPUT',
        tabIndex: -1,
        attrs: { tabindex: '-1', name: 'website' },
        display: 'none',
        rectCount: 0,
      });
      const hiddenTypeInput = createMockElement({
        id: 'hidden-type',
        tagName: 'INPUT',
        type: 'hidden',
      });
      const underHidden = createMockElement({ id: 'under-hidden', parentElement: hiddenAncestor });
      const underInert = createMockElement({ id: 'under-inert', parentElement: inertAncestor });
      const underDisplayNone = createMockElement({
        id: 'under-none',
        parentElement: displayNoneAncestor,
      });
      const visibilityHidden = createMockElement({
        id: 'vis-hidden',
        visibility: 'hidden',
      });
      const zeroRectBtn = createMockElement({ id: 'zero-rect', rectCount: 0 });
      const detachedBtn = createMockElement({ id: 'detached', isConnected: false });
      const closedSummary = createMockElement({
        id: 'closed-summary',
        tagName: 'SUMMARY',
        parentElement: closedDetails,
      });
      const closedBodyLink = createMockElement({
        id: 'closed-body-link',
        tagName: 'A',
        parentElement: closedDetails,
      });
      const openBodyLink = createMockElement({
        id: 'open-body-link',
        tagName: 'A',
        parentElement: openDetails,
      });
      const srOnlyColorInput = createMockElement({
        id: 'sr-only-color',
        tagName: 'INPUT',
        type: 'color',
        rectCount: 1,
      });
      const posTab2 = createMockElement({ id: 'pos-2', tabIndex: 2, attrs: { tabindex: '2' } });
      const posTab1 = createMockElement({ id: 'pos-1', tabIndex: 1, attrs: { tabindex: '1' } });

      const container = createMockContainer([
        visibleFirst,
        disabledBtn,
        fieldsetBtn,
        honeypotInput,
        hiddenTypeInput,
        underHidden,
        underInert,
        underDisplayNone,
        visibilityHidden,
        zeroRectBtn,
        detachedBtn,
        closedSummary,
        closedBodyLink,
        openBodyLink,
        srOnlyColorInput,
        posTab2,
        posTab1,
      ]);
      hiddenAncestor.parentElement = container;
      inertAncestor.parentElement = container;
      displayNoneAncestor.parentElement = container;
      disabledFieldset.parentElement = container;
      closedDetails.parentElement = container;
      openDetails.parentElement = container;

      const tabbables = getTabbableElements(container);
      assert.deepEqual(
        tabbables.map((el) => el.id),
        ['pos-1', 'pos-2', 'visible-0', 'closed-summary', 'open-body-link', 'sr-only-color'],
        'getTabbableElements must filter disabled/hidden/inert/honeypot/closed-details and sort positive tabindex first'
      );
    }

    // 5. Empty container (0 tabbables)
    {
      const disabledOnly = createMockElement({ id: 'disabled-only', disabled: true });
      const container = createMockContainer([disabledOnly]);

      const tabEv = createMockKeyEvent({ key: 'Tab', shiftKey: false });
      assert.equal(handleFocusTrapKeyDown(container, tabEv, container), true);
      assert.equal(tabEv.defaultPrevented, true);
      assert.equal(container.focusCalls.length, 1);
      assert.deepEqual(container.focusCalls[0], { preventScroll: true });

      const shiftTabEv = createMockKeyEvent({ key: 'Tab', shiftKey: true });
      assert.equal(handleFocusTrapKeyDown(container, shiftTabEv, container), true);
      assert.equal(shiftTabEv.defaultPrevented, true);
      assert.equal(container.focusCalls.length, 2);
    }

    // 6. Single-focusable container (1 tabbable)
    {
      const closeBtn = createMockElement({ id: 'storage-close-btn' });
      const disabledRefresh = createMockElement({ id: 'storage-refresh-btn', disabled: true });
      const container = createMockContainer([disabledRefresh, closeBtn]);

      const tabEv = createMockKeyEvent({ key: 'Tab', shiftKey: false });
      assert.equal(handleFocusTrapKeyDown(container, tabEv, closeBtn), true);
      assert.equal(tabEv.defaultPrevented, true);
      assert.equal(closeBtn.focusCalls.length, 1);
      assert.deepEqual(closeBtn.focusCalls[0], { preventScroll: true });

      const shiftEv = createMockKeyEvent({ key: 'Tab', shiftKey: true });
      assert.equal(handleFocusTrapKeyDown(container, shiftEv, closeBtn), true);
      assert.equal(shiftEv.defaultPrevented, true);
      assert.equal(closeBtn.focusCalls.length, 2);
    }

    // 7. Modifier-key, non-Tab & defaultPrevented pass-through
    {
      const first = createMockElement({ id: 'first' });
      const last = createMockElement({ id: 'last' });
      const container = createMockContainer([first, last]);

      for (const evOpts of [
        { key: 'Escape' },
        { key: 'Enter' },
        { key: 'Tab', ctrlKey: true },
        { key: 'Tab', altKey: true },
        { key: 'Tab', metaKey: true },
        { key: 'Tab', defaultPrevented: true },
      ]) {
        const ev = createMockKeyEvent(evOpts);
        assert.equal(
          handleFocusTrapKeyDown(container, ev, last),
          false,
          `Must ignore event: ${JSON.stringify(evOpts)}`
        );
      }
      assert.equal(first.focusCalls.length, 0);
      assert.equal(last.focusCalls.length, 0);
    }

    // 8. Legacy WebView fallback in focusElementSafely
    {
      const legacyEl = createMockElement({ id: 'legacy', throwOnFocusOptions: true });
      assert.equal(focusElementSafely(legacyEl, true), true);
      assert.deepEqual(legacyEl.focusCalls, [null]);
      assert.equal(focusElementSafely(null, true), false);
      assert.equal(
        focusElementSafely(createMockElement({ id: 'detached', isConnected: false }), true),
        false
      );
    }

    // 9. Stacked LIFO focus trap precedence & parent container fallback
    {
      const parentContainer = createMockContainer([], { id: 'settings-dialog' });
      const childContainer = createMockContainer([], { id: 'storage-dialog' });
      let parentPaused = false;
      let childPaused = false;
      const parentId = Symbol('settings');
      const childId = Symbol('storage');

      const unregParent = registerFocusTrap({
        id: parentId,
        getContainer: () => parentContainer,
        isPaused: () => parentPaused,
      });
      assert.equal(getActiveFocusTrapCountForTesting(), 1);
      assert.equal(isTopmostActiveFocusTrap(parentId), true);

      parentPaused = true;
      const unregChild = registerFocusTrap({
        id: childId,
        getContainer: () => childContainer,
        isPaused: () => childPaused,
      });
      assert.equal(getActiveFocusTrapCountForTesting(), 2);
      assert.equal(isTopmostActiveFocusTrap(childId), true);
      assert.equal(isTopmostActiveFocusTrap(parentId), false);
      assert.equal(getTopmostActiveFocusTrapContainer(), childContainer);

      // Pausing child while parent is unpaused restores parent precedence
      parentPaused = false;
      childPaused = true;
      assert.equal(isTopmostActiveFocusTrap(parentId), true);
      assert.equal(isTopmostActiveFocusTrap(childId), false);

      // Unregistering child returns parentContainer as fallback target
      unregChild();
      assert.equal(getActiveFocusTrapCountForTesting(), 1);
      assert.equal(isTopmostActiveFocusTrap(parentId), true);
      assert.equal(getTopmostActiveFocusTrapContainer(), parentContainer);

      // Idempotent unregister
      unregChild();
      unregParent();
      assert.equal(getActiveFocusTrapCountForTesting(), 0);
      assert.equal(getTopmostActiveFocusTrapContainer(), null);
    }

    // 10. Hook SSR safety & static integration guardrails
    {
      function Harness({ isOpen, paused }) {
        const ref = React.useRef(null);
        useFocusTrap(ref, { isOpen, paused });
        return React.createElement('div', { ref, tabIndex: -1, role: 'dialog' }, 'ok');
      }
      const openHtml = renderToStaticMarkup(
        React.createElement(Harness, { isOpen: true, paused: false })
      );
      const closedHtml = renderToStaticMarkup(
        React.createElement(Harness, { isOpen: false, paused: true })
      );
      assert.ok(openHtml.includes('role="dialog"'));
      assert.ok(closedHtml.includes('role="dialog"'));

      const readSrc = (rel) => fs.readFileSync(path.join(projectRoot, rel), 'utf8');
      const settingsSrc = readSrc('src/components/SettingsModal.tsx');
      const storageSrc = readSrc('src/components/BrowserStorageModal.tsx');
      const pickerSrc = readSrc('src/components/ColorPickerPopover.tsx');
      const tutorialSrc = readSrc('src/components/OnboardingTutorial.tsx');
      const offerSrc = readSrc('src/components/FeatureOfferBanner.tsx');
      const utilSrc = readSrc('src/utils/focusTrap.ts');
      const hookSrc = readSrc('src/hooks/useFocusTrap.ts');

      assert.ok(
        /useFocusTrap\(dialogRef,\s*\{\s*isOpen,\s*paused:\s*isStorageAnalyzerOpen,?\s*\}\)/.test(
          settingsSrc
        ),
        'SettingsModal.tsx must call useFocusTrap with paused: isStorageAnalyzerOpen'
      );
      assert.ok(
        /useFocusTrap\(dialogRef,\s*\{\s*isOpen\s*\}\)/.test(storageSrc),
        'BrowserStorageModal.tsx must call useFocusTrap(dialogRef, { isOpen })'
      );
      assert.ok(
        /useFocusTrap\(dialogRef,\s*\{\s*isOpen\s*\}\)/.test(pickerSrc),
        'ColorPickerPopover.tsx must call useFocusTrap(dialogRef, { isOpen })'
      );
      assert.equal(
        /\buseFocusTrap\b/.test(tutorialSrc),
        false,
        'OnboardingTutorial.tsx is non-modal and must NOT call useFocusTrap'
      );
      assert.equal(
        /\buseFocusTrap\b/.test(offerSrc),
        false,
        'FeatureOfferBanner.tsx is non-modal and must NOT call useFocusTrap'
      );
      for (const [name, src] of [
        ['focusTrap.ts', utilSrc],
        ['useFocusTrap.ts', hookSrc],
      ]) {
        assert.equal(
          /\bcatch\s*\{/.test(src),
          false,
          `${name} must not use parameterless catch blocks`
        );
        assert.equal(
          /(?:eslint|oxlint)-disable/.test(src),
          false,
          `${name} must not contain eslint-disable or oxlint-disable suppressions`
        );
      }
    }

    // 11. Regression (Probe 1.3): Null or detached top trap must not shadow a live trap below
    {
      const liveContainer = createMockContainer([], { id: 'live-modal', isConnected: true });
      const detachedContainer = createMockContainer([], {
        id: 'detached-modal',
        isConnected: false,
      });
      const liveId = Symbol('live');
      const nullId = Symbol('null-top');
      const detachedId = Symbol('detached-top');

      const unregLive = registerFocusTrap({
        id: liveId,
        getContainer: () => liveContainer,
        isPaused: () => false,
      });
      const unregNull = registerFocusTrap({
        id: nullId,
        getContainer: () => null,
        isPaused: () => false,
      });
      assert.equal(
        isTopmostActiveFocusTrap(liveId),
        true,
        'Unpaused top entry with null container must not shadow live trap below'
      );
      assert.equal(isTopmostActiveFocusTrap(nullId), false);
      assert.equal(getTopmostActiveFocusTrapContainer(), liveContainer);
      assert.equal(hasHigherConnectedFocusTrap(liveId), false);

      const unregDetached = registerFocusTrap({
        id: detachedId,
        getContainer: () => detachedContainer,
        isPaused: () => false,
      });
      assert.equal(
        isTopmostActiveFocusTrap(liveId),
        true,
        'Unpaused top entry with detached container must not shadow live trap below'
      );
      assert.equal(isTopmostActiveFocusTrap(detachedId), false);
      assert.equal(getTopmostActiveFocusTrapContainer(), liveContainer);
      assert.equal(hasHigherConnectedFocusTrap(liveId), false);

      unregDetached();
      unregNull();
      unregLive();
      assert.equal(getActiveFocusTrapCountForTesting(), 0);
    }

    // 12. Regression (Probe 2.7): CSS visibility:visible descendant inside visibility:hidden ancestor
    {
      const visHiddenParent = createMockElement({
        id: 'vis-hidden-parent',
        tagName: 'DIV',
        visibility: 'hidden',
      });
      const visCollapseParent = createMockElement({
        id: 'vis-collapse-parent',
        tagName: 'DIV',
        visibility: 'collapse',
      });
      const visVisibleWrapper = createMockElement({
        id: 'vis-visible-wrapper',
        tagName: 'DIV',
        visibility: 'visible',
        parentElement: visHiddenParent,
      });
      const displayNoneParent = createMockElement({
        id: 'display-none-parent',
        tagName: 'DIV',
        display: 'none',
      });
      const inertParent = createMockElement({
        id: 'inert-parent-strict',
        tagName: 'DIV',
        inert: true,
      });
      const hiddenUntilFoundParent = createMockElement({
        id: 'hidden-until-found-parent',
        tagName: 'DIV',
        hidden: 'until-found',
      });

      const directVisibleChild = createMockElement({
        id: 'vis-visible-child',
        visibility: 'visible',
        parentElement: visHiddenParent,
      });
      const inheritedHiddenChild = createMockElement({
        id: 'vis-inherited-hidden',
        parentElement: visHiddenParent,
      });
      const wrappedVisibleChild = createMockElement({
        id: 'vis-wrapped-visible',
        parentElement: visVisibleWrapper,
      });
      const collapseOverrideChild = createMockElement({
        id: 'vis-collapse-override',
        visibility: 'visible',
        parentElement: visCollapseParent,
      });
      const visibleUnderDisplayNone = createMockElement({
        id: 'vis-under-display-none',
        visibility: 'visible',
        parentElement: displayNoneParent,
      });
      const visibleUnderInert = createMockElement({
        id: 'vis-under-inert',
        visibility: 'visible',
        parentElement: inertParent,
      });
      const visibleUnderHiddenAttr = createMockElement({
        id: 'vis-under-hidden',
        visibility: 'visible',
        parentElement: hiddenUntilFoundParent,
      });

      const container = createMockContainer([
        directVisibleChild,
        inheritedHiddenChild,
        wrappedVisibleChild,
        collapseOverrideChild,
        visibleUnderDisplayNone,
        visibleUnderInert,
        visibleUnderHiddenAttr,
      ]);
      visHiddenParent.parentElement = container;
      visCollapseParent.parentElement = container;
      displayNoneParent.parentElement = container;
      inertParent.parentElement = container;
      hiddenUntilFoundParent.parentElement = container;

      assert.deepEqual(
        getTabbableElements(container).map((el) => el.id),
        ['vis-visible-child', 'vis-wrapped-visible', 'vis-collapse-override'],
        'visibility:visible descendants must override visibility:hidden/collapse ancestors, while display:none/inert/hidden stay strictly inherited'
      );

      // Browser getComputedStyle path: computed visibility='visible' on child overrides parent visibility='hidden'
      const prevWindow = globalThis.window;
      const prevElement = globalThis.Element;
      try {
        class MockDomElement {}
        globalThis.Element = MockDomElement;
        const computedStyles = new WeakMap();
        globalThis.window = {
          getComputedStyle(node) {
            return computedStyles.get(node) || { display: 'block', visibility: 'visible' };
          },
        };
        const domContainer = Object.assign(new MockDomElement(), createMockContainer([]));
        const domHiddenParent = Object.assign(
          new MockDomElement(),
          createMockElement({ id: 'dom-hidden-parent', tagName: 'DIV', parentElement: domContainer })
        );
        const domVisibleBtn = Object.assign(
          new MockDomElement(),
          createMockElement({ id: 'dom-visible-btn', parentElement: domHiddenParent })
        );
        const domHiddenBtn = Object.assign(
          new MockDomElement(),
          createMockElement({ id: 'dom-hidden-btn', parentElement: domHiddenParent })
        );
        computedStyles.set(domHiddenParent, { display: 'block', visibility: 'hidden' });
        computedStyles.set(domVisibleBtn, { display: 'inline-block', visibility: 'visible' });
        computedStyles.set(domHiddenBtn, { display: 'inline-block', visibility: 'hidden' });
        domContainer.querySelectorAll = () => [domVisibleBtn, domHiddenBtn];
        assert.deepEqual(
          getTabbableElements(domContainer).map((el) => el.id),
          ['dom-visible-btn'],
          'getComputedStyle visibility:visible on child must stay tabbable even when ancestor computed visibility is hidden'
        );
      } finally {
        if (prevWindow === undefined) {
          delete globalThis.window;
        } else {
          globalThis.window = prevWindow;
        }
        if (prevElement === undefined) {
          delete globalThis.Element;
        } else {
          globalThis.Element = prevElement;
        }
      }
    }

    // 13. Regression (Probes 2.9 & 2.10): handleNonTabbableActiveElement with positive tabindex
    {
      const wireDomOrder = (orderedNodes) => {
        const indexMap = new Map(orderedNodes.map((n, idx) => [n, idx]));
        for (const node of orderedNodes) {
          node.compareDocumentPosition = (other) => {
            const a = indexMap.get(node);
            const b = indexMap.get(other);
            if (a === undefined || b === undefined || a === b) return 0;
            return b > a ? 4 : 2;
          };
        }
      };

      // Probe 2.9: [before(-1), pos0-a(0), mid-note(-1), pos0-b(0), pos1(1), after(-1)]
      const beforeNote = createMockElement({ id: 'before-note', tagName: 'H2', tabIndex: -1 });
      const pos0a = createMockElement({ id: 'pos0-a', tabIndex: 0 });
      const midNote = createMockElement({ id: 'mid-note', tagName: 'P', tabIndex: -1 });
      const pos0b = createMockElement({ id: 'pos0-b', tabIndex: 0 });
      const pos1 = createMockElement({ id: 'pos1', tabIndex: 1, attrs: { tabindex: '1' } });
      const afterNote = createMockElement({ id: 'after-note', tagName: 'P', tabIndex: -1 });
      wireDomOrder([beforeNote, pos0a, midNote, pos0b, pos1, afterNote]);
      const mixedContainer = createMockContainer([pos0a, pos0b, pos1], {
        extraContained: [beforeNote, midNote, afterNote],
      });

      const midShiftEv = createMockKeyEvent({ key: 'Tab', shiftKey: true });
      assert.equal(
        handleFocusTrapKeyDown(mixedContainer, midShiftEv, midNote),
        false,
        'Shift+Tab from mid-note between pos0-a and pos0-b must yield to native browser move to pos0-a'
      );
      assert.equal(midShiftEv.defaultPrevented, false);
      assert.equal(pos0b.focusCalls.length, 0);
      assert.equal(pos1.focusCalls.length, 0);

      const midTabEv = createMockKeyEvent({ key: 'Tab', shiftKey: false });
      assert.equal(
        handleFocusTrapKeyDown(mixedContainer, midTabEv, midNote),
        false,
        'Tab from mid-note between pos0-a and pos0-b must yield to native browser move to pos0-b'
      );
      assert.equal(midTabEv.defaultPrevented, false);

      const beforeShiftEv = createMockKeyEvent({ key: 'Tab', shiftKey: true });
      assert.equal(handleFocusTrapKeyDown(mixedContainer, beforeShiftEv, beforeNote), true);
      assert.equal(pos0b.focusCalls.length, 1, 'Shift+Tab before first tabindex=0 must wrap to last');

      const afterTabEv = createMockKeyEvent({ key: 'Tab', shiftKey: false });
      assert.equal(handleFocusTrapKeyDown(mixedContainer, afterTabEv, afterNote), true);
      assert.equal(pos1.focusCalls.length, 1, 'Tab after last tabindex=0 must wrap to first');

      // Probe 2.10: [heading(-1), pos1(1), pos2(2)] (all tabbables have positive tabindex)
      const heading = createMockElement({ id: 'pos-only-heading', tagName: 'H2', tabIndex: -1 });
      const onlyPos1 = createMockElement({ id: 'only-pos1', tabIndex: 1, attrs: { tabindex: '1' } });
      const onlyPos2 = createMockElement({ id: 'only-pos2', tabIndex: 2, attrs: { tabindex: '2' } });
      wireDomOrder([heading, onlyPos1, onlyPos2]);
      const posOnlyContainer = createMockContainer([onlyPos1, onlyPos2], {
        extraContained: [heading],
      });

      const posOnlyTabEv = createMockKeyEvent({ key: 'Tab', shiftKey: false });
      assert.equal(
        handleFocusTrapKeyDown(posOnlyContainer, posOnlyTabEv, heading),
        true,
        'Tab from non-tabbable heading when all tabbables have positive tabindex must intercept and focus first'
      );
      assert.equal(posOnlyTabEv.defaultPrevented, true);
      assert.equal(onlyPos1.focusCalls.length, 1);

      const posOnlyShiftEv = createMockKeyEvent({ key: 'Tab', shiftKey: true });
      assert.equal(
        handleFocusTrapKeyDown(posOnlyContainer, posOnlyShiftEv, heading),
        true,
        'Shift+Tab from non-tabbable heading when all tabbables have positive tabindex must intercept and focus last'
      );
      assert.equal(posOnlyShiftEv.defaultPrevented, true);
      assert.equal(onlyPos2.focusCalls.length, 1);
    }

    // 14. Regression (Probes 2.2, 2.4, 2.5): HTML-spec <fieldset disabled> & closed <details>
    {
      // Probe 2.4 & 2.5: <fieldset disabled> disables only form controls outside the FIRST <legend>
      const fs = createMockElement({ id: 'spec-fs', tagName: 'FIELDSET', disabled: true });
      const legend1 = createMockElement({ id: 'legend-1', tagName: 'LEGEND', parentElement: fs });
      const legend2 = createMockElement({ id: 'legend-2', tagName: 'LEGEND', parentElement: fs });
      fs.children = [legend1, legend2];
      legend1.previousElementSibling = null;
      legend2.previousElementSibling = legend1;

      const legend1Btn = createMockElement({ id: 'legend1-btn', parentElement: legend1 });
      const legend2Btn = createMockElement({ id: 'legend2-btn', parentElement: legend2 });
      const fsLink = createMockElement({ id: 'fs-link', tagName: 'A', parentElement: fs });
      const fsTabDiv = createMockElement({
        id: 'fs-tab-div',
        tagName: 'DIV',
        tabIndex: 0,
        parentElement: fs,
      });
      const fsInput = createMockElement({ id: 'fs-input', tagName: 'INPUT', parentElement: fs });

      // Also test previousElementSibling-only fallback (no parent.children)
      const fsSiblingOnly = createMockElement({
        id: 'spec-fs-sib',
        tagName: 'FIELDSET',
        disabled: true,
      });
      const sibLegend1 = createMockElement({
        id: 'sib-legend-1',
        tagName: 'LEGEND',
        parentElement: fsSiblingOnly,
      });
      const sibLegend2 = createMockElement({
        id: 'sib-legend-2',
        tagName: 'LEGEND',
        parentElement: fsSiblingOnly,
      });
      sibLegend1.previousElementSibling = null;
      sibLegend2.previousElementSibling = sibLegend1;
      const sibLegend1Btn = createMockElement({ id: 'sib-legend1-btn', parentElement: sibLegend1 });
      const sibLegend2Btn = createMockElement({ id: 'sib-legend2-btn', parentElement: sibLegend2 });

      // Probe 2.2: closed <details> only exposes the FIRST direct <summary> child
      const details = createMockElement({ id: 'spec-details', tagName: 'DETAILS', open: false });
      const sum1 = createMockElement({ id: 'sum-1', tagName: 'SUMMARY', parentElement: details });
      const sum2 = createMockElement({ id: 'sum-2', tagName: 'SUMMARY', parentElement: details });
      details.children = [sum1, sum2];
      sum1.previousElementSibling = null;
      sum2.previousElementSibling = sum1;
      const sum1Btn = createMockElement({ id: 'sum1-btn', parentElement: sum1 });
      const sum2Btn = createMockElement({ id: 'sum2-btn', parentElement: sum2 });

      const container = createMockContainer([
        legend1Btn,
        legend2Btn,
        fsLink,
        fsTabDiv,
        fsInput,
        sibLegend1Btn,
        sibLegend2Btn,
        sum1,
        sum1Btn,
        sum2Btn,
      ]);
      fs.parentElement = container;
      fsSiblingOnly.parentElement = container;
      details.parentElement = container;

      assert.deepEqual(
        getTabbableElements(container).map((el) => el.id),
        ['legend1-btn', 'fs-link', 'fs-tab-div', 'sib-legend1-btn', 'sum-1', 'sum1-btn'],
        'Disabled fieldset must preserve non-form links/divs and only first legend; closed details must only expose first summary'
      );
    }

    // 15. Regression (Probes 3.1, 3.2, 3.3, 3.4): attachFocusTrapEffect lifecycle & restoration guards
    {
      const createStatefulDom = () => {
        let activeElement = null;
        const listeners = new Set();
        const makeEl = (opts = {}) => {
          const el = createMockElement(opts);
          const origFocus = el.focus;
          el.focus = (focusOpts) => {
            origFocus(focusOpts);
            if (el.isConnected !== false && !el.disabled && !el.hidden) {
              activeElement = el;
            }
          };
          return el;
        };
        const makeContainer = (candidates = [], opts = {}) => {
          const c = createMockContainer(candidates, opts);
          const origFocus = c.focus;
          c.focus = (focusOpts) => {
            origFocus(focusOpts);
            if (c.isConnected !== false && !c.disabled && !c.hidden) {
              activeElement = c;
            }
          };
          return c;
        };
        return {
          getActive: () => activeElement,
          setActive: (el) => {
            activeElement = el;
          },
          addListener: (fn) => listeners.add(fn),
          removeListener: (fn) => listeners.delete(fn),
          makeEl,
          makeContainer,
        };
      };

      // 15a. Normal stacked lifecycle even when React detaches child ref before cleanup
      {
        const dom = createStatefulDom();
        const pageTrigger = dom.makeEl({ id: 'page-trigger' });
        const openChildBtn = dom.makeEl({ id: 'open-child-btn' });
        const parentContainer = dom.makeContainer([openChildBtn], { id: 'parent-modal' });
        const childBtn = dom.makeEl({ id: 'child-btn' });
        const childContainer = dom.makeContainer([childBtn], { id: 'child-modal' });

        dom.setActive(pageTrigger);
        let parentRef = parentContainer;
        let parentPaused = false;
        const cleanupParent = attachFocusTrapEffect({
          getContainer: () => parentRef,
          isPaused: () => parentPaused,
          initialFocus: true,
          restoreFocus: true,
          getActiveElement: dom.getActive,
          addKeyDownListener: dom.addListener,
          removeKeyDownListener: dom.removeListener,
        });
        assert.equal(dom.getActive(), parentContainer);

        dom.setActive(openChildBtn);
        parentPaused = true;
        let childRef = childContainer;
        const cleanupChild = attachFocusTrapEffect({
          getContainer: () => childRef,
          isPaused: () => false,
          initialFocus: true,
          restoreFocus: true,
          getActiveElement: dom.getActive,
          addKeyDownListener: dom.addListener,
          removeKeyDownListener: dom.removeListener,
        });
        assert.equal(dom.getActive(), childContainer);

        // Simulate React detaching childRef and unpausing parent before child cleanup executes
        childRef = null;
        childContainer.isConnected = false;
        parentPaused = false;
        cleanupChild();
        assert.equal(
          dom.getActive(),
          openChildBtn,
          'Normal child close must restore focus to parent trigger even after React detaches childRef'
        );

        parentRef = null;
        parentContainer.isConnected = false;
        cleanupParent();
        assert.equal(dom.getActive(), pageTrigger);
        assert.equal(getActiveFocusTrapCountForTesting(), 0);
      }

      // 15b. Probe 3.2: Out-of-order lower/parent modal close must NOT steal focus from open child modal
      {
        const dom = createStatefulDom();
        const pageTrigger = dom.makeEl({ id: 'bg-trigger' });
        const modalABtn = dom.makeEl({ id: 'a-btn' });
        const modalA = dom.makeContainer([modalABtn], { id: 'modal-a' });
        const modalBBtn = dom.makeEl({ id: 'b-btn' });
        const modalB = dom.makeContainer([modalBBtn], { id: 'modal-b' });

        dom.setActive(pageTrigger);
        const cleanupA = attachFocusTrapEffect({
          getContainer: () => modalA,
          isPaused: () => false,
          initialFocus: true,
          restoreFocus: true,
          getActiveElement: dom.getActive,
          addKeyDownListener: dom.addListener,
          removeKeyDownListener: dom.removeListener,
        });

        dom.setActive(modalABtn);
        const cleanupB = attachFocusTrapEffect({
          getContainer: () => modalB,
          isPaused: () => false,
          initialFocus: true,
          restoreFocus: true,
          getActiveElement: dom.getActive,
          addKeyDownListener: dom.addListener,
          removeKeyDownListener: dom.removeListener,
        });
        dom.setActive(modalBBtn);

        // Close lower Modal A out-of-order while upper Modal B stays open & connected
        modalA.isConnected = false;
        cleanupA();
        assert.equal(
          dom.getActive(),
          modalBBtn,
          'Out-of-order close of lower modal A must NOT steal focus from still-open upper modal B'
        );
        assert.equal(pageTrigger.focusCalls.length, 0);

        cleanupB();
        assert.equal(getActiveFocusTrapCountForTesting(), 0);
      }

      // 15c. Same-commit parent+child unmount (both orders) still restores outer page trigger
      for (const cleanupOrder of ['child-first', 'parent-first']) {
        const dom = createStatefulDom();
        const pageTrigger = dom.makeEl({ id: 'topbar-settings-btn' });
        const storageBtn = dom.makeEl({ id: 'saves-storage-info-btn' });
        const settingsModal = dom.makeContainer([storageBtn], { id: 'settings-modal' });
        const storageModal = dom.makeContainer([], { id: 'storage-modal' });

        dom.setActive(pageTrigger);
        let settingsPaused = false;
        const cleanupSettings = attachFocusTrapEffect({
          getContainer: () => settingsModal,
          isPaused: () => settingsPaused,
          initialFocus: true,
          restoreFocus: true,
          getActiveElement: dom.getActive,
          addKeyDownListener: dom.addListener,
          removeKeyDownListener: dom.removeListener,
        });
        dom.setActive(storageBtn);
        settingsPaused = true;
        const cleanupStorage = attachFocusTrapEffect({
          getContainer: () => storageModal,
          isPaused: () => false,
          initialFocus: true,
          restoreFocus: true,
          getActiveElement: dom.getActive,
          addKeyDownListener: dom.addListener,
          removeKeyDownListener: dom.removeListener,
        });

        // Both modals detach in the same React commit before effects clean up
        settingsModal.isConnected = false;
        storageBtn.isConnected = false;
        storageModal.isConnected = false;
        dom.setActive(null);

        if (cleanupOrder === 'child-first') {
          cleanupStorage();
          cleanupSettings();
        } else {
          cleanupSettings();
          cleanupStorage();
        }
        assert.equal(
          dom.getActive(),
          pageTrigger,
          `Same-commit parent+child unmount (${cleanupOrder}) must restore focus to outer trigger`
        );
        assert.equal(getActiveFocusTrapCountForTesting(), 0);
      }

      // 15d. Probe 3.3: Connected-but-disabled prevFocused falls back to parentContainer
      {
        const dom = createStatefulDom();
        const pageTrigger = dom.makeEl({ id: 'page-trigger' });
        const storageTrigger = dom.makeEl({ id: 'storage-trigger' });
        const settingsModal = dom.makeContainer([storageTrigger], { id: 'settings-modal' });
        const storageModal = dom.makeContainer([], { id: 'storage-modal' });

        dom.setActive(pageTrigger);
        let settingsPaused = false;
        const cleanupSettings = attachFocusTrapEffect({
          getContainer: () => settingsModal,
          isPaused: () => settingsPaused,
          initialFocus: true,
          restoreFocus: true,
          getActiveElement: dom.getActive,
          addKeyDownListener: dom.addListener,
          removeKeyDownListener: dom.removeListener,
        });
        dom.setActive(storageTrigger);
        settingsPaused = true;
        const cleanupStorage = attachFocusTrapEffect({
          getContainer: () => storageModal,
          isPaused: () => false,
          initialFocus: true,
          restoreFocus: true,
          getActiveElement: dom.getActive,
          addKeyDownListener: dom.addListener,
          removeKeyDownListener: dom.removeListener,
        });

        // Trigger remains connected in DOM, but becomes disabled while child modal is open
        storageTrigger.disabled = true;
        storageModal.isConnected = false;
        dom.setActive(null);
        settingsPaused = false;
        cleanupStorage();
        assert.equal(
          dom.getActive(),
          settingsModal,
          'When connected prevFocused is disabled and ignores focus(), cleanup must fall back to parentContainer'
        );

        cleanupSettings();
        assert.equal(dom.getActive(), pageTrigger);
        assert.equal(getActiveFocusTrapCountForTesting(), 0);
      }

      // 15e. Probe 3.4: Deferred rAF initialFocus cancels cleanly on rapid close
      {
        const dom = createStatefulDom();
        let containerRef = null;
        let scheduledCb = null;
        let cancelledId = null;
        const cleanup = attachFocusTrapEffect({
          getContainer: () => containerRef,
          isPaused: () => false,
          initialFocus: true,
          restoreFocus: false,
          getActiveElement: dom.getActive,
          addKeyDownListener: dom.addListener,
          removeKeyDownListener: dom.removeListener,
          scheduleAnimationFrame: (cb) => {
            scheduledCb = cb;
            return 42;
          },
          cancelAnimationFrame: (id) => {
            cancelledId = id;
          },
        });
        assert.equal(typeof scheduledCb, 'function');
        const lateModal = dom.makeContainer([], { id: 'late-modal' });
        containerRef = lateModal;
        cleanup();
        assert.equal(cancelledId, 42);
        scheduledCb();
        assert.equal(lateModal.focusCalls.length, 0);
        assert.equal(getActiveFocusTrapCountForTesting(), 0);
      }
    }
  } finally {
    resetFocusTrapStackForTesting();
  }
}
