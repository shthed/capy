/**
 * [E2E 16-21] 360x780 mobile layout/bounds, viewport-save races, BETA pill, malformed .capy/#s=/ErrorBoundary/DPR, StorageNamespace & IDB quota durability.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createBootedContext,
  getStableBoundingBox,
  hostCoopRoom,
  joinCoopRoom,
  tapCanvasGrid,
  waitForAnimationFrames,
  waitForCondition,
  waitForPuzzleLoaded,
  withContext,
} from './helpers.mjs';
import { startMockCoopWsRelay } from './ws-relay-mock.mjs';
import { runStage16MobileTopbarModals } from './stages/stage16-mobile-topbar-modals.mjs';
import { runStage17ViewportRaces } from './stages/stage17-viewport-races.mjs';

export async function runMobileLayoutE2e(ctx) {
  const { browser, BASE_URL, attachErrorListeners, logE2eStart, logE2ePass } = ctx;
  await runStage16MobileTopbarModals(ctx);
  await runStage17ViewportRaces(ctx);

    // -------------------------------------------------------------------------
    // 18. Mobile (360x780) BETA Pill Containment in Normal & Large Text Modes
    // -------------------------------------------------------------------------
    logE2eStart('Verifying 360x780 ?capy_channel=beta BETA pill containment in Normal & Large Text modes...');
    await withContext(browser, { viewport: { width: 360, height: 780 }, hasTouch: true }, async (mobileBetaContext) => {
      const mobileBetaPage = await mobileBetaContext.newPage();
      attachErrorListeners(mobileBetaPage, 'mobileBetaPage');
      await mobileBetaPage.goto(`${BASE_URL}/?capy_channel=beta&skipTutorial=1`, { waitUntil: 'domcontentloaded' });
      await waitForPuzzleLoaded(mobileBetaPage);
      await mobileBetaPage.getByTestId('topbar-channel-badge').waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(
        (await mobileBetaPage.getByTestId('topbar-channel-badge').innerText()).trim().toUpperCase(),
        'BETA',
        'Expected ?capy_channel=beta to render BETA badge'
      );
      const betaNormalScrollCheck = await mobileBetaPage.getByTestId('topbar-left-lane').evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      const betaNormalLaneBox = await mobileBetaPage.getByTestId('topbar-left-lane').boundingBox();
      const betaNormalChannelBox = await mobileBetaPage.getByTestId('topbar-channel-badge').boundingBox();
      assert.equal(
        betaNormalScrollCheck.scrollWidth <= betaNormalScrollCheck.clientWidth &&
          betaNormalChannelBox.x + betaNormalChannelBox.width <= betaNormalLaneBox.x + betaNormalLaneBox.width + 1,
        true,
        `Normal BETA badge must fit cleanly inside topbar-left-lane at 360x780 (${JSON.stringify({ betaNormalScrollCheck, betaNormalChannelBox, betaNormalLaneBox })})`
      );
      await mobileBetaPage.getByTestId('topbar-settings-btn').click();
      await mobileBetaPage.getByTestId('settings-tab-settings').waitFor({ state: 'visible', timeout: 3000 });
      await mobileBetaPage.getByTestId('settings-tab-settings').click();
      await mobileBetaPage.getByTestId('setting-large-text').waitFor({ state: 'visible', timeout: 3000 });
      await mobileBetaPage.getByTestId('setting-large-text').click();
      await mobileBetaPage.waitForFunction(
        () => document.documentElement.dataset.largeText === 'true',
        undefined,
        { timeout: 3000 }
      );
      await mobileBetaPage.getByTestId('settings-modal-close').click();
      await mobileBetaPage.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });
      const [betaLargeLaneBox, betaLargeChannelBox] = await Promise.all([
        getStableBoundingBox(mobileBetaPage.getByTestId('topbar-left-lane')),
        getStableBoundingBox(mobileBetaPage.getByTestId('topbar-channel-badge')),
      ]);
      const betaLargeScrollCheck = await mobileBetaPage.getByTestId('topbar-left-lane').evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      assert.ok(betaLargeLaneBox && betaLargeChannelBox);
      assert.equal(
        betaLargeScrollCheck.scrollWidth <= betaLargeScrollCheck.clientWidth &&
          betaLargeChannelBox.x + betaLargeChannelBox.width <= betaLargeLaneBox.x + betaLargeLaneBox.width + 1,
        true,
        `Large Text BETA badge must fit cleanly inside topbar-left-lane at 360x780 (${JSON.stringify({ betaLargeScrollCheck, betaLargeChannelBox, betaLargeLaneBox })})`
      );
    });

    // Tier 3 Foldable & Multi-Window Live-Resize Continuity (10:16 <-> 1:1 <-> 4:3 <-> 360x540 split-screen)
    const foldableContext = await createBootedContext(browser, BASE_URL, {
      label: 'foldablePage',
      attachErrorListeners,
      viewport: { width: 400, height: 640 },
      hasTouch: true,
      skipTutorial: true,
      easyNoReplay: true,
    });
    try {
    const foldablePage = foldableContext.page;
    await foldablePage.evaluate(() => {
      window.__capyFoldContinuityMarker = 'alive-across-fold';
    });

    const readTotalRemainingRegions = async (pg) =>
      pg.evaluate(() => {
        const swatches = Array.from(document.querySelectorAll('[data-testid^="palette-swatch-"]'));
        return swatches.reduce((sum, el) => {
          const badge = el.querySelector('span:last-child');
          const n = Number.parseInt(badge?.textContent?.trim() || '0', 10);
          return sum + (Number.isFinite(n) ? n : 0);
        }, 0);
      });

    const assertAdaptiveViewportHealthy = async (pg, label, expectedW, expectedH) => {
      await waitForAnimationFrames(pg, 3);
      const marker = await pg.evaluate(() => window.__capyFoldContinuityMarker);
      assert.equal(marker, 'alive-across-fold', `${label}: page must not reload during fold/resize`);

      const metrics = await pg.evaluate(() => {
        const left = document.querySelector('[data-testid="topbar-left-lane"]')?.getBoundingClientRect();
        const right = document.querySelector('[data-testid="topbar-right-lane"]')?.getBoundingClientRect();
        const dock = document.querySelector('[data-testid="palette-dock"]')?.getBoundingClientRect();
        const canvas = document.querySelector('canvas')?.getBoundingClientRect();
        return {
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          docOverflow: document.documentElement.scrollWidth - window.innerWidth,
          left: left ? { x: left.x, right: left.right, bottom: left.bottom } : null,
          right: right ? { x: right.x, right: right.right, bottom: right.bottom } : null,
          dock: dock ? { x: dock.x, right: dock.right, top: dock.top, bottom: dock.bottom } : null,
          canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
        };
      });
      assert.equal(metrics.innerWidth, expectedW, `${label}: expected viewport width ${expectedW}`);
      assert.equal(metrics.innerHeight, expectedH, `${label}: expected viewport height ${expectedH}`);
      assert.equal(
        metrics.docOverflow <= 0,
        true,
        `${label}: expected zero horizontal document overflow (got ${metrics.docOverflow})`
      );
      assert.ok(metrics.left && metrics.right && metrics.dock && metrics.canvas, `${label}: HUD & canvas must remain visible`);
      assert.equal(
        metrics.left.right <= metrics.right.x + 1 && metrics.right.right <= expectedW + 1,
        true,
        `${label}: GameTopBar lanes must not overlap or clip (${JSON.stringify(metrics)})`
      );
      assert.equal(
        metrics.dock.x >= -1 && metrics.dock.right <= expectedW + 1 && metrics.dock.bottom <= expectedH + 1,
        true,
        `${label}: PaletteDock must remain unobstructed inside viewport (${JSON.stringify(metrics)})`
      );
      assert.equal(
        metrics.canvas.width >= expectedW - 2 && metrics.canvas.height >= expectedH - 2,
        true,
        `${label}: Canvas must fill full display area without letterboxing (${JSON.stringify(metrics.canvas)})`
      );
    };

    await assertAdaptiveViewportHealthy(foldablePage, '10:16 folded outer (400x640)', 400, 640);
    const initialRemaining = await readTotalRemainingRegions(foldablePage);
    assert.ok(initialRemaining > 0, 'Expected unpainted regions at foldable boot');
    await tapCanvasGrid(foldablePage, 0.28, 12, 25);
    const afterOuterPaint = await readTotalRemainingRegions(foldablePage);
    assert.equal(
      afterOuterPaint < initialRemaining,
      true,
      `Expected tapping canvas on 10:16 outer screen to color regions (${afterOuterPaint} < ${initialRemaining})`
    );

    // Unfold to 1:1 inner display (768x768)
    await foldablePage.setViewportSize({ width: 768, height: 768 });
    await assertAdaptiveViewportHealthy(foldablePage, '1:1 unfolded inner (768x768)', 768, 768);
    assert.equal(
      await readTotalRemainingRegions(foldablePage),
      afterOuterPaint,
      'Unfolding to 1:1 inner display must preserve painted progress exactly'
    );
    await tapCanvasGrid(foldablePage, 0.36, 12, 25);
    const afterSquarePaint = await readTotalRemainingRegions(foldablePage);
    assert.equal(
      afterSquarePaint < afterOuterPaint,
      true,
      `Expected live canvas tap alignment after unfolding to 1:1 (${afterSquarePaint} < ${afterOuterPaint})`
    );

    // Resize to 4:3 unfolded inner display (960x720) & verify modal fit
    await foldablePage.setViewportSize({ width: 960, height: 720 });
    await assertAdaptiveViewportHealthy(foldablePage, '4:3 unfolded inner (960x720)', 960, 720);
    assert.equal(
      await readTotalRemainingRegions(foldablePage),
      afterSquarePaint,
      'Resizing to 4:3 inner display must preserve painted progress exactly'
    );
    await foldablePage.getByTestId('topbar-settings-btn').click();
    await foldablePage.getByTestId('settings-modal-close').waitFor({ state: 'visible', timeout: 3000 });
    const modalFit43 = await foldablePage.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      if (!dialog) return null;
      const r = dialog.getBoundingClientRect();
      return {
        x: r.x,
        right: r.right,
        y: r.y,
        bottom: r.bottom,
        docOverflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    assert.ok(modalFit43, 'Expected Settings dialog on 4:3 unfolded inner display');
    assert.equal(
      modalFit43.x >= 0 && modalFit43.right <= 961 && modalFit43.bottom <= 721 && modalFit43.docOverflow <= 0,
      true,
      `Settings modal must fit cleanly inside 4:3 unfolded display (${JSON.stringify(modalFit43)})`
    );
    await foldablePage.getByTestId('settings-modal-close').click();
    await foldablePage.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });

    // Fold back to 10:16 outer (400x640) and narrow split-screen multi-window (360x540)
    await foldablePage.setViewportSize({ width: 400, height: 640 });
    await assertAdaptiveViewportHealthy(foldablePage, '10:16 refolded outer (400x640)', 400, 640);
    await foldablePage.setViewportSize({ width: 360, height: 540 });
    await assertAdaptiveViewportHealthy(foldablePage, 'Multi-window split-screen (360x540)', 360, 540);
    assert.equal(
      await readTotalRemainingRegions(foldablePage),
      afterSquarePaint,
      'Folding back and entering multi-window split-screen must preserve painted progress'
    );

    } finally {
      await foldableContext.context.close().catch(() => {});
    }
    logE2ePass('360x780 BETA channel pill containment & Tier 3 foldable/multi-window live-resize continuity verified.');
}

export async function runResilienceIsolationE2e(ctx) {
  const { browser, BASE_URL, projectRoot, attachErrorListeners, logE2eStart, logE2ePass } = ctx;
  const ownBoot = !ctx.page;
  const { context, page } = ownBoot
    ? await createBootedContext(browser, BASE_URL, {
        label: 'resilience',
        attachErrorListeners,
        skipTutorial: true,
      })
    : { context: ctx.context, page: ctx.page };
  try {
    // -------------------------------------------------------------------------
    // 19. Atomic Malformed Import Notice, Sample Ordering, Zero-Snapshot Recovery & Fractional DPR
    // -------------------------------------------------------------------------
    logE2eStart('Verifying atomic malformed .capy import notice, sample_saves ordering, zero-snapshot recovery, corrupt #s= deep link & fractional DPR...');
    const m3Page = await context.newPage();
    attachErrorListeners(m3Page, 'm3Page');
    // Force a fractional devicePixelRatio (1.25) to verify PuzzleCanvas backing store rounds cleanly without drift
    await m3Page.addInitScript(() => {
      localStorage.removeItem('capy_dev_cloud_coop_ui');
      Object.defineProperty(window, 'devicePixelRatio', { get: () => 1.25, configurable: true });
      window.__capyAlertCalls = 0;
      window.alert = () => {
        window.__capyAlertCalls += 1;
      };
    });
    await m3Page.setViewportSize({ width: 540, height: 420 });
    await m3Page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(m3Page);

    const fractionalDprCheck = await m3Page.evaluate(() => {
      const c = document.querySelector('canvas');
      return {
        clientWidth: c ? c.clientWidth : 0,
        canvasWidth: c ? c.width : 0,
        expectedWidth: c ? Math.round(c.clientWidth * 1.25) : 0,
      };
    });
    assert.equal(
      fractionalDprCheck.canvasWidth,
      fractionalDprCheck.expectedWidth,
      `Expected fractional 1.25x DPR canvas.width=${fractionalDprCheck.expectedWidth}, got ${fractionalDprCheck.canvasWidth}`
    );

    // Seed a custom user save, then trigger import of malformed .capy JSON -> must show inline notice without alert() or partial state
    await m3Page.getByTestId('topbar-saves-btn').click();
    await m3Page.getByTestId('import-save-btn').waitFor({ state: 'visible', timeout: 5000 });
    const preBadImportSnapCount = await m3Page.evaluate(
      () => JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]').length
    );
    const badJsonPath = path.join(os.tmpdir(), `capy_malformed_test_${process.pid}.json`);
    fs.writeFileSync(
      badJsonPath,
      JSON.stringify({
        format: 'capy-single-save',
        snapshot: { id: 'corrupt_snap_1', title: 'Corrupt Save' },
        puzzle: { width: -5, height: 10, palette: [], regions: [] },
      }),
      'utf8'
    );
    try {
      await m3Page.locator('input[type="file"][accept*=".capy"]').setInputFiles(badJsonPath);
      await m3Page.getByTestId('saves-import-notice').waitFor({ state: 'visible', timeout: 5000 });
    } finally {
      fs.rmSync(badJsonPath, { force: true });
    }
    assert.equal(
      await m3Page.getByTestId('saves-import-notice').getAttribute('role'),
      'alert',
      'Malformed save import must display inline role="alert" banner'
    );
    const [m3ActionBox, m3NoticeBox, m3ShareBox] = await Promise.all([
      m3Page.getByTestId('selected-save-action-bar').boundingBox(),
      m3Page.getByTestId('saves-import-notice').boundingBox(),
      m3Page.getByTestId('saves-share-print-bar').boundingBox(),
    ]);
    assert.ok(m3ActionBox && m3NoticeBox && m3ShareBox);
    assert.equal(
      m3ActionBox.y + m3ActionBox.height <= m3NoticeBox.y + 1 &&
        m3NoticeBox.y + m3NoticeBox.height <= m3ShareBox.y + 1,
      true,
      `saves-import-notice (${m3NoticeBox.y}..${m3NoticeBox.y + m3NoticeBox.height}) must appear between selected-save-action-bar (${m3ActionBox.y + m3ActionBox.height}) and saves-share-print-bar (${m3ShareBox.y})`
    );
    assert.equal(
      await m3Page.evaluate(() => window.__capyAlertCalls),
      0,
      'Malformed save import must never call blocking window.alert()'
    );
    assert.equal(
      await m3Page.evaluate(() => JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]').length),
      preBadImportSnapCount,
      'Malformed save import must leave zero partial snapshots in localStorage'
    );

    // Delete all saves -> must clear active session cleanly and auto-regenerate Capy Forest with zero broken thumbnails
    await m3Page.getByRole('button', { name: 'Delete All Saves' }).click();
    await m3Page.getByRole('button', { name: 'Yes, Delete All' }).click();
    await m3Page.waitForFunction(
      () => {
        const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
        return snaps.length === 1 && snaps[0].title === 'Capy Forest' && snaps[0].totalCount > 0;
      },
      null,
      { timeout: 15000 }
    );
    await m3Page.waitForFunction(
      () => {
        const imgs = Array.from(document.querySelectorAll('img'));
        return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
      },
      null,
      { timeout: 5000 }
    );

    // Verify sample_saves.capy bootstrap import does not shadow existing custom user saves
    const sampleOrderCheck = await m3Page.evaluate(async () => {
      const customTs = Date.now() - 60_000;
      const customSave = {
        id: 'custom_user_save_check',
        title: 'Custom User Art',
        timestamp: customTs,
        lastOpened: customTs,
        filledCount: 2,
        totalCount: 10,
        filledRegionIds: [1, 2],
        isAutoSample: false,
      };
      window.capyStorage.saveSnapshots([customSave]);
      const resp = await fetch('./assets/sample_saves.capy');
      const buf = await resp.arrayBuffer();
      await window.capyStorage.importSnapshotData(buf, { refreshTimestamps: true });
      const after = window.capyStorage.loadSnapshots();
      const samples = after.filter((s) => s.isAutoSample);
      return {
        firstId: after[0]?.id,
        sampleCount: samples.length,
        allSamplesOlder: samples.every((s) => s.lastOpened < customTs && s.timestamp < customTs),
      };
    });
    assert.equal(sampleOrderCheck.firstId, 'custom_user_save_check', 'Custom user save must remain first');
    assert.equal(sampleOrderCheck.sampleCount >= 4, true, 'All sample_saves.capy entries must import');
    assert.equal(sampleOrderCheck.allSamplesOlder, true, 'Auto-sample timestamps must stay strictly older than custom saves');

    // Corrupt #s= deep-link with valid ?room= must join room and strip invalid #s= hash without throwing
    await m3Page.goto(`${BASE_URL}/?room=ABCD23#s=invalid_corrupt_token`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(m3Page);
    await m3Page.waitForFunction(
      () => !window.location.hash.includes('s='),
      null,
      { timeout: 5000 }
    );
    const m3RoomTitle = await m3Page.getByTestId('topbar-coop-btn').getAttribute('title');
    assert.equal(
      Boolean(m3RoomTitle && m3RoomTitle.includes('ABCD23')),
      true,
      `Expected ?room=ABCD23 to remain joined even when #s= token is invalid, got ${m3RoomTitle}`
    );

    await m3Page.close();

    // ErrorBoundary recovery, non-destructive backup download & non-debug suppression
    await withContext(browser, { viewport: { width: 1280, height: 860 } }, async (nonDebugEbCtx) => {
      const nonDebugEbPage = await nonDebugEbCtx.newPage();
      attachErrorListeners(nonDebugEbPage, 'nonDebugEbPage');
      await nonDebugEbPage.goto(`${BASE_URL}/?skipTutorial=1&capy_test_crash=1`, {
        waitUntil: 'domcontentloaded',
      });
      await waitForPuzzleLoaded(nonDebugEbPage);
      assert.equal(
        await nonDebugEbPage.getByTestId('app-error-boundary').count(),
        0,
        'Non-debug browser must ignore ?capy_test_crash=1 instead of crashing'
      );
      await nonDebugEbPage.close();
    });

    const ebPage = await context.newPage();
    await ebPage.goto(`${BASE_URL}/?skipTutorial=1`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(ebPage);
    await ebPage.evaluate(() => {
      const snaps = window.capyStorage.loadSnapshots();
      snaps.unshift({
        id: 'eb_preserved_save',
        title: 'EB Preserved Puzzle',
        totalRegions: 10,
        filledCount: 3,
        filledRegionIds: [1, 2, 3],
        timestamp: Date.now(),
        lastOpened: Date.now(),
        isCustom: true,
        isAutoSample: false,
        algorithm: 'CLASSIC',
        resetEpoch: 0,
      });
      window.capyStorage.saveSnapshots(snaps);
    });

    await ebPage.goto(`${BASE_URL}/?skipTutorial=1&capy_debug=1&capy_test_crash=1`, {
      waitUntil: 'domcontentloaded',
    });
    await ebPage.getByTestId('app-error-boundary').waitFor({ state: 'visible', timeout: 5000 });
    const ebMsg = await ebPage.getByTestId('error-boundary-message').innerText();
    assert.equal(
      ebMsg.includes('Debug ErrorBoundary trigger'),
      true,
      `Expected Debug ErrorBoundary trigger message, got: ${ebMsg}`
    );

    const [ebDownload] = await Promise.all([
      ebPage.waitForEvent('download', { timeout: 5000 }),
      ebPage.getByTestId('error-boundary-export-btn').click(),
    ]);
    assert.equal(
      ebDownload.suggestedFilename().endsWith('.capy') || ebDownload.suggestedFilename().endsWith('.json'),
      true,
      `Unexpected emergency backup filename: ${ebDownload.suggestedFilename()}`
    );
    await ebPage.getByTestId('error-boundary-export-status').waitFor({ state: 'visible', timeout: 5000 });

    const preservedBeforeReset = await ebPage.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
      return raw.some((s) => s.id === 'eb_preserved_save');
    });
    assert.equal(preservedBeforeReset, true, 'ErrorBoundary state and backup export must preserve local saves');

    attachErrorListeners(ebPage, 'ebPagePostRecovery');
    await ebPage.getByTestId('error-boundary-retry-btn').click();
    await waitForPuzzleLoaded(ebPage);
    assert.equal(
      await ebPage.evaluate(() => !window.location.search.includes('capy_test_crash=1')),
      true,
      'ErrorBoundary retry must strip capy_test_crash query param before re-mounting App'
    );
    await ebPage.close();

    logE2ePass('Atomic malformed import UI, zero-snapshot Capy Forest recovery, corrupt #s= deep link, fractional DPR & ErrorBoundary verified.');

    // -------------------------------------------------------------------------
    // 20. Channel Storage Sandbox Isolation, Functional ColorPickerPopover & Local WebSocket Co-op Sync E2E
    // -------------------------------------------------------------------------
    logE2eStart('Verifying Beta/Alpha StorageNamespace isolation, ColorPickerPopover persistence & 2-context WebSocket Co-op sync...');
    await page.evaluate(() => {
      const s = window.capyStorage.loadSettings();
      s.difficulty = 'NORMAL';
      s.paletteSort = 'HUE';
      s.highlightStyle = 'CENTROID_GLOW';
      s.fatFingerAssist = false;
      s.touchReachRadiusPx = 34;
      window.capyStorage.saveSettings(s);
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(page);
    const persistedEnums = await page.evaluate(() => {
      const s = window.capyStorage.loadSettings();
      return {
        difficulty: s.difficulty,
        paletteSort: s.paletteSort,
        highlightStyle: s.highlightStyle,
        fatFingerAssist: s.fatFingerAssist,
        touchReachRadiusPx: s.touchReachRadiusPx,
      };
    });
    assert.deepEqual(persistedEnums, {
      difficulty: 'NORMAL',
      paletteSort: 'HUE',
      highlightStyle: 'CENTROID_GLOW',
      fatFingerAssist: false,
      touchReachRadiusPx: 34,
    });

    const sandboxBetaPage = await context.newPage();
    attachErrorListeners(sandboxBetaPage, 'sandboxBetaPage');
    await sandboxBetaPage.goto(`${BASE_URL}/?capy_channel=beta&skipTutorial=1`, {
      waitUntil: 'domcontentloaded',
    });
    await waitForPuzzleLoaded(sandboxBetaPage);
    await sandboxBetaPage.evaluate(() => {
      const s = window.capyStorage.loadSettings();
      s.difficulty = 'EASY';
      s.paletteSort = 'LIGHTNESS';
      window.capyStorage.saveSettings(s);
    });
    const sandboxKeys = await sandboxBetaPage.evaluate(() => ({
      betaSettingsRaw: localStorage.getItem('capy_user_settings_v8__sandbox_beta'),
      betaSnapsRaw: localStorage.getItem('capy_snapshots_v8__sandbox_beta'),
      betaActiveRaw: localStorage.getItem('capy_active_session_v8__sandbox_beta'),
      betaIdentityRaw: localStorage.getItem('capy_player_identity_v1__sandbox_beta'),
      betaTabSuffix: sessionStorage.getItem('capy_tab_peer_suffix_v1__sandbox_beta'),
      prodSettings: JSON.parse(localStorage.getItem('capy_user_settings_v8') || '{}'),
    }));
    assert.ok(sandboxKeys.betaSettingsRaw, 'Beta sandbox must persist capy_user_settings_v8__sandbox_beta');
    assert.ok(sandboxKeys.betaSnapsRaw, 'Beta sandbox must persist capy_snapshots_v8__sandbox_beta');
    assert.ok(sandboxKeys.betaActiveRaw, 'Beta sandbox must persist capy_active_session_v8__sandbox_beta');
    assert.ok(sandboxKeys.betaIdentityRaw, 'Beta sandbox must persist capy_player_identity_v1__sandbox_beta');
    assert.ok(sandboxKeys.betaTabSuffix, 'Beta sandbox must persist capy_tab_peer_suffix_v1__sandbox_beta');
    assert.equal(
      sandboxKeys.prodSettings.difficulty,
      'NORMAL',
      'Beta sandbox mutations must never overwrite Production capy_user_settings_v8.difficulty'
    );
    assert.equal(
      sandboxKeys.prodSettings.paletteSort,
      'HUE',
      'Beta sandbox mutations must never overwrite Production capy_user_settings_v8.paletteSort'
    );

    // Check Release Channel card mentions isolated sandbox
    await sandboxBetaPage.getByTestId('topbar-channel-badge').click();
    await sandboxBetaPage.getByTestId('release-channel-card').waitFor({ state: 'visible', timeout: 5000 });
    const betaChannelCopy = await sandboxBetaPage.getByTestId('release-channel-card').innerText();
    assert.equal(
      betaChannelCopy.toLowerCase().includes('isolated'),
      true,
      'Release Channel card must explain isolated channel sandbox'
    );
    await sandboxBetaPage.close();

    // Block 3: Functional ColorPickerPopover custom swatch editing, Add to Palette, Palette Themes & reload persistence
    {
      const pickerBoot = await createBootedContext(browser, BASE_URL, {
        label: 'color-picker',
        attachErrorListeners,
        skipTutorial: true,
        easyNoReplay: true,
      });
      try {
        const pickerPage = pickerBoot.page;
        // Enable Custom Colors for All Puzzles via Settings Tab 1
        await pickerPage.getByTestId('topbar-settings-btn').click();
        await pickerPage.getByTestId('settings-tab-settings').waitFor({ state: 'visible', timeout: 3000 });
        await pickerPage.getByTestId('settings-tab-settings').click();
        const customColorSwitch = pickerPage.getByTestId('setting-custom-color-all');
        await customColorSwitch.scrollIntoViewIfNeeded();
        if ((await customColorSwitch.getAttribute('aria-checked')) !== 'true') {
          await customColorSwitch.click();
        }
        await pickerPage.keyboard.press('Escape');
        await pickerPage.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });

        await pickerPage.getByTestId('palette-custom-btn').waitFor({ state: 'visible', timeout: 5000 });

        // 0) Keyboard focus trap, mobile zero-scroll-jump & Escape focus restoration on ColorPickerPopover (360x780)
        const scrollBeforePicker = await pickerPage.evaluate(() => ({
          scrollY: window.scrollY,
          scrollX: window.scrollX,
        }));
        await pickerPage.getByTestId('palette-custom-btn').focus();
        await pickerPage.getByTestId('palette-custom-btn').click();
        const popover = pickerPage.getByTestId('color-picker-popover');
        await popover.waitFor({ state: 'visible', timeout: 3000 });
        assert.equal(await popover.getAttribute('role'), 'dialog');
        assert.equal(await popover.getAttribute('aria-modal'), 'true');
        assert.equal(await popover.getAttribute('aria-label'), 'Color picker');
        const initialPickerFocus = await pickerPage.evaluate(() => {
          const dialog = document.querySelector('[data-testid="color-picker-popover"]');
          const active = document.activeElement;
          return {
            scrollY: window.scrollY,
            scrollX: window.scrollX,
            focusedDialogShell: active === dialog,
            focusedTextInput: active?.tagName === 'INPUT' && active.getAttribute('type') === 'text',
          };
        });
        assert.equal(
          initialPickerFocus.scrollY,
          scrollBeforePicker.scrollY,
          `Opening ColorPickerPopover at 360x780 must not jump scrollY (${scrollBeforePicker.scrollY} -> ${initialPickerFocus.scrollY})`
        );
        assert.equal(
          initialPickerFocus.focusedDialogShell,
          true,
          'ColorPickerPopover must initially focus the dialog shell (tabIndex=-1)'
        );
        assert.equal(
          initialPickerFocus.focusedTextInput,
          false,
          'ColorPickerPopover must not auto-focus the HEX text input on open (avoids mobile keyboard popup)'
        );

        const assertPickerTabWrap = async (tabLabel) => {
          await pickerPage.evaluate(() => {
            const dialog = document.querySelector('[data-testid="color-picker-popover"]');
            if (dialog instanceof HTMLElement) dialog.focus({ preventScroll: true });
          });
          await pickerPage.keyboard.press('Tab');
          const firstFocus = await pickerPage.evaluate(() => {
            const dialog = document.querySelector('[data-testid="color-picker-popover"]');
            const active = document.activeElement;
            return {
              inside: Boolean(dialog && active && dialog.contains(active) && active !== dialog),
              text: (active?.textContent || '').trim(),
            };
          });
          assert.equal(firstFocus.inside, true, `ColorPickerPopover (${tabLabel}): Tab must focus first control inside dialog`);

          await pickerPage.keyboard.press('Shift+Tab');
          const wrappedLast = await pickerPage.evaluate(() => {
            const dialog = document.querySelector('[data-testid="color-picker-popover"]');
            const active = document.activeElement;
            return {
              inside: Boolean(dialog && active && dialog.contains(active) && active !== dialog),
              connected: Boolean(active?.isConnected),
            };
          });
          assert.equal(
            wrappedLast.inside && wrappedLast.connected,
            true,
            `ColorPickerPopover (${tabLabel}): Shift+Tab from first control must wrap inside dialog`
          );

          await pickerPage.keyboard.press('Tab');
          const wrappedBack = await pickerPage.evaluate(() => {
            const dialog = document.querySelector('[data-testid="color-picker-popover"]');
            const active = document.activeElement;
            return {
              inside: Boolean(dialog && active && dialog.contains(active) && active !== dialog),
              text: (active?.textContent || '').trim(),
            };
          });
          assert.equal(wrappedBack.inside, true, `ColorPickerPopover (${tabLabel}): Tab from last control must wrap inside dialog`);
          assert.equal(
            wrappedBack.text,
            firstFocus.text,
            `ColorPickerPopover (${tabLabel}): Tab wrap must return to first control ("${firstFocus.text}" vs "${wrappedBack.text}")`
          );
        };
        await assertPickerTabWrap('Custom Color');
        await popover.getByRole('button', { name: 'Palette Themes' }).click();
        await assertPickerTabWrap('Palette Themes');
        await popover.getByRole('button', { name: 'Custom Color' }).click();
        await pickerPage.keyboard.press('Escape');
        await popover.waitFor({ state: 'hidden', timeout: 3000 });
        const restoredPickerTrigger = await pickerPage.evaluate(
          () => document.activeElement?.getAttribute('data-testid') || ''
        );
        assert.equal(
          restoredPickerTrigger,
          'palette-custom-btn',
          `Closing ColorPickerPopover via Escape must restore focus to palette-custom-btn (got "${restoredPickerTrigger}")`
        );

        // 1) Update Swatch # via HEX edit
        await pickerPage.getByTestId('palette-custom-btn').click();
        await popover.waitFor({ state: 'visible', timeout: 3000 });
        const updateSwatchBtn = popover.getByRole('button', { name: /Update Swatch #/ });
        const updateBtnLabel = (await updateSwatchBtn.innerText()).trim();
        const swatchIdMatch = /Update Swatch #(\d+)/.exec(updateBtnLabel);
        assert.ok(swatchIdMatch, `Expected Update Swatch #<id> label, got "${updateBtnLabel}"`);
        const activeColorId = Number(swatchIdMatch[1]);
        await popover.locator('input[placeholder="#RRGGBB"]').fill('#12AB34');
        await updateSwatchBtn.click();
        await popover.waitFor({ state: 'hidden', timeout: 3000 });

        const afterUpdateCheck = await pickerPage.evaluate((colorId) => {
          const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
          const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
          const snap = snaps.find((s) => s.id === active.activeSnapshotId);
          const pal = Array.isArray(snap?.customPalette) ? snap.customPalette : [];
          const updatedColor = pal.find((c) => c.id === colorId);
          const activeSwatchEl = document.querySelector(
            'button[data-testid^="palette-swatch-"][aria-pressed="true"]'
          );
          return {
            activeSnapId: active.activeSnapshotId,
            paletteLen: pal.length,
            updatedHex: updatedColor?.hex?.toLowerCase() || null,
            computedBg: activeSwatchEl ? window.getComputedStyle(activeSwatchEl).backgroundColor : null,
          };
        }, activeColorId);
        assert.equal(afterUpdateCheck.updatedHex, '#12ab34', 'Update Swatch # must persist #12ab34 in customPalette');
        assert.equal(
          afterUpdateCheck.computedBg,
          'rgb(18, 171, 52)',
          `Updated active swatch #${activeColorId} must render rgb(18, 171, 52), got ${afterUpdateCheck.computedBg}`
        );

        // 2) Add to Palette -> verify customPalette + IDB + visibility in Free Colour Mode dock
        await pickerPage.getByTestId('palette-custom-btn').click();
        await popover.waitFor({ state: 'visible', timeout: 3000 });
        await popover.locator('input[placeholder="#RRGGBB"]').fill('#FE019A');
        await popover.getByRole('button', { name: 'Add to Palette' }).click();
        await popover.waitFor({ state: 'hidden', timeout: 3000 });

        const afterAddCheck = await pickerPage.evaluate(async (snapId) => {
          const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
          const snap = snaps.find((s) => s.id === snapId);
          const pal = Array.isArray(snap?.customPalette) ? snap.customPalette : [];
          const idbPuzzle = await window.capyStorage.loadPuzzleData(snapId);
          const addedColor = pal.find((c) => c.hex?.toLowerCase() === '#fe019a');
          return {
            paletteLen: pal.length,
            idbPaletteLen: idbPuzzle?.palette?.length || 0,
            addedId: addedColor?.id ?? null,
            hasAddedInIdb: Boolean(idbPuzzle?.palette?.some((c) => c.hex?.toLowerCase() === '#fe019a')),
          };
        }, afterUpdateCheck.activeSnapId);
        assert.equal(
          afterAddCheck.paletteLen,
          afterUpdateCheck.paletteLen + 1,
          'Add to Palette must increment customPalette length by +1'
        );
        assert.equal(afterAddCheck.hasAddedInIdb, true, 'Add to Palette must persist new swatch into IndexedDB puzzle data');
        assert.ok(afterAddCheck.addedId !== null, 'Added swatch must receive a valid palette ID');

        // Enable Free Colour Mode so the 0-region custom swatch is visible and selectable in PaletteDock
        await pickerPage.getByTestId('topbar-settings-btn').click();
        await pickerPage.getByTestId('settings-tab-settings').click();
        const freeColorSwitch = pickerPage.getByTestId('setting-free-color-mode');
        await freeColorSwitch.scrollIntoViewIfNeeded();
        if ((await freeColorSwitch.getAttribute('aria-checked')) !== 'true') {
          await freeColorSwitch.click();
        }
        await pickerPage.keyboard.press('Escape');
        await pickerPage.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });
        await pickerPage.waitForFunction(
          () =>
            Array.from(document.querySelectorAll('[data-testid="palette-dock"] button[data-testid^="palette-swatch-"]')).some(
              (btn) => window.getComputedStyle(btn).backgroundColor === 'rgb(254, 1, 154)'
            ),
          null,
          { timeout: 4000 }
        );

        // 3) Apply Palette Themes -> Neon Pop (#FF0055 on first swatch)
        await pickerPage.getByTestId('palette-custom-btn').click();
        await popover.waitFor({ state: 'visible', timeout: 3000 });
        await popover.getByRole('button', { name: 'Palette Themes' }).click();
        await popover.getByRole('button', { name: /Neon Pop/ }).click();
        await popover.waitFor({ state: 'hidden', timeout: 3000 });

        // 4) Reload and verify persistence in both capy_snapshots_v8 and window.capyStorage.loadPuzzleData()
        await pickerPage.reload({ waitUntil: 'domcontentloaded' });
        await waitForPuzzleLoaded(pickerPage);
        const postReloadPalette = await pickerPage.evaluate(async (snapId) => {
          const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
          const snap = snaps.find((s) => s.id === snapId);
          const idbPuzzle = await window.capyStorage.loadPuzzleData(snapId);
          return {
            snapFirstHex: snap?.customPalette?.[0]?.hex?.toLowerCase() || null,
            snapLen: snap?.customPalette?.length || 0,
            idbFirstHex: idbPuzzle?.palette?.[0]?.hex?.toLowerCase() || null,
            idbLen: idbPuzzle?.palette?.length || 0,
          };
        }, afterUpdateCheck.activeSnapId);
        assert.equal(postReloadPalette.snapFirstHex, '#ff0055', 'Neon Pop first hex must persist in capy_snapshots_v8 after reload');
        assert.equal(postReloadPalette.idbFirstHex, '#ff0055', 'Neon Pop first hex must persist in IDB loadPuzzleData() after reload');
        assert.equal(postReloadPalette.snapLen, afterAddCheck.paletteLen, 'Added swatch count must persist in capy_snapshots_v8 after reload');
        assert.equal(postReloadPalette.idbLen, afterAddCheck.paletteLen, 'Added swatch count must persist in IDB loadPuzzleData() after reload');
      } finally {
        await pickerBoot.context.close().catch(() => {});
      }
    }

    // Block 8: Local WebSocket Co-op sync across 2 separate BrowserContexts (zero shared BroadcastChannel!)
    {
      const relay = await startMockCoopWsRelay();
      try {
        const wsBootUrl = `${BASE_URL}/?skipTutorial=1&coop=1&capy_debug=1&capy_ws_url=${encodeURIComponent(relay.url)}`;
        const peerABoot = await createBootedContext(browser, BASE_URL, {
          label: 'ws-coop-peerA',
          attachErrorListeners,
          skipTutorial: true,
          easyNoReplay: true,
          enableCoopUi: true,
          bootUrl: wsBootUrl,
          bypassCSP: true,
        });
        try {
          const peerBBoot = await createBootedContext(browser, BASE_URL, {
            label: 'ws-coop-peerB',
            attachErrorListeners,
            skipTutorial: true,
            easyNoReplay: true,
            enableCoopUi: true,
            bootUrl: wsBootUrl,
            bypassCSP: true,
          });
          try {
            const pageA = peerABoot.page;
            const pageB = peerBBoot.page;

            // Host room on Peer A and assert WS upgrade + HELLO
            const wsRoomCode = await hostCoopRoom(pageA);
            await waitForCondition(
              () => {
                const s = relay.getStats();
                return s.upgrades >= 1 && (s.messagesByRoom[wsRoomCode] || []).includes('HELLO');
              },
              5000
            );
            const statsAfterHost = relay.getStats();
            assert.ok(
              statsAfterHost.upgrades >= 1 && (statsAfterHost.messagesByRoom[wsRoomCode] || []).includes('HELLO'),
              `Expected WS upgrade >= 1 and HELLO for room ${wsRoomCode}, got ${JSON.stringify(statsAfterHost)}`
            );

            // Paint >= 1 region on Peer A -> assert PAINT_EVENT crosses WS relay
            for (let attempt = 0; attempt < 4; attempt++) {
              const cur = Number(await pageA.getByTestId('topbar-saves-btn').getAttribute('data-filled-count'));
              if (cur >= 1) break;
              await tapCanvasGrid(pageA, 0.42 + attempt * 0.04, 10, 35);
            }
            const filledA1 = Number(await pageA.getByTestId('topbar-saves-btn').getAttribute('data-filled-count'));
            assert.ok(filledA1 >= 1, `Expected Peer A to paint >= 1 region, got ${filledA1}`);
            await waitForCondition(
              () => (relay.getStats().messagesByRoom[wsRoomCode] || []).includes('PAINT_EVENT'),
              5000
            );

            // Join wsRoomCode on Peer B (completely separate BrowserContext -> zero BroadcastChannel!)
            await joinCoopRoom(pageB, wsRoomCode, { waitForFilledCount: filledA1 });
            await waitForCondition(
              () => {
                const s = relay.getStats();
                const roomMsgs = s.messagesByRoom[wsRoomCode] || [];
                return s.upgrades >= 2 && roomMsgs.includes('WELCOME_STATE');
              },
              5000
            );
            const statsAfterJoin = relay.getStats();
            assert.ok(
              statsAfterJoin.upgrades >= 2,
              `Expected >= 2 WS upgrades for 2 separate BrowserContexts, got ${statsAfterJoin.upgrades}`
            );
            assert.equal(
              Number(await pageB.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')),
              filledA1,
              'Peer B in isolated BrowserContext must hydrate filled count over WebSocket WELCOME_STATE'
            );

            // Paint another region on Peer A -> verify live PAINT_EVENT syncs to Peer B
            for (let attempt = 0; attempt < 6; attempt++) {
              const cur = Number(await pageA.getByTestId('topbar-saves-btn').getAttribute('data-filled-count'));
              if (cur > filledA1) break;
              await tapCanvasGrid(pageA, 0.3 + attempt * 0.05, 10, 35);
            }
            const filledA2 = Number(await pageA.getByTestId('topbar-saves-btn').getAttribute('data-filled-count'));
            assert.ok(filledA2 > filledA1, `Expected Peer A filled count to increase (${filledA1} -> ${filledA2})`);
            await pageB.waitForFunction(
              (expected) =>
                Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count')) ===
                expected,
              filledA2,
              { timeout: 5000 }
            );

            // Click undo-btn on Peer A -> verify live UNFILL_EVENT crosses WS relay and decrements Peer B
            await pageA.getByTestId('undo-btn').click();
            await pageA.waitForFunction(
              (prev) =>
                Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count')) <
                prev,
              filledA2,
              { timeout: 5000 }
            );
            const filledAAfterUndo = Number(
              await pageA.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')
            );
            await waitForCondition(
              () => (relay.getStats().messagesByRoom[wsRoomCode] || []).includes('UNFILL_EVENT'),
              5000
            );
            await pageB.waitForFunction(
              (expected) =>
                Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count')) ===
                expected,
              filledAAfterUndo,
              { timeout: 5000 }
            );
            const finalRelayStats = relay.getStats();
            const finalRoomMsgs = finalRelayStats.messagesByRoom[wsRoomCode] || [];
            assert.ok(finalRoomMsgs.includes('HELLO'), 'WS relay must observe HELLO');
            assert.ok(finalRoomMsgs.includes('WELCOME_STATE'), 'WS relay must observe WELCOME_STATE');
            assert.ok(finalRoomMsgs.includes('PAINT_EVENT'), 'WS relay must observe PAINT_EVENT');
            assert.ok(finalRoomMsgs.includes('UNFILL_EVENT'), 'WS relay must observe UNFILL_EVENT');
          } finally {
            await peerBBoot.context.close().catch(() => {});
          }
        } finally {
          await peerABoot.context.close().catch(() => {});
        }
      } finally {
        await relay.close();
      }
    }

    logE2ePass('Beta StorageNamespace isolation, ColorPickerPopover persistence & 2-context WebSocket Co-op sync verified.');

    // -------------------------------------------------------------------------
    // 21. IndexedDB Preview Offload, Quota Toast & Cloud Sync Race E2E
    // -------------------------------------------------------------------------
    logE2eStart('Verifying inline IndexedDB preview offload, storage quota toast above modal & async cloud sync stroke preservation...');
    const rawSnapsBeforeReload = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]')
    );
    assert.equal(rawSnapsBeforeReload.length >= 4, true);
    assert.equal(
      rawSnapsBeforeReload.some((s) => typeof s.previewDataUrl === 'string' && s.previewDataUrl.length > 0),
      false,
      'capy_snapshots_v8 in localStorage must never inline previewDataUrl'
    );

    await page.getByTestId('topbar-saves-btn').click();
    await page.getByTestId('saves-list-section').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForFunction(
      async () => {
        const snaps = window.capyStorage?.loadSnapshots?.() || [];
        if (snaps.length === 0) return false;
        const hydrated = await window.capyStorage.hydrateSnapshotPreviews(snaps);
        return hydrated.some(
          (s) => typeof s.previewDataUrl === 'string' && s.previewDataUrl.startsWith('data:image/')
        );
      },
      null,
      { timeout: 5000 }
    );

    await page.evaluate(() => {
      const origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (typeof key === 'string' && key.includes('capy_user_settings_v8')) {
          const err = new Error('Simulated QuotaExceededError');
          err.name = 'QuotaExceededError';
          throw err;
        }
        return origSetItem.call(this, key, value);
      };
      try {
        window.capyStorage.saveSettings(window.capyStorage.loadSettings());
      } finally {
        Storage.prototype.setItem = origSetItem;
      }
    });
    const quotaToast = page.getByTestId('storage-quota-toast');
    await quotaToast.waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('storage-quota-dismiss').click();
    await quotaToast.waitFor({ state: 'hidden', timeout: 3000 });
    await page.keyboard.press('Escape');
    await page.getByTestId('saves-list-section').waitFor({ state: 'hidden', timeout: 3000 });

    await withContext(browser, { viewport: { width: 1280, height: 860 } }, async (syncRaceContext) => {
    const syncRacePage = await syncRaceContext.newPage();
    attachErrorListeners(syncRacePage, 'syncRacePage');
    let holdDriveRead = false;
    let heldReadStartedResolve = null;
    let releaseHeldRead = null;
    let heldReadStartedPromise = new Promise((resolve) => {
      heldReadStartedResolve = resolve;
    });

    await syncRacePage.route('https://www.googleapis.com/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();
      if (url.includes('/oauth2/v3/userinfo')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ sub: 'g-race-1', name: 'Race Tester', email: 'race@example.com' }),
        });
        return;
      }
      if (holdDriveRead && method === 'GET' && url.includes('/drive/v3/files')) {
        holdDriveRead = false;
        heldReadStartedResolve?.();
        await new Promise((resolve) => {
          releaseHeldRead = resolve;
        });
      }
      if (method === 'GET' && url.includes('/drive/v3/files')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ files: [] }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: 'mock-drive-file-id' }),
      });
    });

    await syncRacePage.goto(`${BASE_URL}/?skipTutorial=1&coop=1`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(syncRacePage);
    await syncRacePage.evaluate(() => {
      localStorage.setItem(
        'capy_google_oauth_token_v1',
        JSON.stringify({
          accessToken: 'mock-race-token',
          expiresAt: Date.now() + 3600 * 1000,
          sub: 'g-race-1',
          displayName: 'Race Tester',
          email: 'race@example.com',
        })
      );
      localStorage.setItem(
        'capy_player_identity_v1',
        JSON.stringify({
          playerId: 'google:g-race-1',
          displayName: 'Race Tester',
          avatarColorHex: '#fbbf24',
          provider: 'google',
          isAuthenticated: true,
          email: 'race@example.com',
        })
      );
    });
    await syncRacePage.reload({ waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(syncRacePage);

    await syncRacePage.getByTestId('topbar-coop-btn').click();
    await syncRacePage.getByTestId('reset-progress-btn').waitFor({ state: 'visible', timeout: 3000 });
    await syncRacePage.getByTestId('reset-progress-btn').click();
    await syncRacePage.waitForFunction(
      () =>
        Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count')) === 0 &&
        (JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}').filledRegionIds || []).length === 0,
      undefined,
      { timeout: 5000 }
    );
    await syncRacePage.keyboard.press('Escape');
    await syncRacePage.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});

    holdDriveRead = true;
    await syncRacePage.evaluate(() => {
      window.__capyReceiveCloudSnapshot?.(
        'capy_cloud_manifest_v2',
        JSON.stringify({ syncedAt: Date.now() })
      );
    });
    await heldReadStartedPromise;

    for (let attempt = 0; attempt < 6; attempt++) {
      const curFilled = Number(
        await syncRacePage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')
      );
      if (curFilled >= 1) break;
      await tapCanvasGrid(syncRacePage, 0.42 + attempt * 0.04, 8, 80);
    }
    const midFlightCount = Number(
      await syncRacePage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')
    );
    assert.equal(midFlightCount >= 1, true, 'Expected at least 1 mid-flight canvas stroke before releasing cloud sync');

    releaseHeldRead?.();
    // INTENTIONAL_TIMING_WINDOW: async post-sync settle window after releaseHeldRead() verifying mid-flight local stroke is preserved
    await syncRacePage.waitForTimeout(450);

    const postSyncCount = Number(
      await syncRacePage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')
    );
    const postSyncStoredLen = await syncRacePage.evaluate(() => {
      const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
      return Array.isArray(active.filledRegionIds) ? active.filledRegionIds.length : 0;
    });
    assert.equal(
      postSyncCount,
      midFlightCount,
      'Async cloud sync completion must preserve mid-flight painted regions'
    );
    assert.equal(
      postSyncStoredLen,
      midFlightCount,
      'Async cloud sync completion must preserve mid-flight filledRegionIds in capy_active_session_v8'
    );
    });
    logE2ePass('IndexedDB preview offload, storage quota toast & async cloud sync stroke preservation verified.');
  } finally {
    if (ownBoot) await context.close();
  }
}

export async function runMobileResilienceIsolationE2e(ctx) {
  await runMobileLayoutE2e(ctx);
  await runResilienceIsolationE2e(ctx);
}
