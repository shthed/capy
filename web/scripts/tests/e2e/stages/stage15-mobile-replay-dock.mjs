/**
 * [E2E Stage 15b] 360x800 mobile ReplayControls pill fit, save-load replayLoop auto-disable, PaletteDock centering & Flows 1-4 auto-resume.
 */
import assert from 'node:assert/strict';
import {
  getStableBoundingBox,
  longPressUndoForReplay,
  tapCanvasGrid,
  waitForAnimationFrames,
  waitForPuzzleLoaded,
  withMouseDrag,
} from '../helpers.mjs';

export async function runStage15MobileReplayDock({ page }) {
  // 12c. Mobile 360x800 minimized ReplayControls pill fit & save-load replayLoop auto-disable + gameplay auto-resume
  for (let attempt = 0; attempt < 4; attempt++) {
    const curFilledLen = await page.evaluate(() => {
      const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
      return Array.isArray(active.filledRegionIds) ? active.filledRegionIds.length : 0;
    });
    if (curFilledLen >= 4) break;
    await tapCanvasGrid(page, 0.44 + attempt * 0.04, 14, 30);
    await waitForAnimationFrames(page, 2);
  }
  const mobileReplaySetup = await page.evaluate(() => {
    const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
    const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
    const otherSnap = snaps.find(
      (s) => s.id !== active.activeSnapshotId && String(s.id).startsWith('sample-')
    );
    return {
      targetSnapId: active.activeSnapshotId,
      otherSnapId: otherSnap ? otherSnap.id : null,
      filledCount: Array.isArray(active.filledRegionIds) ? active.filledRegionIds.length : 0,
    };
  });
  assert.ok(
    mobileReplaySetup.targetSnapId && mobileReplaySetup.otherSnapId && mobileReplaySetup.filledCount >= 3,
    `Expected >= 3 filled regions and a secondary sample save for mobile replay test, got ${JSON.stringify(mobileReplaySetup)}`
  );

  // Switch to narrow 360x800 mobile viewport and load secondary sample first
  await page.setViewportSize({ width: 360, height: 800 });
  await page.waitForFunction(() => window.innerWidth === 360, undefined, { timeout: 3000 });
  await page.getByTestId('topbar-coop-btn').click();
  await page.getByTestId(`save-card-${mobileReplaySetup.otherSnapId}`).waitFor({ state: 'visible', timeout: 3000 });
  await page.getByTestId(`save-card-${mobileReplaySetup.otherSnapId}`).click();
  await page.getByTestId('save-action-load').waitFor({ state: 'visible', timeout: 3000 });
  await page.getByTestId('save-action-load').click();
  await page.waitForFunction(
    (expectedId) =>
      JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}').activeSnapshotId ===
      expectedId,
    mobileReplaySetup.otherSnapId,
    { timeout: 15000 }
  );
  await waitForPuzzleLoaded(page);

  // Enable Auto-Loop Replay (true), 0.5x speed, and Replay on Load (true) in Tab 1 collapsible Replay section
  await page.getByTestId('topbar-settings-btn').click();
  await page.getByTestId('settings-tab-settings').waitFor({ state: 'visible', timeout: 3000 });
  await page.getByTestId('settings-tab-settings').click();
  const replaySectionToggle = page.getByTestId('settings-section-replay-toggle');
  await replaySectionToggle.scrollIntoViewIfNeeded();
  if ((await replaySectionToggle.getAttribute('aria-expanded')) !== 'true') {
    await replaySectionToggle.click();
  }
  const settingsLoopToggle = page.getByTestId('toggle-replay-loop-btn');
  await settingsLoopToggle.scrollIntoViewIfNeeded();
  if ((await settingsLoopToggle.getAttribute('aria-checked')) !== 'true') {
    await settingsLoopToggle.click();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="toggle-replay-loop-btn"]')?.getAttribute('aria-checked') === 'true',
      undefined,
      { timeout: 3000 }
    );
  }
  assert.equal(
    await settingsLoopToggle.getAttribute('aria-checked'),
    'true',
    'Precondition: Auto-Loop Replay must be enabled before loading saved puzzle'
  );
  const speedHalfBtn = page.locator('button', { hasText: /^0\.5x$/ }).first();
  await speedHalfBtn.scrollIntoViewIfNeeded();
  await speedHalfBtn.click();
  await page.waitForFunction(
    () => Number(JSON.parse(localStorage.getItem('capy_user_settings_v8') || '{}').replaySpeed) === 0.5,
    undefined,
    { timeout: 3000 }
  );
  const autoReplaySwitch = page.getByTestId('toggle-auto-replay-btn');
  await autoReplaySwitch.scrollIntoViewIfNeeded();
  if ((await autoReplaySwitch.getAttribute('aria-checked')) !== 'true') {
    await autoReplaySwitch.click();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="toggle-auto-replay-btn"]')?.getAttribute('aria-checked') === 'true',
      undefined,
      { timeout: 3000 }
    );
  }

  // Switch to Saves tab and load targetSnapId
  await page.getByTestId('settings-tab-saves').click();
  await page.getByTestId(`save-card-${mobileReplaySetup.targetSnapId}`).click();
  await page.getByTestId('save-action-load').waitFor({ state: 'visible', timeout: 3000 });
  await page.getByTestId('save-action-load').click();

  const mobileReplayWin = page.getByTestId('replay-controls-window');
  await mobileReplayWin.waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[aria-label="Palette dock"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(
    await page.locator('[data-testid="replay-toggle-minimize-btn"]').count(),
    0,
    'Mobile ReplayControls must not render an expand/minimize toggle button'
  );
  assert.equal(
    await page.getByTestId('replay-loop-btn').getAttribute('aria-pressed'),
    'false',
    'Loading a puzzle save must immediately force replayLoop OFF (aria-pressed="false")'
  );
  for (const replayBtnId of [
    'replay-play-pause-btn',
    'replay-follow-btn',
    'replay-loop-btn',
    'replay-skip-btn',
    'replay-exit-btn',
  ]) {
    const rBtn = page.getByTestId(replayBtnId);
    const rBox = await getStableBoundingBox(rBtn);
    assert.ok(
      rBox && rBox.width >= 38 && rBox.height >= 38,
      `Mobile 360px ${replayBtnId} must be >=38x38px (got ${JSON.stringify(rBox)})`
    );
    assert.ok(
      Boolean((await rBtn.getAttribute('aria-label'))?.trim()),
      `Replay button ${replayBtnId} must expose descriptive aria-label`
    );
  }

  const [
    windowBox360,
    exitBox360,
    headerBox360,
    zoomOutMin360,
    undoMin360,
    paintMin360,
    paletteMin360,
  ] = await Promise.all([
    getStableBoundingBox(mobileReplayWin),
    getStableBoundingBox(page.getByTestId('replay-exit-btn')),
    getStableBoundingBox(page.locator('header').first()),
    getStableBoundingBox(page.getByTestId('zoom-out-btn')),
    getStableBoundingBox(page.getByTestId('undo-btn')),
    getStableBoundingBox(page.locator('[data-testid="paint-mode-btn"]')),
    getStableBoundingBox(page.locator('[aria-label="Palette dock"]')),
  ]);
  assert.ok(
    windowBox360 && exitBox360 && headerBox360 && zoomOutMin360 && undoMin360 && paintMin360 && paletteMin360,
    'Expected visible bounding boxes for mobile replay HUD, FloatingActions (including Undo & Paint Mode), TopBar, and PaletteDock at 360x800'
  );
  assert.ok(
    exitBox360.x >= windowBox360.x + 4 &&
      exitBox360.x + exitBox360.width <= windowBox360.x + windowBox360.width - 4,
    `Minimized ReplayControls X button (${exitBox360.x}..${exitBox360.x + exitBox360.width}) must fit strictly inside 360px mobile pill border (${windowBox360.x}..${windowBox360.x + windowBox360.width})`
  );
  assert.equal(
    headerBox360.y + headerBox360.height <= zoomOutMin360.y + 1,
    true,
    `360x800 TopBar bottom (${headerBox360.y + headerBox360.height}) must clear FloatingActions (${zoomOutMin360.y})`
  );
  assert.equal(
    zoomOutMin360.y + zoomOutMin360.height <= windowBox360.y + 1 &&
      undoMin360.y + undoMin360.height <= windowBox360.y + 1 &&
      paintMin360.y + paintMin360.height <= windowBox360.y + 1,
    true,
    `360x800 FloatingActions bottom (${zoomOutMin360.y + zoomOutMin360.height}) must clear minimized ReplayControls top (${windowBox360.y})`
  );
  assert.equal(
    windowBox360.y + windowBox360.height <= paletteMin360.y + 1,
    true,
    `360x800 minimized ReplayControls bottom (${windowBox360.y + windowBox360.height}) must stack above PaletteDock top (${paletteMin360.y})`
  );
  // Verify PaletteDock horizontal centering with 2-3 swatches and scrollability with many swatches
  const dockScrollStats = await page.evaluate(() => {
    const dock = document.querySelector('[aria-label="Palette dock"]');
    const scroller = dock?.firstElementChild;
    if (!scroller) return null;
    return {
      scrollWidth: scroller.scrollWidth,
      clientWidth: scroller.clientWidth,
      swatchCount: scroller.querySelectorAll('[data-testid^="palette-swatch-"]').length,
    };
  });
  assert.ok(dockScrollStats, 'PaletteDock scroller must exist');
  if (dockScrollStats.swatchCount > 8) {
    assert.equal(
      dockScrollStats.scrollWidth > dockScrollStats.clientWidth,
      true,
      `Multi-color PaletteDock (${dockScrollStats.swatchCount} swatches) must be horizontally scrollable on 360px viewport`
    );
  }
  const scrollablePaddingCheck = await page.evaluate(() => {
    const dock = document.querySelector('[aria-label="Palette dock"]');
    const scroller = dock?.firstElementChild;
    const inner = scroller?.firstElementChild;
    if (!inner || !scroller) return null;
    const cs = getComputedStyle(inner);
    const padLeft = parseFloat(cs.paddingLeft) || 0;
    const padRight = parseFloat(cs.paddingRight) || 0;
    const expectedMinPad = scroller.clientWidth / 2 - 23 - 2;
    return { padLeft, padRight, expectedMinPad, clientWidth: scroller.clientWidth };
  });
  assert.ok(
    scrollablePaddingCheck &&
      scrollablePaddingCheck.padLeft >= scrollablePaddingCheck.expectedMinPad &&
      scrollablePaddingCheck.padRight >= scrollablePaddingCheck.expectedMinPad,
    `Scrollable PaletteDock must apply symmetric ~50% horizontal padding (${JSON.stringify(scrollablePaddingCheck)})`
  );
  assert.equal(
    paletteMin360.y + paletteMin360.height <= 800,
    true,
    `360x800 PaletteDock bottom (${paletteMin360.y + paletteMin360.height}) must fit inside 800px height`
  );

  // Wait for loaded save replay to finish untouched and verify ReplayControls + PaletteDock remain onscreen until user interacts with puzzle
  await page.locator('[data-testid="replay-play-pause-btn"][aria-label="Replay Again"]').waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await mobileReplayWin.isVisible(), true, 'ReplayControls must remain onscreen after save-load replay finishes');
  assert.equal(await page.locator('[aria-label="Palette dock"]').isVisible(), true, 'PaletteDock must remain onscreen alongside finished replay');
  // Click Undo button while ReplayControls is open to exit replay and enable Redo
  await page.getByTestId('undo-btn').click();
  await mobileReplayWin.waitFor({ state: 'hidden', timeout: 5000 });
  await page.getByTestId('redo-btn').waitFor({ state: 'visible', timeout: 3000 });

  // Verify PaletteDock keeps strict sorted order and centers #1, middle, and last active swatches at 50%
  const initialSwatchOrder = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[aria-label="Palette dock"] [data-testid^="palette-swatch-"]')).map(
      (el) => el.getAttribute('data-testid')
    )
  );
  assert.ok(initialSwatchOrder.length >= 3, 'Expected >= 3 swatches in PaletteDock');
  for (const idx of [0, Math.floor(initialSwatchOrder.length / 2), initialSwatchOrder.length - 1]) {
    const targetTestId = initialSwatchOrder[idx];
    await page.getByTestId(targetTestId).click();
    // INTENTIONAL_TIMING_WINDOW: negative-absence + smooth-scroll settle verifying PaletteDock swatch order does not mutate on click
    await page.waitForTimeout(350);
    const afterOrder = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[aria-label="Palette dock"] [data-testid^="palette-swatch-"]')).map(
        (el) => el.getAttribute('data-testid')
      )
    );
    assert.deepEqual(
      afterOrder,
      initialSwatchOrder,
      `Clicking ${targetTestId} must not reorder PaletteDock`
    );
    const centerStats = await page.evaluate((tid) => {
      const el = document.querySelector(`[data-testid="${tid}"]`);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const mid = (rect.left + rect.right) / 2;
      return { mid, viewportMid: window.innerWidth / 2, diff: Math.abs(mid - window.innerWidth / 2) };
    }, targetTestId);
    assert.ok(
      centerStats && centerStats.diff <= 4,
      `Active swatch ${targetTestId} must center horizontally at 50% (diff=${centerStats?.diff?.toFixed(1)}px)`
    );
  }
  await page.locator('[aria-label="Palette dock"]').waitFor({ state: 'visible', timeout: 5000 });
  const paletteAfterDismiss360 = await getStableBoundingBox(page.locator('[aria-label="Palette dock"]'));
  assert.ok(paletteAfterDismiss360);
  assert.equal(
    Math.abs(paletteAfterDismiss360.y - paletteMin360.y) < 1.5,
    true,
    `360x800 PaletteDock must not shift vertically on replay dismiss (${paletteMin360.y} -> ${paletteAfterDismiss360.y})`
  );
  assert.equal(
    await page.evaluate(
      () => Boolean(JSON.parse(localStorage.getItem('capy_user_settings_v8') || '{}').replayLoop)
    ),
    false,
    'Persisted capy_user_settings_v8.replayLoop must remain false after save-load replay auto-resumes gameplay'
  );

  // Flow 1: Manual timeline replay -> Toggle Paint Mode exits replay and enables drag painting
  if (await page.getByTestId('undo-btn').isDisabled()) {
    await page.getByTestId('redo-btn').click();
  }
  await longPressUndoForReplay(page, { timeout: 5000 });
  await page.locator('[data-testid="paint-mode-btn"]').click();
  await mobileReplayWin.waitFor({ state: 'hidden', timeout: 3000 });
  assert.equal(
    await mobileReplayWin.isVisible(),
    false,
    'Toggling Paint Mode during manual replay must dismiss ReplayControls'
  );
  const canvasBoxFlow1 = await page.locator('canvas').first().boundingBox();
  assert.ok(canvasBoxFlow1 && canvasBoxFlow1.width > 50 && canvasBoxFlow1.height > 50, 'PuzzleCanvas must be visible');
  await withMouseDrag(
    page,
    canvasBoxFlow1.x + canvasBoxFlow1.width * 0.35,
    canvasBoxFlow1.y + canvasBoxFlow1.height * 0.45,
    canvasBoxFlow1.x + canvasBoxFlow1.width * 0.65,
    canvasBoxFlow1.y + canvasBoxFlow1.height * 0.55,
    { steps: 10 }
  );
  await waitForAnimationFrames(page, 2);

  // Flow 2: Post-load replay with Paint Mode ALREADY ON -> 100% -> first canvas drag paints & dismisses ReplayControls
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('capy_user_settings_v8') || '{}');
    s.replaySpeed = 20;
    localStorage.setItem('capy_user_settings_v8', JSON.stringify(s));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await mobileReplayWin.waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="replay-play-pause-btn"][aria-label="Replay Again"]').waitFor({ state: 'visible', timeout: 15000 });
  const canvasBoxFlow2 = await page.locator('canvas').first().boundingBox();
  assert.ok(canvasBoxFlow2);
  await withMouseDrag(
    page,
    canvasBoxFlow2.x + canvasBoxFlow2.width * 0.3,
    canvasBoxFlow2.y + canvasBoxFlow2.height * 0.4,
    canvasBoxFlow2.x + canvasBoxFlow2.width * 0.7,
    canvasBoxFlow2.y + canvasBoxFlow2.height * 0.6,
    { steps: 10 }
  );
  await mobileReplayWin.waitFor({ state: 'hidden', timeout: 3000 });
  assert.equal(await mobileReplayWin.isVisible(), false, 'First drag in Paint Mode after post-load replay must dismiss ReplayControls');

  // Flow 3: Post-load replay in Tap Mode -> 100% -> first tap dismisses ReplayControls
  await page.locator('[data-testid="paint-mode-btn"]').click(); // Turn Paint Mode OFF -> Tap Mode
  await page.reload({ waitUntil: 'domcontentloaded' });
  await mobileReplayWin.waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="replay-play-pause-btn"][aria-label="Replay Again"]').waitFor({ state: 'visible', timeout: 15000 });
  const canvasBoxFlow3 = await page.locator('canvas').first().boundingBox();
  assert.ok(canvasBoxFlow3);
  await page.mouse.click(canvasBoxFlow3.x + canvasBoxFlow3.width * 0.5, canvasBoxFlow3.y + canvasBoxFlow3.height * 0.5);
  await mobileReplayWin.waitFor({ state: 'hidden', timeout: 3000 });
  assert.equal(await mobileReplayWin.isVisible(), false, 'First tap in Tap Mode after post-load replay must dismiss ReplayControls');

  // Flow 4: Minor canvas pan during post-load replay must NOT lock ReplayControls open against Toggle Paint Mode
  await page.reload({ waitUntil: 'domcontentloaded' });
  await mobileReplayWin.waitFor({ state: 'visible', timeout: 5000 });
  const canvasBoxFlow4 = await page.locator('canvas').first().boundingBox();
  assert.ok(canvasBoxFlow4);
  await withMouseDrag(
    page,
    canvasBoxFlow4.x + canvasBoxFlow4.width * 0.5,
    canvasBoxFlow4.y + canvasBoxFlow4.height * 0.5,
    canvasBoxFlow4.x + canvasBoxFlow4.width * 0.5 + 18,
    canvasBoxFlow4.y + canvasBoxFlow4.height * 0.5 + 12,
    { steps: 4 }
  );
  await page.locator('[data-testid="paint-mode-btn"]').click();
  await mobileReplayWin.waitFor({ state: 'hidden', timeout: 3000 });
  assert.equal(await mobileReplayWin.isVisible(), false, 'Toggle Paint Mode after minor pan during post-load replay must dismiss ReplayControls');

  // Re-open ReplayControls on 360x800 mobile, verify non-overlapping FloatingActions -> ReplayControls -> PaletteDock stacking, then auto-dismiss via swatch click
  await longPressUndoForReplay(page, { timeout: 5000 });
  const [zoomOutExp360, windowExp360, paletteExp360] = await Promise.all([
    getStableBoundingBox(page.getByTestId('zoom-out-btn')),
    getStableBoundingBox(mobileReplayWin),
    getStableBoundingBox(page.locator('[aria-label="Palette dock"]')),
  ]);
  assert.ok(zoomOutExp360 && windowExp360 && paletteExp360);
  assert.equal(
    headerBox360.y + headerBox360.height <= zoomOutExp360.y + 1,
    true,
    `360x800 TopBar bottom (${headerBox360.y + headerBox360.height}) must clear FloatingActions (${zoomOutExp360.y})`
  );
  assert.equal(
    zoomOutExp360.y + zoomOutExp360.height <= windowExp360.y + 1,
    true,
    `360x800 FloatingActions bottom (${zoomOutExp360.y + zoomOutExp360.height}) must clear ReplayControls top (${windowExp360.y})`
  );
  assert.equal(
    windowExp360.y + windowExp360.height <= paletteExp360.y + 1,
    true,
    `360x800 ReplayControls bottom (${windowExp360.y + windowExp360.height}) must stack above PaletteDock top (${paletteExp360.y})`
  );
  assert.equal(
    paletteExp360.y + paletteExp360.height <= 800,
    true,
    `360x800 PaletteDock bottom (${paletteExp360.y + paletteExp360.height}) must fit inside 800px height`
  );
  const mobileUnselectedSwatch = page
    .locator('[aria-label="Palette dock"] button[data-testid^="palette-swatch-"][aria-pressed="false"]')
    .first();
  const mobileSwatchTestId = await mobileUnselectedSwatch.getAttribute('data-testid');
  assert.ok(mobileSwatchTestId);
  await mobileUnselectedSwatch.scrollIntoViewIfNeeded();
  await mobileUnselectedSwatch.click();
  await mobileReplayWin.waitFor({ state: 'hidden', timeout: 5000 });
  assert.equal(
    await page.getByTestId(mobileSwatchTestId).getAttribute('aria-pressed'),
    'true',
    `Mobile swatch ${mobileSwatchTestId} must become active immediately on click`
  );

  // Restore desktop viewport and default test settings cleanly
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('capy_user_settings_v8') || '{}');
    s.autoReplayOnLoad = false;
    s.replaySpeed = 1;
    s.replayLoop = false;
    localStorage.setItem('capy_user_settings_v8', JSON.stringify(s));
  });
  await page.waitForFunction(() => window.innerWidth === 1280, undefined, { timeout: 3000 });
}
