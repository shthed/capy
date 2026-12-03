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
  | 'menu_action'
  | 'paint_activity'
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
  search?: string;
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
  explicitGaMeasurementId?: string;
}

export const CANONICAL_ANALYTICS_API_URL = 'https://capypaint.com/api/analytics';
export const DEFAULT_GA_MEASUREMENT_ID = 'G-PB9QNQCD7Q';
export const GA4_APP_NAME = 'capy_paint';
export const GA4_COOKIELESS_REGIONS: ReadonlyArray<string> = [
  'AT', 'BE', 'BG', 'CH', 'CY', 'CZ', 'DE', 'DK',
  'EE', 'ES', 'FI', 'FR', 'GB', 'GR', 'HR', 'HU',
  'IE', 'IS', 'IT', 'LI', 'LT', 'LU', 'LV', 'MT',
  'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
];
const GA4_MEASUREMENT_ID_RE = /^G-[A-Z0-9]{6,16}$/;
const GA4_DISABLE_TOKENS = new Set(['off', 'none', 'false', 'disabled']);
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
let gaInitializedId: string | null = null;
let flushTimer: ReturnType<typeof setInterval> | null = null;
const eventQueue: QueuedAnalyticsEvent[] = [];
const reportedErrorScopes = new Set<string>();
let lifecycleCleanup: (() => void) | null = null;

type GtagFn = (...args: unknown[]) => void;

const MAX_STUB_DATALAYER_ENTRIES = 200;

interface GaWindow extends Record<string, unknown> {
  dataLayer?: unknown[];
  gtag?: GtagFn;
}

export function normalizeGaMeasurementId(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return GA4_MEASUREMENT_ID_RE.test(cleaned) ? cleaned : null;
}

export function resolveGaMeasurementId(explicitId?: string): string | null {
  const raw = explicitId !== undefined ? explicitId : readEnvFlag('VITE_GA_MEASUREMENT_ID');
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
      if (GA4_DISABLE_TOKENS.has(trimmed.toLowerCase())) return null;
      return normalizeGaMeasurementId(trimmed);
    }
  }
  return DEFAULT_GA_MEASUREMENT_ID;
}

export function isGaDebugModeEnabled(locationLike?: AnalyticsLocationLike | null): boolean {
  const loc =
    locationLike !== undefined
      ? locationLike
      : typeof window !== 'undefined'
        ? window.location
        : null;
  const search = typeof loc?.search === 'string' ? loc.search : '';
  if (!search) return false;
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
    const val = (params.get('ga_debug') || '').trim().toLowerCase();
    return val === '1' || val === 'true';
  } catch {
    return false;
  }
}

function setGaDisableFlag(measurementId: string | null, disabled: boolean): void {
  if (!measurementId || typeof window === 'undefined') return;
  try {
    (window as unknown as GaWindow)[`ga-disable-${measurementId}`] = disabled;
  } catch {
    // Ignore read-only window environments
  }
}

export function ensureGa4Initialized(runtime?: AnalyticsRuntimeEnv): string | null {
  if (!shouldEmitAnalytics(runtime)) return null;
  if (detectAnalyticsPlatform() === 'android_webview') return null;
  const measurementId = resolveGaMeasurementId(runtime?.explicitGaMeasurementId);
  if (!measurementId) return null;
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  setGaDisableFlag(measurementId, false);
  if (gaInitializedId === measurementId) return measurementId;

  const debugMode = isGaDebugModeEnabled(runtime?.location);

  try {
    const win = window as unknown as GaWindow;
    if (!Array.isArray(win.dataLayer)) {
      win.dataLayer = [];
    }
    if (typeof win.gtag !== 'function') {
      const proxy: GtagFn = function gtagProxy() {
        const layer = win.dataLayer;
        if (!Array.isArray(layer)) return;
        // Cap queued stub entries only while dataLayer.push is still the unhydrated Array prototype method;
        // real gtag.js replaces layer.push with its own processor while keeping window.gtag.
        const isUnhydratedStub =
          layer.push === Array.prototype.push &&
          !Object.prototype.hasOwnProperty.call(layer, 'push');
        if (isUnhydratedStub && layer.length >= MAX_STUB_DATALAYER_ENTRIES) {
          return;
        }
        // gtag.js requires pushing the native Arguments object into window.dataLayer
        // eslint-disable-next-line prefer-rest-params
        layer.push(arguments);
      };
      win.gtag = proxy;
    }

    // Google Consent Mode v2 (region-aware):
    // 1. EEA + UK + Switzerland stay strictly cookieless (analytics_storage: 'denied') with zero cookie banner.
    win.gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
      region: [...GA4_COOKIELESS_REGIONS],
    });
    // 2. All other regions grant first-party analytics_storage so GA4 Realtime & standard reports populate,
    //    while ad storage, ad user data, and ad personalization remain denied globally.
    win.gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'granted',
    });
    win.gtag('js', new Date());
    win.gtag('config', measurementId, {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      send_page_view: true,
      app_name: GA4_APP_NAME,
      ...(debugMode ? { debug_mode: true } : {}),
    });
  } catch {
    return null;
  }

  gaInitializedId = measurementId;

  try {
    const existingScript =
      typeof document.querySelector === 'function'
        ? document.querySelector(`script[data-capy-ga4="${measurementId}"]`)
        : null;
    if (!existingScript && typeof document.createElement === 'function' && document.head?.appendChild) {
      const script = document.createElement('script');
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
      script.setAttribute('data-capy-ga4', measurementId);
      document.head.appendChild(script);
    }
  } catch {
    // Script injection failure must never disturb gameplay
  }

  return measurementId;
}

function forwardEventToGa4(
  event: QueuedAnalyticsEvent,
  runtime?: AnalyticsRuntimeEnv
): void {
  const measurementId = ensureGa4Initialized(runtime);
  if (!measurementId || typeof window === 'undefined') return;
  try {
    const win = window as unknown as GaWindow;
    const debugMode = isGaDebugModeEnabled(runtime?.location);
    win.gtag?.('event', event.name, {
      send_to: measurementId,
      app_name: GA4_APP_NAME,
      context_primary: event.contextPrimary,
      context_secondary: event.contextSecondary,
      event_count: event.count,
      duration_sec: event.durationSec,
      value_primary: event.valuePrimary,
      value_secondary: event.valueSecondary,
      app_version: APP_VERSION,
      platform: detectAnalyticsPlatform(),
      viewport_bucket: detectViewportBucket(),
      ...(debugMode ? { debug_mode: true } : {}),
    });
  } catch {
    // GA4 forwarding must never throw
  }
}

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
  const configuredGaId = gaInitializedId ?? resolveGaMeasurementId();
  if (!analyticsEnabled) {
    setGaDisableFlag(configuredGaId, true);
    if (typeof window !== 'undefined') {
      try {
        const win = window as unknown as GaWindow;
        if (typeof win.gtag === 'function') {
          win.gtag('consent', 'update', {
            ad_storage: 'denied',
            ad_user_data: 'denied',
            ad_personalization: 'denied',
            analytics_storage: 'denied',
          });
        }
      } catch {
        // Ignore consent update errors on opt-out
      }
    }
    eventQueue.length = 0;
    pendingCounters.clear();
    stopFlushTimer();
    return;
  }
  setGaDisableFlag(configuredGaId, false);
  bindLifecycleOnce();
  if (sessionStartSent && sessionStartedAtMs <= 0) {
    sessionStartedAtMs = Date.now();
  }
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
    if (eventQueue.length > 0 || pendingCounters.size > 0) {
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
  ensureGa4Initialized(runtime);
  trackGameEvent('session_start', {}, runtime);
  void flushGameAnalytics(false, runtime);
}

export function trackGameEvent(
  name: CapyPaintEventName,
  input: AnalyticsEventInput = {},
  runtime?: AnalyticsRuntimeEnv
): boolean {
  if (!shouldEmitAnalytics(runtime)) return false;

  const event: QueuedAnalyticsEvent = {
    name,
    contextPrimary: sanitizeClientSlug(input.contextPrimary, 'none'),
    contextSecondary: sanitizeClientSlug(input.contextSecondary, 'none'),
    count: Math.max(1, Math.min(1000, Math.round(finiteOr(input.count, 1)))),
    durationSec: Math.max(0, Math.min(86400, finiteOr(input.durationSec, 0))),
    valuePrimary: finiteOr(input.valuePrimary, 0),
    valueSecondary: finiteOr(input.valueSecondary, 0),
  };

  if (eventQueue.length >= MAX_QUEUE_SIZE) {
    eventQueue.shift();
  }
  eventQueue.push(event);
  forwardEventToGa4(event, runtime);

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

const pendingCounters = new Map<string, QueuedAnalyticsEvent>();

function drainPendingCounters(runtime?: AnalyticsRuntimeEnv): void {
  if (pendingCounters.size === 0) return;
  for (const ev of pendingCounters.values()) {
    if (eventQueue.length >= MAX_QUEUE_SIZE) {
      eventQueue.shift();
    }
    eventQueue.push(ev);
    forwardEventToGa4(ev, runtime);
  }
  pendingCounters.clear();
}

/**
 * Aggregates high-frequency gameplay deltas (e.g. regions painted) in memory and emits
 * a single combined event on the next flush (30s interval, unload, or explicit flush).
 */
export function accumulateGameCounter(
  name: CapyPaintEventName,
  contextPrimary: string,
  contextSecondary: string,
  deltaCount: number,
  extra: Pick<AnalyticsEventInput, 'valuePrimary' | 'valueSecondary' | 'durationSec'> = {},
  runtime?: AnalyticsRuntimeEnv
): boolean {
  if (!shouldEmitAnalytics(runtime)) return false;
  const safeDelta = Math.max(1, Math.min(1000, Math.round(finiteOr(deltaCount, 1))));
  const cleanPrimary = sanitizeClientSlug(contextPrimary, 'none');
  const cleanSecondary = sanitizeClientSlug(contextSecondary, 'none');
  const key = `${name}:${cleanPrimary}:${cleanSecondary}`;
  const existing = pendingCounters.get(key);
  if (existing) {
    existing.count = Math.min(1000, existing.count + safeDelta);
    if (extra.valuePrimary !== undefined) existing.valuePrimary = finiteOr(extra.valuePrimary, existing.valuePrimary);
    if (extra.valueSecondary !== undefined) existing.valueSecondary = finiteOr(extra.valueSecondary, existing.valueSecondary);
    if (extra.durationSec !== undefined) existing.durationSec = Math.min(86400, existing.durationSec + Math.max(0, finiteOr(extra.durationSec, 0)));
  } else {
    if (pendingCounters.size >= MAX_QUEUE_SIZE) {
      drainPendingCounters(runtime);
    }
    pendingCounters.set(key, {
      name,
      contextPrimary: cleanPrimary,
      contextSecondary: cleanSecondary,
      count: safeDelta,
      durationSec: Math.max(0, Math.min(86400, finiteOr(extra.durationSec, 0))),
      valuePrimary: finiteOr(extra.valuePrimary, 0),
      valueSecondary: finiteOr(extra.valueSecondary, 0),
    });
  }
  ensureFlushTimer();
  return true;
}

function requeueFailedBatch(batch: QueuedAnalyticsEvent[]): void {
  if (!analyticsEnabled || batch.length === 0) return;
  const combined = [...batch, ...eventQueue];
  eventQueue.splice(0, eventQueue.length, ...combined.slice(-MAX_QUEUE_SIZE));
}

export async function flushGameAnalytics(
  preferBeacon = false,
  runtime?: AnalyticsRuntimeEnv,
  fetchImpl?: typeof fetch
): Promise<boolean> {
  if (!shouldEmitAnalytics(runtime)) {
    eventQueue.length = 0;
    pendingCounters.clear();
    return false;
  }
  drainPendingCounters(runtime);
  if (eventQueue.length === 0) return false;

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
  if (!fetcher) {
    requeueFailedBatch(batch);
    return false;
  }

  try {
    const res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
      credentials: 'omit',
    });
    if (!res.ok && (res.status === 408 || res.status === 429 || res.status >= 500)) {
      requeueFailedBatch(batch);
    }
    return res.ok;
  } catch {
    // Analytics must never throw or disturb gameplay
    requeueFailedBatch(batch);
    return false;
  }
}

export function getQueuedAnalyticsEventsForTest(): ReadonlyArray<QueuedAnalyticsEvent> {
  return [...eventQueue, ...pendingCounters.values()].map((item) => ({ ...item }));
}

export function resetGameAnalyticsForTest(): void {
  analyticsEnabled = true;
  sessionNonce = '';
  sessionStartedAtMs = 0;
  sessionStartSent = false;
  gaInitializedId = null;
  eventQueue.length = 0;
  pendingCounters.clear();
  reportedErrorScopes.clear();
  stopFlushTimer();
  if (lifecycleCleanup) {
    lifecycleCleanup();
    lifecycleCleanup = null;
  }
  lifecycleBound = false;
}
