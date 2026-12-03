import { APP_VERSION } from '../version';
import { NativeBridge } from './NativeBridge';

export type CapyPaintEventName =
  | 'session_start'
  | 'session_end'
  | 'puzzle_start'
  | 'puzzle_complete'
  | 'photo_import'
  | 'coop_room_join'
  | 'infinite_zoom_trigger'
  | 'cloud_sync_connect'
  | 'tutorial_complete'
  | 'client_error';

export type AnalyticsPlatform = 'web' | 'pwa' | 'android_webview' | 'android_twa';
export type AnalyticsViewportBucket = 'mobile_portrait' | 'mobile_landscape' | 'tablet' | 'desktop';

export interface AnalyticsEventInput {
  contextPrimary?: string;
  contextSecondary?: string;
  count?: number;
  durationSec?: number;
  valuePrimary?: number;
  valueSecondary?: number;
}

interface QueuedAnalyticsEvent {
  name: CapyPaintEventName;
  contextPrimary: string;
  contextSecondary: string;
  count: number;
  durationSec: number;
  valuePrimary: number;
  valueSecondary: number;
}

export interface AnalyticsLocationLike {
  hostname?: string;
  protocol?: string;
  origin?: string;
}

export interface AnalyticsRuntimeEnv {
  location?: AnalyticsLocationLike | null;
  navigator?: {
    webdriver?: boolean;
    doNotTrack?: string | null;
    globalPrivacyControl?: boolean;
    onLine?: boolean;
    sendBeacon?: (url: string, data?: BodyInit | null) => boolean;
  } | null;
  explicitEnabled?: boolean;
  explicitApiUrl?: string;
}

export const CANONICAL_ANALYTICS_API_URL = 'https://capypaint.com/api/analytics';
const MAX_QUEUE_SIZE = 25;
const AUTO_FLUSH_THRESHOLD = 10;
const FLUSH_INTERVAL_MS = 30_000;
const MAX_ERROR_EVENTS_PER_SESSION = 5;

const PRODUCTION_HOSTS = new Set<string>([
  'capypaint.com',
  'www.capypaint.com',
  'paint.capyboop.com',
  'appassets.androidplatform.net',
]);

let analyticsEnabled = true;
let sessionNonce = '';
let sessionStartedAtMs = 0;
let sessionStartSent = false;
let lifecycleBound = false;
let flushTimer: ReturnType<typeof setInterval> | null = null;
const eventQueue: QueuedAnalyticsEvent[] = [];
const reportedErrorScopes = new Set<string>();
let lifecycleCleanup: (() => void) | null = null;

function generateSessionNonce(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(6);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // Fallback below
  }
  return Math.floor(Math.random() * 0xffffffffffff)
    .toString(16)
    .padStart(12, '0')
    .slice(0, 12);
}

function getSessionNonce(): string {
  if (!sessionNonce) {
    sessionNonce = generateSessionNonce();
  }
  return sessionNonce;
}

function sanitizeClientSlug(raw: unknown, fallback = 'none'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.:/-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

function finiteOr(raw: unknown, fallback = 0): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

function readEnvFlag(key: string): string | undefined {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return env?.[key];
  } catch {
    return undefined;
  }
}

export function isPrivacySignalBlocking(
  navLike?: AnalyticsRuntimeEnv['navigator']
): boolean {
  const nav =
    navLike !== undefined
      ? navLike
      : typeof navigator !== 'undefined'
        ? (navigator as AnalyticsRuntimeEnv['navigator'])
        : null;
  if (!nav) return false;
  if (nav.webdriver === true) return true;
  if (nav.doNotTrack === '1') return true;
  if (nav.globalPrivacyControl === true) return true;
  return false;
}

export function isAnalyticsHostEligible(
  locationLike?: AnalyticsLocationLike | null,
  explicitEnabled?: boolean
): boolean {
  if (explicitEnabled === true) return true;
  if (explicitEnabled === false) return false;
  const envFlag = readEnvFlag('VITE_ANALYTICS_ENABLED');
  if (envFlag === 'true') return true;
  if (envFlag === 'false') return false;

  const loc =
    locationLike !== undefined
      ? locationLike
      : typeof window !== 'undefined'
        ? window.location
        : null;
  const host = (loc?.hostname || '').toLowerCase();
  if (!host) return false;
  if (PRODUCTION_HOSTS.has(host) || host.endsWith('.capypaint.com')) {
    return true;
  }
  return false;
}

export function resolveAnalyticsApiUrl(
  explicitEnvUrl?: string,
  locationLike?: AnalyticsLocationLike | null
): string {
  const candidate = explicitEnvUrl ?? readEnvFlag('VITE_ANALYTICS_API_URL');
  if (candidate && candidate.trim().length > 0) {
    try {
      const parsed = new URL(candidate.trim());
      const proto = parsed.protocol.toLowerCase();
      const host = parsed.hostname.toLowerCase();
      if (proto === 'https:') return parsed.toString();
      if (proto === 'http:' && (host === 'localhost' || host === '127.0.0.1' || host === '[::1]')) {
        return parsed.toString();
      }
    } catch {
      // Fall through to host discovery
    }
  }

  const loc =
    locationLike !== undefined
      ? locationLike
      : typeof window !== 'undefined'
        ? window.location
        : null;
  const host = (loc?.hostname || '').toLowerCase();
  if (
    host === 'capypaint.com' ||
    host === 'paint.capyboop.com' ||
    host.endsWith('.capypaint.com') ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]'
  ) {
    return '/api/analytics';
  }
  return CANONICAL_ANALYTICS_API_URL;
}

export function detectAnalyticsPlatform(): AnalyticsPlatform {
  try {
    if (NativeBridge.isAndroidNative()) return 'android_webview';
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      if (window.matchMedia('(display-mode: standalone)').matches) {
        return 'pwa';
      }
    }
  } catch {
    // Fallback to web
  }
  return 'web';
}

export function detectViewportBucket(): AnalyticsViewportBucket {
  if (typeof window === 'undefined') return 'desktop';
  const width = window.innerWidth || 0;
  const height = window.innerHeight || 0;
  if (width <= 640) return 'mobile_portrait';
  if (height <= 500 && width < 1024) return 'mobile_landscape';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

export function shouldEmitAnalytics(runtime?: AnalyticsRuntimeEnv): boolean {
  if (!analyticsEnabled) return false;
  if (isPrivacySignalBlocking(runtime?.navigator)) return false;
  if (!isAnalyticsHostEligible(runtime?.location, runtime?.explicitEnabled)) return false;
  const nav =
    runtime?.navigator !== undefined
      ? runtime.navigator
      : typeof navigator !== 'undefined'
        ? navigator
        : null;
  if (nav && nav.onLine === false) return false;
  return true;
}

export function configureGameAnalytics(options: { enabled: boolean }): void {
  analyticsEnabled = Boolean(options.enabled);
  if (!analyticsEnabled) {
    eventQueue.length = 0;
    stopFlushTimer();
    return;
  }
  bindLifecycleOnce();
}

function stopFlushTimer(): void {
  if (flushTimer !== null) {
    clearInterval(flushTimer);
    flushTimer = null;
  }
}

function ensureFlushTimer(): void {
  if (flushTimer !== null) return;
  flushTimer = setInterval(() => {
    if (eventQueue.length > 0) {
      void flushGameAnalytics(false);
    }
  }, FLUSH_INTERVAL_MS);
  const timerWithUnref = flushTimer as unknown as { unref?: () => void };
  timerWithUnref.unref?.();
}

function bindLifecycleOnce(): void {
  if (lifecycleBound || typeof window === 'undefined' || typeof document === 'undefined') return;
  lifecycleBound = true;

  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      emitSessionEndIfActive();
      void flushGameAnalytics(true);
    } else if (document.visibilityState === 'visible' && sessionStartSent && analyticsEnabled) {
      sessionStartedAtMs = Date.now();
    }
  };
  const onPageHide = () => {
    emitSessionEndIfActive();
    void flushGameAnalytics(true);
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);
  lifecycleCleanup = () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);
  };
}

function emitSessionEndIfActive(): void {
  if (!sessionStartSent || sessionStartedAtMs <= 0) return;
  const elapsedSec = Math.max(1, Math.round((Date.now() - sessionStartedAtMs) / 1000));
  sessionStartedAtMs = 0;
  trackGameEvent('session_end', {
    durationSec: Math.min(86400, elapsedSec),
  });
}

export function startGameAnalyticsSession(runtime?: AnalyticsRuntimeEnv): void {
  if (sessionStartSent) return;
  bindLifecycleOnce();
  if (!shouldEmitAnalytics(runtime)) return;
  sessionStartSent = true;
  sessionStartedAtMs = Date.now();
  trackGameEvent('session_start', {}, runtime);
  void flushGameAnalytics(false, runtime);
}

export function trackGameEvent(
  name: CapyPaintEventName,
  input: AnalyticsEventInput = {},
  runtime?: AnalyticsRuntimeEnv
): boolean {
  if (!shouldEmitAnalytics(runtime)) return false;

  if (eventQueue.length >= MAX_QUEUE_SIZE) {
    eventQueue.shift();
  }
  eventQueue.push({
    name,
    contextPrimary: sanitizeClientSlug(input.contextPrimary, 'none'),
    contextSecondary: sanitizeClientSlug(input.contextSecondary, 'none'),
    count: Math.max(1, Math.min(1000, Math.round(finiteOr(input.count, 1)))),
    durationSec: Math.max(0, Math.min(86400, finiteOr(input.durationSec, 0))),
    valuePrimary: finiteOr(input.valuePrimary, 0),
    valueSecondary: finiteOr(input.valueSecondary, 0),
  });

  ensureFlushTimer();
  if (eventQueue.length >= AUTO_FLUSH_THRESHOLD) {
    void flushGameAnalytics(false, runtime);
  }
  return true;
}

export function trackClientErrorScope(scope: string, runtime?: AnalyticsRuntimeEnv): boolean {
  const cleanScope = sanitizeClientSlug(scope, 'unknown');
  if (reportedErrorScopes.has(cleanScope)) return false;
  if (reportedErrorScopes.size >= MAX_ERROR_EVENTS_PER_SESSION) return false;
  reportedErrorScopes.add(cleanScope);
  return trackGameEvent(
    'client_error',
    {
      contextPrimary: cleanScope,
    },
    runtime
  );
}

export async function flushGameAnalytics(
  preferBeacon = false,
  runtime?: AnalyticsRuntimeEnv,
  fetchImpl?: typeof fetch
): Promise<boolean> {
  if (eventQueue.length === 0) return false;
  if (!shouldEmitAnalytics(runtime)) {
    eventQueue.length = 0;
    return false;
  }

  const batch = eventQueue.splice(0, MAX_QUEUE_SIZE);
  const url = resolveAnalyticsApiUrl(runtime?.explicitApiUrl, runtime?.location);
  const body = JSON.stringify({
    appVersion: APP_VERSION,
    platform: detectAnalyticsPlatform(),
    sessionNonce: getSessionNonce(),
    viewportBucket: detectViewportBucket(),
    events: batch,
  });

  const isSameOriginRelative = url.startsWith('/');
  const nav =
    runtime?.navigator !== undefined
      ? runtime.navigator
      : typeof navigator !== 'undefined'
        ? navigator
        : null;

  if (preferBeacon && isSameOriginRelative && nav && typeof nav.sendBeacon === 'function') {
    try {
      const sent = nav.sendBeacon(url, new Blob([body], { type: 'text/plain' }));
      if (sent) return true;
    } catch {
      // Fall through to fetch keepalive
    }
  }

  const fetcher = fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetcher) return false;

  try {
    const res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
      credentials: 'omit',
    });
    return res.ok;
  } catch {
    // Analytics must never throw or disturb gameplay
    return false;
  }
}

export function getQueuedAnalyticsEventsForTest(): ReadonlyArray<QueuedAnalyticsEvent> {
  return eventQueue.map((item) => ({ ...item }));
}

export function resetGameAnalyticsForTest(): void {
  analyticsEnabled = true;
  sessionNonce = '';
  sessionStartedAtMs = 0;
  sessionStartSent = false;
  eventQueue.length = 0;
  reportedErrorScopes.clear();
  stopFlushTimer();
  if (lifecycleCleanup) {
    lifecycleCleanup();
    lifecycleCleanup = null;
  }
  lifecycleBound = false;
}
