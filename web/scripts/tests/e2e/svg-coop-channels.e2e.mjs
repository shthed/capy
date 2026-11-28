/**
 * [E2E 13-15] Printable SVG + Sub-Tile Breadcrumbs + Co-op UNFILL_EVENT, Release Channels & Co-op WELCOME_STATE/non-destructive Replay/Reset Epoch.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createBootedContext,
  hostCoopRoom,
  joinCoopRoom,
  readTotalRemainingRegions,
  tapCanvasGrid,
  waitForPuzzleLoaded,
} from './helpers.mjs';
import { runStage15CoopWelcomeReset } from './stages/stage15-coop-welcome-reset.mjs';
import { runStage15MobileReplayDock } from './stages/stage15-mobile-replay-dock.mjs';

export async function runSvgCoopChannelsE2e(ctx) {
  const { browser, BASE_URL, attachErrorListeners, logE2eStart, logE2ePass } = ctx;
  const ownBoot = !ctx.page;
  const { context, page } = ownBoot
    ? await createBootedContext(browser, BASE_URL, {
        label: 'svg-coop',
        attachErrorListeners,
        acceptDownloads: true,
        skipTutorial: true,
        easyNoReplay: true,
        enableCoopUi: true,
        extraSettings: { showZoomButtons: true, showResetViewButton: true },
      })
    : { context: ctx.context, page: ctx.page };
  try {
    logE2eStart('Verifying Printable SVG + Save PNG export, Sub-Tile Parent Breadcrumbs (Infinite Zoom) & 2-peer Co-op UNFILL_EVENT Undo sync...');

    // 11a. TASK-4.2a: Clicking export-printable-svg-btn triggers a valid .svg download
    await page.getByTestId('topbar-coop-btn').click();
    await page.getByTestId('export-printable-svg-btn').waitFor({ state: 'visible', timeout: 3000 });
    const svgDownloadPromise = page.waitForEvent('download', { timeout: 10000 });
    await page.getByTestId('export-printable-svg-btn').click();
    const svgDownload = await svgDownloadPromise;
    assert.equal(
      svgDownload.suggestedFilename().endsWith('.svg'),
      true,
      `Expected printable coloring sheet filename to end with .svg, got ${svgDownload.suggestedFilename()}`
    );
    const svgDownloadPath = await svgDownload.path();
    assert.ok(svgDownloadPath, 'Expected Playwright download path for printable .svg');
    const downloadedSvgText = fs.readFileSync(svgDownloadPath, 'utf8');
    assert.equal(
      downloadedSvgText.includes('<svg xmlns="http://www.w3.org/2000/svg"') &&
        downloadedSvgText.includes('<path id="region-outlines"') &&
        downloadedSvgText.trim().endsWith('</svg>'),
      true,
      'Downloaded .svg file must contain valid vector <svg> coloring sheet content'
    );

    // 11a-png: Clicking export-artwork-png-btn triggers a valid full-resolution .png download + notice
    const pngExportBtn = page.getByTestId('export-artwork-png-btn');
    await pngExportBtn.waitFor({ state: 'visible', timeout: 3000 });
    const pngDownloadPromise = page.waitForEvent('download', { timeout: 10000 });
    await pngExportBtn.click();
    const pngDownload = await pngDownloadPromise;
    try {
      assert.equal(
        pngDownload.suggestedFilename().endsWith('.png'),
        true,
        `Expected colored artwork filename to end with .png, got ${pngDownload.suggestedFilename()}`
      );
      const pngDownloadPath = await pngDownload.path();
      assert.ok(pngDownloadPath, 'Expected Playwright download path for colored artwork .png');
      const downloadedPngBytes = fs.readFileSync(pngDownloadPath);
      assert.deepEqual(
        Array.from(downloadedPngBytes.subarray(0, 8)),
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        'Downloaded .png file must start with the 8-byte PNG magic signature'
      );
      assert.ok(
        downloadedPngBytes.length > 1000,
        `Expected non-trivial PNG artwork payload (> 1000 bytes), got ${downloadedPngBytes.length} bytes`
      );
    } finally {
      await pngDownload.delete().catch(() => {});
    }
    const pngNotice = page
      .getByTestId('cloud-coop-notice')
      .filter({ hasText: 'Colored artwork (.png) saved!' });
    await pngNotice.waitFor({ state: 'visible', timeout: 3000 });

    await page.keyboard.press('Escape');
    await page.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });

    // 11b. TASK-4.1a: Infinite Zoom detail sub-tile sets parentSnapshotId, renders topbar-parent-puzzle-btn,
    // restores parent puzzle & viewport on tap, and hides breadcrumb pill when parent snapshot is deleted
    const parentSnapId = await page.evaluate(() => {
      return JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}').activeSnapshotId || null;
    });
    assert.ok(parentSnapId, 'Parent puzzle must have an activeSnapshotId');

    await page.getByTestId('topbar-settings-btn').click();
    await page.getByTestId('settings-tab-create').waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('settings-tab-create').click();
    await page.getByTestId('infinite-zoom-subtile-btn').waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('infinite-zoom-subtile-btn').click();
    await page.waitForFunction(
      (prevId) => {
        const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
        return Boolean(active.activeSnapshotId && active.activeSnapshotId !== prevId);
      },
      parentSnapId,
      { timeout: 25000 }
    );
    await waitForPuzzleLoaded(page);
    const parentBreadcrumbBtn = page.getByTestId('topbar-parent-puzzle-btn');
    await parentBreadcrumbBtn.waitFor({ state: 'visible', timeout: 5000 });

    const childSnapMeta = await page.evaluate(() => {
      const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
      const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
      return snaps.find((s) => s.id === active.activeSnapshotId) || null;
    });
    assert.ok(childSnapMeta && childSnapMeta.id !== parentSnapId, 'Detail sub-tile must create a distinct child snapshot');
    assert.equal(
      childSnapMeta.parentSnapshotId,
      parentSnapId,
      'Detail sub-tile snapshot must persist parentSnapshotId pointing to parent puzzle'
    );

    // Clicking topbar-parent-puzzle-btn switches back to parent puzzle and restores its saved 2x zoom
    await parentBreadcrumbBtn.click();
    await page.waitForFunction(
      (expectedId) => {
        const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
        return active.activeSnapshotId === expectedId;
      },
      parentSnapId,
      { timeout: 15000 }
    );
    await waitForPuzzleLoaded(page);
    await parentBreadcrumbBtn.waitFor({ state: 'hidden', timeout: 3000 });
    const restoredActiveId = await page.evaluate(() => {
      return JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}').activeSnapshotId || null;
    });
    assert.equal(restoredActiveId, parentSnapId, 'Clicking topbar-parent-puzzle-btn must restore parent snapshot');
    assert.equal(
      await parentBreadcrumbBtn.count(),
      0,
      'Parent puzzle without parentSnapshotId must not show topbar-parent-puzzle-btn'
    );

    // Reload child sub-tile, delete parent snapshot, and verify dangling breadcrumb pill hides gracefully
    await page.getByTestId('topbar-coop-btn').click();
    await page.getByTestId(`save-card-${childSnapMeta.id}`).waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId(`save-card-${childSnapMeta.id}`).click();
    await page.getByTestId('save-action-load').waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('save-action-load').click();
    await page.waitForFunction(
      (expectedId) => {
        const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
        return active.activeSnapshotId === expectedId;
      },
      childSnapMeta.id,
      { timeout: 15000 }
    );
    await waitForPuzzleLoaded(page);
    await parentBreadcrumbBtn.waitFor({ state: 'visible', timeout: 5000 });

    await page.getByTestId('topbar-coop-btn').click();
    await page.getByTestId(`save-card-${parentSnapId}`).waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId(`save-card-${parentSnapId}`).click();
    await page.getByTestId('save-action-delete').waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('save-action-delete').click();
    await page.getByTestId('save-action-confirm-delete').waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('save-action-confirm-delete').click();
    await page.getByTestId(`save-card-${parentSnapId}`).waitFor({ state: 'hidden', timeout: 3000 });
    await page.keyboard.press('Escape');
    await page.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });
    assert.equal(
      await parentBreadcrumbBtn.count(),
      0,
      'Deleting parent snapshot must immediately hide dangling topbar-parent-puzzle-btn'
    );

    // 11c. TASK-4.3a: 2-peer BroadcastChannel Co-op UNFILL_EVENT Undo synchronization
    // Load a pre-baked built-in sample save with unfilled regions so both peers share identical puzzle geometry instantly
    const coopSampleId = await page.evaluate(() => {
      const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
      const candidate = snaps.find((s) => s.id.startsWith('sample-') && s.filledCount < s.totalCount) || snaps.find((s) => s.id.startsWith('sample-'));
      return candidate ? candidate.id : null;
    });
    assert.ok(coopSampleId, 'Expected a pre-baked sample-* snapshot in capy_snapshots_v8');
    await page.getByTestId('topbar-coop-btn').click();
    await page.getByTestId(`save-card-${coopSampleId}`).waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId(`save-card-${coopSampleId}`).click();
    await page.getByTestId('save-action-load').waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('save-action-load').click();
    await page.waitForFunction(
      (expectedId) => {
        const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
        return active.activeSnapshotId === expectedId;
      },
      coopSampleId,
      { timeout: 15000 }
    );
    await waitForPuzzleLoaded(page);
    if (await page.$('[data-testid="replay-exit-btn"]')) {
      await page.locator('[data-testid="replay-exit-btn"]').click();
      await page.getByTestId('replay-controls-window').waitFor({ state: 'hidden', timeout: 3000 });
    }

    // Ensure Enable Undo Action is ON and Free Colour Mode is OFF on Peer A
    await page.getByTestId('topbar-settings-btn').click();
    await page.getByTestId('settings-tab-settings').waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('settings-tab-settings').click();
    const currentSettings11c = await page.evaluate(() => {
      return JSON.parse(localStorage.getItem('capy_user_settings_v8') || '{}');
    });
    if (currentSettings11c.isFreeColorMode) {
      await page.getByTestId('setting-free-color-mode').click();
    }
    if (!currentSettings11c.enableUndo) {
      await page.getByTestId('setting-enable-undo').click();
    }
    await page.keyboard.press('Escape');
    await page.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });
    await page.getByTestId('undo-btn').waitFor({ state: 'visible', timeout: 5000 });

    // Host Co-op room on Peer A and join on Peer B
    const undoRoomCode = await hostCoopRoom(page);

    const peerB = await context.newPage();
    attachErrorListeners(peerB, 'peerB-unfill');
    await peerB.goto(`${BASE_URL}/?coop=1`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(peerB);
    if (await peerB.$('[data-testid="replay-exit-btn"]')) {
      await peerB.locator('[data-testid="replay-exit-btn"]').click();
      await peerB.getByTestId('replay-controls-window').waitFor({ state: 'hidden', timeout: 3000 });
    }
    await joinCoopRoom(peerB, undoRoomCode);

    const remainingBeforeA = await readTotalRemainingRegions(page);
    const remainingBeforeB = await readTotalRemainingRegions(peerB);
    assert.equal(remainingBeforeB, remainingBeforeA, 'Peers A and B must start with identical remaining region counts');
    assert.ok(remainingBeforeA > 0, 'Active sample puzzle must have unfilled regions before Co-op undo test');

    // Fill regions on Peer A and verify Peer B's remaining region count decrements
    await tapCanvasGrid(page, 0.45, 10, 35);
    const filled11cAfterFillA = Number(
      await page.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')
    );
    await peerB.waitForFunction(
      (expectedCount) =>
        Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count')) ===
        expectedCount,
      filled11cAfterFillA,
      { timeout: 5000 }
    );
    const remainingAfterFillA = await readTotalRemainingRegions(page);
    const remainingAfterFillB = await readTotalRemainingRegions(peerB);
    assert.ok(
      remainingAfterFillA < remainingBeforeA,
      `Expected Peer A canvas taps to fill >= 1 region (${remainingBeforeA} -> ${remainingAfterFillA})`
    );
    assert.equal(
      remainingAfterFillB,
      remainingAfterFillA,
      'Peer B remaining region count must decrement in real time when Peer A fills regions'
    );

    // Click Undo (undo-btn) on Peer A and verify Peer B's unfilled region count increments by +1 via UNFILL_EVENT
    await page.getByTestId('undo-btn').click();
    await page.waitForFunction(
      (expectedCount) =>
        Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count')) ===
        expectedCount,
      filled11cAfterFillA - 1,
      { timeout: 3000 }
    );
    await peerB.waitForFunction(
      (expectedCount) =>
        Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count')) ===
        expectedCount,
      filled11cAfterFillA - 1,
      { timeout: 5000 }
    );
    const remainingAfterUndoA = await readTotalRemainingRegions(page);
    const remainingAfterUndoB = await readTotalRemainingRegions(peerB);
    assert.equal(
      remainingAfterUndoA,
      remainingAfterFillA + 1,
      `Expected Peer A undo-btn click to unfill 1 region (${remainingAfterFillA} -> ${remainingAfterUndoA})`
    );
    assert.equal(
      remainingAfterUndoB,
      remainingAfterUndoA,
      'Peer B must revert the undone region back to unfilled (0) cleanly via UNFILL_EVENT'
    );

    await peerB.close();
    await page.getByTestId('topbar-coop-btn').click();
    await page.getByTestId('leave-coop-room-btn').waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('leave-coop-room-btn').click();
    await page.getByTestId('active-coop-room-code').waitFor({ state: 'hidden', timeout: 3000 });
    await page.keyboard.press('Escape');
    await page.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });
    logE2ePass('Printable SVG + Save PNG download, Sub-Tile Parent Breadcrumbs + parent delete cleanup, and 2-peer Co-op UNFILL_EVENT Undo sync verified.');

    // -------------------------------------------------------------------------

    logE2eStart('Verifying Release Channel switcher card, Beta APK link & BETA HUD pill...');
    assert.equal(
      await page.getByTestId('topbar-channel-badge').count(),
      0,
      'Default Stable/Dev root view must not display topbar-channel-badge clutter'
    );
    await page.getByTestId('topbar-settings-btn').click();
    await page.getByTestId('settings-tab-about').waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('settings-tab-about').click();
    const channelCard = page.getByTestId('release-channel-card');
    await channelCard.waitFor({ state: 'visible', timeout: 3000 });
    await channelCard.scrollIntoViewIfNeeded();
    assert.equal(await channelCard.isVisible(), true, 'release-channel-card must be visible in About tab');
    assert.equal(
      await page.getByTestId('toggle-beta-channel-btn').getAttribute('href'),
      'https://shthed.github.io/capy/beta/',
      'Default channel switcher must link to Beta Web URL'
    );
    assert.equal(
      await page.getByTestId('beta-apk-download-link').getAttribute('href'),
      'https://shthed.github.io/capy/beta/capy.apk',
      'Beta Android APK link must point to /capy/beta/capy.apk'
    );
    await page.keyboard.press('Escape');
    await page.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });

    const betaPage = await context.newPage();
    attachErrorListeners(betaPage, 'betaPage');
    await betaPage.goto(`${BASE_URL}/?capy_channel=beta`, { waitUntil: 'domcontentloaded' });
    await betaPage.locator('canvas').first().waitFor({ state: 'visible', timeout: 15000 });
    const betaTopPill = betaPage.getByTestId('topbar-channel-badge');
    await betaTopPill.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(
      (await betaTopPill.textContent())?.trim(),
      'BETA',
      'Beta channel view must render BETA pill in GameTopBar'
    );
    await betaTopPill.click();
    const betaCard = betaPage.getByTestId('release-channel-card');
    await betaCard.waitFor({ state: 'visible', timeout: 3000 });
    await betaCard.scrollIntoViewIfNeeded();
    assert.equal(
      await betaCard.getAttribute('data-channel'),
      'beta',
      'Clicking topbar-channel-badge must open About tab with data-channel="beta"'
    );
    assert.equal(
      await betaPage.getByTestId('toggle-beta-channel-btn').getAttribute('href'),
      'https://shthed.github.io/capy/',
      'Beta channel switcher must offer 1-tap Return to Stable Release link'
    );
    await betaPage.close();
    logE2ePass('Release Channel switcher card, Beta APK link, and BETA HUD pill verified.');

    // -------------------------------------------------------------------------
    // 15. Co-op Welcome Persistence, Non-Destructive Replay Scrubbing, Reset Epoch & Mobile Replay Controls
    // -------------------------------------------------------------------------
    logE2eStart('Verifying Co-op WELCOME_STATE reload persistence, non-destructive Replay scrubbing, Reset Epoch & Mobile Replay Controls...');
    await runStage15CoopWelcomeReset({ context, page, BASE_URL, attachErrorListeners });
    await runStage15MobileReplayDock({ page });
    logE2ePass('360px mobile ReplayControls fit, save-load replayLoop reset & auto-resume, Co-op WELCOME_STATE persistence, non-destructive Replay exit preservation, and CRDT resetEpoch verified.');
  } finally {
    if (ownBoot) await context.close();
  }
}
