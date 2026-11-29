/**
 * [E2E 22-24] Large Text full UI scaling & Fat-Finger/Paint fixes, M4 $0 BYOC multi-provider login & Browser Storage Analyzer modal.
 */
import assert from 'node:assert/strict';
import {
  createSyntheticPngBuffer,
  tapCanvasGrid,
  waitForCondition,
  waitForPuzzleLoaded,
  withContext,
} from './helpers.mjs';
import { runStage22LargeTextViewports } from './stages/stage22-large-text-viewports.mjs';
import { runStage22PaintFreeColorJitter } from './stages/stage22-paint-freecolor-jitter.mjs';

export async function runAccessibilityByocE2e(ctx) {
  const { browser, BASE_URL, attachErrorListeners, logE2eStart, logE2ePass } = ctx;
    logE2eStart('Verifying Large Text full UI button scaling (360x780, 412x915, 1280x720), Fat-Finger coupling & Paint/Free-Colour fixes...');
    await runStage22LargeTextViewports({ browser, BASE_URL, attachErrorListeners });
    await runStage22PaintFreeColorJitter({ browser, BASE_URL, attachErrorListeners });
    logE2ePass('Large Text button scaling (360x780/412x915/640x360/1280x720), switch/slider/tab/centering, Fat-Finger coupling & Paint micro-jitter/Free-Colour fixes verified.');

    // E2E Stage 22: M4 $0 BYOC Multi-Provider Account Login, Auto-Sync & 360px Mobile Zero-Overflow
    logE2eStart('M4 $0 BYOC Multi-Provider Login UI, Play Store Default-Off Gate, Auto-Sync & 360px Mobile Zero-Overflow');
    await withContext(browser, { viewport: { width: 360, height: 740 } }, async (byocContext) => {
    const byocPage = await byocContext.newPage();
    attachErrorListeners(byocPage, 'm4-byoc');

    // 22a. Verify default Play Store compliance gate remains hidden when unconfigured & no ?coop=1
    await byocPage.goto(`${BASE_URL}/?skipTutorial=1`, { waitUntil: 'domcontentloaded' });
    await byocPage.getByTestId('topbar-settings-btn').waitFor({ state: 'visible', timeout: 15000 });
    await byocPage.getByTestId('topbar-settings-btn').click();
    await byocPage.getByTestId('settings-tab-saves').click();
    assert.equal(await byocPage.getByTestId('cloud-coop-hub').count(), 0, 'cloud-coop-hub must stay hidden by default');
    assert.equal(await byocPage.getByTestId('play-games-signin-btn').count(), 0, 'play-games-signin-btn must stay hidden by default');
    assert.equal(await byocPage.getByTestId('cloud-sync-btn').count(), 0, 'cloud-sync-btn must stay hidden by default');

    // 22b. Configure debug-gated mock Google + Microsoft tokens (Apple stays unconfigured & auto-hidden)
    const oneDriveStore = new Map();
    let oneDrivePutCount = 0;
    const googleDriveFiles = new Map();
    const googleDriveById = new Map();
    let googleUploadCount = 0;
    let googleFileSeq = 0;
    await byocContext.addInitScript(() => {
      try {
        localStorage.setItem('capy_cloud_explicit_signout_v1', '1');
      } catch {
        // Ignore
      }
      window.__capyMockGoogleOAuthToken = 'mock_google_e2e_token_m4';
      window.__capyMockMicrosoftOAuthToken = 'mock_ms_e2e_token_m4';
    });
    await byocPage.route(/^https:\/\/graph\.microsoft\.com\//, async (route) => {
      const req = route.request();
      const url = req.url();
      const match = /\/special\/approot:\/([^:/]+):\/content$/.exec(url);
      const fileName = match ? decodeURIComponent(match[1]) : 'unknown';
      if (req.method() === 'PUT') {
        oneDrivePutCount += 1;
        oneDriveStore.set(fileName, req.postData() || '{}');
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ id: fileName }),
        });
        return;
      }
      if (oneDriveStore.has(fileName)) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: oneDriveStore.get(fileName),
        });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
    });
    await byocPage.route(/^https:\/\/www\.googleapis\.com\//, async (route) => {
      const req = route.request();
      const reqUrl = new URL(req.url());
      const pathname = reqUrl.pathname;
      const method = req.method();
      if (pathname.includes('/oauth2/v3/userinfo')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            sub: 'google-e2e-sub-1',
            name: 'Capy Google',
            email: 'capy.google@example.com',
          }),
        });
        return;
      }
      if (pathname.startsWith('/upload/drive/v3/files')) {
        googleUploadCount += 1;
        const patchMatch = /^\/upload\/drive\/v3\/files\/([a-zA-Z0-9_-]+)$/.exec(pathname);
        const postData = req.postData() || '{}';
        let fileId = patchMatch ? patchMatch[1] : null;
        let fileName = 'capy_cloud_manifest_v2.json';
        if (!fileId) {
          const nameMatch = /"name"\s*:\s*"([^"]+)"/.exec(postData);
          if (nameMatch) fileName = nameMatch[1];
          const existing = googleDriveFiles.get(fileName);
          if (existing) {
            fileId = existing.id;
          } else {
            googleFileSeq += 1;
            fileId = `gdrive_file_${googleFileSeq}`;
          }
        } else {
          const existingById = googleDriveById.get(fileId);
          if (existingById) fileName = existingById.name;
        }
        const entry = {
          id: fileId,
          name: fileName,
          modifiedTime: new Date().toISOString(),
          body: postData,
        };
        googleDriveFiles.set(fileName, entry);
        googleDriveById.set(fileId, entry);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: entry.id,
            name: entry.name,
            modifiedTime: entry.modifiedTime,
          }),
        });
        return;
      }
      if (pathname.startsWith('/drive/v3/files')) {
        const downloadMatch = /^\/drive\/v3\/files\/([a-zA-Z0-9_-]+)$/.exec(pathname);
        if (downloadMatch && method === 'GET' && reqUrl.searchParams.get('alt') === 'media') {
          const entry = googleDriveById.get(downloadMatch[1]);
          if (entry) {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: entry.body,
            });
            return;
          }
          await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
          return;
        }
        if (method === 'GET') {
          const q = reqUrl.searchParams.get('q') || '';
          const qNameMatch = /name\s*=\s*'([^']+)'/.exec(q);
          const list = Array.from(googleDriveFiles.values())
            .filter((f) => !qNameMatch || f.name === qNameMatch[1])
            .map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime }));
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ files: list }),
          });
          return;
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await byocPage.goto(`${BASE_URL}/?coop=1&capy_debug=1&skipTutorial=1`, { waitUntil: 'domcontentloaded' });
    await byocPage.getByTestId('topbar-settings-btn').waitFor({ state: 'visible', timeout: 15000 });
    await byocPage.getByTestId('topbar-settings-btn').click();
    await byocPage.getByTestId('settings-tab-saves').click();
    await byocPage.getByTestId('cloud-account-card').waitFor({ state: 'visible', timeout: 10000 });

    // Both configured providers (Google + Microsoft) visible; unconfigured Apple auto-hidden
    await byocPage.getByTestId('play-games-signin-btn').waitFor({ state: 'visible', timeout: 5000 });
    await byocPage.getByTestId('cloud-signin-microsoft').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await byocPage.getByTestId('cloud-signin-apple').count(), 0, 'Unconfigured Apple sign-in button must stay auto-hidden');

    // Sign in with Microsoft OneDrive BYOC driver
    await byocPage.getByTestId('cloud-signin-microsoft').click();
    await byocPage.getByTestId('play-games-signout-btn').waitFor({ state: 'visible', timeout: 10000 });
    const cardText = await byocPage.getByTestId('cloud-account-card').innerText();
    assert.equal(cardText.includes('capy.ms@example.com'), true, `Expected Microsoft email in CloudAccountCard, got: ${cardText}`);
    await byocPage.getByTestId('cloud-last-synced').waitFor({ state: 'visible', timeout: 5000 });
    await byocPage.waitForFunction(
      () => document.querySelector('[data-testid="cloud-sync-status-badge"]')?.textContent?.includes('Synced') === true,
      null,
      { timeout: 10000 }
    );
    const statusBadgeText = await byocPage.getByTestId('cloud-sync-status-badge').innerText();
    assert.equal(statusBadgeText.includes('Synced'), true, `Expected Synced status badge, got: ${statusBadgeText}`);
    await byocPage.getByTestId('cloud-switch-google').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(oneDrivePutCount >= 1, true, 'Signing in with Microsoft must push manifest to OneDrive AppFolder');

    // Verify 360px mobile zero-overflow on CloudAccountCard
    const overflowInfo = await byocPage.evaluate(() => {
      const card = document.querySelector('[data-testid="cloud-account-card"]');
      if (!card) return { found: false, overflow: 999 };
      return { found: true, overflow: card.scrollWidth - card.clientWidth };
    });
    assert.equal(overflowInfo.found, true);
    assert.equal(
      overflowInfo.overflow <= 1,
      true,
      `CloudAccountCard must have zero horizontal overflow at 360px (overflow=${overflowInfo.overflow}px)`
    );

    // Close Settings, paint a region, and verify automatic background sync fires on online reconnect
    const putsBeforeAutoSync = oneDrivePutCount;
    await byocPage.keyboard.press('Escape');
    await byocPage.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });
    await tapCanvasGrid(byocPage, 0.45, 6, 60);
    await byocPage.evaluate(() => {
      window.dispatchEvent(new Event('online'));
    });
    await waitForCondition(() => oneDrivePutCount > putsBeforeAutoSync, 3000);
    assert.equal(
      oneDrivePutCount > putsBeforeAutoSync,
      true,
      `Automatic background sync must push updated manifest to OneDrive (before=${putsBeforeAutoSync}, after=${oneDrivePutCount})`
    );

    // Block 7: BYOC provider switching (Microsoft -> Google) & explicit sign-out
    await byocPage.getByTestId('topbar-settings-btn').click();
    await byocPage.getByTestId('settings-tab-saves').click();
    await byocPage.getByTestId('cloud-switch-google').waitFor({ state: 'visible', timeout: 5000 });
    await byocPage.getByTestId('cloud-switch-google').click();
    await byocPage.waitForFunction(
      () =>
        document.querySelector('[data-testid="cloud-account-card"]')?.textContent?.includes('capy.google@example.com') ===
          true &&
        document.querySelector('[data-testid="cloud-sync-status-badge"]')?.textContent?.includes('Synced') === true,
      null,
      { timeout: 10000 }
    );
    await byocPage.getByTestId('cloud-switch-microsoft').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(
      await byocPage.getByTestId('cloud-switch-google').count(),
      0,
      'After switching to Google, cloud-switch-google must hide'
    );
    assert.equal(
      googleUploadCount >= 1,
      true,
      `Switching to Google Drive BYOC must upload manifest via upload/drive/v3/files (got ${googleUploadCount})`
    );

    // Explicit sign-out must return to Local Profile, persist explicit signout flag, and restore sign-in buttons
    await byocPage.getByTestId('play-games-signout-btn').click();
    await byocPage.getByTestId('play-games-signin-btn').waitFor({ state: 'visible', timeout: 5000 });
    await byocPage.getByTestId('cloud-signin-microsoft').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await byocPage.getByTestId('play-games-signout-btn').count(), 0, 'Sign-out button must hide after sign-out');
    assert.equal(await byocPage.getByTestId('cloud-switch-google').count(), 0, 'cloud-switch-google must hide after sign-out');
    assert.equal(await byocPage.getByTestId('cloud-switch-microsoft').count(), 0, 'cloud-switch-microsoft must hide after sign-out');
    assert.equal(
      await byocPage.evaluate(() => localStorage.getItem('capy_cloud_explicit_signout_v1')),
      '1',
      'Explicit sign-out must persist capy_cloud_explicit_signout_v1 === "1"'
    );
    const postSignOutCardText = await byocPage.getByTestId('cloud-account-card').innerText();
    assert.equal(
      postSignOutCardText.includes('Local Profile') && !postSignOutCardText.includes('capy.google@example.com'),
      true,
      `Post sign-out CloudAccountCard must show Local Profile without prior email (got: ${postSignOutCardText})`
    );

    });
    logE2ePass('M4 $0 BYOC multi-provider login UI, provider switch (Microsoft -> Google), explicit sign-out, default-off gate, 360px zero-overflow & automatic background sync verified.');
}

export async function runStorageAnalyzerE2e(ctx) {
  const { browser, BASE_URL, attachErrorListeners, logE2eStart, logE2ePass } = ctx;
    // E2E Stage 24: Browser Storage Analyzer, Targeted Safe Cleanups, 360x780 Layout & Oversized Photo Compression
    logE2eStart('Browser Storage Analyzer modal, 360x780 zero-overflow, safe cleanups (caches/orphans/previews) & oversized photo upload compression');
    await withContext(browser, { viewport: { width: 360, height: 780 } }, async (storageContext) => {
    const storagePage = await storageContext.newPage();
    attachErrorListeners(storagePage, 'storage-analyzer');

    await storagePage.goto(`${BASE_URL}/?skipTutorial=1`, { waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(storagePage);
    await storagePage.waitForFunction(
      () => {
        try {
          const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
          return Array.isArray(snaps) && snaps.length >= 1;
        } catch {
          return false;
        }
      },
      undefined,
      { timeout: 15000 }
    );

    const liveSnapCountBefore = await storagePage.evaluate(() => {
      const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
      return snaps.length;
    });
    assert.equal(liveSnapCountBefore >= 1, true, 'Expected at least 1 active snapshot before seeding bloat');

    // Seed stale alpha caches, protected CapyGame cache/key, orphaned active IDB records, and sandboxed alpha preview DB
    await storagePage.evaluate(async () => {
      const c1 = await caches.open('capy-cache-v3.0.10:/capy/alpha/590/');
      await c1.put(
        new Request(`${location.origin}/capy/alpha/590/bundle.js`),
        new Response('a'.repeat(65536), {
          headers: { 'content-type': 'application/javascript', 'content-length': '65536' },
        })
      );
      const c2 = await caches.open('capy-cache-v3.0.11:/capy/alpha/615/');
      await c2.put(
        new Request(`${location.origin}/capy/alpha/615/bundle.js`),
        new Response('b'.repeat(32768), {
          headers: { 'content-type': 'application/javascript', 'content-length': '32768' },
        })
      );
      const otherCache = await caches.open('capygame-cache-v1');
      await otherCache.put(
        new Request(`${location.origin}/capygame/app.js`),
        new Response('g'.repeat(4096), {
          headers: { 'content-type': 'application/javascript', 'content-length': '4096' },
        })
      );

      // Seed orphaned records in active capy_game_storage_v8
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('capy_game_storage_v8', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('puzzles')) db.createObjectStore('puzzles');
          if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['puzzles', 'images'], 'readwrite');
          tx.objectStore('puzzles').put(
            { __capyCompactV2: 2, rleRegionMap: new Uint8Array(4096) },
            'orphan-snap-999'
          );
          tx.objectStore('images').put(
            new Blob([new Uint8Array(32768)], { type: 'image/png' }),
            'orphan-snap-999'
          );
          tx.objectStore('images').put(
            `data:image/webp;base64,${'A'.repeat(1024)}`,
            'preview_orphan-snap-999'
          );
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error);
          };
        };
        req.onerror = () => reject(req.error);
      });

      // Seed sandboxed alpha preview DB + Local Storage keys + protected sibling CapyGame key
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('capy_game_storage_v8_alpha', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('puzzles')) db.createObjectStore('puzzles');
          if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['puzzles'], 'readwrite');
          tx.objectStore('puzzles').put(
            { __capyCompactV2: 2, rleRegionMap: new Uint8Array(2048) },
            'alpha-snap-1'
          );
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error);
          };
        };
        req.onerror = () => reject(req.error);
      });

      localStorage.setItem(
        'capy_snapshots_v8__sandbox_alpha',
        JSON.stringify([{ id: 'alpha-snap-1', title: 'Alpha Preview Save' }])
      );
      localStorage.setItem('capy_game_save_v3', JSON.stringify({ capyWorld: 'protected' }));
    });

    // Open Menu -> Saves at 360x780 and verify saves-storage-info-btn + zero horizontal overflow
    await storagePage.getByTestId('topbar-settings-btn').click();
    await storagePage.getByTestId('settings-tab-saves').click();
    await storagePage.getByTestId('saves-storage-info-btn').waitFor({ state: 'visible', timeout: 5000 });

    const savesOverflow = await storagePage.evaluate(() => {
      const actionBar = document.querySelector('[data-testid="selected-save-action-bar"]');
      let node = actionBar?.parentElement || null;
      let scrollContainer = null;
      while (node && node !== document.body) {
        const oy = window.getComputedStyle(node).overflowY;
        if (oy === 'auto' || oy === 'scroll') {
          scrollContainer = node;
          break;
        }
        if (node.getAttribute('role') === 'dialog') break;
        node = node.parentElement;
      }
      return {
        actionBarOverflow: actionBar ? actionBar.scrollWidth - actionBar.clientWidth : 999,
        containerOverflow: scrollContainer
          ? scrollContainer.scrollWidth - scrollContainer.clientWidth
          : 999,
      };
    });
    assert.equal(
      savesOverflow.actionBarOverflow <= 1 && savesOverflow.containerOverflow <= 1,
      true,
      `Saves tab with Browser Storage button must have zero horizontal overflow at 360x780: ${JSON.stringify(savesOverflow)}`
    );

    // Open Browser Storage modal and verify breakdown sections + 360x780 zero overflow
    await storagePage.getByTestId('saves-storage-info-btn').click();
    await storagePage.getByTestId('browser-storage-modal').waitFor({ state: 'visible', timeout: 5000 });
    await storagePage.getByTestId('storage-quota-summary').waitFor({ state: 'visible', timeout: 10000 });
    await storagePage.getByTestId('storage-section-caches').waitFor({ state: 'visible', timeout: 5000 });
    await storagePage.getByTestId('storage-section-idb').waitFor({ state: 'visible', timeout: 5000 });
    await storagePage.getByTestId('storage-section-local').waitFor({ state: 'visible', timeout: 5000 });

    const modalText = await storagePage.getByTestId('browser-storage-modal').innerText();
    assert.equal(
      modalText.includes('Stale Alpha PR Previews (2)'),
      true,
      `Expected 2 stale alpha caches in Browser Storage modal, got:\n${modalText}`
    );
    assert.equal(
      modalText.includes('Orphaned Records (3)'),
      true,
      `Expected 3 orphaned IDB records in Browser Storage modal, got:\n${modalText}`
    );
    assert.equal(
      modalText.includes('Preview Channel DB (alpha)'),
      true,
      `Expected Preview Channel DB (alpha) in Browser Storage modal, got:\n${modalText}`
    );

    const modalOverflow = await storagePage.evaluate(() => {
      const modal = document.querySelector('[data-testid="browser-storage-modal"]');
      const body = modal?.querySelector('[data-testid="storage-modal-body"]');
      return {
        modalOverflow: modal ? modal.scrollWidth - modal.clientWidth : 999,
        bodyOverflow: body ? body.scrollWidth - body.clientWidth : 999,
      };
    });
    assert.equal(
      modalOverflow.modalOverflow <= 1 && modalOverflow.bodyOverflow <= 1,
      true,
      `BrowserStorageModal must have zero horizontal overflow at 360x780: ${JSON.stringify(modalOverflow)}`
    );

    // 24a. Safe Cleanup 1: Clear Stale & Offline Caches (zero save loss, preserves CapyGame cache)
    await storagePage.getByTestId('storage-clean-caches-btn').click();
    await storagePage.getByTestId('storage-clean-caches-confirm').click();
    await storagePage.getByTestId('storage-action-notice').waitFor({ state: 'visible', timeout: 10000 });
    const afterCacheClean = await storagePage.evaluate(async () => ({
      cacheNames: await caches.keys(),
      snapCount: JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]').length,
    }));
    assert.equal(
      afterCacheClean.cacheNames.some((n) => n.includes('/alpha/')),
      false,
      `Stale alpha caches must be deleted, remaining: ${afterCacheClean.cacheNames.join(', ')}`
    );
    assert.equal(
      afterCacheClean.cacheNames.includes('capygame-cache-v1'),
      true,
      'Non-Capy origin cache capygame-cache-v1 must stay protected'
    );
    assert.equal(
      afterCacheClean.snapCount,
      liveSnapCountBefore,
      'Clearing caches must preserve 100% of saved puzzles'
    );

    // 24b. Safe Cleanup 2: Clean Orphaned Save Data (zero save loss)
    await storagePage.getByTestId('storage-clean-orphans-btn').click();
    await storagePage.getByTestId('storage-clean-orphans-confirm').click();
    await storagePage.waitForFunction(
      () => {
        const btn = document.querySelector('[data-testid="storage-clean-orphans-btn"]');
        return Boolean(btn && btn.hasAttribute('disabled'));
      },
      undefined,
      { timeout: 10000 }
    );
    const afterOrphanClean = await storagePage.evaluate(async () => {
      const idbKeys = await new Promise((resolve, reject) => {
        const req = indexedDB.open('capy_game_storage_v8', 1);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['puzzles', 'images'], 'readonly');
          const pReq = tx.objectStore('puzzles').getAllKeys();
          const iReq = tx.objectStore('images').getAllKeys();
          let pKeys = [];
          let iKeys = [];
          pReq.onsuccess = () => {
            pKeys = pReq.result.map(String);
          };
          iReq.onsuccess = () => {
            iKeys = iReq.result.map(String);
          };
          tx.oncomplete = () => {
            db.close();
            resolve({ pKeys, iKeys });
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error);
          };
        };
        req.onerror = () => reject(req.error);
      });
      return {
        ...idbKeys,
        snapCount: JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]').length,
      };
    });
    assert.equal(afterOrphanClean.pKeys.includes('orphan-snap-999'), false);
    assert.equal(afterOrphanClean.iKeys.includes('orphan-snap-999'), false);
    assert.equal(afterOrphanClean.iKeys.includes('preview_orphan-snap-999'), false);
    assert.equal(afterOrphanClean.pKeys.length >= 1, true, 'Active puzzles must remain in IDB');
    assert.equal(afterOrphanClean.snapCount, liveSnapCountBefore);

    // 24c. Safe Cleanup 3: Clear Preview Channel Data (zero Production save loss & protects CapyGame)
    await storagePage.getByTestId('storage-clean-previews-btn').click();
    await storagePage.getByTestId('storage-clean-previews-confirm').click();
    await storagePage.waitForFunction(
      () => {
        const btn = document.querySelector('[data-testid="storage-clean-previews-btn"]');
        return (
          Boolean(btn && btn.hasAttribute('disabled')) &&
          localStorage.getItem('capy_snapshots_v8__sandbox_alpha') === null
        );
      },
      undefined,
      { timeout: 10000 }
    );
    const afterPreviewClean = await storagePage.evaluate(async () => {
      const dbList = typeof indexedDB.databases === 'function' ? await indexedDB.databases() : [];
      return {
        alphaLs: localStorage.getItem('capy_snapshots_v8__sandbox_alpha'),
        capyGameLs: localStorage.getItem('capy_game_save_v3'),
        prodSnapCount: JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]').length,
        hasAlphaDb: dbList.some((d) => d.name === 'capy_game_storage_v8_alpha'),
      };
    });
    assert.equal(afterPreviewClean.alphaLs, null);
    assert.equal(afterPreviewClean.hasAlphaDb, false);
    assert.equal(afterPreviewClean.prodSnapCount, liveSnapCountBefore);
    assert.equal(
      afterPreviewClean.capyGameLs !== null,
      true,
      'CapyGame capy_game_save_v3 must remain protected'
    );

    // 24d. Tab/Shift+Tab stays inside BrowserStorageModal and Escape restores focus to SettingsModal trigger
    await storagePage.waitForFunction(
      () => {
        const btn = document.querySelector('[data-testid="storage-close-btn"]');
        return Boolean(btn && !btn.hasAttribute('disabled'));
      },
      null,
      { timeout: 5000 }
    );
    await storagePage.evaluate(() => {
      const dialog = document.querySelector('[data-testid="browser-storage-modal"]');
      if (dialog instanceof HTMLElement) dialog.focus({ preventScroll: true });
    });
    await storagePage.keyboard.press('Tab');
    await storagePage.keyboard.press('Shift+Tab');
    const storageTrapInside = await storagePage.evaluate(() => {
      const dialog = document.querySelector('[data-testid="browser-storage-modal"]');
      const active = document.activeElement;
      return Boolean(dialog && active && dialog.contains(active) && active !== dialog);
    });
    assert.equal(
      storageTrapInside,
      true,
      'Tab/Shift+Tab must remain trapped inside BrowserStorageModal'
    );
    await storagePage.keyboard.press('Escape');
    await storagePage.getByTestId('browser-storage-modal').waitFor({ state: 'hidden', timeout: 5000 });
    await storagePage.getByTestId('settings-modal-close').waitFor({ state: 'visible', timeout: 3000 });
    const restoredStorageTrigger = await storagePage.evaluate(() => {
      const settingsDialog = document.querySelector('[role="dialog"][aria-modal="true"]');
      const active = document.activeElement;
      return {
        insideSettings: Boolean(settingsDialog && active && settingsDialog.contains(active)),
        testId: active?.getAttribute('data-testid') || '',
      };
    });
    assert.equal(
      restoredStorageTrigger.insideSettings,
      true,
      'Closing BrowserStorageModal via Escape must keep focus inside SettingsModal'
    );
    assert.equal(
      restoredStorageTrigger.testId,
      'saves-storage-info-btn',
      `Closing BrowserStorageModal via Escape must restore focus to saves-storage-info-btn (got "${restoredStorageTrigger.testId}")`
    );
    await storagePage.getByTestId('settings-modal-close').click();
    await storagePage.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });

    // 24e. Oversized custom photo upload compression (2200x240 > 400 KB PNG -> downscaled <= 2048px & smaller WebP)
    const oversizedPngBuffer = createSyntheticPngBuffer(2200, 240);
    assert.equal(
      oversizedPngBuffer.length > 400_000,
      true,
      `Expected synthetic oversized PNG > 400 KB, got ${oversizedPngBuffer.length} B`
    );

    const snapIdBeforeOversized = await storagePage.evaluate(
      () => JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}').activeSnapshotId || null
    );
    await storagePage.locator('input[type="file"][accept="image/*"]').setInputFiles({
      name: 'oversized_test_photo.png',
      mimeType: 'image/png',
      buffer: oversizedPngBuffer,
    });
    await storagePage.waitForFunction(
      (prevId) => {
        const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
        return Boolean(active.activeSnapshotId && active.activeSnapshotId !== prevId);
      },
      snapIdBeforeOversized,
      { timeout: 25000 }
    );
    await waitForPuzzleLoaded(storagePage);

    const compressedUploadInfo = await storagePage.evaluate(async () => {
      const active = JSON.parse(localStorage.getItem('capy_active_session_v8') || '{}');
      const snapId = active.activeSnapshotId;
      for (let attempt = 0; attempt < 30; attempt++) {
        const blob = await new Promise((resolve) => {
          const req = indexedDB.open('capy_game_storage_v8', 1);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('images', 'readonly');
            const g = tx.objectStore('images').get(snapId);
            g.onsuccess = () => {
              db.close();
              resolve(g.result || null);
            };
            g.onerror = () => {
              db.close();
              resolve(null);
            };
          };
          req.onerror = () => resolve(null);
        });
        if (blob instanceof Blob) {
          const bmp = await createImageBitmap(blob);
          const dims = { width: bmp.width, height: bmp.height };
          bmp.close();
          return { size: blob.size, type: blob.type, ...dims };
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      return null;
    });
    assert.ok(compressedUploadInfo, 'Compressed custom upload blob must persist in STORE_IMAGES');
    assert.equal(
      compressedUploadInfo.size < oversizedPngBuffer.length,
      true,
      `Expected compressed blob (${compressedUploadInfo.size} B) < raw PNG (${oversizedPngBuffer.length} B)`
    );
    assert.equal(
      compressedUploadInfo.width <= 2048 && compressedUploadInfo.height <= 2048,
      true,
      `Expected compressed dimensions <= 2048px, got ${compressedUploadInfo.width}x${compressedUploadInfo.height}`
    );

    // 24f. Cleanup 4: Clear All Capy Storage resets custom settings, reloads starter sample & protects CapyGame
    await storagePage.getByTestId('topbar-settings-btn').click();
    await storagePage.getByTestId('settings-tab-settings').click();
    await storagePage.getByTestId('setting-free-color-mode').click();
    const freeColorBeforeClear = await storagePage.evaluate(
      () => Boolean(JSON.parse(localStorage.getItem('capy_user_settings_v8') || '{}').isFreeColorMode)
    );
    assert.equal(freeColorBeforeClear, true, 'Expected Free Color Mode setting persisted before Clear All');

    await storagePage.getByTestId('settings-tab-saves').click();
    await storagePage.getByTestId('saves-storage-info-btn').click();
    await storagePage.getByTestId('browser-storage-modal').waitFor({ state: 'visible', timeout: 5000 });
    await storagePage.getByTestId('storage-clean-all-btn').waitFor({ state: 'visible', timeout: 10000 });
    await storagePage.getByTestId('storage-clean-all-btn').click();
    await storagePage.getByTestId('storage-clean-all-confirm').click();
    await storagePage.getByTestId('storage-action-notice').waitFor({ state: 'visible', timeout: 15000 });
    await storagePage.waitForFunction(
      () => {
        const closeBtn = document.querySelector('[data-testid="storage-close-btn"]');
        return Boolean(closeBtn && !closeBtn.hasAttribute('disabled'));
      },
      undefined,
      { timeout: 15000 }
    );
    await storagePage.keyboard.press('Escape');
    await storagePage.getByTestId('browser-storage-modal').waitFor({ state: 'hidden', timeout: 5000 });
    await storagePage.getByTestId('settings-modal-close').click();
    await storagePage.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });
    await waitForPuzzleLoaded(storagePage);
    await storagePage.waitForFunction(
      () => {
        try {
          const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
          return Array.isArray(snaps) && snaps.length === 1;
        } catch {
          return false;
        }
      },
      undefined,
      { timeout: 15000 }
    );
    const afterClearAll = await storagePage.evaluate(async () => {
      const settingsRaw = localStorage.getItem('capy_user_settings_v8');
      const parsedSettings = settingsRaw ? JSON.parse(settingsRaw) : null;
      const snaps = JSON.parse(localStorage.getItem('capy_snapshots_v8') || '[]');
      const cacheNames = await caches.keys();
      return {
        isFreeColorMode: parsedSettings ? Boolean(parsedSettings.isFreeColorMode) : false,
        snapCount: snaps.length,
        capyGameLs: localStorage.getItem('capy_game_save_v3'),
        hasCapyGameCache: cacheNames.includes('capygame-cache-v1'),
      };
    });
    assert.equal(
      afterClearAll.isFreeColorMode,
      false,
      'Clear All Capy Storage must reset custom settings instead of resurrecting isFreeColorMode'
    );
    assert.equal(afterClearAll.snapCount, 1, 'Clear All must reload a fresh starter sample snapshot');
    assert.equal(
      afterClearAll.capyGameLs !== null && afterClearAll.hasCapyGameCache,
      true,
      'Clear All Capy Storage must preserve CapyGame localStorage key and CacheStorage'
    );

    });
    logE2ePass('Browser Storage Analyzer modal, 360x780 zero-overflow, all 4 cleanups, Escape isolation & oversized photo upload compression verified.');
}

export async function runAccessibilityByocStorageE2e(ctx) {
  await runAccessibilityByocE2e(ctx);
  await runStorageAnalyzerE2e(ctx);
}
