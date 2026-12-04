import { InfiniteZoomNodeMeta, PaletteColor, PuzzleData, SavedSnapshot } from '../../types';
import { estimateCompactPuzzleBytes } from '../CapyCodec';
import { computeSlotKeyForSnapshot, recordLocalSlotTombstone } from '../cloud/slotKey';
import { reportSwallowed } from '../telemetry';
import { clearActiveState, loadActiveState } from './ActiveSessionStorage';
import {
  clearScheduledNativeBackup,
  getLocalStorageRef,
  getMaxPersistedSnapshotTimestamp,
  getNativeBridgeRef,
  hasPendingWriteForKey,
  hasReadableNativeBackup,
  loadRawWithBackupFallback,
  parseTimestampMs,
  registerStorageCacheInvalidator,
  writeLocalAndScheduleBackup,
} from './BackupEngine';
import { SafeLocalStore } from './SafeLocalStore';
import {
  clearAllStores,
  collectReferencedLayerImageKeysStrict,
  deleteSnapshotEntries,
  getCachedPreview,
  loadPreviewDataUrl,
  previewStoreKey,
  savePreviewDataUrl,
  setCachedPreview,
} from './IndexedDbStore';
import {
  isLayerImageKey,
  isPreviewImageKey,
  resolveScopedBackupKey,
  resolveScopedStorageKey,
  SNAPSHOTS_KEY,
} from './StorageKeys';

const MAX_ZOOM_TREE_CHILDREN = 64;
const REQUIRED_SNAPSHOT_KEYS = new Set<string>([
  'id',
  'title',
  'timestamp',
  'lastOpened',
  'filledCount',
  'totalCount',
  'filledRegionIds',
  'zoomScale',
  'panOffsetX',
  'panOffsetY',
]);
const FORBIDDEN_PATCH_KEYS = new Set<string>([
  'id',
  'metaUpdatedAt',
  '__proto__',
  'constructor',
  'prototype',
]);

function mergeZoomTreePatch(
  base: InfiniteZoomNodeMeta | undefined,
  patch: Partial<InfiniteZoomNodeMeta> | undefined,
  defaults: { depth: number; direction: InfiniteZoomNodeMeta['direction'] }
): InfiniteZoomNodeMeta {
  const merged: InfiniteZoomNodeMeta = {
    ...base,
    depth: base?.depth ?? defaults.depth,
    direction: base?.direction ?? defaults.direction,
  };
  if (patch) {
    for (const key of Object.keys(patch) as Array<keyof InfiniteZoomNodeMeta>) {
      if (FORBIDDEN_PATCH_KEYS.has(key as string)) continue;
      const val = patch[key];
      if (val !== undefined) {
        (merged as unknown as Record<string, unknown>)[key] = val;
      }
    }
  }
  return merged;
}

function combineChildSnapshotIds(
  existing: string[] | undefined,
  patched: string[] | undefined,
  parentId: string,
  childId: string
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const addId = (cid: unknown) => {
    if (typeof cid !== 'string') return;
    const trimmed = cid.trim();
    if (!trimmed || trimmed === parentId || seen.has(trimmed)) return;
    seen.add(trimmed);
    ordered.push(trimmed);
  };
  if (Array.isArray(existing)) {
    for (const cid of existing) addId(cid);
  }
  if (Array.isArray(patched)) {
    for (const cid of patched) addId(cid);
  }
  addId(childId);
  if (ordered.length <= MAX_ZOOM_TREE_CHILDREN) {
    return ordered;
  }
  const tail = ordered.slice(-MAX_ZOOM_TREE_CHILDREN);
  if (!tail.includes(childId)) {
    return [...tail.slice(-(MAX_ZOOM_TREE_CHILDREN - 1)), childId];
  }
  return tail;
}

function pruneDeletedZoomTreeLinks(
  snapshots: SavedSnapshot[],
  deletedId: string
): { prunedUpdated: SavedSnapshot[]; prunedIds: string[] } {
  const prunedIds: string[] = [];
  const prunedUpdated = snapshots.map((s) => {
    const clearParent = s.parentSnapshotId === deletedId;
    const hasChildRef =
      Array.isArray(s.zoomTree?.childSnapshotIds) &&
      s.zoomTree.childSnapshotIds.includes(deletedId);
    if (!clearParent && !hasChildRef) {
      return s;
    }
    prunedIds.push(s.id);
    const next: SavedSnapshot = { ...s };
    if (clearParent) {
      delete next.parentSnapshotId;
    }
    if (hasChildRef && next.zoomTree) {
      next.zoomTree = {
        ...next.zoomTree,
        childSnapshotIds: next.zoomTree.childSnapshotIds!.filter((cid) => cid !== deletedId),
      };
    }
    return next;
  });
  return { prunedUpdated, prunedIds };
}

export async function hydrateSnapshotPreviews(
  snapshots: SavedSnapshot[]
): Promise<SavedSnapshot[]> {
  if (snapshots.length === 0) return snapshots;
  return Promise.all(
    snapshots.map(async (snap) => {
      if (typeof snap.previewDataUrl === 'string' && snap.previewDataUrl.length > 0) {
        setCachedPreview(snap.id, snap.previewDataUrl);
        return snap;
      }
      const preview = await loadPreviewDataUrl(snap.id);
      return preview ? { ...snap, previewDataUrl: preview } : snap;
    })
  );
}

export function normalizeSnapshotTitle(title: string): string {
  const cleaned = title.replace(/\s*\(Max Detail \(Auto\)\)\s*$/i, '').trim();
  return cleaned || title;
}

export function stripInternalSnapshotMeta(snapshot: SavedSnapshot): SavedSnapshot {
  const normalizedTitle = normalizeSnapshotTitle(snapshot.title);
  const hasMeta = Object.prototype.hasOwnProperty.call(snapshot, 'metaUpdatedAt');
  if (!hasMeta && normalizedTitle === snapshot.title) {
    return snapshot;
  }
  const copy = { ...snapshot, title: normalizedTitle } as SavedSnapshot & {
    metaUpdatedAt?: unknown;
  };
  delete copy.metaUpdatedAt;
  return copy;
}

export function getMaxSnapshotListTs(
  snapshots: SavedSnapshot[],
  metaTsById: Map<string, number>
): number {
  let maxSeen = 0;
  for (const s of snapshots) {
    const candidate = Math.max(
      parseTimestampMs(s.lastOpened),
      parseTimestampMs(s.timestamp),
      metaTsById.get(s.id) ?? 0
    );
    if (candidate > maxSeen) {
      maxSeen = candidate;
    }
  }
  return maxSeen;
}

export function computeNextSnapshotMetaTs(
  snapshots: SavedSnapshot[],
  metaTsById: Map<string, number>,
  floorTs: number = 0
): number {
  const maxSeen = Math.max(floorTs, getMaxSnapshotListTs(snapshots, metaTsById));
  return Math.max(maxSeen + 1, Date.now());
}

function stripInlinePreviews(
  snapshots: SavedSnapshot[],
  metaTsById?: Map<string, number>
): SavedSnapshot[] {
  return snapshots.map((s) => {
    if (typeof s.previewDataUrl === 'string' && s.previewDataUrl.length > 0) {
      setCachedPreview(s.id, s.previewDataUrl);
      void savePreviewDataUrl(s.id, s.previewDataUrl);
    }
    const rawMetaTs = metaTsById?.get(s.id);
    const metaTs =
      typeof rawMetaTs === 'number' && Number.isFinite(rawMetaTs) && rawMetaTs > 0 ? rawMetaTs : 0;
    const hasMetaProp = Object.prototype.hasOwnProperty.call(s, 'metaUpdatedAt');
    if ('previewDataUrl' in s || metaTs > 0 || hasMetaProp) {
      const copy = { ...s } as SavedSnapshot & { metaUpdatedAt?: number };
      delete copy.previewDataUrl;
      if (metaTs > 0) {
        copy.metaUpdatedAt = metaTs;
      } else {
        delete copy.metaUpdatedAt;
      }
      return copy;
    }
    return s;
  });
}

function cloneSnapshotRecord(s: SavedSnapshot, stripPreview: boolean = false): SavedSnapshot {
  const copy: SavedSnapshot = {
    ...s,
    filledRegionIds: Array.isArray(s.filledRegionIds) ? s.filledRegionIds.slice() : [],
    ...(s.paintedRegionColors ? { paintedRegionColors: { ...s.paintedRegionColors } } : {}),
    ...(Array.isArray(s.customPalette)
      ? { customPalette: s.customPalette.map((c) => ({ ...c })) }
      : {}),
    ...(s.sourceRef ? { sourceRef: { ...s.sourceRef } } : {}),
    ...(s.zoomTree
      ? {
          zoomTree: {
            ...s.zoomTree,
            ...(s.zoomTree.boundsInParent
              ? { boundsInParent: { ...s.zoomTree.boundsInParent } }
              : {}),
            ...(Array.isArray(s.zoomTree.childSnapshotIds)
              ? { childSnapshotIds: s.zoomTree.childSnapshotIds.slice() }
              : {}),
            ...(s.zoomTree.extendedSides
              ? { extendedSides: { ...s.zoomTree.extendedSides } }
              : {}),
            ...(Array.isArray(s.zoomTree.selectedRegionIds)
              ? { selectedRegionIds: s.zoomTree.selectedRegionIds.slice() }
              : {}),
          },
        }
      : {}),
  };
  if (stripPreview) {
    delete copy.previewDataUrl;
  }
  return copy;
}

function normalizeSnapshotFields(s: SavedSnapshot): SavedSnapshot {
  const base: SavedSnapshot = {
    ...cloneSnapshotRecord(s, true),
    title: normalizeSnapshotTitle(s.title),
    filledRegionIds: Array.isArray(s.filledRegionIds)
      ? s.filledRegionIds.filter((id) => typeof id === 'number' && Number.isFinite(id))
      : [],
    filledCount:
      typeof s.filledCount === 'number' && Number.isFinite(s.filledCount)
        ? Math.max(0, s.filledCount)
        : 0,
    totalCount:
      typeof s.totalCount === 'number' && Number.isFinite(s.totalCount)
        ? Math.max(0, s.totalCount)
        : 0,
    timestamp:
      typeof s.timestamp === 'number' && Number.isFinite(s.timestamp)
        ? Math.max(0, s.timestamp)
        : 0,
    lastOpened:
      typeof s.lastOpened === 'number' && Number.isFinite(s.lastOpened)
        ? Math.max(0, s.lastOpened)
        : 0,
  };
  delete (base as unknown as Record<string, unknown>).metaUpdatedAt;
  return base;
}

function normalizeLoadedSnapshot(
  s: SavedSnapshot,
  metaTsById: Map<string, number>
): { snapshot: SavedSnapshot; hadInlinePreview: boolean } {
  const rawRec = s as unknown as Record<string, unknown>;
  const metaTs = Object.prototype.hasOwnProperty.call(rawRec, 'metaUpdatedAt')
    ? parseTimestampMs(rawRec.metaUpdatedAt)
    : 0;
  if (metaTs > 0) {
    metaTsById.set(s.id, Math.max(metaTsById.get(s.id) ?? 0, metaTs));
  }
  const inlinePreview =
    typeof s.previewDataUrl === 'string' && s.previewDataUrl.length > 0
      ? s.previewDataUrl
      : undefined;
  let hadInlinePreview = false;
  if (inlinePreview) {
    hadInlinePreview = true;
    setCachedPreview(s.id, inlinePreview);
    void savePreviewDataUrl(s.id, inlinePreview);
  }
  const cachedPreview = inlinePreview || getCachedPreview(s.id);
  const base = normalizeSnapshotFields(s);
  if (cachedPreview) {
    base.previewDataUrl = cachedPreview;
  }
  return { snapshot: base, hadInlinePreview };
}

interface SnapshotsReadCache {
  storageKey: string;
  backupKey: string;
  localRaw: string;
  storageRef: Storage | null;
  bridgeRef: unknown;
  snapshots: SavedSnapshot[];
  metaTsById: Map<string, number>;
  maxTs: number;
}

let snapshotsCache: SnapshotsReadCache | null = null;
registerStorageCacheInvalidator(() => {
  snapshotsCache = null;
});

function getFreshSnapshotsCache(
  storageKey: string,
  backupKey: string
): SnapshotsReadCache | null {
  if (!snapshotsCache) return null;
  if (
    snapshotsCache.storageKey !== storageKey ||
    snapshotsCache.backupKey !== backupKey ||
    hasPendingWriteForKey(storageKey, backupKey, snapshotsCache.localRaw) ||
    snapshotsCache.storageRef !== getLocalStorageRef() ||
    snapshotsCache.bridgeRef !== getNativeBridgeRef()
  ) {
    return null;
  }
  const currentLocal = SafeLocalStore.getItem(storageKey);
  if (typeof currentLocal !== 'string' || currentLocal !== snapshotsCache.localRaw) {
    return null;
  }
  return snapshotsCache;
}

function loadSnapshotsWithMetaAndMaxTs(): {
  snapshots: SavedSnapshot[];
  metaTsById: Map<string, number>;
  persistedMaxTs: number | null;
} {
  const storageKey = resolveScopedStorageKey(SNAPSHOTS_KEY);
  const backupKey = resolveScopedBackupKey(SNAPSHOTS_KEY);
  const cached = getFreshSnapshotsCache(storageKey, backupKey);
  if (cached) {
    const cachedSnapshots = cached.snapshots.map((snap) => {
      const clone = cloneSnapshotRecord(snap, true);
      const cachedPreview = getCachedPreview(snap.id);
      if (cachedPreview) {
        clone.previewDataUrl = cachedPreview;
      }
      return clone;
    });
    return {
      snapshots: cachedSnapshots,
      metaTsById: new Map(cached.metaTsById),
      persistedMaxTs: cached.maxTs,
    };
  }
  const metaTsById = new Map<string, number>();
  try {
    const raw = loadRawWithBackupFallback(storageKey, backupKey, 'snapshots');
    if (!raw) {
      snapshotsCache = null;
      return { snapshots: [], metaTsById, persistedMaxTs: null };
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      snapshotsCache = null;
      return { snapshots: [], metaTsById, persistedMaxTs: null };
    }
    let hadLegacyInlinePreview = false;
    const valid = parsed.filter(
      (s): s is SavedSnapshot =>
        Boolean(
          s &&
            typeof s === 'object' &&
            !Array.isArray(s) &&
            typeof s.id === 'string' &&
            s.id.length > 0 &&
            typeof s.title === 'string'
        )
    );
    const normalized = valid.map((s) => {
      const res = normalizeLoadedSnapshot(s, metaTsById);
      if (res.hadInlinePreview) hadLegacyInlinePreview = true;
      return res.snapshot;
    });
    let finalRaw = raw;
    if (hadLegacyInlinePreview) {
      const stripped = stripInlinePreviews(normalized, metaTsById);
      finalRaw = JSON.stringify(stripped);
      writeLocalAndScheduleBackup(storageKey, backupKey, finalRaw, false);
    }
    const maxTs = getMaxSnapshotListTs(normalized, metaTsById);
    const currentLocal = SafeLocalStore.getItem(storageKey);
    if (
      typeof currentLocal === 'string' &&
      currentLocal === finalRaw &&
      !hasPendingWriteForKey(storageKey, backupKey, finalRaw)
    ) {
      snapshotsCache = {
        storageKey,
        backupKey,
        localRaw: finalRaw,
        storageRef: getLocalStorageRef(),
        bridgeRef: getNativeBridgeRef(),
        snapshots: normalized.map((s) => cloneSnapshotRecord(s, true)),
        metaTsById: new Map(metaTsById),
        maxTs,
      };
    }
    return { snapshots: normalized, metaTsById, persistedMaxTs: null };
  } catch (err) {
    snapshotsCache = null;
    reportSwallowed('SnapshotStorage.loadSnapshotsWithMeta', err);
    return { snapshots: [], metaTsById, persistedMaxTs: null };
  }
}

export function loadSnapshotsWithMeta(): {
  snapshots: SavedSnapshot[];
  metaTsById: Map<string, number>;
} {
  const res = loadSnapshotsWithMetaAndMaxTs();
  return { snapshots: res.snapshots, metaTsById: res.metaTsById };
}

export function loadSnapshots(): SavedSnapshot[] {
  return loadSnapshotsWithMetaAndMaxTs().snapshots;
}

export function saveSnapshotsInternal(
  snapshots: SavedSnapshot[],
  options?: {
    allowEmptyBackup?: boolean;
    immediateBackup?: boolean;
    clearLocalOnFailure?: boolean;
    metaTsById?: Map<string, number>;
  }
): void {
  try {
    const stripped = stripInlinePreviews(snapshots, options?.metaTsById);
    const serialized = JSON.stringify(stripped);
    const allowEmptyBackup = Boolean(options?.allowEmptyBackup);
    const isEmpty = stripped.length === 0;
    const skipBackup = isEmpty && !allowEmptyBackup;
    const immediateBackup =
      (isEmpty && allowEmptyBackup) || (Boolean(options?.immediateBackup) && !skipBackup);
    const clearLocalOnFailure =
      Boolean(options?.clearLocalOnFailure) && !skipBackup && (isEmpty || hasReadableNativeBackup());
    const storageKey = resolveScopedStorageKey(SNAPSHOTS_KEY);
    const backupKey = resolveScopedBackupKey(SNAPSHOTS_KEY);
    writeLocalAndScheduleBackup(
      storageKey,
      backupKey,
      serialized,
      immediateBackup,
      skipBackup,
      clearLocalOnFailure
    );
    const currentLocal = SafeLocalStore.getItem(storageKey);
    if (
      !skipBackup &&
      typeof currentLocal === 'string' &&
      currentLocal === serialized &&
      !hasPendingWriteForKey(storageKey, backupKey, serialized)
    ) {
      const nextMetaTs = options?.metaTsById ? new Map(options.metaTsById) : new Map<string, number>();
      const cachedNormalized = snapshots.map((s) => normalizeSnapshotFields(s));
      snapshotsCache = {
        storageKey,
        backupKey,
        localRaw: serialized,
        storageRef: getLocalStorageRef(),
        bridgeRef: getNativeBridgeRef(),
        snapshots: cachedNormalized,
        metaTsById: nextMetaTs,
        maxTs: getMaxSnapshotListTs(cachedNormalized, nextMetaTs),
      };
    } else {
      snapshotsCache = null;
    }
  } catch (err) {
    snapshotsCache = null;
    reportSwallowed('SnapshotStorage.saveSnapshotsInternal', err);
  }
}

export function saveSnapshots(
  snapshots: SavedSnapshot[],
  optionsOrImmediate?:
    | boolean
    | { allowEmptyBackup?: boolean; immediateBackup?: boolean; clearLocalOnFailure?: boolean }
): void {
  const options =
    typeof optionsOrImmediate === 'boolean'
      ? { immediateBackup: optionsOrImmediate }
      : optionsOrImmediate;
  saveSnapshotsInternal(snapshots, options);
}

export function addSnapshot(snapshot: SavedSnapshot): SavedSnapshot[] {
  const cleanSnapshot = stripInternalSnapshotMeta(snapshot);
  const storageKey = resolveScopedStorageKey(SNAPSHOTS_KEY);
  const backupKey = resolveScopedBackupKey(SNAPSHOTS_KEY);
  const { snapshots: list, metaTsById } = loadSnapshotsWithMeta();
  const persistedMaxTs = getMaxPersistedSnapshotTimestamp(storageKey, backupKey);
  const prevListMaxTs = Math.max(getMaxSnapshotListTs(list, metaTsById), persistedMaxTs);
  const existingIndex = list.findIndex((s) => s.id === cleanSnapshot.id);
  const incomingTs = Math.max(
    parseTimestampMs(cleanSnapshot.lastOpened),
    parseTimestampMs(cleanSnapshot.timestamp)
  );
  let updated: SavedSnapshot[];
  if (existingIndex >= 0) {
    const existingItem = list[existingIndex];
    const prevItemTs = Math.max(
      parseTimestampMs(existingItem.lastOpened),
      parseTimestampMs(existingItem.timestamp),
      metaTsById.get(cleanSnapshot.id) ?? 0
    );
    const effectiveFloor = Math.max(prevItemTs, prevListMaxTs);
    if (incomingTs <= effectiveFloor) {
      metaTsById.set(
        cleanSnapshot.id,
        Math.max(computeNextSnapshotMetaTs(list, metaTsById, effectiveFloor), incomingTs + 1)
      );
    }
    updated = [...list];
    updated[existingIndex] = cleanSnapshot;
  } else {
    if ((list.length > 0 || persistedMaxTs > 0) && incomingTs <= prevListMaxTs) {
      metaTsById.set(
        cleanSnapshot.id,
        Math.max(computeNextSnapshotMetaTs(list, metaTsById, prevListMaxTs), incomingTs + 1)
      );
    }
    updated = [cleanSnapshot, ...list];
  }
  saveSnapshotsInternal(updated, { metaTsById });
  return updated;
}

export function estimatePuzzleSaveBytes(puzzle: PuzzleData, previewDataUrl?: string): number {
  return estimateCompactPuzzleBytes(puzzle, previewDataUrl);
}

export function updateSnapshotProgress(
  id: string,
  filledCount: number,
  totalCount: number,
  filledRegionIds: number[],
  zoomScale?: number,
  panOffsetX?: number,
  panOffsetY?: number,
  previewDataUrl?: string,
  paintedRegionColors?: Record<number, number>,
  customPalette?: PaletteColor[],
  isFreeColor?: boolean,
  fileSizeBytes?: number,
  resetEpoch?: number
): SavedSnapshot[] {
  const { snapshots: list, metaTsById, persistedMaxTs: cachedMaxTs } = loadSnapshotsWithMetaAndMaxTs();
  const prevListMaxTs = getMaxSnapshotListTs(list, metaTsById);
  const now = Date.now();
  let matched = false;
  let prevItemTs = 0;
  const updated = list.map((item) => {
    if (item.id === id) {
      matched = true;
      prevItemTs = Math.max(
        parseTimestampMs(item.lastOpened),
        parseTimestampMs(item.timestamp),
        metaTsById.get(id) ?? 0
      );
      return {
        ...item,
        lastOpened: now,
        filledCount,
        totalCount,
        filledRegionIds,
        ...(paintedRegionColors !== undefined ? { paintedRegionColors } : {}),
        ...(customPalette !== undefined ? { customPalette } : {}),
        ...(isFreeColor !== undefined ? { isFreeColor } : {}),
        ...(zoomScale !== undefined ? { zoomScale } : {}),
        ...(panOffsetX !== undefined ? { panOffsetX } : {}),
        ...(panOffsetY !== undefined ? { panOffsetY } : {}),
        ...(previewDataUrl ? { previewDataUrl } : {}),
        ...(fileSizeBytes !== undefined ? { fileSizeBytes } : {}),
        ...(resetEpoch !== undefined ? { resetEpoch } : {}),
      };
    }
    return item;
  });
  if (matched) {
    const persistedMaxTs =
      cachedMaxTs !== null
        ? cachedMaxTs
        : getMaxPersistedSnapshotTimestamp(
            resolveScopedStorageKey(SNAPSHOTS_KEY),
            resolveScopedBackupKey(SNAPSHOTS_KEY)
          );
    const effectivePrevMaxTs = Math.max(prevListMaxTs, persistedMaxTs);
    if (now <= prevItemTs || now <= effectivePrevMaxTs) {
      metaTsById.set(
        id,
        Math.max(
          computeNextSnapshotMetaTs(list, metaTsById, effectivePrevMaxTs),
          effectivePrevMaxTs + 1
        )
      );
    }
    saveSnapshotsInternal(updated, { metaTsById });
  }
  return updated;
}

export function updateSnapshotViewport(
  id: string,
  zoomScale: number,
  panOffsetX: number,
  panOffsetY: number
): SavedSnapshot[] {
  const { snapshots: list, metaTsById, persistedMaxTs: cachedMaxTs } = loadSnapshotsWithMetaAndMaxTs();
  let matched = false;
  const updated = list.map((item) => {
    if (item.id === id) {
      matched = true;
      return {
        ...item,
        zoomScale,
        panOffsetX,
        panOffsetY,
      };
    }
    return item;
  });
  if (matched) {
    const persistedMaxTs =
      cachedMaxTs !== null
        ? cachedMaxTs
        : getMaxPersistedSnapshotTimestamp(
            resolveScopedStorageKey(SNAPSHOTS_KEY),
            resolveScopedBackupKey(SNAPSHOTS_KEY)
          );
    metaTsById.set(id, computeNextSnapshotMetaTs(list, metaTsById, persistedMaxTs));
    saveSnapshotsInternal(updated, { metaTsById });
  }
  return updated;
}

export function renameSnapshot(id: string, newTitle: string): SavedSnapshot[] {
  const { snapshots: list, metaTsById } = loadSnapshotsWithMeta();
  let matched = false;
  const updated = list.map((s) => {
    if (s.id === id) {
      matched = true;
      return { ...s, title: newTitle };
    }
    return s;
  });
  if (matched) {
    const persistedMaxTs = getMaxPersistedSnapshotTimestamp(
      resolveScopedStorageKey(SNAPSHOTS_KEY),
      resolveScopedBackupKey(SNAPSHOTS_KEY)
    );
    metaTsById.set(id, computeNextSnapshotMetaTs(list, metaTsById, persistedMaxTs));
    saveSnapshotsInternal(updated, { metaTsById });
  }
  return updated;
}

export function togglePinSnapshot(id: string): SavedSnapshot[] {
  const { snapshots: list, metaTsById } = loadSnapshotsWithMeta();
  let matched = false;
  const updated = list.map((s) => {
    if (s.id === id) {
      matched = true;
      return { ...s, isPinned: !s.isPinned };
    }
    return s;
  });
  if (matched) {
    const persistedMaxTs = getMaxPersistedSnapshotTimestamp(
      resolveScopedStorageKey(SNAPSHOTS_KEY),
      resolveScopedBackupKey(SNAPSHOTS_KEY)
    );
    metaTsById.set(id, computeNextSnapshotMetaTs(list, metaTsById, persistedMaxTs));
    saveSnapshotsInternal(updated, { metaTsById });
  }
  return updated;
}

export function linkZoomTreeSnapshots(
  parentId: string,
  childId: string,
  parentPatch?: Partial<InfiniteZoomNodeMeta>,
  childPatch?: Partial<InfiniteZoomNodeMeta>
): SavedSnapshot[] {
  if (!parentId || !childId || parentId === childId) {
    return loadSnapshots();
  }
  const { snapshots: list, metaTsById } = loadSnapshotsWithMeta();
  const parentSnap = list.find((s) => s.id === parentId);
  const childSnap = list.find((s) => s.id === childId);
  if (!parentSnap || !childSnap) {
    return list;
  }

  const nextChildIds = combineChildSnapshotIds(
    parentSnap.zoomTree?.childSnapshotIds,
    parentPatch?.childSnapshotIds,
    parentId,
    childId
  );
  const nextParentZoomTree: InfiniteZoomNodeMeta = {
    ...mergeZoomTreePatch(parentSnap.zoomTree, parentPatch, { depth: 0, direction: 'in-place' }),
    childSnapshotIds: nextChildIds,
  };
  const nextChildZoomTree = mergeZoomTreePatch(childSnap.zoomTree, childPatch, {
    depth: nextParentZoomTree.depth + 1,
    direction: 'child-in',
  });

  const updated = list.map((s) => {
    if (s.id === parentId) {
      return { ...s, zoomTree: nextParentZoomTree };
    }
    if (s.id === childId) {
      return { ...s, parentSnapshotId: parentId, zoomTree: nextChildZoomTree };
    }
    return s;
  });

  const persistedMaxTs = getMaxPersistedSnapshotTimestamp(
    resolveScopedStorageKey(SNAPSHOTS_KEY),
    resolveScopedBackupKey(SNAPSHOTS_KEY)
  );
  const nextMetaTs = computeNextSnapshotMetaTs(list, metaTsById, persistedMaxTs);
  metaTsById.set(parentId, nextMetaTs);
  metaTsById.set(childId, nextMetaTs);
  saveSnapshotsInternal(updated, { metaTsById });
  return updated;
}

export function updateSnapshotMetadata(
  id: string,
  patch: Partial<SavedSnapshot>
): SavedSnapshot[] {
  if (!id) {
    return loadSnapshots();
  }
  const { snapshots: list, metaTsById } = loadSnapshotsWithMeta();
  let matched = false;
  const updated = list.map((s) => {
    if (s.id !== id) return s;
    matched = true;
    const next: Record<string, unknown> = { ...s };
    for (const key of Object.keys(patch)) {
      if (FORBIDDEN_PATCH_KEYS.has(key)) continue;
      const val = (patch as Record<string, unknown>)[key];
      if (val === undefined) {
        if (REQUIRED_SNAPSHOT_KEYS.has(key)) continue;
        delete next[key];
      } else {
        next[key] = val;
      }
    }
    return stripInternalSnapshotMeta(next as unknown as SavedSnapshot);
  });
  if (!matched) {
    return list;
  }
  const persistedMaxTs = getMaxPersistedSnapshotTimestamp(
    resolveScopedStorageKey(SNAPSHOTS_KEY),
    resolveScopedBackupKey(SNAPSHOTS_KEY)
  );
  metaTsById.set(id, computeNextSnapshotMetaTs(list, metaTsById, persistedMaxTs));
  saveSnapshotsInternal(updated, { metaTsById });
  return updated;
}

export interface DeleteSnapshotOptions {
  skipTombstone?: boolean;
  tombstoneAt?: number;
}

function resolveTargetDedicatedBlobUri(
  id: string,
  targetSnapshot: SavedSnapshot | undefined
): string | null {
  if (targetSnapshot?.sourceRef?.kind !== 'blob' || typeof targetSnapshot.sourceRef.uri !== 'string') {
    return null;
  }
  const uri = targetSnapshot.sourceRef.uri.trim();
  if (uri.length === 0 || uri === id || isLayerImageKey(uri) || isPreviewImageKey(uri)) {
    return null;
  }
  return uri;
}

async function resolveDeleteImageProtection(
  id: string,
  survivingSnapshots: SavedSnapshot[],
  targetSnapshot?: SavedSnapshot
): Promise<{
  extraImageKeys: string[];
  preserveRootImageKey: boolean;
  preservePreviewKey: boolean;
}> {
  const previewKey = previewStoreKey(id);
  const dedicatedUri = resolveTargetDedicatedBlobUri(id, targetSnapshot);
  const liveSnapshotIds = new Set<string>();
  const livePreviewKeys = new Set<string>();
  const liveBlobUris = new Set<string>();
  for (const snap of survivingSnapshots) {
    liveSnapshotIds.add(snap.id);
    livePreviewKeys.add(previewStoreKey(snap.id));
    if (snap.sourceRef?.kind === 'blob' && typeof snap.sourceRef.uri === 'string') {
      const trimmedUri = snap.sourceRef.uri.trim();
      if (trimmedUri.length > 0) {
        liveBlobUris.add(trimmedUri);
      }
    }
  }

  const targetRead = await collectReferencedLayerImageKeysStrict([id]);
  const targetKeys = targetRead.ok ? (targetRead.targetKeys.get(id) ?? []) : [];
  const survivingRead = await collectReferencedLayerImageKeysStrict(
    survivingSnapshots.map((snap) => snap.id)
  );

  if (survivingRead.ok) {
    const survivingProtectedKeys = new Set<string>([
      ...liveSnapshotIds,
      ...livePreviewKeys,
      ...liveBlobUris,
      ...survivingRead.keys,
    ]);
    const extraImageKeys = new Set<string>(
      targetKeys.filter((key) => isLayerImageKey(key) && !survivingProtectedKeys.has(key))
    );
    if (dedicatedUri && !survivingProtectedKeys.has(dedicatedUri)) {
      extraImageKeys.add(dedicatedUri);
    }
    return {
      preserveRootImageKey: survivingProtectedKeys.has(id),
      preservePreviewKey: survivingProtectedKeys.has(previewKey),
      extraImageKeys: Array.from(extraImageKeys),
    };
  }

  const extraImageKeys: string[] = [];
  if (
    dedicatedUri &&
    !liveSnapshotIds.has(dedicatedUri) &&
    !livePreviewKeys.has(dedicatedUri) &&
    !liveBlobUris.has(dedicatedUri)
  ) {
    extraImageKeys.push(dedicatedUri);
  }

  return {
    preserveRootImageKey:
      liveSnapshotIds.has(id) ||
      livePreviewKeys.has(id) ||
      liveBlobUris.has(id) ||
      isLayerImageKey(id) ||
      isPreviewImageKey(id),
    preservePreviewKey:
      liveSnapshotIds.has(previewKey) ||
      livePreviewKeys.has(previewKey) ||
      liveBlobUris.has(previewKey),
    extraImageKeys,
  };
}

export async function deleteSnapshot(
  id: string,
  options?: DeleteSnapshotOptions
): Promise<SavedSnapshot[]> {
  const { snapshots: list, metaTsById } = loadSnapshotsWithMeta();
  const target = list.find((s) => s.id === id);
  const updated = list.filter((s) => s.id !== id);
  if (target && !options?.skipTombstone) {
    const baseDeletedAt =
      typeof options?.tombstoneAt === 'number' &&
      Number.isFinite(options.tombstoneAt) &&
      options.tombstoneAt > 0
        ? options.tombstoneAt
        : Date.now();
    const targetLastOpened =
      typeof target.lastOpened === 'number' &&
      Number.isFinite(target.lastOpened) &&
      target.lastOpened > 0
        ? Math.ceil(target.lastOpened)
        : 0;
    const targetTimestamp =
      typeof target.timestamp === 'number' &&
      Number.isFinite(target.timestamp) &&
      target.timestamp > 0
        ? Math.ceil(target.timestamp)
        : 0;
    const deletedAt = Math.max(baseDeletedAt, targetLastOpened, targetTimestamp);
    recordLocalSlotTombstone(computeSlotKeyForSnapshot(target), deletedAt);
  }
  let resultList = updated;
  if (updated.length < list.length) {
    const { prunedUpdated, prunedIds } = pruneDeletedZoomTreeLinks(updated, id);
    resultList = prunedUpdated;
    if (prunedUpdated.length > 0) {
      const storageKey = resolveScopedStorageKey(SNAPSHOTS_KEY);
      const backupKey = resolveScopedBackupKey(SNAPSHOTS_KEY);
      const persistedMaxTs = getMaxPersistedSnapshotTimestamp(storageKey, backupKey);
      const prevListMaxTs = Math.max(getMaxSnapshotListTs(list, metaTsById), persistedMaxTs);
      const nextMetaTs = computeNextSnapshotMetaTs(list, metaTsById, prevListMaxTs);
      metaTsById.delete(id);
      metaTsById.set(prunedUpdated[0].id, nextMetaTs);
      for (const prunedId of prunedIds) {
        metaTsById.set(prunedId, nextMetaTs);
      }
    }
    saveSnapshotsInternal(prunedUpdated, {
      immediateBackup: true,
      allowEmptyBackup: prunedUpdated.length === 0,
      clearLocalOnFailure: true,
      metaTsById: prunedUpdated.length > 0 ? metaTsById : undefined,
    });
  }
  const active = loadActiveState();
  if (active?.activeSnapshotId === id) {
    clearActiveState();
  }
  const { extraImageKeys, preserveRootImageKey, preservePreviewKey } =
    await resolveDeleteImageProtection(id, resultList, target);
  await deleteSnapshotEntries(id, extraImageKeys, {
    preserveRootImageKey,
    preservePreviewKey,
  });
  return resultList;
}

export async function clearAllSnapshots(timeoutMs?: number): Promise<void> {
  snapshotsCache = null;
  clearScheduledNativeBackup(resolveScopedBackupKey(SNAPSHOTS_KEY));
  saveSnapshots([], {
    allowEmptyBackup: true,
    immediateBackup: true,
    clearLocalOnFailure: true,
  });
  clearActiveState();
  await clearAllStores(undefined, timeoutMs);
}
