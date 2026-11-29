/**
 * [E2E Stage 15a] 2-peer BroadcastChannel WELCOME_STATE reload persistence, non-destructive Replay scrubbing & Reset Progress resetEpoch.
 */
import assert from 'node:assert/strict';
import {
  hostCoopRoom,
  joinCoopRoom,
  readTotalRemainingRegions,
  tapCanvasGrid,
  waitForAnimationFrames,
  waitForPuzzleLoaded,
} from '../helpers.mjs';

export async function runStage15CoopWelcomeReset({ context, page, BASE_URL, attachErrorListeners }) {
  // 12a. F7 & F8 (BUG-1, M-08, F-01): 2-peer BroadcastChannel WELCOME_STATE reload persistence, non-destructive Replay scrubbing & Reset Progress resetEpoch
  // Reset active puzzle cleanly first so both Peer A and localStorage start at 0 filled regions
  await page.getByTestId('topbar-coop-btn').click();
  await page.getByTestId('reset-progress-btn').waitFor({ state: 'visible', timeout: 3000 });
  await page.getByTestId('reset-progress-btn').click();
  await page.waitForFunction(
    () =>
      Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count')) === 0 &&
      (JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}').filledRegionIds || []).length === 0,
    undefined,
    { timeout: 5000 }
  );

  const totalPuzzleRegions27 = await readTotalRemainingRegions(page);
  assert.ok(totalPuzzleRegions27 > 10, `Expected > 10 total puzzle regions after reset, got ${totalPuzzleRegions27}`);

  // Boot Peer B while localStorage has 0 filled regions (100% deterministic, zero debounce race)
  const peerS2 = await context.newPage();
  attachErrorListeners(peerS2, 'peerS2-stage2');
  try {
    await peerS2.goto(`${BASE_URL}/?coop=1`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(peerS2);
    assert.equal(
      await readTotalRemainingRegions(peerS2),
      totalPuzzleRegions27,
      'Peer B must boot with 0 filled regions before joining Co-op room'
    );

    // Paint >= 3 regions on Peer A
    for (let attempt = 0; attempt < 4; attempt++) {
      const curFilledLen = await page.evaluate(() => {
        const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
        return Array.isArray(active.filledRegionIds) ? active.filledRegionIds.length : 0;
      });
      if (curFilledLen >= 3) break;
      await tapCanvasGrid(page, 0.42 + attempt * 0.04, 14, 30);
      await waitForAnimationFrames(page, 2);
    }

    const peerAStateBeforeRoom = await page.evaluate(() => {
      const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
      return {
        activeSnapshotId: active.activeSnapshotId,
        filledCount: Array.isArray(active.filledRegionIds) ? active.filledRegionIds.length : 0,
      };
    });
    assert.ok(
      peerAStateBeforeRoom.activeSnapshotId && peerAStateBeforeRoom.filledCount >= 3,
      `Expected >= 3 filled regions on Peer A before Co-op welcome/replay test, got ${peerAStateBeforeRoom.filledCount}`
    );
    const remainingPeerABeforeJoin = await readTotalRemainingRegions(page);

    // Host Co-op room on Peer A (live React state + room seedToken carry the >= 3 filled regions)
    const s2RoomCode = await hostCoopRoom(page);
    // INTENTIONAL_TIMING_WINDOW: debounce settle past 350ms viewport-save timer before clearing capy_active_session_v8 for WELCOME_STATE test
    await page.waitForTimeout(450);

    // Clear persisted localStorage fills after Peer A settles so only Peer B's WELCOME_STATE can repopulate capy_active_session_v8
    await page.evaluate((snapId) => {
      const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
      active.filledRegionIds = [];
      active.paintedRegionColors = {};
      localStorage.setItem('capy_active_session_v8', JSON.stringify(active));
      const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]').map((s) =>
        s.id === snapId ? { ...s, filledCount: 0, filledRegionIds: [], paintedRegionColors: {} } : s
      );
      localStorage.setItem('capy_snapshots_v8', JSON.stringify(snaps));
    }, peerAStateBeforeRoom.activeSnapshotId);

    await joinCoopRoom(peerS2, s2RoomCode, { waitForFilledCount: peerAStateBeforeRoom.filledCount });

    assert.equal(
      Number(await peerS2.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')),
      Number(await page.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')),
      'Peer B data-filled-count must match Peer A immediately upon WELCOME_STATE'
    );
    assert.equal(
      await readTotalRemainingRegions(peerS2),
      remainingPeerABeforeJoin,
      'Peer B must immediately merge Peer A filled regions upon WELCOME_STATE'
    );
    const savedActiveAfterWelcome = await peerS2.evaluate(() => {
      const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
      return Array.isArray(active.filledRegionIds) ? active.filledRegionIds.length : 0;
    });
    assert.equal(
      savedActiveAfterWelcome,
      peerAStateBeforeRoom.filledCount,
      'BUG-1: onWelcomeState must immediately persist welcomed filledRegionIds into capy_active_session_v8'
    );

    // Reload Peer B before painting any region and verify welcomed regions survive reload
    await peerS2.reload({ waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(peerS2);
    if (await peerS2.$('[data-testid="replay-exit-btn"]')) {
      await peerS2.locator('[data-testid="replay-exit-btn"]').click();
      await peerS2.getByTestId('replay-controls-window').waitFor({ state: 'hidden', timeout: 3000 });
    }
    assert.equal(
      await readTotalRemainingRegions(peerS2),
      remainingPeerABeforeJoin,
      'BUG-1: Reloading joining peer immediately after WELCOME_STATE must retain all welcomed regions'
    );

    // Rejoin s2RoomCode on Peer B so both peers are live for non-destructive Replay & Reset Progress sync
    await joinCoopRoom(peerS2, s2RoomCode);

    // Launch Replay on Peer A via Saves -> Replay, scrub backward to step 1, and exit non-destructively
    await page.getByTestId('topbar-coop-btn').click();
    await page.getByTestId(`save-card-${peerAStateBeforeRoom.activeSnapshotId}`).waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId(`save-card-${peerAStateBeforeRoom.activeSnapshotId}`).click();
    await page.getByTestId('save-action-replay').waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('save-action-replay').click();

    await page.getByTestId('replay-controls-window').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(
      await page.locator('[data-testid="replay-toggle-minimize-btn"]').count(),
      0,
      'Co-op ReplayControls must not render an expand/minimize toggle button'
    );
    await page.getByTestId('replay-scrubber').waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('replay-scrubber').fill('1');
    await page.waitForFunction(
      () => document.querySelector('[data-testid="replay-scrubber"]')?.value === '1',
      undefined,
      { timeout: 3000 }
    );
    await page.getByTestId('replay-exit-btn').click();
    await page.getByTestId('replay-controls-window').waitFor({ state: 'hidden', timeout: 3000 });

    // Exiting Replay after scrubbing backward must be non-destructive on both Peer A and Peer B
    assert.equal(
      Number(await page.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')),
      peerAStateBeforeRoom.filledCount,
      'Non-destructive Replay exit must preserve Peer A data-filled-count'
    );
    assert.equal(
      await readTotalRemainingRegions(page),
      remainingPeerABeforeJoin,
      'Non-destructive Replay exit must preserve Peer A remaining region count'
    );
    assert.equal(
      Number(await peerS2.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')),
      peerAStateBeforeRoom.filledCount,
      'Non-destructive Replay exit must preserve Peer B data-filled-count'
    );
    assert.equal(
      await readTotalRemainingRegions(peerS2),
      remainingPeerABeforeJoin,
      'Non-destructive Replay exit must preserve Peer B remaining region count'
    );

    // Trigger Reset Progress on Peer A and verify Peer B clears to 0 filled regions + resetEpoch increments
    await page.getByTestId('topbar-coop-btn').click();
    await page.getByTestId('reset-progress-btn').waitFor({ state: 'visible', timeout: 3000 });
    await page.getByTestId('reset-progress-btn').click();
    await page.waitForFunction(
      () => Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count')) === 0,
      undefined,
      { timeout: 5000 }
    );
    await peerS2.waitForFunction(
      () => Number(document.querySelector('[data-testid="topbar-saves-btn"]')?.getAttribute('data-filled-count')) === 0,
      undefined,
      { timeout: 5000 }
    );

    assert.equal(
      Number(await peerS2.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')),
      Number(await page.getByTestId('topbar-saves-btn').getAttribute('data-filled-count')),
      'M-08: Reset Progress data-filled-count must match (0) between Peer A and Peer B'
    );
    assert.equal(
      await readTotalRemainingRegions(page),
      totalPuzzleRegions27,
      'Reset Progress must clear Peer A back to 0 filled regions'
    );
    assert.equal(
      await readTotalRemainingRegions(peerS2),
      totalPuzzleRegions27,
      'M-08: Reset Progress must broadcast UNFILL_EVENT so Peer B clears to 0 filled regions'
    );
    const postResetEpochs = await page.evaluate((snapId) => {
      const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
      const snap = (JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]') || []).find(
        (s) => s.id === snapId
      );
      return {
        activeEpoch: active.resetEpoch ?? 0,
        snapEpoch: snap?.resetEpoch ?? 0,
      };
    }, peerAStateBeforeRoom.activeSnapshotId);
    assert.ok(
      postResetEpochs.activeEpoch >= 1 && postResetEpochs.snapEpoch >= 1,
      `F-01: Expected monotonic resetEpoch >= 1 in both active session (${postResetEpochs.activeEpoch}) and snapshot (${postResetEpochs.snapEpoch})`
    );
  } finally {
    await peerS2.close().catch(() => {});
  }

  await page.getByTestId('topbar-coop-btn').click();
  await page.getByTestId('leave-coop-room-btn').waitFor({ state: 'visible', timeout: 3000 });
  await page.getByTestId('leave-coop-room-btn').click();
  await page.getByTestId('active-coop-room-code').waitFor({ state: 'hidden', timeout: 3000 });
  await page.keyboard.press('Escape');
  await page.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });
}
