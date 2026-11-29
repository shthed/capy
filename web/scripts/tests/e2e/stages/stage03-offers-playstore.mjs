/**
 * [E2E Stage 03] FeatureOfferBanner 8-offer queue, ?capy_channel=beta isolation, #s= DoS resilience & Play Store Saves gating.
 */
import assert from 'node:assert/strict';
import {
  assertSpotlightAligned,
  captureV3012Screenshot,
  createSyntheticPngBuffer,
  longPressUndoForReplay,
  waitForAnimationFrames,
  waitForPuzzleLoaded,
  withContext,
} from '../helpers.mjs';

export async function runStage03OffersPlaystore(ctx) {
  const { browser, BASE_URL, attachErrorListeners, logE2eStart, logE2ePass } = ctx;
  logE2eStart('Verifying FeatureOfferBanner 8-offer queue, ?capy_channel=beta isolation, #s= DoS resilience & Play Store Saves gating...');
  await withContext(browser, { viewport: { width: 1280, height: 800 }, hasTouch: true }, async (offerContext) => {
    await offerContext.addInitScript(() => {
      const store = {};
      window.__capySavedBackups = store;
      window.CapyAndroid = {
        saveBackup: (k, v) => {
          store[String(k)] = String(v);
          return true;
        },
        loadBackup: (k) =>
          Object.prototype.hasOwnProperty.call(store, String(k)) ? store[String(k)] : null,
      };
    });
    const offerPage = await offerContext.newPage();
    attachErrorListeners(offerPage, 'offerPage');
    await offerPage.goto(`${BASE_URL}/?skipTutorial=1`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(offerPage);
    assert.equal(await offerPage.getByTestId('feature-offer-banner').count(), 0);
    const expectOfferBanner = async (offerId) => {
      await offerPage.waitForFunction(
        (expectedId) =>
          document.querySelector('[data-testid="feature-offer-banner"]')?.getAttribute('data-offer-id') === expectedId,
        offerId,
        { timeout: 8000 }
      );
      await assertSpotlightAligned(offerPage, 'offer');
    };
    const jumpFromOfferAndAssertStep = async (expectedStepNum) => {
      await offerPage.getByTestId('feature-offer-guide-btn').click();
      await offerPage.getByTestId('onboarding-tutorial').waitFor({ state: 'visible', timeout: 3000 });
      assert.equal(
        (await offerPage.getByTestId('tutorial-step-indicator').innerText()).trim().toUpperCase(),
        `STEP ${expectedStepNum} OF 12`
      );
      // INTENTIONAL_TIMING_WINDOW: negative-absence guard past 800ms tutorial auto-advance timer inside offer-banner check
      await offerPage.waitForTimeout(950);
      assert.equal(
        (await offerPage.getByTestId('tutorial-step-indicator').innerText()).trim().toUpperCase(),
        `STEP ${expectedStepNum} OF 12`,
        `Jump to Guide onto step ${expectedStepNum} must wait for a fresh action before advancing`
      );
      await offerPage.getByTestId('tutorial-skip-btn').click();
      await offerPage.getByTestId('onboarding-tutorial').waitFor({ state: 'hidden', timeout: 3000 });
    };
    // Unconditional pre-filled snapshot/bootstrap undoStack parity check (isolated context so offerPage queue stays pristine)
    await withContext(browser, { viewport: { width: 1280, height: 800 }, hasTouch: true }, async (prefilledContext) => {
      await prefilledContext.addInitScript(() => {
        localStorage.setItem('capy_dev_debug', '1');
      });
      const prefilledPage = await prefilledContext.newPage();
      attachErrorListeners(prefilledPage, 'prefilledPage');
      await prefilledPage.goto(`${BASE_URL}/?skipTutorial=1`, { waitUntil: 'domcontentloaded' });
      await waitForPuzzleLoaded(prefilledPage);
      const seeded = await prefilledPage.evaluate(async () => {
        const snaps = window.capyStorage.loadSnapshots();
        const active = window.capyStorage.loadActiveState();
        const targetId = active?.activeSnapshotId || snaps[0]?.id;
        if (!targetId) return null;
        const puz = await window.capyStorage.loadPuzzleData(targetId);
        if (!puz || puz.regions.length < 2) return null;
        const prefilledIds = puz.regions.slice(0, 2).map((r) => r.id);
        window.capyStorage.updateSnapshotProgress(
          targetId,
          prefilledIds.length,
          puz.regions.length,
          prefilledIds
        );
        window.capyStorage.saveActiveState({
          ...(active || {}),
          activeSnapshotId: targetId,
          activeColorId: active?.activeColorId || puz.palette[0]?.id || 1,
          filledRegionIds: prefilledIds,
          zoomScale: 1,
          panOffsetX: 0,
          panOffsetY: 0,
        });
        return { targetId, count: prefilledIds.length };
      });
      assert.ok(seeded && seeded.count === 2, 'Expected to seed 2 pre-filled regions for bootstrap undoStack test');
      await prefilledPage.reload({ waitUntil: 'domcontentloaded' });
      await waitForPuzzleLoaded(prefilledPage);
      const filledBeforeBootstrapUndo = Number(
        await prefilledPage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')
      );
      assert.equal(filledBeforeBootstrapUndo, 2, 'Reloaded pre-filled snapshot must show 2 filled regions');
      assert.equal(
        await prefilledPage.getByTestId('undo-btn').isEnabled(),
        true,
        'Pre-filled snapshot bootstrap must seed undoStack so undo-btn is enabled'
      );
      await prefilledPage.getByTestId('undo-btn').click();
      await prefilledPage.waitForFunction(
        () => Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count')) === 1,
        undefined,
        { timeout: 3000 }
      );
      const filledAfterBootstrapUndo = Number(
        await prefilledPage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')
      );
      assert.equal(
        filledAfterBootstrapUndo,
        1,
        'Clicking undo-btn after pre-filled snapshot bootstrap must decrement data-filled-count from 2 to 1'
      );
    });
    // 1) paint_mode -> Got it
    const offerPaintBtn = offerPage.locator('[data-testid="paint-mode-btn"]');
    await offerPaintBtn.click();
    await expectOfferBanner('paint_mode');
    await captureV3012Screenshot(offerPage, 'desktop_1280x800_offer_spotlight.png');
    await offerPage.getByTestId('feature-offer-dismiss-btn').click();
    await offerPage.getByTestId('feature-offer-banner').waitFor({ state: 'hidden', timeout: 3000 });
    await offerPaintBtn.click();
    // 2 & 3) Queue create_gallery -> saves_export while SettingsModal suppresses banner; markOfferSeen stays deferred until shown
    await offerPage.getByTestId('topbar-settings-btn').click();
    await offerPage.getByTestId('settings-tab-create').click();
    await offerPage.getByTestId('daily-puzzle-card').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await offerPage.getByTestId('feature-offer-banner').count(), 0);
    await offerPage.getByTestId('settings-tab-saves').click();
    await offerPage.getByTestId('saves-list-section').waitFor({ state: 'visible', timeout: 3000 });
    const seenWhileModalOpen = await offerPage.evaluate(() =>
      JSON.parse(localStorage.getItem('capy_feature_offers_v1') || '[]')
    );
    assert.equal(seenWhileModalOpen.includes('create_gallery'), false, 'create_gallery must not mark seen while suppressed');
    assert.equal(seenWhileModalOpen.includes('saves_export'), false, 'saves_export must not mark seen while suppressed');
    await offerPage.getByTestId('settings-modal-close').click();
    await expectOfferBanner('create_gallery');
    await offerPage.getByTestId('feature-offer-dismiss-btn').click();
    await expectOfferBanner('saves_export');
    await jumpFromOfferAndAssertStep(10);
    // 4) undo_replay (paint a region, then undo) -> Jump to Guide STEP 5 OF 12
    const offerCanvasBox = await offerPage.locator('canvas').first().boundingBox();
    for (let attempt = 0; attempt < 6; attempt++) {
      const xFrac = 0.42 + (attempt % 3) * 0.08;
      const yFrac = 0.60 + Math.floor(attempt / 3) * 0.08;
      await offerPage.mouse.click(
        offerCanvasBox.x + offerCanvasBox.width * xFrac,
        offerCanvasBox.y + offerCanvasBox.height * yFrac
      );
      await waitForAnimationFrames(offerPage, 2);
      if (!(await offerPage.getByTestId('undo-btn').isDisabled())) break;
    }
    await offerPage.getByTestId('undo-btn').click();
    await expectOfferBanner('undo_replay');
    await jumpFromOfferAndAssertStep(5);
    // 5) replay_scrubber (redo stroke, long-press undo, exit replay) -> Jump to Guide STEP 6 OF 12
    await offerPage.getByTestId('redo-btn').click();
    await longPressUndoForReplay(offerPage);
    await offerPage.getByTestId('replay-exit-btn').click();
    await expectOfferBanner('replay_scrubber');
    await jumpFromOfferAndAssertStep(6);
    // 6) free_color (Settings -> Free Color Mode ON) -> Jump to Guide STEP 8 OF 12
    await offerPage.getByTestId('topbar-settings-btn').click();
    await offerPage.getByTestId('settings-tab-settings').click();
    await offerPage.getByTestId('setting-free-color-mode').click();
    await offerPage.getByTestId('settings-modal-close').click();
    await expectOfferBanner('free_color');
    await jumpFromOfferAndAssertStep(8);
    // 7) photo_upload -> Got it
    const offerPngBuffer = createSyntheticPngBuffer(160, 120, { compressionLevel: 6 });
    await offerPage.locator('input[type="file"][accept="image/*"]').setInputFiles({
      name: 'capy_offer_photo.png',
      mimeType: 'image/png',
      buffer: offerPngBuffer,
    });
    await offerPage.waitForFunction(
      () =>
        document.querySelector('[data-testid="topbar-saves-btn"]')?.textContent?.includes('capy_offer_photo') &&
        !document.body.innerText.toLowerCase().includes('generating puzzle'),
      undefined,
      { timeout: 15000 }
    );
    await waitForPuzzleLoaded(offerPage);
    await expectOfferBanner('photo_upload');
    await offerPage.getByTestId('feature-offer-dismiss-btn').click();
    await offerPage.getByTestId('feature-offer-banner').waitFor({ state: 'hidden', timeout: 3000 });
    // 8) infinite_zoom -> Got it
    await offerPage.getByTestId('topbar-settings-btn').click();
    await offerPage.getByTestId('settings-tab-create').click();
    await offerPage.getByTestId('infinite-zoom-subtile-btn').click();
    await offerPage.waitForFunction(
      () =>
        document.querySelector('[data-testid="topbar-saves-btn"]')?.textContent?.includes('2x Detail') &&
        !document.body.innerText.includes('Generating Puzzle'),
      undefined,
      { timeout: 15000 }
    );
    await waitForPuzzleLoaded(offerPage);
    await expectOfferBanner('infinite_zoom');
    await offerPage.getByTestId('feature-offer-dismiss-btn').click();
    await offerPage.getByTestId('feature-offer-banner').waitFor({ state: 'hidden', timeout: 3000 });

    // Verify all 8 triggered offers persisted in both localStorage and NativeBridge.saveBackup spy
    const persistedOfferState = await offerPage.evaluate(() => ({
      ls: JSON.parse(localStorage.getItem('capy_feature_offers_v1') || '[]'),
      backup: JSON.parse(window.__capySavedBackups?.capy_feature_offers_v1 || '[]'),
    }));
    for (const expectedOffer of [
      'paint_mode',
      'undo_replay',
      'replay_scrubber',
      'free_color',
      'create_gallery',
      'photo_upload',
      'infinite_zoom',
      'saves_export',
    ]) {
      assert.equal(
        persistedOfferState.ls.includes(expectedOffer),
        true,
        `Expected ${expectedOffer} in localStorage capy_feature_offers_v1`
      );
      assert.equal(
        persistedOfferState.backup.includes(expectedOffer),
        true,
        `Expected ${expectedOffer} in NativeBridge.saveBackup capy_feature_offers_v1`
      );
    }
    // Seen offers persist across reload (toggling Paint Mode does not re-show paint_mode)
    await offerPage.reload({ waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(offerPage);
    await offerPage.locator('[data-testid="paint-mode-btn"]').click();
    // INTENTIONAL_TIMING_WINDOW: negative-absence guard verifying dismissed feature-offer-banner does not reappear after reload
    await offerPage.waitForTimeout(150);
    assert.equal(await offerPage.getByTestId('feature-offer-banner').count(), 0);
    await offerPage.close();

    // 9) One-time settings_hints_tip offer for returning v1 tutorial completers (without ?skipTutorial)
    await withContext(browser, { viewport: { width: 1280, height: 800 } }, async (returningCtx) => {
      await returningCtx.addInitScript(() => {
        localStorage.setItem('capy_tutorial_completed_v1', '1');
      });
      const returningPage = await returningCtx.newPage();
      attachErrorListeners(returningPage, 'returningPage');
      await returningPage.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      await waitForPuzzleLoaded(returningPage);
      await returningPage.waitForFunction(
        () => document.querySelector('[data-testid="feature-offer-banner"]')?.getAttribute('data-offer-id') === 'settings_hints_tip',
        undefined,
        { timeout: 5000 }
      );
      await returningPage.getByTestId('feature-offer-guide-btn').click();
      await returningPage.getByTestId('onboarding-tutorial').waitFor({ state: 'visible', timeout: 3000 });
      assert.equal(
        (await returningPage.getByTestId('tutorial-step-indicator').innerText()).trim().toUpperCase(),
        'STEP 11 OF 12',
        'settings_hints_tip Jump to Guide must open STEP 11 OF 12 (settings)'
      );
      await returningPage.getByTestId('tutorial-skip-btn').click();
      // Reloading must NOT re-show settings_hints_tip
      await returningPage.reload({ waitUntil: 'domcontentloaded' });
      await waitForPuzzleLoaded(returningPage);
      // INTENTIONAL_TIMING_WINDOW: negative-absence guard verifying one-time settings_hints_tip banner does not reappear on reload
      await returningPage.waitForTimeout(200);
      assert.equal(await returningPage.getByTestId('feature-offer-banner').count(), 0, 'settings_hints_tip must only show once');
    });

    // Verify ?capy_channel=beta isolates capy_feature_offers_v1__sandbox_beta from root offers
    const betaOfferPage = await offerContext.newPage();
    attachErrorListeners(betaOfferPage, 'betaOfferPage');
    await betaOfferPage.goto(`${BASE_URL}/?capy_channel=beta&skipTutorial=1`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(betaOfferPage);
    await betaOfferPage.locator('[data-testid="paint-mode-btn"]').click();
    await betaOfferPage.getByTestId('feature-offer-banner').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await betaOfferPage.getByTestId('feature-offer-banner').getAttribute('data-offer-id'), 'paint_mode');
    const betaOfferState = await betaOfferPage.evaluate(() => ({
      ls: JSON.parse(localStorage.getItem('capy_feature_offers_v1__sandbox_beta') || '[]'),
      backup: JSON.parse(window.__capySavedBackups?.capy_feature_offers_v1__sandbox_beta || '[]'),
    }));
    assert.equal(betaOfferState.ls.includes('paint_mode'), true, 'Expected scoped beta localStorage key');
    assert.equal(betaOfferState.backup.includes('paint_mode'), true, 'Expected scoped beta backup key');
  });

  // Verify malformed #s= DoS token degrades cleanly without crashing the app,
  // and verify Play Store Q1 Saves cleanup hides unfinished Cloud/Co-op hub and topbar Friends button by default
  await withContext(browser, { viewport: { width: 1280, height: 860 } }, async (dosShareCtx) => {
    const dosSharePage = await dosShareCtx.newPage();
    attachErrorListeners(dosSharePage, 'dosSharePage');
    await dosSharePage.goto(`${BASE_URL}/?skipTutorial=1#s=AAIAAf____8P`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(dosSharePage);

    assert.equal(await dosSharePage.getByTestId('topbar-coop-btn').count(), 0, 'topbar-coop-btn must stay hidden by default');
    await dosSharePage.getByTestId('topbar-settings-btn').click();
    await dosSharePage.getByTestId('settings-tab-saves').waitFor({ state: 'visible', timeout: 3000 });
    await dosSharePage.getByTestId('settings-tab-saves').click();
    await dosSharePage.getByTestId('saves-share-print-bar').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await dosSharePage.getByTestId('cloud-coop-hub').count(), 0, 'cloud-coop-hub must stay hidden by default');
    assert.equal(await dosSharePage.getByTestId('play-games-signin-btn').count(), 0, 'play-games-signin-btn must stay hidden by default');
    assert.equal(await dosSharePage.getByTestId('cloud-sync-btn').count(), 0, 'cloud-sync-btn must stay hidden by default');
    assert.equal(await dosSharePage.getByTestId('cloud-providers-bar').count(), 0, 'cloud-providers-bar must stay hidden by default');
    assert.equal(await dosSharePage.getByTestId('share-progress-link-btn').isVisible(), true);
    assert.equal(await dosSharePage.getByTestId('export-printable-svg-btn').isVisible(), true);
    assert.equal(await dosSharePage.getByTestId('export-artwork-png-btn').isVisible(), true);
    await dosSharePage.keyboard.press('Escape');
    await dosSharePage.getByTestId('saves-share-print-bar').waitFor({ state: 'hidden', timeout: 3000 });
  });

  // Verify startup ProviderRegistry.auth.attemptAutoSignIn is NOT invoked when showCloudCoopUi === false
  // and Create tab hides Optional Ad, AI Credits, and vote-idea-* even when NativeBridge.isAndroid === true
  await withContext(browser, { viewport: { width: 1280, height: 860 } }, async (androidGateCtx) => {
    const androidGatePage = await androidGateCtx.newPage();
    attachErrorListeners(androidGatePage, 'androidGatePage');
    await androidGatePage.addInitScript(() => {
      window.__capySignInCalls = 0;
      window.CapyAndroid = {
        isPlayGamesConfigured: () => true,
        signInPlayGames: () => {
          window.__capySignInCalls = (window.__capySignInCalls || 0) + 1;
          queueMicrotask(() => window.__capyReceivePlayGamesError?.('PLAY_GAMES_UNAVAILABLE'));
          return null;
        },
        getSafeAreaInsets: () => '{"top":0,"bottom":0,"left":0,"right":0}',
        setModalOpen: () => {},
        saveBackup: () => true,
        loadBackup: () => null,
      };
    });
    await androidGatePage.goto(`${BASE_URL}/?skipTutorial=1`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(androidGatePage);
    // INTENTIONAL_TIMING_WINDOW: negative-absence guard verifying Android Play Store startup does not trigger window.__capySignInCalls
    await androidGatePage.waitForTimeout(200);
    assert.equal(
      await androidGatePage.evaluate(() => window.__capySignInCalls || 0),
      0,
      'Startup must NOT call signInPlayGames / attemptAutoSignIn when showCloudCoopUi === false'
    );
    assert.equal(
      await androidGatePage.getByTestId('topbar-fullscreen-btn').count(),
      0,
      'Android WebView must hide web-only topbar-fullscreen-btn'
    );
    // Verify 'f' keyboard shortcut is also suppressed under Android WebView
    await androidGatePage.evaluate(() => {
      window.__capyAndroidFullscreenCalls = 0;
      window.__capyAndroidOrigReqFsDesc = Object.getOwnPropertyDescriptor(
        document.documentElement,
        'requestFullscreen'
      );
      document.documentElement.requestFullscreen = () => {
        window.__capyAndroidFullscreenCalls = (window.__capyAndroidFullscreenCalls || 0) + 1;
        return Promise.resolve();
      };
    });
    try {
      await androidGatePage.keyboard.press('f');
      // INTENTIONAL_TIMING_WINDOW: negative-absence guard verifying Android WebView suppresses 'f' fullscreen shortcut
      await androidGatePage.waitForTimeout(100);
      assert.equal(
        await androidGatePage.evaluate(() => window.__capyAndroidFullscreenCalls || 0),
        0,
        'Android WebView must suppress "f" keyboard shortcut from invoking requestFullscreen'
      );
    } finally {
      await androidGatePage.evaluate(() => {
        if (window.__capyAndroidOrigReqFsDesc) {
          Object.defineProperty(
            document.documentElement,
            'requestFullscreen',
            window.__capyAndroidOrigReqFsDesc
          );
        } else {
          delete document.documentElement.requestFullscreen;
        }
        delete window.__capyAndroidOrigReqFsDesc;
        delete window.__capyAndroidFullscreenCalls;
      });
    }
    await androidGatePage.getByTestId('topbar-settings-btn').click();
    await androidGatePage.getByTestId('settings-section-controls').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(
      await androidGatePage.getByTestId('setting-fullscreen').count(),
      0,
      'Android WebView must hide web-only setting-fullscreen in Controls'
    );
    await androidGatePage.getByTestId('settings-tab-about').click();
    await androidGatePage.getByTestId('app-version-badge').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(
      await androidGatePage.getByTestId('about-privacy-policy-link').getAttribute('href'),
      'https://capypaint.com/privacy-policy.html',
      'Android About tab Privacy Policy link must point to https://capypaint.com/privacy-policy.html'
    );
    assert.equal(
      await androidGatePage.getByTestId('release-channel-card').count(),
      0,
      'Android WebView must hide release-channel-card even on localhost'
    );
    await androidGatePage.getByTestId('settings-tab-create').click();
    await androidGatePage.getByTestId('community-ideas-section').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await androidGatePage.getByText('Optional Ad').count(), 0, 'Android Create tab must not show Optional Ad');
    assert.equal(await androidGatePage.getByText('AI Credits').count(), 0, 'Android Create tab must not show AI Credits');
    assert.equal(await androidGatePage.locator('[data-testid^="vote-idea-"]').count(), 0, 'Android Create tab must not show vote-idea-*');
    assert.equal(
      (await androidGatePage.getByTestId('community-ideas-section').innerText()).includes('Puzzle Idea Notebook'),
      true,
      'Android Create tab must label local notebook as Puzzle Idea Notebook'
    );
    await androidGatePage.goto(`${BASE_URL}/?skipTutorial=1&capy_channel=beta`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(androidGatePage);
    await androidGatePage.getByTestId('topbar-settings-btn').click();
    await androidGatePage.getByTestId('settings-tab-about').click();
    await androidGatePage.getByTestId('app-version-badge').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(
      await androidGatePage.getByTestId('release-channel-card').count(),
      0,
      'Android WebView must hide release-channel-card even with ?capy_channel=beta'
    );
    assert.equal(await androidGatePage.getByTestId('android-apk-download-link').count(), 0);
    assert.equal(await androidGatePage.getByTestId('beta-apk-download-link').count(), 0);
    await androidGatePage.goto(`${BASE_URL}/?skipTutorial=1&coop=1`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(androidGatePage);
    await androidGatePage.waitForFunction(() => (window.__capySignInCalls || 0) >= 1, undefined, { timeout: 3000 });
  });

  logE2ePass('FeatureOfferBanner 8-offer queue, ?capy_channel=beta offer isolation, #s= DoS resilience & Play Store Saves gating verified.');
}
