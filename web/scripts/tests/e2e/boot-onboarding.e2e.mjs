/**
 * [E2E 01-03] PWA manifest, Digital Asset Links, Service Worker boot, 12-step OnboardingTutorial & FeatureOfferBanner queue.
 */
import assert from 'node:assert/strict';
import {
  assertSpotlightAligned,
  captureV3012Screenshot,
  createBootedContext,
  getStableBoundingBox,
  longPressUndoForReplay,
  waitForAnimationFrames,
  waitForPuzzleLoaded,
  withContext,
} from './helpers.mjs';
import { runStage03OffersPlaystore } from './stages/stage03-offers-playstore.mjs';

export async function runBootE2e(ctx) {
  const { browser, BASE_URL, webPkgJson, attachErrorListeners, logE2eStart, logE2ePass } = ctx;
  const ownBoot = !ctx.page;
  const { context, page } = ownBoot
    ? await createBootedContext(browser, BASE_URL, {
        label: 'boot',
        attachErrorListeners,
        skipTutorial: false,
        bootUrl: false,
      })
    : { context: ctx.context, page: ctx.page };
  try {
    logE2eStart('Verifying PWA manifest, Digital Asset Links, privacy policy, Service Worker & instant pre-baked boot...');
    const manifestRes = await page.goto(`${BASE_URL}/manifest.webmanifest`);
    assert.equal(manifestRes?.status(), 200);
    const manifestJson = JSON.parse(await manifestRes.text());
    assert.equal(manifestJson.name, 'Capy Paint');
    assert.equal(manifestJson.display, 'standalone');

    const assetLinksRes = await page.goto(`${BASE_URL}/.well-known/assetlinks.json`);
    assert.equal(assetLinksRes?.status(), 200);
    const assetLinksJson = JSON.parse(await assetLinksRes.text());
    assert.equal(assetLinksJson[0]?.target?.package_name, 'com.capyboop.paint');
    assert.equal(Array.isArray(assetLinksJson[0]?.target?.sha256_cert_fingerprints), true);
    assert.equal(
      assetLinksJson[0].target.sha256_cert_fingerprints.includes(
        '00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00'
      ),
      false,
      'assetlinks.json must never ship all-zero placeholder SHA-256 fingerprints'
    );

    const privacyRes = await page.goto(`${BASE_URL}/privacy-policy.html`);
    assert.equal(privacyRes?.status(), 200);
    assert.equal((await page.evaluate(() => document.body.innerText)).includes('Google Play Data Safety'), true);
    assert.equal(
      await page.locator('a[href="https://github.com/capyboop/paint/issues"]').count(),
      1,
      'privacy-policy.html must link to https://github.com/capyboop/paint/issues'
    );

    let workerRequestedOnBoot = false;
    const onReq = (req) => {
      if (req.url().includes('puzzle.worker')) workerRequestedOnBoot = true;
    };
    page.on('request', onReq);
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForPuzzleLoaded(page);
    page.off('request', onReq);

    assert.equal(workerRequestedOnBoot, false, 'Pre-baked sample_saves.capy must boot with zero worker wait');
    const expectedSwCacheKey = `capy-cache-v${webPkgJson.version}:/`;
    const bootMeta = await page.evaluate(async (expectedKey) => {
      const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
      const swReady = 'serviceWorker' in navigator ? Boolean((await navigator.serviceWorker.ready)?.active) : false;
      const cacheNames = await caches.keys();
      return {
        count: snaps.length,
        firstId: snaps[0]?.id,
        swReady,
        hasScopedCache: cacheNames.includes(expectedKey),
        hasLegacyCache: cacheNames.includes('capy-cache-v2'),
      };
    }, expectedSwCacheKey);
    assert.equal(bootMeta.count, 4);
    assert.equal(bootMeta.firstId, 'sample-capy-forest');
    assert.equal(bootMeta.swReady, true);
    assert.equal(bootMeta.hasScopedCache, true, `Expected Service Worker cache ${expectedSwCacheKey}`);
    assert.equal(bootMeta.hasLegacyCache, false, 'Legacy unscoped capy-cache-v2 must not exist');

    // Verify Interactive First-Run Tutorial appears on cold start, supports live try-it steps (auto-advance + badge), and persists completion
    const tutorialCard = page.getByTestId('onboarding-tutorial');
    await tutorialCard.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await page.getByTestId('tutorial-step-indicator').innerText(), 'STEP 1 OF 12');
    // Verify Large Text prompt in OnboardingTutorial toggles data-large-text cleanly
    const tutLargeTextBtn = page.getByTestId('tutorial-large-text-btn');
    await tutLargeTextBtn.waitFor({ state: 'visible', timeout: 3000 });
    await tutLargeTextBtn.click();
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.largeText),
      'true',
      'tutorial-large-text-btn must enable data-large-text="true"'
    );
    await tutLargeTextBtn.click();
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.largeText),
      'false',
      'tutorial-large-text-btn must toggle data-large-text back to "false"'
    );
    const waitForStepTriedAndAdvance = async (nextStepNum) => {
      await page.waitForFunction(
        (expected) =>
          Boolean(document.querySelector('[data-testid="tutorial-step-tried-badge"]')) ||
          document.querySelector('[data-testid="tutorial-step-indicator"]')?.textContent?.trim().toUpperCase() ===
            `STEP ${expected} OF 12`,
        nextStepNum,
        { timeout: 4000 }
      );
      await page.waitForFunction(
        (expected) =>
          document.querySelector('[data-testid="tutorial-step-indicator"]')?.textContent?.trim().toUpperCase() ===
          `STEP ${expected} OF 12`,
        nextStepNum,
        { timeout: 4000 }
      );
    };
    // Step 1: Pick Color (click an unselected palette swatch -> shows Tried! badge and auto-advances to Step 2)
    await page.locator('[aria-label="Palette dock"] button[aria-pressed="false"]').first().click();
    await waitForStepTriedAndAdvance(2);
    // Step 2: Tap & Paint Shape (tap canvas below tutorial card -> shows Tried! badge and auto-advances to Step 3)
    const canvasBoxTut = await page.locator('canvas').first().boundingBox();
    for (let attempt = 0; attempt < 6; attempt++) {
      const xFrac = 0.42 + (attempt % 3) * 0.08;
      const yFrac = 0.60 + Math.floor(attempt / 3) * 0.08;
      await page.mouse.click(canvasBoxTut.x + canvasBoxTut.width * xFrac, canvasBoxTut.y + canvasBoxTut.height * yFrac);
      await waitForAnimationFrames(page, 2);
      const step2Done = await page.evaluate(
        () =>
          Boolean(document.querySelector('[data-testid="tutorial-step-tried-badge"]')) ||
          document.querySelector('[data-testid="tutorial-step-indicator"]')?.textContent?.trim().toUpperCase() ===
            'STEP 3 OF 12'
      );
      if (step2Done) break;
    }
    await waitForStepTriedAndAdvance(3);
    const step3Text = (await tutorialCard.innerText()).toLowerCase();
    assert.equal(
      step3Text.includes('1x zoom badge') || step3Text.includes('1x badge'),
      false,
      'OnboardingTutorial Step 3 must not reference stale 1x zoom badge'
    );
    // Step 3: Zoom & Pan (step zoom -> shows Tried! badge and auto-advances to Step 4, then restore 1x)
    await page.keyboard.press('+');
    await waitForStepTriedAndAdvance(4);
    await page.keyboard.press('0');
    // Step 4: Smart Hints (use inline Try Hint button -> marks tried and auto-advances to Step 5)
    await page.getByTestId('tutorial-try-hint-btn').click();
    await waitForStepTriedAndAdvance(5);
    // Skip remaining steps on main page to preserve clean Capy Forest state; full 12-step tour runs in dedicated tutContext below
    await page.getByTestId('tutorial-skip-btn').click();
    await tutorialCard.waitFor({ state: 'hidden', timeout: 3000 });
    const tutorialCompletedFlag = await page.evaluate(() => localStorage.getItem('capy_tutorial_completed_v1'));
    assert.equal(tutorialCompletedFlag, '1');

    // Verify ?skipTutorial=1 suppresses tutorial AND Escape with modal open closes only modal before tutorial
    await withContext(browser, { viewport: { width: 1280, height: 800 } }, async (skipTutContext) => {
      const skipTutPage = await skipTutContext.newPage();
      attachErrorListeners(skipTutPage, 'skipTutPage');
      await skipTutPage.goto(`${BASE_URL}/?skipTutorial=1`, { waitUntil: 'domcontentloaded' });
      await waitForPuzzleLoaded(skipTutPage);
      assert.equal(
        await skipTutPage.getByTestId('onboarding-tutorial').count(),
        0,
        '?skipTutorial=1 must suppress OnboardingTutorial on cold start'
      );
    });

    await withContext(browser, { viewport: { width: 1280, height: 800 } }, async (escTutContext) => {
      const escTutPage = await escTutContext.newPage();
      attachErrorListeners(escTutPage, 'escTutPage');
      await escTutPage.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      await waitForPuzzleLoaded(escTutPage);
      await escTutPage.getByTestId('onboarding-tutorial').waitFor({ state: 'visible', timeout: 5000 });
      await escTutPage.getByTestId('topbar-settings-btn').click();
      await escTutPage.getByTestId('settings-modal-tabs').waitFor({ state: 'visible', timeout: 3000 });
      await escTutPage.keyboard.press('Escape');
      await escTutPage.getByTestId('settings-modal-tabs').waitFor({ state: 'hidden', timeout: 3000 });
      assert.equal(
        await escTutPage.getByTestId('onboarding-tutorial').isVisible(),
        true,
        'Pressing Escape while SettingsModal is open must NOT double-dismiss OnboardingTutorial'
      );
      await escTutPage.keyboard.press('Escape');
      await escTutPage.getByTestId('onboarding-tutorial').waitFor({ state: 'hidden', timeout: 3000 });
      assert.equal(
        await escTutPage.evaluate(() => localStorage.getItem('capy_tutorial_completed_v1')),
        '1',
        'Pressing Escape with no modal open must dismiss OnboardingTutorial and persist completion'
      );
    });
    logE2ePass('PWA manifest, Digital Asset Links, privacy policy, Service Worker cache & instant 4-sample boot verified.');
  } finally {
    if (ownBoot) await context.close();
  }
}

export async function runOnboardingE2e(ctx) {
  const { browser, BASE_URL, attachErrorListeners, logE2eStart, logE2ePass } = ctx;
    logE2eStart('Verifying 12-step OnboardingTutorial tour, modal-docked Settings/Hints spotlight, [All Topics] drawer & rapid Ctrl+Z burst...');
    await withContext(browser, { viewport: { width: 1280, height: 800 }, hasTouch: true }, async (tutContext) => {
    const tutPage = await tutContext.newPage();
    attachErrorListeners(tutPage, 'tutPage');
    await tutPage.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(tutPage);
    await tutPage.getByTestId('onboarding-tutorial').waitFor({ state: 'visible', timeout: 5000 });
    const expectTutStep = async (stepNum) => {
      await tutPage.waitForFunction(
        (expected) =>
          document.querySelector('[data-testid="tutorial-step-indicator"]')?.textContent?.trim().toUpperCase() ===
          `STEP ${expected} OF 12`,
        stepNum,
        { timeout: 5000 }
      );
    };
    await expectTutStep(1);
    const step1LargeBtnBox = await getStableBoundingBox(tutPage.getByTestId('tutorial-large-text-btn'));
    assert.ok(
      step1LargeBtnBox && step1LargeBtnBox.width < 150 && step1LargeBtnBox.height <= 34,
      `Step 1 Large Text button must be compact header pill matching Step 2+ (got ${JSON.stringify(step1LargeBtnBox)})`
    );
    const desktopNextRefBox = await getStableBoundingBox(tutPage.getByTestId('tutorial-next-btn'));
    assert.ok(desktopNextRefBox, 'Expected Step 1 tutorial-next-btn boundingBox on desktop');
    const assertDesktopNextStable = async (stepNum) => {
      const box = await getStableBoundingBox(tutPage.getByTestId('tutorial-next-btn'));
      assert.ok(box, `Expected tutorial-next-btn boundingBox on Step ${stepNum}`);
      assert.equal(
        Math.abs(box.x - desktopNextRefBox.x) <= 1 &&
          Math.abs(box.y - desktopNextRefBox.y) <= 1 &&
          Math.abs(box.width - desktopNextRefBox.width) <= 1 &&
          Math.abs(box.height - desktopNextRefBox.height) <= 1,
        true,
        `Desktop Step ${stepNum} tutorial-next-btn shifted beyond 1px (ref=${JSON.stringify(desktopNextRefBox)}, got=${JSON.stringify(box)})`
      );
    };
    await assertSpotlightAligned(tutPage, 'tutorial');
    // Step 0 -> 1 (palette): tapping the ALREADY-active swatch on Step 1 must advance cleanly without triggering hint
    await tutPage.locator('[data-testid="palette-dock"] button[aria-pressed="true"]').first().click();
    await expectTutStep(2);
    await assertDesktopNextStable(2);
    const step2PromptText = await tutPage.getByTestId('tutorial-try-pill').innerText();
    assert.equal(
      step2PromptText.includes('Try it: Tap a matching number on the picture') &&
        !step2PromptText.includes('Capy Forest'),
      true,
      `Step 2 prompt must be generic without hardcoded Capy Forest (got "${step2PromptText}")`
    );
    const step2LargeBtnBox = await getStableBoundingBox(tutPage.getByTestId('tutorial-large-text-btn'));
    assert.ok(
      step2LargeBtnBox && step2LargeBtnBox.width < 150 && step2LargeBtnBox.height <= 34,
      `Step 2+ Large Text toggle must be compact pill (got ${JSON.stringify(step2LargeBtnBox)})`
    );
    await assertSpotlightAligned(tutPage, 'tutorial');
    // Step 1 -> 2 (paint): paint 2 regions so we can verify bootstrap/rapid Ctrl+Z undoStackRef parity
    const tutCanvasBox = await tutPage.locator('canvas').first().boundingBox();
    let paintedOnTut = 0;
    for (let attempt = 0; attempt < 8 && paintedOnTut < 2; attempt++) {
      const beforeFilled = Number(await tutPage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count'));
      const xFrac = 0.42 + (attempt % 4) * 0.06;
      const yFrac = 0.58 + Math.floor(attempt / 4) * 0.08;
      await tutPage.mouse.click(tutCanvasBox.x + tutCanvasBox.width * xFrac, tutCanvasBox.y + tutCanvasBox.height * yFrac);
      await waitForAnimationFrames(tutPage, 2);
      const afterFilled = Number(await tutPage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count'));
      if (afterFilled > beforeFilled) paintedOnTut++;
    }
    assert.ok(paintedOnTut >= 1, 'Expected at least 1 region painted on tutPage');
    await expectTutStep(3);
    await assertDesktopNextStable(3);
    // Verify topbar-saves-btn exposes data-filled-count >= 1
    assert.ok(
      Number(await tutPage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')) >= 1,
      'Expected topbar-saves-btn data-filled-count >= 1 after painting'
    );
    // Step 2 -> 3 (zoom)
    await tutPage.keyboard.press('+');
    await expectTutStep(4);
    await assertDesktopNextStable(4);
    await tutPage.keyboard.press('0');
    await assertSpotlightAligned(tutPage, 'tutorial');
    // Step 3 -> 4 (hint)
    await tutPage.getByTestId('tutorial-try-hint-btn').click();
    await expectTutStep(5);
    await assertDesktopNextStable(5);
    await assertSpotlightAligned(tutPage, 'tutorial');
    // Step 4 -> 5 (undo_redo)
    await tutPage.getByTestId('undo-btn').click();
    await expectTutStep(6);
    await assertDesktopNextStable(6);
    // Back onto already-tried Step 4 (STEP 5 OF 12) must wait for a fresh action (Redo) instead of auto-advancing immediately
    await tutPage.getByTestId('tutorial-prev-btn').click();
    await expectTutStep(5);
    // INTENTIONAL_TIMING_WINDOW: negative-absence guard past 800ms tutorial auto-advance timer (Back to already-tried Step 5 must not auto-advance)
    await tutPage.waitForTimeout(950);
    assert.equal(
      (await tutPage.getByTestId('tutorial-step-indicator').innerText()).trim().toUpperCase(),
      'STEP 5 OF 12',
      'Back onto already-tried Step 5 must wait for a fresh Undo/Redo action before advancing'
    );
    await tutPage.keyboard.press('Control+y');
    await expectTutStep(6);
    // Step 5 -> 6 (replay via long-press Undo -> auto-advancing to Step 7 auto-dismisses tutorial-opened ReplayControls!)
    await longPressUndoForReplay(tutPage);
    await expectTutStep(7);
    await assertDesktopNextStable(7);
    await tutPage.getByTestId('replay-controls-window').waitFor({ state: 'hidden', timeout: 3000 });
    const step7Metrics = await assertSpotlightAligned(tutPage, 'tutorial');
    assert.equal(step7Metrics.ringCount, 2, 'Step 7 (peek_fullscreen) must highlight both Eye and Full Screen');
    assert.equal(step7Metrics.pointerSpan >= 10, true, `Step 7 topbar pointer must have clean arrow stem (${step7Metrics.pointerSpan}px)`);
    assert.equal(
      (await tutPage.getByTestId('tutorial-try-pill').innerText()).includes(
        'Try it: Tap the Eye icon above'
      ),
      true,
      'Step 7 tryPrompt must cleanly explain tapping the Eye icon'
    );
    await captureV3012Screenshot(tutPage, 'desktop_1280x800_step7_spotlight.png');
    // Step 6 -> 7 (peek_fullscreen): leaving Step 7 via preview auto-advance must automatically exit tutorial-triggered preview!
    await tutPage.getByTestId('topbar-preview-btn').click();
    await expectTutStep(8);
    await tutPage.waitForFunction(
      () =>
        document.querySelector('[data-testid="topbar-preview-btn"]')?.getAttribute('aria-label') ===
        'Show Original Preview',
      undefined,
      { timeout: 3000 }
    );
    assert.equal(
      await tutPage.getByTestId('topbar-preview-btn').getAttribute('aria-label'),
      'Show Original Preview',
      'Leaving Step 7 must automatically reset tutorial-triggered isPreviewMode'
    );
    // Step 8 (free_color in Settings; tutorial must dock at z-[60] & spotlight tab/control while SettingsModal is open)
    await tutPage.getByTestId('topbar-settings-btn').click();
    await tutPage.getByTestId('settings-modal-tabs').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(
      await tutPage.getByTestId('onboarding-tutorial').getAttribute('data-modal-docked'),
      'true',
      'OnboardingTutorial must dock above SettingsModal (data-modal-docked="true") on Step 8'
    );
    await tutPage.getByTestId('spotlight-overlay').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(
      await tutPage.getByTestId('spotlight-overlay').getAttribute('data-modal-spotlight'),
      'true',
      'TargetSpotlightOverlay must stay active inside SettingsModal on Step 8'
    );
    // Switch to wrong tab (About) -> prompt tells user which tab to press and shows Open Settings button
    await tutPage.getByTestId('settings-tab-about').click();
    assert.equal(
      (await tutPage.getByTestId('tutorial-try-pill').innerText()).includes('Tap the Settings tab at the top'),
      true,
      'Step 8 on wrong tab must instruct user to tap the Settings tab'
    );
    assert.equal(
      await tutPage.getByTestId('tutorial-open-free-color-btn').isVisible(),
      true,
      'Step 8 on wrong tab must show Open Settings button'
    );
    // Switch to Tab 1 (Settings) -> prompt transitions to control guidance and hides redundant Open Settings button
    await tutPage.getByTestId('settings-tab-settings').click();
    assert.equal(
      (await tutPage.getByTestId('tutorial-try-pill').innerText()).includes('Turn on Free Color Mode above'),
      true,
      'Step 8 on Settings tab must instruct user to turn on Free Color Mode'
    );
    assert.equal(
      await tutPage.getByTestId('tutorial-open-free-color-btn').count(),
      0,
      'Step 8 on target Settings tab must hide redundant Open Settings button'
    );
    await tutPage.getByTestId('setting-free-color-mode').click();
    // INTENTIONAL_TIMING_WINDOW: negative-absence guard past 800ms tutorial auto-advance timer (Step 8 Free Color toggle must not auto-advance)
    await tutPage.waitForTimeout(950);
    assert.equal(
      (await tutPage.getByTestId('tutorial-step-indicator').innerText()).trim().toUpperCase(),
      'STEP 8 OF 12',
      'Auto-advance timer must stay paused while SettingsModal is open'
    );
    await tutPage.getByTestId('setting-free-color-mode').click();
    await tutPage.getByTestId('settings-modal-close').click();
    await expectTutStep(9);
    // Step 9 (create_gallery: Daily Puzzle, Gallery & Photos) — opening Settings lands on Tab 1 (wrong tab) then transitions on Tab 3 (Create)
    await tutPage.getByTestId('topbar-settings-btn').click();
    await tutPage.getByTestId('settings-modal-tabs').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(
      await tutPage.getByTestId('onboarding-tutorial').getAttribute('data-modal-docked'),
      'true',
      'OnboardingTutorial must dock above SettingsModal on Step 9'
    );
    assert.equal(
      (await tutPage.getByTestId('tutorial-try-pill').innerText()).includes('Tap the Create tab at the top'),
      true,
      'Step 9 on Settings tab must instruct user to tap the Create tab'
    );
    await tutPage.getByTestId('settings-tab-create').click();
    assert.equal(
      (await tutPage.getByTestId('tutorial-try-pill').innerText()).includes('Tap Play Daily Puzzle'),
      true,
      'Step 9 on Create tab must transition to Play Daily Puzzle / Preset Gallery guidance'
    );
    await tutPage.getByTestId('settings-modal-close').click();
    await expectTutStep(10);
    await assertSpotlightAligned(tutPage, 'tutorial');
    // Step 10 (saves_export)
    await tutPage.getByTestId('topbar-saves-btn').click();
    await tutPage.getByTestId('settings-modal-tabs').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(
      await tutPage.getByTestId('onboarding-tutorial').getAttribute('data-modal-docked'),
      'true',
      'OnboardingTutorial must dock above SettingsModal on Step 10'
    );
    assert.equal(
      await tutPage.getByTestId('spotlight-overlay').getAttribute('data-modal-spotlight'),
      'true',
      'TargetSpotlightOverlay must stay active inside SettingsModal on Step 10'
    );
    await tutPage.getByTestId('settings-modal-close').click();
    await expectTutStep(11);
    await assertSpotlightAligned(tutPage, 'tutorial');
    // Step 11 (settings, modalTab: 1): one-tap Open Settings button -> bottom-docked guide bar + in-modal spotlight
    await tutPage.getByTestId('tutorial-open-settings-btn').click();
    await tutPage.getByTestId('settings-modal-tabs').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(
      await tutPage.getByTestId('settings-tab-settings').getAttribute('aria-selected'),
      'true',
      'tutorial-open-settings-btn must open SettingsModal on Tab 1 (Settings)'
    );
    assert.equal(
      await tutPage.getByTestId('onboarding-tutorial').getAttribute('data-modal-docked'),
      'true',
      'OnboardingTutorial must dock at bottom (data-modal-docked="true") on settings step'
    );
    await tutPage.getByTestId('spotlight-overlay').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(
      await tutPage.getByTestId('spotlight-overlay').getAttribute('data-modal-spotlight'),
      'true',
      'TargetSpotlightOverlay must stay active inside SettingsModal (data-modal-spotlight="true") on settings step'
    );
    // Manually switch to Tab 0 (About) while SettingsModal stays open, then tap Open Settings -> must switch back to Tab 1 via initialTabRequestKey
    await tutPage.getByTestId('settings-tab-about').click();
    assert.equal(
      await tutPage.getByTestId('settings-tab-about').getAttribute('aria-selected'),
      'true',
      'Manual tab click must switch to Tab 0 (About)'
    );
    await tutPage.getByTestId('tutorial-open-settings-btn').click();
    await tutPage.getByTestId('settings-section-accessibility').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(
      await tutPage.getByTestId('settings-tab-settings').getAttribute('aria-selected'),
      'true',
      'Clicking tutorial-open-settings-btn while modal is already open must re-switch back to Tab 1 (Settings)'
    );
    // Step 11 -> 12 (hints, modalTab: 2): Next while modal is open automatically switches to Tab 2 (Hints)
    await tutPage.getByTestId('tutorial-next-btn').click();
    await expectTutStep(12);
    assert.equal(
      await tutPage.getByTestId('settings-tab-hints').getAttribute('aria-selected'),
      'true',
      'Advancing to Step 12 (hints) while modal is open must switch to Tab 2 (Hints)'
    );
    assert.equal(
      await tutPage.getByTestId('onboarding-tutorial').getAttribute('data-modal-docked'),
      'true',
      'OnboardingTutorial must remain docked at bottom on hints step'
    );
    assert.equal(
      await tutPage.getByTestId('spotlight-overlay').getAttribute('data-modal-spotlight'),
      'true',
      'TargetSpotlightOverlay must stay active inside SettingsModal on hints step'
    );
    // [All Topics] drawer lists all 12 topics; jumping to Step 1 closes tutorial-opened SettingsModal and waits for fresh action
    await tutPage.getByTestId('tutorial-topics-btn').click();
    await tutPage.getByTestId('tutorial-topics-drawer').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await tutPage.locator('[data-testid^="tutorial-topic-item-"]').count(), 12);
    await tutPage.getByTestId('tutorial-topic-item-0').click();
    await expectTutStep(1);
    await tutPage.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });
    // INTENTIONAL_TIMING_WINDOW: negative-absence guard past 800ms tutorial auto-advance timer (Step 1 jump from [All Topics] must not auto-advance)
    await tutPage.waitForTimeout(950);
    assert.equal(
      (await tutPage.getByTestId('tutorial-step-indicator').innerText()).trim().toUpperCase(),
      'STEP 1 OF 12',
      'Jumping via All Topics onto already-tried Step 1 must wait for a fresh action'
    );
    // Jump to Step 12 (hints), use one-tap Open Hints button, toggle a hint setting, close modal -> auto-completes tutorial
    await tutPage.getByTestId('tutorial-topics-btn').click();
    await tutPage.getByTestId('tutorial-topic-item-11').click();
    await expectTutStep(12);
    await tutPage.getByTestId('tutorial-open-hints-btn').click();
    await tutPage.getByTestId('hints-section-style').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(
      await tutPage.getByTestId('settings-tab-hints').getAttribute('aria-selected'),
      'true',
      'tutorial-open-hints-btn must open SettingsModal on Tab 2 (Hints)'
    );
    assert.equal(
      await tutPage.getByTestId('onboarding-tutorial').getAttribute('data-modal-docked'),
      'true',
      'tutorial-open-hints-btn must dock OnboardingTutorial at bottom'
    );
    await tutPage.getByTestId('setting-animate-hint').click();
    await tutPage.getByTestId('setting-animate-hint').click();
    await tutPage.getByTestId('settings-modal-close').click();
    await tutPage.getByTestId('onboarding-tutorial').waitFor({ state: 'hidden', timeout: 4000 });
    assert.equal(
      await tutPage.evaluate(() => localStorage.getItem('capy_tutorial_completed_v1')),
      '1',
      'Step 12 auto-completion must persist capy_tutorial_completed_v1="1"'
    );

    // Verify compact '?' tour button (settings-tour-btn) in SettingsModal header launches Settings/Hints tour directly
    await tutPage.getByTestId('topbar-settings-btn').click();
    await tutPage.getByTestId('settings-tab-settings').click();
    await tutPage.getByTestId('settings-tour-btn').click();
    await tutPage.getByTestId('onboarding-tutorial').waitFor({ state: 'visible', timeout: 3000 });
    await expectTutStep(11);
    assert.equal(
      await tutPage.getByTestId('onboarding-tutorial').getAttribute('data-modal-docked'),
      'true',
      'settings-tour-btn from Tab 1 must launch bottom-docked tour at STEP 11 OF 12'
    );
    await tutPage.getByTestId('tutorial-skip-btn').click();
    await tutPage.getByTestId('onboarding-tutorial').waitFor({ state: 'hidden', timeout: 3000 });
    await tutPage.getByTestId('settings-modal-close').click();

    // Verify Jump and Skip from Step 6 auto-dismiss tutorial-opened Replay, while pre-existing manual Replay stays open across Step 6->7
    const tapSampleAndOpenTutorialAtStep6 = async () => {
      await tutPage.getByTestId('topbar-settings-btn').click();
      await tutPage.getByTestId('settings-tab-about').click();
      await tutPage.getByTestId('about-replay-tutorial-btn').click();
      await tutPage.getByTestId('onboarding-tutorial').waitFor({ state: 'visible', timeout: 3000 });
      await tutPage.getByTestId('tutorial-topics-btn').click();
      await tutPage.getByTestId('tutorial-topic-item-5').click();
      await expectTutStep(6);
    };
    // Paint 1 region first so Undo/Replay is available
    await tutPage.mouse.click(tutCanvasBox.x + tutCanvasBox.width * 0.5, tutCanvasBox.y + tutCanvasBox.height * 0.62);
    await waitForAnimationFrames(tutPage, 2);
    await tapSampleAndOpenTutorialAtStep6();
    await longPressUndoForReplay(tutPage);
    // Jump via All Topics to Step 8 -> must dismiss tutorial-opened replay
    await tutPage.getByTestId('tutorial-topics-btn').click();
    await tutPage.getByTestId('tutorial-topic-item-7').click();
    await tutPage.getByTestId('replay-controls-window').waitFor({ state: 'hidden', timeout: 3000 });
    // Jump back to Step 6, open replay, and click Skip -> must dismiss tutorial-opened replay
    await tutPage.getByTestId('tutorial-topics-btn').click();
    await tutPage.getByTestId('tutorial-topic-item-5').click();
    await expectTutStep(6);
    await longPressUndoForReplay(tutPage);
    await tutPage.getByTestId('tutorial-skip-btn').click();
    await tutPage.getByTestId('replay-controls-window').waitFor({ state: 'hidden', timeout: 3000 });

    // Pre-existing manual Replay opened BEFORE tutorial must survive Step 6 -> Step 7 Next
    await longPressUndoForReplay(tutPage);
    await tapSampleAndOpenTutorialAtStep6();
    await tutPage.getByTestId('tutorial-next-btn').click();
    await expectTutStep(7);
    assert.equal(
      await tutPage.getByTestId('replay-controls-window').isVisible(),
      true,
      'Pre-existing manual ReplayControls opened outside tutorial must survive Step 6->7'
    );
    await tutPage.getByTestId('replay-exit-btn').click();
    await tutPage.getByTestId('tutorial-skip-btn').click();

    // Verify reducedMotion disables spotlight pulse & dash animations
    await tutPage.getByTestId('topbar-settings-btn').click();
    await tutPage.getByTestId('settings-tab-settings').click();
    const rmToggle = tutPage.getByTestId('setting-reduced-motion');
    await rmToggle.scrollIntoViewIfNeeded();
    if ((await rmToggle.getAttribute('aria-checked')) !== 'true') {
      await rmToggle.click();
    }
    await tutPage.getByTestId('settings-tab-about').click();
    await tutPage.getByTestId('about-replay-tutorial-btn').click();
    const rmMetrics = await assertSpotlightAligned(tutPage, 'tutorial');
    assert.equal(rmMetrics.ringAnim, 'none', 'reducedMotion must disable spotlight pulse animation');
    assert.equal(rmMetrics.ringTransitionDur, '0s', 'reducedMotion must disable spotlight ring transitions');
    const rmDashAnim = await tutPage.evaluate(
      () => getComputedStyle(document.querySelector('[data-testid="spotlight-pointer"] path')).animationName
    );
    assert.equal(rmDashAnim, 'none', 'reducedMotion must disable spotlight pointer dash animation');

    // Verify rapid Ctrl+Z burst undoes cleanly via synchronous undoStackRef & redoStackRef
    await tutPage.getByTestId('tutorial-skip-btn').click();
    await tutPage.getByTestId('onboarding-tutorial').waitFor({ state: 'hidden', timeout: 3000 });
    const burstCanvasBox = await tutPage.locator('canvas').first().boundingBox();
    let burstPainted = 0;
    for (let attempt = 0; attempt < 8 && burstPainted < 2; attempt++) {
      const before = Number(await tutPage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count'));
      await tutPage.mouse.click(
        burstCanvasBox.x + burstCanvasBox.width * (0.35 + (attempt % 4) * 0.08),
        burstCanvasBox.y + burstCanvasBox.height * (0.45 + Math.floor(attempt / 4) * 0.12)
      );
      await waitForAnimationFrames(tutPage, 2);
      const after = Number(await tutPage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count'));
      if (after > before) burstPainted++;
    }
    const beforeBurstUndo = Number(await tutPage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count'));
    assert.ok(
      beforeBurstUndo >= 2,
      `Precondition: expected at least 2 filled regions before rapid Ctrl+Z burst, got ${beforeBurstUndo}`
    );
    await tutPage.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    });
    await tutPage.waitForFunction(
      (expected) => Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count')) === expected,
      beforeBurstUndo - 2,
      { timeout: 3000 }
    );
    const afterBurstUndo = Number(await tutPage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count'));
    assert.equal(
      afterBurstUndo,
      beforeBurstUndo - 2,
      `Rapid synchronous Ctrl+Z burst must pop 2 steps cleanly (${beforeBurstUndo} -> ${afterBurstUndo})`
    );

    });
    logE2ePass('12-step OnboardingTutorial tour, modal-docked Settings/Hints spotlight, reducedMotion, [All Topics] drawer & rapid Ctrl+Z burst verified.');
}

export async function runOffersE2e(ctx) {
  return runStage03OffersPlaystore(ctx);
}

export async function runBootOnboardingE2e(ctx) {
  await runBootE2e(ctx);
  await runOnboardingE2e(ctx);
  await runOffersE2e(ctx);
}
