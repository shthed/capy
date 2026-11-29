/**
 * [E2E Stage 22e] #602 Regression Tests: Paint Mode single-tap, <12px micro-jitter no double-paint & Free Colour Mode repaint.
 */
import assert from 'node:assert/strict';
import {
  waitForAnimationFrames,
  waitForPuzzleLoaded,
  withContext,
  withMouseDrag,
} from '../helpers.mjs';

export async function runStage22PaintFreeColorJitter({ browser, BASE_URL, attachErrorListeners }) {
  await withContext(browser, { viewport: { width: 1280, height: 720 } }, async (regCtx) => {
    await regCtx.addInitScript(() => {
      localStorage.setItem('capy_dev_debug', '1');
      localStorage.setItem(
        'capy_user_settings_v8',
        JSON.stringify({
          difficulty: 'EASY',
          isPaintMode: true,
          fatFingerAssist: true,
          touchReachRadiusPx: 34,
          isFreeColorMode: false,
        })
      );
    });
    const regPage = await regCtx.newPage();
    attachErrorListeners(regPage, 'regPage');
    await regPage.goto(`${BASE_URL}/?skipTutorial=1`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(regPage);

    // Find an exact interior pixel of an unfilled region A that has an adjacent unfilled region B within 3-8 screen px (<12px) and another neighbor C within 24 screen px
    const adjacentTarget = await regPage.evaluate(async () => {
      const snaps = window.capyStorage.loadSnapshots();
      const active = window.capyStorage.loadActiveState();
      const targetId = active?.activeSnapshotId || snaps[0]?.id;
      const puz = targetId ? await window.capyStorage.loadPuzzleData(targetId) : null;
      const canvas = document.querySelector('canvas');
      if (!puz || !canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const baseScale = Math.min(rect.width / puz.width, rect.height / puz.height) * 0.92;
      const baseOffsetX = (rect.width - puz.width * baseScale) / 2;
      const baseOffsetY = (rect.height - puz.height * baseScale) / 2;
      const map = puz.regionMap;
      const w = puz.width;
      const h = puz.height;
      const isInterior = (px, py, rid) =>
        px > 1 &&
        px < w - 2 &&
        py > 1 &&
        py < h - 2 &&
        map[(py - 1) * w + px] === rid &&
        map[(py + 1) * w + px] === rid &&
        map[py * w + (px - 1)] === rid &&
        map[py * w + (px + 1)] === rid;

      for (let y = 12; y < h - 12; y += 2) {
        for (let x = 12; x < w - 12; x += 2) {
          const rA = map[y * w + x];
          if (rA <= 0 || !isInterior(x, y, rA)) continue;
          const clientX = rect.left + baseOffsetX + (x + 0.5) * baseScale;
          const clientY = rect.top + baseOffsetY + (y + 0.5) * baseScale;
          if (clientY <= 90 || clientY >= rect.height - 120) continue;

          // Find neighbor B whose interior pixel is 3..8 screen px away from (clientX, clientY)
          let foundB = null;
          const dirs = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ];
          for (const [dx, dy] of dirs) {
            for (let step = 2; step <= 18; step++) {
              const bx = x + dx * step;
              const by = y + dy * step;
              if (bx < 2 || bx >= w - 2 || by < 2 || by >= h - 2) break;
              const rB = map[by * w + bx];
              if (rB > 0 && rB !== rA && isInterior(bx, by, rB)) {
                const screenDist = step * baseScale;
                if (screenDist >= 3 && screenDist <= 8) {
                  // Ensure B also has a 3rd distinct region C within <= 24 screen px so a bug would double-paint C
                  let foundC = 0;
                  const maxCStep = Math.max(2, Math.floor(24 / baseScale));
                  for (const [cdx, cdy] of dirs) {
                    for (let cs = 2; cs <= maxCStep && !foundC; cs++) {
                      const cx = bx + cdx * cs;
                      const cy = by + cdy * cs;
                      if (cx < 0 || cx >= w || cy < 0 || cy >= h) break;
                      const rC = map[cy * w + cx];
                      if (rC > 0 && rC !== rA && rC !== rB) {
                        foundC = rC;
                      }
                    }
                  }
                  if (foundC > 0) {
                    foundB = {
                      regionB: rB,
                      regionC: foundC,
                      bClientX: rect.left + baseOffsetX + (bx + 0.5) * baseScale,
                      bClientY: rect.top + baseOffsetY + (by + 0.5) * baseScale,
                      dragScreenPx: screenDist,
                    };
                    break;
                  }
                }
              }
            }
            if (foundB) break;
          }
          if (foundB) {
            return { regionA: rA, clientX, clientY, ...foundB };
          }
        }
      }
      return null;
    });
    assert.ok(adjacentTarget, 'Expected to locate interior pixels of region A -> neighbor B (3-8px) -> neighbor C');

    // Paint Mode single-tap: MUST fill EXACTLY 1 region (regionA), NOT double-paint neighbor regionB
    const filledBeforePaintTap = Number(
      await regPage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')
    );
    await regPage.mouse.click(adjacentTarget.clientX, adjacentTarget.clientY);
    await waitForAnimationFrames(regPage, 2);
    const filledAfterPaintTap = Number(
      await regPage.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')
    );
    assert.equal(
      filledAfterPaintTap,
      filledBeforePaintTap + 1,
      `Paint Mode single-tap with fatFingerAssist=true must fill exactly 1 region (expected ${filledBeforePaintTap + 1}, got ${filledAfterPaintTap})`
    );
    const activeAfterPaintTap = await regPage.evaluate(() => window.capyStorage.loadActiveState());
    assert.equal(
      activeAfterPaintTap?.filledRegionIds?.includes(adjacentTarget.regionA),
      true,
      'Paint Mode single-tap must fill target regionA'
    );
    assert.equal(
      activeAfterPaintTap?.filledRegionIds?.includes(adjacentTarget.regionB),
      false,
      'Paint Mode single-tap must NOT double-paint adjacent neighbor regionB'
    );

    // Fix 5: Paint Mode <12px micro-jitter starting on already-filled regionA and sliding 3-8px into unfilled regionB (>=25ms hold) must paint ONLY regionB (+1, no neighbor C double-paint)
    // INTENTIONAL_TIMING_WINDOW: explicit wall-clock gap exceeding 350ms DOUBLE_TAP_TIMEOUT in PuzzleCanvas.tsx
    await regPage.waitForTimeout(450); // outside 350ms double-tap window
    await withMouseDrag(
      regPage,
      adjacentTarget.clientX,
      adjacentTarget.clientY,
      adjacentTarget.bClientX,
      adjacentTarget.bClientY,
      {
        beforeUp: async () => {
          // INTENTIONAL_TIMING_WINDOW: explicit wall-clock hold satisfying >= 25ms micro-jitter Paint Mode threshold
          await regPage.waitForTimeout(40);
        },
      }
    );
    await waitForAnimationFrames(regPage, 2);
    const activeAfterJitter = await regPage.evaluate(() => window.capyStorage.loadActiveState());
    const filledAfterJitter = activeAfterJitter?.filledRegionIds ?? [];
    assert.equal(
      filledAfterJitter.length,
      filledAfterPaintTap + 1,
      `Paint Mode <12px micro-jitter (${adjacentTarget.dragScreenPx.toFixed(1)}px) from filled A into unfilled B must paint ONLY B (expected ${filledAfterPaintTap + 1}, got ${filledAfterJitter.length}: ${JSON.stringify(filledAfterJitter)})`
    );
    assert.equal(
      filledAfterJitter.includes(adjacentTarget.regionB),
      true,
      'Paint Mode <12px micro-jitter must fill entered regionB'
    );
    assert.equal(
      filledAfterJitter.includes(adjacentTarget.regionC),
      false,
      'Paint Mode <12px micro-jitter must NOT double-paint neighbor regionC on pointerup'
    );

    // Free Colour Mode repaint: undo regionB & regionA, switch to Tap Mode & enable Free Colour Mode live, fill A with color 1, switch to color 2, tap A again -> A repaints, B stays unfilled
    await regPage.getByTestId('undo-btn').click();
    await regPage.waitForFunction(
      () => Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count') || 0) === 1,
      { timeout: 3000 }
    );
    await regPage.getByTestId('undo-btn').click();
    await regPage.waitForFunction(
      () => Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count') || 0) === 0,
      { timeout: 3000 }
    );
    await regPage.getByTestId('paint-mode-btn').click();
    await regPage.getByTestId('topbar-settings-btn').click();
    await regPage.getByTestId('settings-tab-settings').click();
    await regPage.getByTestId('setting-free-color-mode').click();
    await regPage.getByTestId('settings-modal-close').click();
    await regPage.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });

    // Undo moves/zooms the viewport to focus on the undone region; reset to 1x before clicking 1x-computed adjacentTarget coords
    await regPage.keyboard.press('0');
    await regPage.waitForFunction(
      () => {
        const active = window.capyStorage.loadActiveState();
        const zoom = active?.zoomScale ?? 1;
        const panX = active?.panOffsetX ?? 0;
        const panY = active?.panOffsetY ?? 0;
        return !document.querySelector('[data-testid="reset-view-btn"]') && Math.abs(zoom - 1) < 0.02 && Math.hypot(panX, panY) < 2;
      },
      undefined,
      { timeout: 3000 }
    );

    await regPage.getByTestId('palette-swatch-1').click();
    await regPage.mouse.click(adjacentTarget.clientX, adjacentTarget.clientY);
    await regPage.waitForFunction(
      () => Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count') || 0) === 1,
      { timeout: 3000 }
    );
    await waitForAnimationFrames(regPage, 2);
    const colorAfterFirstFill = await regPage.evaluate((rA) => {
      const active = window.capyStorage.loadActiveState();
      return active?.paintedRegionColors?.[String(rA)] ?? null;
    }, adjacentTarget.regionA);
    assert.ok(colorAfterFirstFill !== null, 'Expected regionA to record paintedRegionColors after first Free Colour tap');

    await regPage.getByTestId('palette-swatch-2').click();
    await regPage.mouse.click(adjacentTarget.clientX, adjacentTarget.clientY);
    await waitForAnimationFrames(regPage, 2);
    const freeColorRepaintState = await regPage.evaluate((rA) => {
      const active = window.capyStorage.loadActiveState();
      return {
        filledCount: active?.filledRegionIds?.length ?? 0,
        colorA: active?.paintedRegionColors?.[String(rA)] ?? null,
      };
    }, adjacentTarget.regionA);
    assert.equal(
      freeColorRepaintState.filledCount,
      1,
      `Free Colour Mode repaint tap inside filled regionA must NOT spill into unfilled neighbor B (filledCount=${freeColorRepaintState.filledCount})`
    );
    assert.notEqual(
      freeColorRepaintState.colorA,
      colorAfterFirstFill,
      `Free Colour Mode repaint tap must update regionA color (${colorAfterFirstFill} -> ${freeColorRepaintState.colorA})`
    );
  });
}
