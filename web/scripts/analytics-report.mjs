#!/usr/bin/env node
/**
 * Cloudflare Workers Analytics Engine SQL Reporter for Capy Paint (`capy_paint_events`).
 *
 * Usage:
 *   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_ANALYTICS_READ_TOKEN=... npm run analytics:report
 *   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_ANALYTICS_READ_TOKEN=... node scripts/analytics-report.mjs --days=30
 */

const DATASET = 'capy_paint_events';

function parseDays(argv) {
  for (const arg of argv) {
    const m = arg.match(/^--days=(\d+)$/);
    if (m) {
      return Math.min(90, Math.max(1, Number.parseInt(m[1], 10)));
    }
  }
  return 7;
}

async function queryWaeSql(accountId, apiToken, sql) {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/analytics_engine/sql`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'text/plain; charset=utf-8',
    },
    body: sql,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Cloudflare SQL API error (${res.status}): ${text.slice(0, 300)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function printSection(title, rows) {
  console.log(`\n=== ${title} ===`);
  if (!Array.isArray(rows) || rows.length === 0) {
    console.log('  (no data)');
    return;
  }
  for (const row of rows) {
    const parts = Object.entries(row).map(([k, v]) => `${k}=${v}`);
    console.log(`  - ${parts.join(' | ')}`);
  }
}

async function main() {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_ANALYTICS_READ_TOKEN || '').trim();
  const days = parseDays(process.argv.slice(2));

  if (!accountId || !apiToken) {
    console.error(
      'Missing credentials. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_ANALYTICS_READ_TOKEN (Account Analytics: Read).'
    );
    process.exit(1);
  }

  console.log(`Capy Paint Analytics Report — last ${days} day(s) [${DATASET}]`);

  const queries = [
    {
      title: 'Event Volume by Name',
      sql: `SELECT blob1 AS event, SUM(_sample_interval * double1) AS total FROM ${DATASET} WHERE timestamp >= NOW() - INTERVAL '${days}' DAY GROUP BY event ORDER BY total DESC LIMIT 20 FORMAT JSON`,
    },
    {
      title: 'Sessions by Platform & Viewport',
      sql: `SELECT blob3 AS platform, blob8 AS viewport, SUM(_sample_interval) AS sessions FROM ${DATASET} WHERE timestamp >= NOW() - INTERVAL '${days}' DAY AND blob1 = 'session_start' GROUP BY platform, viewport ORDER BY sessions DESC LIMIT 20 FORMAT JSON`,
    },
    {
      title: 'Top Countries (Sessions)',
      sql: `SELECT blob7 AS country, SUM(_sample_interval) AS sessions FROM ${DATASET} WHERE timestamp >= NOW() - INTERVAL '${days}' DAY AND blob1 = 'session_start' GROUP BY country ORDER BY sessions DESC LIMIT 15 FORMAT JSON`,
    },
    {
      title: 'Top Gallery Puzzles (Starts vs Completions)',
      sql: `SELECT blob4 AS source, blob5 AS puzzle, SUM(IF(blob1 = 'puzzle_start', _sample_interval, 0)) AS starts, SUM(IF(blob1 = 'puzzle_complete', _sample_interval, 0)) AS completions FROM ${DATASET} WHERE timestamp >= NOW() - INTERVAL '${days}' DAY AND blob1 IN ('puzzle_start', 'puzzle_complete') GROUP BY source, puzzle ORDER BY starts DESC LIMIT 20 FORMAT JSON`,
    },
    {
      title: 'Top Menu & Tool Actions',
      sql: `SELECT blob4 AS action, blob5 AS target, SUM(_sample_interval * double1) AS hits FROM ${DATASET} WHERE timestamp >= NOW() - INTERVAL '${days}' DAY AND blob1 = 'menu_action' GROUP BY action, target ORDER BY hits DESC LIMIT 20 FORMAT JSON`,
    },
    {
      title: 'Regions Painted by Puzzle Source',
      sql: `SELECT blob4 AS source, blob5 AS puzzle, SUM(_sample_interval * double1) AS regions_painted FROM ${DATASET} WHERE timestamp >= NOW() - INTERVAL '${days}' DAY AND blob1 = 'paint_activity' GROUP BY source, puzzle ORDER BY regions_painted DESC LIMIT 20 FORMAT JSON`,
    },
    {
      title: 'Top Client Error Scopes',
      sql: `SELECT blob4 AS scope, blob2 AS version, SUM(_sample_interval * double1) AS hits FROM ${DATASET} WHERE timestamp >= NOW() - INTERVAL '${days}' DAY AND blob1 = 'client_error' GROUP BY scope, version ORDER BY hits DESC LIMIT 15 FORMAT JSON`,
    },
  ];

  for (const q of queries) {
    const result = await queryWaeSql(accountId, apiToken, q.sql);
    printSection(q.title, result?.data ?? []);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
