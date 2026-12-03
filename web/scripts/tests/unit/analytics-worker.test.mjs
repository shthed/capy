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
