import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export async function runAnalyticsWorkerTests(vite) {
  const projectRoot = vite.config.root;
  const repoRoot = path.resolve(projectRoot, '..');

  const protocolMod = await vite.ssrLoadModule('/../worker/analyticsProtocol.ts');
  const clientMod = await vite.ssrLoadModule('/src/services/GameAnalyticsService.ts');

  const { createServer } = await import('vite');
  const workerVite = await createServer({
    root: projectRoot,
    configFile: false,
    plugins: [
      {
        name: 'capy-analytics-cf-virtual',
        resolveId(id) {
          if (id === 'cloudflare:workers') return '\0cloudflare:workers';
        },
        load(id) {
          if (id === '\0cloudflare:workers') {
            return 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }\n';
          }
        },
      },
    ],
    server: { middlewareMode: true, hmr: false, ws: false, watch: null, fs: { allow: [repoRoot] } },
    optimizeDeps: { noDiscovery: true },
    appType: 'custom',
    logLevel: 'error',
  });
  let workerMod;
  try {
    workerMod = await workerVite.ssrLoadModule('/../worker/index.ts');
  } finally {
    await workerVite.close();
  }

  // 1. Protocol validation: valid batch, sanitization, and schema mapping
  {
    const payload = JSON.stringify({
      appVersion: '3.3.1',
      platform: 'android_webview',
      sessionNonce: 'abcdef123456',
      viewportBucket: 'mobile_portrait',
      events: [
        {
          name: 'puzzle_complete',
          contextPrimary: 'Gallery / Daily!',
          contextSecondary: 'Capy_Forest.webp',
          count: 1,
          durationSec: 124.567,
          valuePrimary: 420,
          valueSecondary: 1,
        },
      ],
    });
    const res = protocolMod.validateAnalyticsBatchPayload(payload);
    assert.equal(res.ok, true, 'Valid analytics batch must pass validation');
    assert.equal(res.payload.platform, 'android_webview');
    assert.equal(res.payload.events[0].contextPrimary, 'gallery_/_daily');
    assert.equal(res.payload.events[0].durationSec, 124.57);

    const points = protocolMod.buildAnalyticsDataPoints(res.payload, 'us');
    assert.equal(points.length, 1);
    assert.deepEqual(points[0].indexes, ['puzzle_complete']);
    assert.equal(points[0].blobs[0], 'puzzle_complete');
    assert.equal(points[0].blobs[1], '3.3.1');
    assert.equal(points[0].blobs[2], 'android_webview');
    assert.equal(points[0].blobs[5], 'abcdef123456');
    assert.equal(points[0].blobs[6], 'US');
    assert.equal(points[0].blobs[7], 'mobile_portrait');
    assert.deepEqual(points[0].doubles, [1, 124.57, 420, 1]);
  }

  // 2. Protocol rejection cases: unknown event, >25 batch, >8KB body, malformed JSON
  {
    const badEvent = protocolMod.validateAnalyticsBatchPayload(
      JSON.stringify({ events: [{ name: 'arbitrary_custom_pii' }] })
    );
    assert.equal(badEvent.ok, false);
    assert.equal(badEvent.status, 400);

    const tooMany = protocolMod.validateAnalyticsBatchPayload(
      JSON.stringify({
        events: Array.from({ length: 26 }, () => ({ name: 'session_start' })),
      })
    );
    assert.equal(tooMany.ok, false);
    assert.equal(tooMany.status, 400);

    const oversized = protocolMod.validateAnalyticsBatchPayload(
      JSON.stringify({ events: [{ name: 'session_start', pad: 'x'.repeat(9000) }] })
    );
    assert.equal(oversized.ok, false);
    assert.equal(oversized.status, 413);

    assert.equal(protocolMod.validateAnalyticsBatchPayload('{not-json').ok, false);
  }

  // 3. Worker /api/analytics route handling (CORS, OPTIONS, POST, 403, 415, 429, WAE write)
  {
    const written = [];
    const env = {
      ASSETS: { fetch: async () => new Response('ok') },
      GAME_ANALYTICS: {
        writeDataPoint(point) {
          written.push(point);
        },
      },
      ANALYTICS_RATE_LIMITER: {
        async limit() {
          return { success: true };
        },
      },
    };

    const optRes = await workerMod.default.fetch(
      new Request('https://capypaint.com/api/analytics', {
        method: 'OPTIONS',
        headers: { Origin: 'https://appassets.androidplatform.net' },
      }),
      env
    );
    assert.equal(optRes.status, 204);
    assert.equal(
      optRes.headers.get('Access-Control-Allow-Origin'),
      'https://appassets.androidplatform.net'
    );

    const badOriginRes = await workerMod.default.fetch(
      new Request('https://capypaint.com/api/analytics', {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ events: [{ name: 'session_start' }] }),
      }),
      env
    );
    assert.equal(badOriginRes.status, 403);

    const badTypeRes = await workerMod.default.fetch(
      new Request('https://capypaint.com/api/analytics', {
        method: 'POST',
        headers: {
          Origin: 'https://capypaint.com',
          'Content-Type': 'application/xml',
        },
        body: '<xml/>',
      }),
      env
    );
    assert.equal(badTypeRes.status, 415);

    const okRes = await workerMod.default.fetch(
      new Request('https://capypaint.com/api/analytics', {
        method: 'POST',
        headers: {
          Origin: 'https://capypaint.com',
          'Content-Type': 'text/plain',
        },
        body: JSON.stringify({
          appVersion: '3.3.1',
          platform: 'web',
          sessionNonce: 'deadbeef1234',
          viewportBucket: 'desktop',
          events: [{ name: 'session_start' }, { name: 'tutorial_complete' }],
        }),
      }),
      env
    );
    assert.equal(okRes.status, 204);
    assert.equal(written.length, 2);
    assert.equal(written[0].blobs[0], 'session_start');
    assert.equal(written[1].blobs[0], 'tutorial_complete');
    assert.equal(okRes.headers.get('X-Content-Type-Options'), 'nosniff');

    const limitedRes = await workerMod.default.fetch(
      new Request('https://capypaint.com/api/analytics', {
        method: 'POST',
        headers: {
          Origin: 'https://capypaint.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ events: [{ name: 'session_start' }] }),
      }),
      {
        ...env,
        ANALYTICS_RATE_LIMITER: {
          async limit() {
            return { success: false };
          },
        },
      }
    );
    assert.equal(limitedRes.status, 429);

    const mirrorOptRes = await workerMod.default.fetch(
      new Request('https://capypaint.com/api/analytics', {
        method: 'OPTIONS',
        headers: { Origin: 'https://paint.capyboop.com' },
      }),
      env
    );
    assert.equal(mirrorOptRes.status, 204);
    assert.equal(
      mirrorOptRes.headers.get('Access-Control-Allow-Origin'),
      'https://paint.capyboop.com'
    );

    const pathOriginRes = await workerMod.default.fetch(
      new Request('https://capypaint.com/api/analytics', {
        method: 'OPTIONS',
        headers: { Origin: 'https://capypaint.com/subpath' },
      }),
      env
    );
    assert.equal(pathOriginRes.status, 403);

    // Streaming oversized body without Content-Length must abort with 413 Analytics payload error
    const bigChunk = new TextEncoder().encode(
      JSON.stringify({ events: [{ name: 'session_start', pad: 'x'.repeat(9000) }] })
    );
    const streamReq = new Request('https://capypaint.com/api/analytics', {
      method: 'POST',
      headers: {
        Origin: 'https://capypaint.com',
        'Content-Type': 'application/json',
      },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(bigChunk);
          controller.close();
        },
      }),
      duplex: 'half',
    });
    const streamRes = await workerMod.default.fetch(streamReq, env);
    assert.equal(streamRes.status, 413);
    const streamJson = await streamRes.json();
    assert.match(String(streamJson.error || ''), /^Analytics payload exceeds/);
  }

  // 4. Client GameAnalyticsService: opt-out, privacy signals, host eligibility, batching & dedupe
  try {
    clientMod.resetGameAnalyticsForTest();
    assert.equal(
      clientMod.isAnalyticsHostEligible({ hostname: 'capypaint.com' }),
      true
    );
    assert.equal(
      clientMod.isAnalyticsHostEligible({ hostname: 'appassets.androidplatform.net' }),
      true
    );
    assert.equal(
      clientMod.isAnalyticsHostEligible({ hostname: 'localhost' }),
      false
    );
    assert.equal(
      clientMod.isAnalyticsHostEligible({ hostname: 'capyboop.github.io' }),
      false
    );

    const prodRuntime = {
      location: { hostname: 'capypaint.com' },
      navigator: { webdriver: false, doNotTrack: null, globalPrivacyControl: false, onLine: true },
    };

    assert.equal(
      clientMod.shouldEmitAnalytics({
        ...prodRuntime,
        navigator: { ...prodRuntime.navigator, webdriver: true },
      }),
      false,
      'Must suppress analytics under webdriver automation'
    );
    assert.equal(
      clientMod.shouldEmitAnalytics({
        ...prodRuntime,
        navigator: { ...prodRuntime.navigator, doNotTrack: '1' },
      }),
      false,
      'Must honor Do Not Track'
    );
    assert.equal(
      clientMod.shouldEmitAnalytics({
        ...prodRuntime,
        navigator: { ...prodRuntime.navigator, globalPrivacyControl: true },
      }),
      false,
      'Must honor Global Privacy Control'
    );

    clientMod.configureGameAnalytics({ enabled: true });
    assert.equal(
      clientMod.trackGameEvent('puzzle_start', { contextPrimary: 'gallery' }, prodRuntime),
      true
    );
    assert.equal(clientMod.trackClientErrorScope('TestScope', prodRuntime), true);
    assert.equal(
      clientMod.trackClientErrorScope('TestScope', prodRuntime),
      false,
      'Duplicate error scopes in same session must be deduplicated'
    );
    assert.equal(clientMod.getQueuedAnalyticsEventsForTest().length, 2);

    const posted = [];
    const flushed = await clientMod.flushGameAnalytics(false, prodRuntime, async (url, init) => {
      posted.push({ url, body: JSON.parse(String(init?.body || '{}')) });
      return new Response(null, { status: 204 });
    });
    assert.equal(flushed, true);
    assert.equal(posted.length, 1);
    assert.equal(posted[0].url, '/api/analytics');
    assert.equal(posted[0].body.events.length, 2);

    // Turning analytics off clears queue immediately and blocks subsequent events
    clientMod.trackGameEvent('tutorial_complete', {}, prodRuntime);
    assert.equal(clientMod.getQueuedAnalyticsEventsForTest().length, 1);
    clientMod.configureGameAnalytics({ enabled: false });
    assert.equal(clientMod.getQueuedAnalyticsEventsForTest().length, 0);
    assert.equal(clientMod.trackGameEvent('tutorial_complete', {}, prodRuntime), false);

    // visibilitychange(hidden) followed immediately by pagehide must emit only one session_end
    const prevWin = globalThis.window;
    const prevDoc = globalThis.document;
    const prevNav = globalThis.navigator;
    const prevFetch = globalThis.fetch;
    try {
      clientMod.resetGameAnalyticsForTest();
      const docListeners = new Map();
      const winListeners = new Map();
      const beaconCount = { calls: 0 };
      const mockDoc = {
        visibilityState: 'visible',
        addEventListener(ev, fn) {
          docListeners.set(ev, fn);
        },
        removeEventListener(ev) {
          docListeners.delete(ev);
        },
      };
      const mockWin = {
        location: { hostname: 'capypaint.com' },
        innerWidth: 1280,
        innerHeight: 720,
        addEventListener(ev, fn) {
          winListeners.set(ev, fn);
        },
        removeEventListener(ev) {
          winListeners.delete(ev);
        },
      };
      const mockNav = {
        webdriver: false,
        doNotTrack: null,
        globalPrivacyControl: false,
        onLine: true,
        sendBeacon() {
          beaconCount.calls += 1;
          return true;
        },
      };
      globalThis.window = mockWin;
      globalThis.document = mockDoc;
      Object.defineProperty(globalThis, 'navigator', {
        value: mockNav,
        configurable: true,
        writable: true,
      });
      globalThis.fetch = async () => new Response(null, { status: 204 });

      clientMod.configureGameAnalytics({ enabled: true });
      clientMod.startGameAnalyticsSession();
      mockDoc.visibilityState = 'hidden';
      docListeners.get('visibilitychange')?.();
      winListeners.get('pagehide')?.();
      assert.equal(
        beaconCount.calls,
        1,
        'visibilitychange(hidden) + pagehide must emit only one session_end beacon'
      );

      // Returning visible and hiding again emits a second session_end
      mockDoc.visibilityState = 'visible';
      docListeners.get('visibilitychange')?.();
      mockDoc.visibilityState = 'hidden';
      docListeners.get('visibilitychange')?.();
      assert.equal(
        beaconCount.calls,
        2,
        'Returning visible and hiding again should emit a new session_end beacon'
      );

      // Region-aware GA4 Consent Mode v2 lazy init, event forwarding, DebugView, and opt-out flag
      assert.equal(clientMod.DEFAULT_GA_MEASUREMENT_ID, 'G-PB9QNQCD7Q');
      assert.equal(clientMod.GA4_APP_NAME, 'capy_paint');
      assert.equal(clientMod.GA4_COOKIELESS_REGIONS.length, 32);
      assert.ok(
        clientMod.GA4_COOKIELESS_REGIONS.includes('DE') &&
          clientMod.GA4_COOKIELESS_REGIONS.includes('GB') &&
          clientMod.GA4_COOKIELESS_REGIONS.includes('CH')
      );
      assert.ok(!clientMod.GA4_COOKIELESS_REGIONS.includes('US'));
      assert.equal(clientMod.resolveGaMeasurementId(), 'G-PB9QNQCD7Q');
      assert.equal(clientMod.resolveGaMeasurementId('G-CAPYTEST01'), 'G-CAPYTEST01');
      assert.equal(clientMod.resolveGaMeasurementId('off'), null);
      assert.equal(clientMod.resolveGaMeasurementId('none'), null);
      assert.equal(clientMod.normalizeGaMeasurementId('g-abc12345'), 'G-ABC12345');
      assert.equal(clientMod.normalizeGaMeasurementId('javascript:alert(1)'), null);
      assert.equal(clientMod.isGaDebugModeEnabled({ search: '?ga_debug=1' }), true);
      assert.equal(clientMod.isGaDebugModeEnabled({ search: '?x=1&ga_debug=true' }), true);
      assert.equal(clientMod.isGaDebugModeEnabled({ search: '?ga_debug=0' }), false);
      assert.equal(clientMod.isGaDebugModeEnabled({ search: '' }), false);
      const appendedScripts = [];
      delete mockWin.dataLayer;
      delete mockWin.gtag;
      mockDoc.querySelector = () => null;
      mockDoc.createElement = () => ({
        async: false,
        src: '',
        attrs: {},
        setAttribute(k, v) {
          this.attrs[k] = v;
        },
      });
      mockDoc.head = {
        appendChild(el) {
          appendedScripts.push(el);
        },
      };
      const gaRuntime = {
        location: { hostname: 'capypaint.com', search: '?ga_debug=1' },
        navigator: mockNav,
        explicitGaMeasurementId: 'G-CAPYTEST01',
      };
      clientMod.resetGameAnalyticsForTest();
      clientMod.configureGameAnalytics({ enabled: true });
      clientMod.trackGameEvent(
        'menu_action',
        { contextPrimary: 'settings_open', contextSecondary: 'settings' },
        gaRuntime
      );
      assert.equal(appendedScripts.length, 1);
      assert.equal(
        appendedScripts[0].src,
        'https://www.googletagmanager.com/gtag/js?id=G-CAPYTEST01'
      );
      assert.equal(Array.isArray(mockWin.dataLayer), true);
      const consentDefaultIndices = mockWin.dataLayer
        .map((entry, idx) => (entry[0] === 'consent' && entry[1] === 'default' ? idx : -1))
        .filter((idx) => idx >= 0);
      const configIdx = mockWin.dataLayer.findIndex((entry) => entry[0] === 'config');
      assert.equal(consentDefaultIndices.length, 2, 'GA4 must emit regional + global Consent Mode v2 defaults');
      assert.ok(
        consentDefaultIndices[1] < configIdx,
        'GA4 must emit Consent Mode v2 defaults before config'
      );
      const regionConsentCall = mockWin.dataLayer[consentDefaultIndices[0]];
      const globalConsentCall = mockWin.dataLayer[consentDefaultIndices[1]];
      assert.equal(
        Object.prototype.toString.call(regionConsentCall),
        '[object Arguments]',
        'gtagProxy must push native Arguments objects for gtag.js compatibility'
      );
      assert.deepEqual(regionConsentCall[2], {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
        region: [...clientMod.GA4_COOKIELESS_REGIONS],
      });
      assert.deepEqual(globalConsentCall[2], {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      });
      assert.equal(mockWin.dataLayer[configIdx][2].allow_google_signals, false);
      assert.equal(mockWin.dataLayer[configIdx][2].allow_ad_personalization_signals, false);
      assert.equal(mockWin.dataLayer[configIdx][2].send_page_view, true);
      assert.equal(mockWin.dataLayer[configIdx][2].app_name, 'capy_paint');
      assert.equal(mockWin.dataLayer[configIdx][2].debug_mode, true);
      const eventCall = mockWin.dataLayer.find(
        (entry) => entry[0] === 'event' && entry[1] === 'menu_action'
      );
      assert.ok(eventCall, 'GA4 must forward menu_action events');
      assert.equal(eventCall[2].context_primary, 'settings_open');
      assert.equal(eventCall[2].app_name, 'capy_paint');
      assert.equal(eventCall[2].debug_mode, true);

      // Suppressed on localhost, DNT, GPC, and webdriver
      assert.equal(
        clientMod.ensureGa4Initialized({
          location: { hostname: 'localhost' },
          navigator: mockNav,
          explicitGaMeasurementId: 'G-CAPYTEST01',
        }),
        null
      );
      assert.equal(
        clientMod.ensureGa4Initialized({
          location: { hostname: 'capypaint.com' },
          navigator: { ...mockNav, doNotTrack: '1' },
          explicitGaMeasurementId: 'G-CAPYTEST01',
        }),
        null
      );

      // Batched paint_activity counter aggregates deltas into one event on flush
      clientMod.accumulateGameCounter('paint_activity', 'gallery', 'capybara', 5, { valuePrimary: 5 }, gaRuntime);
      clientMod.accumulateGameCounter('paint_activity', 'gallery', 'capybara', 7, { valuePrimary: 12 }, gaRuntime);
      const postedBatches = [];
      await clientMod.flushGameAnalytics(false, gaRuntime, async (_url, init) => {
        postedBatches.push(JSON.parse(String(init?.body || '{}')));
        return new Response(null, { status: 204 });
      });
      const paintEv = postedBatches[0]?.events?.find((e) => e.name === 'paint_activity');
      assert.equal(paintEv?.count, 12, 'paint_activity deltas must aggregate into a single count');
      assert.equal(paintEv?.valuePrimary, 12);

      // Disabling analytics sets ga-disable-<id> = true, emits consent update (denied), and clears pending counters immediately
      clientMod.accumulateGameCounter('paint_activity', 'gallery', 'capybara', 3, { valuePrimary: 15 }, gaRuntime);
      clientMod.configureGameAnalytics({ enabled: false });
      assert.equal(mockWin['ga-disable-G-CAPYTEST01'], true);
      const consentUpdateCall = mockWin.dataLayer.find(
        (entry) => entry[0] === 'consent' && entry[1] === 'update'
      );
      assert.ok(consentUpdateCall, 'Opt-out must emit gtag consent update to denied');
      assert.deepEqual(consentUpdateCall[2], {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
      });
      assert.equal(clientMod.getQueuedAnalyticsEventsForTest().length, 0);

      // Toggling analytics OFF -> ON re-arms session_end timing cleanly
      const beaconsAfterReenable = [];
      clientMod.resetGameAnalyticsForTest();
      mockDoc.visibilityState = 'visible';
      mockNav.sendBeacon = (url, blobOrStr) => {
        beaconsAfterReenable.push({ url, payload: String(blobOrStr) });
        return true;
      };
      clientMod.configureGameAnalytics({ enabled: true });
      clientMod.startGameAnalyticsSession();
      // Hide while opted-out zeroes sessionStartedAtMs without emitting a beacon; re-enabling re-arms it
      clientMod.configureGameAnalytics({ enabled: false });
      mockDoc.visibilityState = 'hidden';
      docListeners.get('visibilitychange')?.();
      assert.equal(beaconsAfterReenable.length, 0);
      mockDoc.visibilityState = 'visible';
      clientMod.configureGameAnalytics({ enabled: true });
      mockDoc.visibilityState = 'hidden';
      docListeners.get('visibilitychange')?.();
      assert.equal(
        beaconsAfterReenable.length,
        1,
        'Re-enabling analytics must re-arm sessionStartedAtMs so hide emits session_end'
      );

      // Android native WebView bridge must suppress GA4 gtag script injection completely
      const webViewScripts = [];
      const prevAndroid = mockWin.CapyAndroid;
      mockDoc.visibilityState = 'visible';
      mockDoc.head = {
        appendChild(el) {
          webViewScripts.push(el);
        },
      };
      delete mockWin.dataLayer;
      delete mockWin.gtag;
      mockWin.CapyAndroid = { getAppVersion: () => '3.3.1' };
      clientMod.resetGameAnalyticsForTest();
      clientMod.configureGameAnalytics({ enabled: true });
      clientMod.trackGameEvent('menu_action', { contextPrimary: 'settings_open' }, gaRuntime);
      assert.equal(
        webViewScripts.length,
        0,
        'Android WebView bridge must never inject Google Analytics scripts'
      );
      assert.equal(
        mockWin.dataLayer,
        undefined,
        'Android WebView bridge must not initialize gtag dataLayer'
      );
      if (prevAndroid === undefined) delete mockWin.CapyAndroid;
      else mockWin.CapyAndroid = prevAndroid;

      // Transient 429/5xx/network flush errors requeue events; non-transient 4xx drops them
      clientMod.resetGameAnalyticsForTest();
      clientMod.configureGameAnalytics({ enabled: true });
      clientMod.trackGameEvent('tutorial_complete', {}, prodRuntime);
      assert.equal(clientMod.getQueuedAnalyticsEventsForTest().length, 1);
      const errFlush = await clientMod.flushGameAnalytics(false, prodRuntime, async () =>
        new Response(null, { status: 503 })
      );
      assert.equal(errFlush, false);
      assert.equal(
        clientMod.getQueuedAnalyticsEventsForTest().length,
        1,
        'Transient 503 flush must requeue pending events for next attempt'
      );
      const rateLimitFlush = await clientMod.flushGameAnalytics(false, prodRuntime, async () =>
        new Response(null, { status: 429 })
      );
      assert.equal(rateLimitFlush, false);
      assert.equal(
        clientMod.getQueuedAnalyticsEventsForTest().length,
        1,
        'Transient 429 flush must requeue pending events for next attempt'
      );
      const rejectFlush = await clientMod.flushGameAnalytics(false, prodRuntime, async () => {
        throw new Error('offline');
      });
      assert.equal(rejectFlush, false);
      assert.equal(
        clientMod.getQueuedAnalyticsEventsForTest().length,
        1,
        'Network-error flush must retain queued events'
      );
      clientMod.resetGameAnalyticsForTest();
      clientMod.configureGameAnalytics({ enabled: true });
      for (const permanentStatus of [400, 413]) {
        clientMod.trackGameEvent('tutorial_complete', {}, prodRuntime);
        assert.equal(clientMod.getQueuedAnalyticsEventsForTest().length, 1);
        const badFlush = await clientMod.flushGameAnalytics(false, prodRuntime, async () =>
          new Response(null, { status: permanentStatus })
        );
        assert.equal(badFlush, false);
        assert.equal(
          clientMod.getQueuedAnalyticsEventsForTest().length,
          0,
          `Permanent HTTP ${permanentStatus} flush must drop malformed batch instead of requeuing forever`
        );
      }

      // Stub gtag dataLayer proxy caps queued stub entries === 200 when unhydrated,
      // then resumes forwarding once gtag.js replaces dataLayer.push with its own processor
      delete mockWin.gtag;
      mockWin.dataLayer = [];
      clientMod.resetGameAnalyticsForTest();
      clientMod.configureGameAnalytics({ enabled: true });
      for (let i = 0; i < 240; i++) {
        clientMod.trackGameEvent('menu_action', { contextPrimary: `item_${i}` }, gaRuntime);
      }
      assert.equal(
        mockWin.dataLayer.length,
        200,
        `Stub dataLayer proxy must cap unhydrated queue at exactly 200 entries, got ${mockWin.dataLayer.length}`
      );
      const hydratedPushes = [];
      mockWin.dataLayer.push = function hydratedPush(...args) {
        hydratedPushes.push(args[0]);
        return Array.prototype.push.apply(this, args);
      };
      clientMod.trackGameEvent('menu_action', { contextPrimary: 'after_hydration' }, gaRuntime);
      assert.equal(
        hydratedPushes.length,
        1,
        'Once gtag.js replaces dataLayer.push, existing window.gtag proxy must forward events past 200'
      );
    } finally {
      clientMod.resetGameAnalyticsForTest();
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
      if (prevNav !== undefined) {
        Object.defineProperty(globalThis, 'navigator', {
          value: prevNav,
          configurable: true,
          writable: true,
        });
      }
      globalThis.fetch = prevFetch;
    }
  } finally {
    clientMod.resetGameAnalyticsForTest();
  }

  // 5. wrangler.jsonc & privacy-policy.html contract assertions
  {
    const wranglerText = fs.readFileSync(path.join(repoRoot, 'wrangler.jsonc'), 'utf8');
    assert.ok(
      wranglerText.includes('"GAME_ANALYTICS"') && wranglerText.includes('"capy_paint_events"'),
      'wrangler.jsonc must bind GAME_ANALYTICS to capy_paint_events'
    );
    assert.ok(
      wranglerText.includes('"ANALYTICS_RATE_LIMITER"'),
      'wrangler.jsonc must configure ANALYTICS_RATE_LIMITER'
    );
    const privacyHtml = fs.readFileSync(
      path.join(projectRoot, 'public/privacy-policy.html'),
      'utf8'
    );
    assert.ok(
      privacyHtml.includes('/api/analytics'),
      'privacy-policy.html must document /api/analytics'
    );
    assert.ok(
      privacyHtml.includes('Cloudflare Web Analytics'),
      'privacy-policy.html must document Cloudflare Web Analytics'
    );
  }
}
