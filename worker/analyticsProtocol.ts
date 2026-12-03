import { getUtf8ByteLength, isAllowedRelayOrigin, parseStrictOrigin } from './coopRoomProtocol';

export const MAX_ANALYTICS_BODY_BYTES = 8192;
export const MAX_ANALYTICS_BATCH_EVENTS = 25;
export const MAX_ANALYTICS_SLUG_CHARS = 48;
export const MAX_ANALYTICS_VERSION_CHARS = 24;
export const MAX_ANALYTICS_NONCE_CHARS = 16;

export const ALLOWED_CAPY_PAINT_EVENTS = [
  'session_start',
  'session_end',
  'puzzle_start',
  'puzzle_complete',
  'photo_import',
  'coop_room_join',
  'infinite_zoom_trigger',
  'cloud_sync_connect',
  'tutorial_complete',
  'menu_action',
  'paint_activity',
  'client_error',
] as const;

export type CapyPaintAnalyticsEventName = (typeof ALLOWED_CAPY_PAINT_EVENTS)[number];

export const ALLOWED_PLATFORMS = ['web', 'pwa', 'android_webview', 'android_twa'] as const;
export type AnalyticsPlatform = (typeof ALLOWED_PLATFORMS)[number];

export const ALLOWED_VIEWPORT_BUCKETS = [
  'mobile_portrait',
  'mobile_landscape',
  'tablet',
  'desktop',
] as const;
export type AnalyticsViewportBucket = (typeof ALLOWED_VIEWPORT_BUCKETS)[number];

export interface ValidatedAnalyticsEvent {
  name: CapyPaintAnalyticsEventName;
  contextPrimary: string;
  contextSecondary: string;
  count: number;
  durationSec: number;
  valuePrimary: number;
  valueSecondary: number;
}

export interface ValidatedAnalyticsBatch {
  appVersion: string;
  platform: AnalyticsPlatform;
  sessionNonce: string;
  viewportBucket: AnalyticsViewportBucket;
  events: ValidatedAnalyticsEvent[];
}

export type AnalyticsValidationResult =
  | { ok: true; payload: ValidatedAnalyticsBatch }
  | { ok: false; status: 400 | 413; error: string };

export interface AnalyticsEnginePoint {
  indexes: [string];
  blobs: [string, string, string, string, string, string, string, string];
  doubles: [number, number, number, number];
}

const VALID_EVENTS = new Set<string>(ALLOWED_CAPY_PAINT_EVENTS);
const VALID_PLATFORMS = new Set<string>(ALLOWED_PLATFORMS);
const VALID_VIEWPORTS = new Set<string>(ALLOWED_VIEWPORT_BUCKETS);

function sanitizeSlug(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.:/-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
  return cleaned || fallback;
}

function sanitizeVersion(raw: unknown): string {
  if (typeof raw !== 'string') return 'unknown';
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9._+-]/g, '')
    .slice(0, MAX_ANALYTICS_VERSION_CHARS);
  return cleaned || 'unknown';
}

function sanitizeNonce(raw: unknown): string {
  if (typeof raw !== 'string') return 'none';
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-f0-9]/g, '')
    .slice(0, MAX_ANALYTICS_NONCE_CHARS);
  return cleaned.length >= 6 ? cleaned : 'none';
}

export function sanitizeCountryCode(raw: unknown): string {
  if (typeof raw !== 'string') return 'XX';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z]/g, '');
  return cleaned.length === 2 ? cleaned : 'XX';
}

function clampFinite(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  if (raw < min) return min;
  if (raw > max) return max;
  return raw;
}

export function buildAnalyticsCorsHeaders(
  origin: string | null,
  originAllowed: boolean
): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  const canonicalOrigin = parseStrictOrigin(origin);
  if (canonicalOrigin && originAllowed) {
    headers['Access-Control-Allow-Origin'] = canonicalOrigin;
  }
  return headers;
}

export function isAllowedAnalyticsOrigin(
  origin: string | null,
  options?: { allowedExtraOrigins?: string; allowLocalhostOrigins?: boolean }
): boolean {
  return isAllowedRelayOrigin(
    origin,
    options?.allowedExtraOrigins,
    options?.allowLocalhostOrigins ?? false
  );
}

export function validateAnalyticsBatchPayload(rawText: string): AnalyticsValidationResult {
  if (getUtf8ByteLength(rawText) > MAX_ANALYTICS_BODY_BYTES) {
    return {
      ok: false,
      status: 413,
      error: `Analytics payload exceeds the ${MAX_ANALYTICS_BODY_BYTES}-byte limit.`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON payload.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, status: 400, error: 'Expected JSON object payload.' };
  }

  const record = parsed as Record<string, unknown>;
  const rawEvents = record.events;
  if (!Array.isArray(rawEvents) || rawEvents.length === 0) {
    return { ok: false, status: 400, error: 'Expected non-empty events array.' };
  }
  if (rawEvents.length > MAX_ANALYTICS_BATCH_EVENTS) {
    return {
      ok: false,
      status: 400,
      error: `Batch exceeds maximum of ${MAX_ANALYTICS_BATCH_EVENTS} events.`,
    };
  }

  const platform: AnalyticsPlatform =
    typeof record.platform === 'string' && VALID_PLATFORMS.has(record.platform)
      ? (record.platform as AnalyticsPlatform)
      : 'web';

  const viewportBucket: AnalyticsViewportBucket =
    typeof record.viewportBucket === 'string' && VALID_VIEWPORTS.has(record.viewportBucket)
      ? (record.viewportBucket as AnalyticsViewportBucket)
      : 'desktop';

  const appVersion = sanitizeVersion(record.appVersion);
  const sessionNonce = sanitizeNonce(record.sessionNonce);

  const events: ValidatedAnalyticsEvent[] = [];
  for (const item of rawEvents) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, status: 400, error: 'Each event must be a JSON object.' };
    }
    const ev = item as Record<string, unknown>;
    const rawName = typeof ev.name === 'string' ? ev.name.trim() : '';
    if (!VALID_EVENTS.has(rawName)) {
      return { ok: false, status: 400, error: `Unsupported analytics event name: ${rawName || 'empty'}` };
    }
    events.push({
      name: rawName as CapyPaintAnalyticsEventName,
      contextPrimary: sanitizeSlug(ev.contextPrimary, MAX_ANALYTICS_SLUG_CHARS, 'none'),
      contextSecondary: sanitizeSlug(ev.contextSecondary, MAX_ANALYTICS_SLUG_CHARS, 'none'),
      count: Math.round(clampFinite(ev.count, 1, 1000, 1)),
      durationSec: Math.round(clampFinite(ev.durationSec, 0, 86400, 0) * 100) / 100,
      valuePrimary: Math.round(clampFinite(ev.valuePrimary, -1_000_000, 1_000_000, 0) * 100) / 100,
      valueSecondary: Math.round(clampFinite(ev.valueSecondary, -1_000_000, 1_000_000, 0) * 100) / 100,
    });
  }

  return {
    ok: true,
    payload: {
      appVersion,
      platform,
      sessionNonce,
      viewportBucket,
      events,
    },
  };
}

export function buildAnalyticsDataPoints(
  batch: ValidatedAnalyticsBatch,
  rawCountry?: string | null
): AnalyticsEnginePoint[] {
  const country = sanitizeCountryCode(rawCountry);
  return batch.events.map((ev) => ({
    indexes: [ev.name],
    blobs: [
      ev.name,
      batch.appVersion,
      batch.platform,
      ev.contextPrimary,
      ev.contextSecondary,
      batch.sessionNonce,
      country,
      batch.viewportBucket,
    ],
    doubles: [ev.count, ev.durationSec, ev.valuePrimary, ev.valueSecondary],
  }));
}
