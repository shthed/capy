import { NativeBridge } from './NativeBridge';
import { reportSwallowed } from './telemetry';
import {
  clearScheduledNativeBackup,
  getLocalStorageRef,
  getNativeBridgeRef,
  registerStorageCacheInvalidator,
  scheduleBackupWrite,
} from './storage/BackupEngine';
import { SafeLocalStore } from './storage/SafeLocalStore';
import {
  PLAYER_STATS_STORAGE_KEY,
  resolveScopedBackupKey,
  resolveScopedStorageKey,
} from './storage/StorageKeys';

export { PLAYER_STATS_STORAGE_KEY };

export interface PlayerLifetimeStats {
  totalRegionsColored: number;
  puzzlesCompleted: number;
  zeroHintPuzzles: number;
  fastestCompletionMs: number | null;
  freeColorCreations: number;
  coopRegionsPainted: number;
}

export const DEFAULT_PLAYER_STATS: PlayerLifetimeStats = {
  totalRegionsColored: 0,
  puzzlesCompleted: 0,
  zeroHintPuzzles: 0,
  fastestCompletionMs: null,
  freeColorCreations: 0,
  coopRegionsPainted: 0,
};

function clampNonNegInt(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.floor(num);
}

function sanitizeFastestMs(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.max(1, Math.round(num));
}

export function sanitizePlayerStats(raw: unknown): PlayerLifetimeStats {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PLAYER_STATS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    totalRegionsColored: clampNonNegInt(obj.totalRegionsColored),
    puzzlesCompleted: clampNonNegInt(obj.puzzlesCompleted),
    zeroHintPuzzles: clampNonNegInt(obj.zeroHintPuzzles),
    fastestCompletionMs: sanitizeFastestMs(obj.fastestCompletionMs),
    freeColorCreations: clampNonNegInt(obj.freeColorCreations),
    coopRegionsPainted: clampNonNegInt(obj.coopRegionsPainted),
  };
}

/**
 * Monotonic CRDT-ready merge of two lifetime stat snapshots:
 * - Counters merge via Math.max (never decrements across offline tabs/devices)
 * - fastestCompletionMs merges via Math.min of non-null positive durations
 */
export function mergeLifetimeStats(
  a: Partial<PlayerLifetimeStats> | null | undefined,
  b: Partial<PlayerLifetimeStats> | null | undefined
): PlayerLifetimeStats {
  const sa = sanitizePlayerStats(a);
  const sb = sanitizePlayerStats(b);

  let fastestCompletionMs: number | null = null;
  if (sa.fastestCompletionMs !== null && sb.fastestCompletionMs !== null) {
    fastestCompletionMs = Math.min(sa.fastestCompletionMs, sb.fastestCompletionMs);
  } else {
    fastestCompletionMs = sa.fastestCompletionMs ?? sb.fastestCompletionMs;
  }

  return {
    totalRegionsColored: Math.max(sa.totalRegionsColored, sb.totalRegionsColored),
    puzzlesCompleted: Math.max(sa.puzzlesCompleted, sb.puzzlesCompleted),
    zeroHintPuzzles: Math.max(sa.zeroHintPuzzles, sb.zeroHintPuzzles),
    fastestCompletionMs,
    freeColorCreations: Math.max(sa.freeColorCreations, sb.freeColorCreations),
    coopRegionsPainted: Math.max(sa.coopRegionsPainted, sb.coopRegionsPainted),
  };
}

export function formatFastestCompletion(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) return '--';
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}h ${mins}m`;
  }
  if (mins > 0) {
    return `${mins}m ${secs}s`;
  }
  return `${secs}s`;
}

interface StatsReadCache {
  storageKey: string;
  localRaw: string;
  storageRef: Storage | null;
  bridgeRef: unknown;
  stats: PlayerLifetimeStats;
}

export class PlayerStatsService {
  private static memoryFallback: PlayerLifetimeStats = { ...DEFAULT_PLAYER_STATS };
  private static readCache: StatsReadCache | null = null;
  private static cacheListenerBound = false;

  private static ensureCacheInvalidator(): void {
    if (this.cacheListenerBound) return;
    this.cacheListenerBound = true;
    registerStorageCacheInvalidator(() => {
      PlayerStatsService.readCache = null;
    });
  }

  static loadStats(): PlayerLifetimeStats {
    this.ensureCacheInvalidator();
    try {
      if (SafeLocalStore.hasLocalStorage()) {
        const storageKey = resolveScopedStorageKey(PLAYER_STATS_STORAGE_KEY);
        const backupKey = resolveScopedBackupKey(PLAYER_STATS_STORAGE_KEY);
        const localRaw = SafeLocalStore.getItem(storageKey);
        const storageRef = getLocalStorageRef();
        const bridgeRef = getNativeBridgeRef();
        if (
          this.readCache &&
          typeof localRaw === 'string' &&
          this.readCache.storageKey === storageKey &&
          this.readCache.localRaw === localRaw &&
          this.readCache.storageRef === storageRef &&
          this.readCache.bridgeRef === bridgeRef
        ) {
          return { ...this.readCache.stats };
        }
        const raw = localRaw || NativeBridge.loadBackup(backupKey);
        if (!raw) {
          this.readCache = null;
          return { ...DEFAULT_PLAYER_STATS };
        }
        const sanitized = sanitizePlayerStats(JSON.parse(raw));
        this.memoryFallback = sanitized;
        if (typeof localRaw === 'string' && localRaw === raw) {
          this.readCache = {
            storageKey,
            localRaw,
            storageRef,
            bridgeRef,
            stats: { ...sanitized },
          };
        } else {
          this.readCache = null;
        }
        return sanitized;
      }
    } catch (err) {
      this.readCache = null;
      reportSwallowed('PlayerStatsService.loadStats', err);
    }
    return { ...this.memoryFallback };
  }

  static saveStats(stats: PlayerLifetimeStats, immediateBackup: boolean = true): PlayerLifetimeStats {
    this.ensureCacheInvalidator();
    const sanitized = sanitizePlayerStats(stats);
    this.memoryFallback = sanitized;
    try {
      const storageKey = resolveScopedStorageKey(PLAYER_STATS_STORAGE_KEY);
      const backupKey = resolveScopedBackupKey(PLAYER_STATS_STORAGE_KEY);
      const serialized = JSON.stringify(sanitized);
      if (SafeLocalStore.hasLocalStorage()) {
        SafeLocalStore.setItem(storageKey, serialized);
        const currentLocal = SafeLocalStore.getItem(storageKey);
        this.readCache =
          typeof currentLocal === 'string' && currentLocal === serialized
            ? {
                storageKey,
                localRaw: serialized,
                storageRef: getLocalStorageRef(),
                bridgeRef: getNativeBridgeRef(),
                stats: { ...sanitized },
              }
            : null;
      } else {
        this.readCache = null;
      }
      scheduleBackupWrite(backupKey, serialized, immediateBackup, storageKey);
    } catch (err) {
      this.readCache = null;
      reportSwallowed('PlayerStatsService.saveStats', err);
    }
    return { ...sanitized };
  }

  static resetStats(): PlayerLifetimeStats {
    this.memoryFallback = { ...DEFAULT_PLAYER_STATS };
    const zeroedJson = JSON.stringify(DEFAULT_PLAYER_STATS);
    const storageKey = resolveScopedStorageKey(PLAYER_STATS_STORAGE_KEY);
    const backupKey = resolveScopedBackupKey(PLAYER_STATS_STORAGE_KEY);
    clearScheduledNativeBackup(backupKey);
    this.readCache = null;
    try {
      if (SafeLocalStore.hasLocalStorage()) {
        const wroteLocal = SafeLocalStore.setItem(storageKey, zeroedJson);
        if (!wroteLocal) {
          SafeLocalStore.removeItem(storageKey);
        } else {
          this.readCache = {
            storageKey,
            localRaw: zeroedJson,
            storageRef: getLocalStorageRef(),
            bridgeRef: getNativeBridgeRef(),
            stats: { ...DEFAULT_PLAYER_STATS },
          };
        }
      }
      NativeBridge.saveBackup(backupKey, zeroedJson);
    } catch (err) {
      reportSwallowed('PlayerStatsService.resetStats', err);
    }
    return { ...DEFAULT_PLAYER_STATS };
  }

  static recordRegionsColored(
    regionCount: number,
    isCoopConnected: boolean = false
  ): PlayerLifetimeStats {
    const delta = clampNonNegInt(regionCount);
    const current = this.loadStats();
    if (delta <= 0) return current;
    return this.saveStats(
      {
        ...current,
        totalRegionsColored: current.totalRegionsColored + delta,
        coopRegionsPainted: isCoopConnected
          ? current.coopRegionsPainted + delta
          : current.coopRegionsPainted,
      },
      false
    );
  }

  static recordPuzzleCompleted(options: {
    hintsUsed: number;
    activeElapsedMs?: number | null;
  }): PlayerLifetimeStats {
    const current = this.loadStats();
    const hintsUsed = clampNonNegInt(options.hintsUsed);
    const candidateMs = sanitizeFastestMs(options.activeElapsedMs);
    const fastestCompletionMs =
      candidateMs !== null
        ? current.fastestCompletionMs !== null
          ? Math.min(current.fastestCompletionMs, candidateMs)
          : candidateMs
        : current.fastestCompletionMs;

    return this.saveStats({
      ...current,
      puzzlesCompleted: current.puzzlesCompleted + 1,
      zeroHintPuzzles: hintsUsed === 0 ? current.zeroHintPuzzles + 1 : current.zeroHintPuzzles,
      fastestCompletionMs,
    });
  }

  static recordFreeColorCreation(): PlayerLifetimeStats {
    const current = this.loadStats();
    return this.saveStats({
      ...current,
      freeColorCreations: current.freeColorCreations + 1,
    });
  }
}
