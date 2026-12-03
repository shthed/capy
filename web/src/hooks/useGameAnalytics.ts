import { useEffect, useRef } from 'react';
import { PuzzleData, SavedSnapshot } from '../types';
import { isAllowedSampleAssetPath } from '../services/CapyCodec';
import {
  configureGameAnalytics,
  startGameAnalyticsSession,
  trackGameEvent,
} from '../services/GameAnalyticsService';

export interface UseGameAnalyticsOptions {
  enabled: boolean;
  activeSnapshotId: string | null;
  activeSave?: SavedSnapshot;
  puzzle: PuzzleData | null;
  totalCount: number;
  isCompleted: boolean;
  isFreeColorMode: boolean;
  coopRoomCode: string | null;
  isCoopSessionActive: () => boolean;
  coopParticipantCount: number;
}

/**
 * Coordinates cookie-less anonymous gameplay funnel events without bloating App.tsx.
 * Never transmits custom photo titles, room codes, display names, or PII.
 */
export function useGameAnalytics({
  enabled,
  activeSnapshotId,
  activeSave,
  puzzle,
  totalCount,
  isCompleted,
  isFreeColorMode,
  coopRoomCode,
  isCoopSessionActive,
  coopParticipantCount,
}: UseGameAnalyticsOptions): void {
  const puzzleStateRef = useRef<{
    snapshotId: string | null;
    startedAtMs: number;
    wasCompleted: boolean;
  }>({ snapshotId: null, startedAtMs: 0, wasCompleted: false });
  const lastCoopRoomRef = useRef<string | null>(null);

  useEffect(() => {
    configureGameAnalytics({ enabled });
    startGameAnalyticsSession();
  }, [enabled]);

  useEffect(() => {
    if (!activeSnapshotId || !puzzle || totalCount <= 0) return;
    const prev = puzzleStateRef.current;
    const samplePath = activeSave?.sampleAssetPath;
    const isBuiltInSample = typeof samplePath === 'string' && isAllowedSampleAssetPath(samplePath);
    const isDaily = activeSnapshotId.toLowerCase().startsWith('daily');
    const source = isDaily ? 'daily' : isBuiltInSample ? 'gallery' : 'custom_photo';
    const puzzleSlug = isBuiltInSample
      ? samplePath.split('/').pop()?.replace(/\.[^.]+$/, '') || 'gallery'
      : 'custom';

    if (prev.snapshotId !== activeSnapshotId) {
      puzzleStateRef.current = {
        snapshotId: activeSnapshotId,
        startedAtMs: Date.now(),
        wasCompleted: isCompleted,
      };
      trackGameEvent('puzzle_start', {
        contextPrimary: source,
        contextSecondary: puzzleSlug,
        valuePrimary: totalCount,
        valueSecondary: isFreeColorMode ? 1 : 0,
      });
      return;
    }

    if (isCompleted && !prev.wasCompleted) {
      prev.wasCompleted = true;
      const elapsedSec =
        prev.startedAtMs > 0 ? Math.max(1, Math.round((Date.now() - prev.startedAtMs) / 1000)) : 0;
      trackGameEvent('puzzle_complete', {
        contextPrimary: source,
        contextSecondary: puzzleSlug,
        durationSec: elapsedSec,
        valuePrimary: totalCount,
        valueSecondary: isFreeColorMode ? 1 : 0,
      });
    }
  }, [
    activeSnapshotId,
    activeSave?.sampleAssetPath,
    isCompleted,
    isFreeColorMode,
    puzzle,
    totalCount,
  ]);

  useEffect(() => {
    if (!coopRoomCode) {
      lastCoopRoomRef.current = null;
      return;
    }
    if (lastCoopRoomRef.current === coopRoomCode) return;
    lastCoopRoomRef.current = coopRoomCode;
    trackGameEvent('coop_room_join', {
      contextPrimary: isCoopSessionActive() ? 'active' : 'joined',
      valuePrimary: coopParticipantCount,
    });
  }, [coopRoomCode, isCoopSessionActive, coopParticipantCount]);
}
