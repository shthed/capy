/**
 * [E2E Stage 17] Viewport-save flush races, anti-resurrection, blob URL revocation, async try/finally recovery & Probe 2g tap-burst non-starvation.
 */
import assert from 'node:assert/strict';
import {
  waitForAnimationFrames,
  waitForPuzzleLoaded,
  withContext,
} from '../helpers.mjs';

export async function runStage17ViewportRaces(ctx) {
  const { browser, BASE_URL, attachErrorListeners, logE2eStart, logE2ePass } = ctx;
  logE2eStart('Verifying 360x780 viewport-save races, clearActiveState/deleteSnapshot safety, blob URL revocation, error recovery & tap-burst non-starvation...');
  await withContext(browser, { viewport: { width: 360, height: 780 }, hasTouch: true }, async (viewportRaceContext) => {
    await viewportRaceContext.addInitScript(() => {
      localStorage.setItem('capy_dev_debug', '1');
    });
    const viewportRacePage = await viewportRaceContext.newPage();
    attachErrorListeners(viewportRacePage, 'viewportRacePage');
    await viewportRacePage.goto(`${BASE_URL}/?capy_channel=alpha&skipTutorial=1`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(viewportRacePage);
    const raceCanvasBox = await viewportRacePage.getByTestId('puzzle-canvas').boundingBox();
    assert.ok(raceCanvasBox, 'Expected puzzle-canvas boundingBox for viewport race test');
    await viewportRacePage.mouse.move(
      raceCanvasBox.x + raceCanvasBox.width / 2,
      raceCanvasBox.y + raceCanvasBox.height / 2
    );
    await viewportRacePage.mouse.wheel(0, -240);
    const partialRaceState = await viewportRacePage.evaluate(async () => {
      const snaps = window.capyStorage.loadSnapshots();
      const initialActive = window.capyStorage.loadActiveState();
      const targetId = initialActive?.activeSnapshotId || snaps[0]?.id;
      const puz = targetId ? await window.capyStorage.loadPuzzleData(targetId) : null;
      if (!targetId || !puz || puz.regions.length < 2) return null;
      const allIds = puz.regions.map((r) => r.id);
      const partialIds = allIds.slice(0, 2);
      const freshActive = window.capyStorage.loadActiveState();
      window.capyStorage.updateSnapshotProgress(targetId, partialIds.length, puz.regions.length, partialIds);
      window.capyStorage.saveActiveState({
        ...(freshActive || {}),
        activeSnapshotId: targetId,
        filledRegionIds: partialIds,
      });
      return { targetId, partialCount: partialIds.length, totalCount: puz.regions.length, allIds };
    });
    assert.ok(partialRaceState && partialRaceState.partialCount === 2, 'Expected partial race state setup');
    // INTENTIONAL_TIMING_WINDOW: negative-absence guard past 350ms viewport-save debounce (stale timer must not overwrite partial state)
    await viewportRacePage.waitForTimeout(450);
    const afterTimerState = await viewportRacePage.evaluate(() => window.capyStorage.loadActiveState());
    assert.equal(
      afterTimerState?.filledRegionIds?.length,
      partialRaceState.partialCount,
      'Debounced viewportSaveTimer must preserve activeState filledRegionIds'
    );
    assert.equal(
      (afterTimerState?.zoomScale ?? 1) > 1.05,
      true,
      `Debounced viewportSaveTimer must persist zoomed scale (got ${afterTimerState?.zoomScale})`
    );

    // Trigger second zoom, wait for React useEffect to arm the 350ms viewportSaveTimer, synchronously write 100% completion (zero async IDB gap), and reload immediately so beforeunload flush fires while timer is pending
    const prevZoomBeforeSecondWheel = afterTimerState?.zoomScale ?? 1;
    await viewportRacePage.mouse.wheel(0, -240);
    await waitForAnimationFrames(viewportRacePage, 2);
    await viewportRacePage.evaluate(({ targetId, allIds }) => {
      const freshActive = window.capyStorage.loadActiveState();
      window.capyStorage.updateSnapshotProgress(targetId, allIds.length, allIds.length, allIds);
      window.capyStorage.saveActiveState({
        ...(freshActive || {}),
        activeSnapshotId: targetId,
        filledRegionIds: allIds,
      });
    }, partialRaceState);
    await viewportRacePage.reload({ waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(viewportRacePage);
    if (await viewportRacePage.getByTestId('replay-exit-btn').isVisible()) {
      await viewportRacePage.getByTestId('replay-exit-btn').click();
    }
    const afterReloadState = await viewportRacePage.evaluate(() => window.capyStorage.loadActiveState());
    assert.equal(
      afterReloadState?.filledRegionIds?.length,
      partialRaceState.totalCount,
      'beforeunload flushPendingViewportSave must preserve 100% filledRegionIds'
    );
    assert.equal(
      (afterReloadState?.zoomScale ?? 1) > prevZoomBeforeSecondWheel,
      true,
      `beforeunload flushPendingViewportSave must persist latest zoomScale (got ${afterReloadState?.zoomScale} vs prev ${prevZoomBeforeSecondWheel})`
    );
    await viewportRacePage.waitForFunction(
      () => document.querySelector('[data-testid="topbar-saves-btn"]')?.textContent?.includes('100%'),
      { timeout: 5000 }
    );

    // Defect 3A regression (clearActiveState): zooming & reloading after clearActiveState must NOT resurrect 100% activeState
    await viewportRacePage.evaluate(() => {
      window.capyStorage.clearActiveState();
    });
    await viewportRacePage.mouse.move(
      raceCanvasBox.x + raceCanvasBox.width / 2,
      raceCanvasBox.y + raceCanvasBox.height / 2
    );
    await viewportRacePage.mouse.wheel(0, -180);
    // INTENTIONAL_TIMING_WINDOW: negative-absence guard past 350ms viewport-save debounce after clearActiveState + wheel zoom
    await viewportRacePage.waitForTimeout(450);
    const activeAfterClearAndZoom = await viewportRacePage.evaluate(() =>
      window.capyStorage.loadActiveState()
    );
    assert.equal(
      activeAfterClearAndZoom,
      null,
      `persistActiveViewportOnly must NOT resurrect cleared activeState after zoom timer (${JSON.stringify(activeAfterClearAndZoom)})`
    );
    await viewportRacePage.reload({ waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(viewportRacePage);
    if (await viewportRacePage.getByTestId('replay-exit-btn').isVisible()) {
      await viewportRacePage.getByTestId('replay-exit-btn').click();
    }
    const activeAfterClearReload = await viewportRacePage.evaluate(() =>
      window.capyStorage.loadActiveState()
    );
    assert.equal(
      activeAfterClearReload,
      null,
      `Reload after clearActiveState must NOT resurrect 100% activeState (${JSON.stringify(activeAfterClearReload)})`
    );

    // Defect 3A + 3B regression (deleteSnapshot & rapid puzzle switch): deleting active snapshot while viewport timer is pending must NOT resurrect deleted ID, and switching puzzles must NOT overwrite Puzzle B with Puzzle A viewport/progress
    const switchSetup = await viewportRacePage.evaluate(() => {
      const snaps = window.capyStorage.loadSnapshots();
      if (snaps.length < 2) return null;
      const snapA = snaps[0];
      const snapB = snaps[1];
      window.capyStorage.updateSnapshotProgress(snapB.id, 0, snapB.totalCount || 100, [], 1.0, 0, 0);
      return { idA: snapA.id, idB: snapB.id };
    });
    assert.ok(switchSetup, 'Expected at least 2 prebaked snapshots for switch/delete regression');
    await viewportRacePage.mouse.move(
      raceCanvasBox.x + raceCanvasBox.width / 2,
      raceCanvasBox.y + raceCanvasBox.height / 2
    );
    await viewportRacePage.mouse.wheel(0, -180);
    await viewportRacePage.getByTestId('topbar-saves-btn').click();
    await viewportRacePage.getByTestId(`save-card-${switchSetup.idA}`).click();
    await viewportRacePage.getByTestId('save-action-delete').click();
    await viewportRacePage.getByTestId('save-action-confirm-delete').click();
    // INTENTIONAL_TIMING_WINDOW: negative-absence guard past 350ms viewport-save debounce after deleting active snapshot
    await viewportRacePage.waitForTimeout(450);
    const stateAfterDeleteActive = await viewportRacePage.evaluate((deletedId) => ({
      active: window.capyStorage.loadActiveState(),
      snaps: window.capyStorage.loadSnapshots().map((s) => s.id),
      deletedId,
    }), switchSetup.idA);
    assert.equal(
      stateAfterDeleteActive.snaps.includes(switchSetup.idA),
      false,
      'Deleted snapshot A must stay removed'
    );
    assert.notEqual(
      stateAfterDeleteActive.active?.activeSnapshotId,
      switchSetup.idA,
      'Deleted snapshot A must NEVER be resurrected in activeState'
    );

    // Trigger zoom on currently loaded snapshot, then switch via UI while triggering resize immediately
    await viewportRacePage.getByTestId('settings-modal-close').click();
    await waitForPuzzleLoaded(viewportRacePage);
    if (await viewportRacePage.getByTestId('replay-exit-btn').isVisible()) {
      await viewportRacePage.getByTestId('replay-exit-btn').click();
    }
    const currentBeforeSwitchId = await viewportRacePage.evaluate(
      () => window.capyStorage.loadActiveState()?.activeSnapshotId || null
    );
    const remainingTargetId = await viewportRacePage.evaluate((curId) => {
      const snaps = window.capyStorage.loadSnapshots();
      const target = snaps.find((s) => s.id !== curId);
      if (!target) return null;
      window.capyStorage.updateSnapshotProgress(target.id, 0, target.totalCount || 100, [], 1.0, 0, 0);
      return target.id;
    }, currentBeforeSwitchId);
    assert.ok(remainingTargetId, 'Expected second snapshot for rapid switch regression');
    await viewportRacePage.mouse.wheel(0, -240);
    await viewportRacePage.getByTestId('topbar-saves-btn').click();
    await viewportRacePage.getByTestId(`save-card-${remainingTargetId}`).click();
    await viewportRacePage.getByTestId('save-action-load').click();
    await viewportRacePage.evaluate(() => {
      window.dispatchEvent(new Event('resize'));
    });
    // INTENTIONAL_TIMING_WINDOW: negative-absence guard past 350ms viewport-save debounce after resize during snapshot switch
    await viewportRacePage.waitForTimeout(450);
    await waitForPuzzleLoaded(viewportRacePage);
    const afterSwitchState = await viewportRacePage.evaluate((targetId) => {
      const active = window.capyStorage.loadActiveState();
      const targetSnap = window.capyStorage.loadSnapshots().find((s) => s.id === targetId);
      return { active, targetSnap };
    }, remainingTargetId);
    assert.equal(
      afterSwitchState.active?.activeSnapshotId,
      remainingTargetId,
      'Rapid switch + resize must preserve target snapshot ID'
    );
    assert.equal(
      afterSwitchState.active?.filledRegionIds?.length ?? -1,
      0,
      'Rapid switch + resize must NOT leak source puzzle filledRegionIds onto target puzzle'
    );
    assert.equal(
      Math.abs((afterSwitchState.targetSnap?.zoomScale ?? 1) - 1.0) < 0.05,
      true,
      `Rapid switch + resize must NOT leak source zoomScale onto target puzzle (got ${afterSwitchState.targetSnap?.zoomScale})`
    );

    // App.tsx regression: rapid custom-blob snapshot switch must revoke stale delayed blob URL cleanly without prematurely revoking winner's blob URL, and async try/finally must unlock snapshotTransitioningRef on loadPuzzleData / deleteSnapshot rejection
    const blobSetup = await viewportRacePage.evaluate(async (baseSampleId) => {
      const basePuzzle = await window.capyStorage.loadPuzzleData(baseSampleId);
      if (!basePuzzle) return null;
      const canvas = document.createElement('canvas');
      canvas.width = 16;
      canvas.height = 16;
      const ctx2d = canvas.getContext('2d');
      ctx2d.fillStyle = '#38bdf8';
      ctx2d.fillRect(0, 0, 16, 16);
      const blobA = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      ctx2d.fillStyle = '#f59e0b';
      ctx2d.fillRect(0, 0, 16, 16);
      const blobB = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      const idA = 'blob-race-test-a';
      const idB = 'blob-race-test-b';
      await window.capyStorage.savePuzzleData(idA, basePuzzle);
      await window.capyStorage.savePuzzleData(idB, basePuzzle);
      await window.capyStorage.saveImageBlob(idA, blobA);
      await window.capyStorage.saveImageBlob(idB, blobB);
      const now = Date.now();
      window.capyStorage.addSnapshot({
        id: idA,
        title: 'Blob Race A',
        timestamp: now - 2000,
        lastOpened: now - 2000,
        filledCount: 0,
        totalCount: basePuzzle.regions.length,
        filledRegionIds: [],
        zoomScale: 1,
        panOffsetX: 0,
        panOffsetY: 0,
        sourceRef: { kind: 'blob', uri: idA },
      });
      window.capyStorage.addSnapshot({
        id: idB,
        title: 'Blob Race B',
        timestamp: now - 1000,
        lastOpened: now - 1000,
        filledCount: 0,
        totalCount: basePuzzle.regions.length,
        filledRegionIds: [],
        zoomScale: 1,
        panOffsetX: 0,
        panOffsetY: 0,
        sourceRef: { kind: 'blob', uri: idB },
      });
      return { idA, idB, baseSampleId };
    }, remainingTargetId);
    assert.ok(blobSetup, 'Expected blob race setup to succeed');

    await viewportRacePage.reload({ waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(viewportRacePage);
    if (await viewportRacePage.getByTestId('replay-exit-btn').isVisible()) {
      await viewportRacePage.getByTestId('replay-exit-btn').click();
    }

    await viewportRacePage.evaluate((idA) => {
      window.__blobRaceStats = { created: [], revoked: [] };
      const origCreate = URL.createObjectURL.bind(URL);
      const origRevoke = URL.revokeObjectURL.bind(URL);
      window.__origCreateObjectURL = origCreate;
      window.__origRevokeObjectURL = origRevoke;
      URL.createObjectURL = (obj) => {
        const u = origCreate(obj);
        window.__blobRaceStats.created.push(u);
        return u;
      };
      URL.revokeObjectURL = (u) => {
        window.__blobRaceStats.revoked.push(u);
        return origRevoke(u);
      };

      const origLoadBlob = window.capyStorage.loadImageBlob.bind(window.capyStorage);
      window.__origLoadImageBlob = origLoadBlob;
      window.capyStorage.loadImageBlob = async (id) => {
        if (id === idA) {
          await new Promise((r) => setTimeout(r, 600));
        }
        return origLoadBlob(id);
      };
    }, blobSetup.idA);

    await viewportRacePage.getByTestId('topbar-saves-btn').click();
    await viewportRacePage.getByTestId(`save-card-${blobSetup.idA}`).waitFor({ state: 'visible', timeout: 3000 });
    await viewportRacePage.getByTestId(`save-card-${blobSetup.idA}`).click();
    await viewportRacePage.getByTestId('save-action-load').click();
    await viewportRacePage.getByTestId('topbar-saves-btn').click();
    await viewportRacePage.getByTestId(`save-card-${blobSetup.idB}`).waitFor({ state: 'visible', timeout: 3000 });
    await viewportRacePage.getByTestId(`save-card-${blobSetup.idB}`).click();
    await viewportRacePage.getByTestId('save-action-load').click();

    // INTENTIONAL_TIMING_WINDOW: simulated delayed loadPuzzleData race + 350ms debounce window verifying stale load A cannot clobber load B
    await viewportRacePage.waitForTimeout(750);
    await waitForPuzzleLoaded(viewportRacePage);
    const blobRaceCheck1 = await viewportRacePage.evaluate((expectedIdB) => {
      const active = window.capyStorage.loadActiveState();
      const stats = window.__blobRaceStats;
      return {
        activeId: active?.activeSnapshotId || null,
        createdCount: stats.created.length,
        revokedCount: stats.revoked.length,
        created: stats.created,
        revoked: stats.revoked,
        expectedIdB,
      };
    }, blobSetup.idB);
    assert.equal(blobRaceCheck1.activeId, blobSetup.idB, 'Rapid switch must converge on Blob Race B');
    assert.ok(
      blobRaceCheck1.createdCount >= 2,
      `Expected both Blob Race B and delayed Blob Race A object URLs created, got ${blobRaceCheck1.createdCount}`
    );
    const activeBlobUrlsRemaining = blobRaceCheck1.created.filter(
      (u) => !blobRaceCheck1.revoked.includes(u)
    );
    assert.equal(
      activeBlobUrlsRemaining.length,
      1,
      `Expected exactly 1 active blob URL kept alive (winner B) while stale delayed blob URL A was revoked, remaining=${JSON.stringify(activeBlobUrlsRemaining)}`
    );

    // Switch back to sample snapshot -> winner B's blob URL must now be revoked too
    await viewportRacePage.getByTestId('topbar-saves-btn').click();
    await viewportRacePage.getByTestId(`save-card-${blobSetup.baseSampleId}`).click();
    await viewportRacePage.getByTestId('save-action-load').click();
    await waitForPuzzleLoaded(viewportRacePage);
    const blobRaceCheck2 = await viewportRacePage.evaluate(() => {
      const stats = window.__blobRaceStats;
      return {
        unrevoked: stats.created.filter((u) => !stats.revoked.includes(u)),
      };
    });
    assert.equal(
      blobRaceCheck2.unrevoked.length,
      0,
      `Switching away from Blob Race B to a sample must revoke all created blob URLs, unrevoked=${JSON.stringify(blobRaceCheck2.unrevoked)}`
    );

    // Async try/finally recovery: failing loadPuzzleData once must NOT permanently lock snapshotTransitioningRef
    await viewportRacePage.evaluate(() => {
      URL.createObjectURL = window.__origCreateObjectURL;
      URL.revokeObjectURL = window.__origRevokeObjectURL;
      window.capyStorage.loadImageBlob = window.__origLoadImageBlob;
      const origLoadPuzzle = window.capyStorage.loadPuzzleData.bind(window.capyStorage);
      window.__origLoadPuzzleData = origLoadPuzzle;
      let failOnce = true;
      window.capyStorage.loadPuzzleData = async (id) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('Injected loadPuzzleData failure');
        }
        return origLoadPuzzle(id);
      };
    });
    await viewportRacePage.getByTestId('topbar-saves-btn').click();
    await viewportRacePage.getByTestId(`save-card-${blobSetup.idA}`).click();
    await viewportRacePage.getByTestId('save-action-load').click();
    // INTENTIONAL_TIMING_WINDOW: async rejection settle window for mocked failing loadPuzzleData before restoring original method
    await viewportRacePage.waitForTimeout(250);
    await viewportRacePage.evaluate(() => {
      window.capyStorage.loadPuzzleData = window.__origLoadPuzzleData;
    });
    // Now load valid sample & zoom -> viewport persistence must still work (snapshotTransitioningRef unlocked!)
    await viewportRacePage.getByTestId('topbar-saves-btn').click();
    await viewportRacePage.getByTestId(`save-card-${blobSetup.baseSampleId}`).click();
    await viewportRacePage.getByTestId('save-action-load').click();
    await waitForPuzzleLoaded(viewportRacePage);
    if (await viewportRacePage.getByTestId('replay-exit-btn').isVisible()) {
      await viewportRacePage.getByTestId('replay-exit-btn').click();
    }
    await viewportRacePage.mouse.move(
      raceCanvasBox.x + raceCanvasBox.width / 2,
      raceCanvasBox.y + raceCanvasBox.height / 2
    );
    await viewportRacePage.mouse.wheel(0, -180);
    await viewportRacePage.waitForFunction(
      () => (window.capyStorage.loadActiveState()?.zoomScale ?? 1) > 1,
      { timeout: 3000 }
    );
    const zoomAfterLoadRecovery = await viewportRacePage.evaluate(
      () => window.capyStorage.loadActiveState()?.zoomScale ?? 1
    );
    assert.ok(
      zoomAfterLoadRecovery > 1.0,
      `Expected snapshotTransitioningRef unlocked after loadPuzzleData rejection so zoom persists (got ${zoomAfterLoadRecovery})`
    );

    // Async try/finally recovery: failing deleteSnapshot once must NOT permanently lock snapshotTransitioningRef
    await viewportRacePage.evaluate(() => {
      const origDelete = window.capyStorage.deleteSnapshot.bind(window.capyStorage);
      window.__origDeleteSnapshot = origDelete;
      let failOnce = true;
      window.capyStorage.deleteSnapshot = async (id) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('Injected deleteSnapshot failure');
        }
        return origDelete(id);
      };
    });
    await viewportRacePage.getByTestId('topbar-saves-btn').click();
    await viewportRacePage.getByTestId(`save-card-${blobSetup.baseSampleId}`).click();
    await viewportRacePage.getByTestId('save-action-delete').click();
    await viewportRacePage.getByTestId('save-action-confirm-delete').click();
    // INTENTIONAL_TIMING_WINDOW: async rejection settle window for mocked failing deleteSnapshot before restoring original method
    await viewportRacePage.waitForTimeout(200);
    await viewportRacePage.evaluate(() => {
      window.capyStorage.deleteSnapshot = window.__origDeleteSnapshot;
    });
    await viewportRacePage.getByTestId('settings-modal-close').click();
    await viewportRacePage.mouse.move(
      raceCanvasBox.x + raceCanvasBox.width / 2,
      raceCanvasBox.y + raceCanvasBox.height / 2
    );
    await viewportRacePage.mouse.wheel(0, -180);
    await viewportRacePage.waitForFunction(
      (prevZoom) => (window.capyStorage.loadActiveState()?.zoomScale ?? 1) > prevZoom,
      zoomAfterLoadRecovery,
      { timeout: 3000 }
    );
    const zoomAfterDeleteRecovery = await viewportRacePage.evaluate(
      () => window.capyStorage.loadActiveState()?.zoomScale ?? 1
    );
    assert.ok(
      zoomAfterDeleteRecovery > zoomAfterLoadRecovery,
      `Expected snapshotTransitioningRef unlocked after deleteSnapshot rejection so zoom persists (${zoomAfterDeleteRecovery} vs ${zoomAfterLoadRecovery})`
    );
  });

  // Probe 2g regression: wheel zoom followed by continuous canvas taps (4 taps at 250ms intervals, >1000ms total) must NOT starve viewportSaveTimerRef persistence into capy_active_session_v8
  await withContext(browser, { viewport: { width: 360, height: 780 }, hasTouch: true }, async (tapStarveContext) => {
    const tapStarvePage = await tapStarveContext.newPage();
    attachErrorListeners(tapStarvePage, 'tapStarvePage');
    await tapStarvePage.goto(`${BASE_URL}/?skipTutorial=1`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(tapStarvePage);
    await tapStarvePage.evaluate(() => {
      const raw = localStorage.getItem('capy_user_settings_v8');
      const parsed = raw ? JSON.parse(raw) : {};
      parsed.fatFingerAssist = false;
      localStorage.setItem('capy_user_settings_v8', JSON.stringify(parsed));
    });
    await tapStarvePage.reload({ waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(tapStarvePage);
    const tapStarveBox = await tapStarvePage.getByTestId('puzzle-canvas').boundingBox();
    assert.ok(tapStarveBox, 'Expected puzzle-canvas boundingBox for tap-starvation regression');
    const tapX = tapStarveBox.x + tapStarveBox.width / 2;
    const tapY = tapStarveBox.y + tapStarveBox.height / 2;
    // Pre-tap center once at zoom=1 so subsequent taps at the same coordinate only trigger tapDot/ResizeObserver without invoking saveActiveState via attemptFillRegion
    await tapStarvePage.mouse.click(tapX, tapY);
    // INTENTIONAL_TIMING_WINDOW: debounce settle past 350ms viewport-save timer after baseline pre-tap before Probe 2g tap-burst starvation test
    await tapStarvePage.waitForTimeout(450);
    const tapStarveBaseline = await tapStarvePage.evaluate(() => {
      const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
      return {
        zoomScale: active.zoomScale ?? 1,
        filledCount: Array.isArray(active.filledRegionIds) ? active.filledRegionIds.length : 0,
      };
    });
    assert.equal(tapStarveBaseline.zoomScale, 1, 'Expected baseline capy_active_session_v8 zoomScale === 1');

    const tapBurstStartMs = Date.now();
    await tapStarvePage.mouse.move(tapX, tapY);
    await tapStarvePage.mouse.wheel(0, -240);
    for (let i = 0; i < 4; i++) {
      await tapStarvePage.mouse.click(tapX, tapY);
      // INTENTIONAL_TIMING_WINDOW: intentional 4 x 250ms >= 1000ms tap-burst cadence proving 350ms debounce timer is not starved
      await tapStarvePage.waitForTimeout(250);
    }
    const tapBurstElapsedMs = Date.now() - tapBurstStartMs;
    assert.ok(tapBurstElapsedMs >= 1000, `Expected 4x250ms tap burst >= 1000ms, got ${tapBurstElapsedMs}ms`);
    const afterTapStarve = await tapStarvePage.evaluate(() => {
      const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
      return {
        zoomScale: active.zoomScale ?? 1,
        filledCount: Array.isArray(active.filledRegionIds) ? active.filledRegionIds.length : 0,
      };
    });
    assert.equal(
      afterTapStarve.filledCount,
      tapStarveBaseline.filledCount,
      'Repeated taps at already-processed coordinate must not write via attemptFillRegion'
    );
    assert.ok(
      afterTapStarve.zoomScale > 1.0,
      `Wheel zoom followed by 4x250ms canvas taps (>1000ms) must persist zoomScale > 1.0 into capy_active_session_v8 without timer starvation (got ${afterTapStarve.zoomScale})`
    );
  });
  logE2ePass('Viewport-save flush races, clearActiveState/deleteSnapshot safety, blob URL revocation, async recovery & tap-burst non-starvation verified.');
}
