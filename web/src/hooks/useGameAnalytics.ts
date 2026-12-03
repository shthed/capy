import { useEffect, useRef } from 'react';
import { PuzzleData, SavedSnapshot } from '../types';
import { isAllowedSampleAssetPath } from '../services/CapyCodec';
import {
  accumulateGameCounter,
  configureGameAnalytics,
  startGameAnalyticsSession,
  trackGameEvent,
} from '../services/GameAnalyticsService';

const SETTINGS_TAB_NAMES = ['about', 'settings', 'hints', 'create', 'saves'] as const;

export interface UseGameAnalyticsOptions {
  enabled: boolean;
  isLoading?: boolean;
  activeSnapshotId: string | null;
  activeSave?: SavedSnapshot;
  puzzle: PuzzleData | null;
  filledCount: number;
  totalCount: number;
  progressPercentage: number;
  isCompleted: boolean;
  isFreeColorMode: boolean;
  showSettings: boolean;
  activeSettingsTab: number;
  isPreviewMode: boolean;
  isReplaying: boolean;
  coopRoomCode: string | null;
  isCoopSessionActive: () => boolean;
  coopParticipantCount: number;
}

/**
 * Coordinates cookie-less anonymous gameplay & menu monitoring without bloating App.tsx.
 * Never transmits custom photo titles, room codes, display names, or PII.
 */
export function useGameAnalytics({
  enabled,
  isLoading = false,
  activeSnapshotId,
  activeSave,
  puzzle,
  filledCount,
  totalCount,
  progressPercentage,
  isCompleted,
  isFreeColorMode,
  showSettings,
  activeSettingsTab,
  isPreviewMode,
  isReplaying,
  coopRoomCode,
  isCoopSessionActive,
  coopParticipantCount,
}: UseGameAnalyticsOptions): void {
  const puzzleStateRef = useRef<{
    snapshotId: string | null;
    startedAtMs: number;
    wasCompleted: boolean;
    lastFilledCount: number;
    unloaded: boolean;
  }>({ snapshotId: null, startedAtMs: 0, wasCompleted: false, lastFilledCount: 0, unloaded: false });
  const lastCoopRoomRef = useRef<string | null>(null);
  const prevShowSettingsRef = useRef<boolean>(false);
  const prevSettingsTabRef = useRef<number>(activeSettingsTab);
  const prevPreviewRef = useRef<boolean>(isPreviewMode);
  const prevReplayingRef = useRef<boolean>(isReplaying);
  const prevFreeColorRef = useRef<boolean>(isFreeColorMode);

  useEffect(() => {
    configureGameAnalytics({ enabled });
    startGameAnalyticsSession();
  }, [enabled]);

  useEffect(() => {
    if (isLoading || !activeSnapshotId || !puzzle || totalCount <= 0) {
      puzzleStateRef.current.unloaded = true;
      return;
    }
    const prev = puzzleStateRef.current;
    const samplePath = activeSave?.sampleAssetPath;
    const isBuiltInSample = typeof samplePath === 'string' && isAllowedSampleAssetPath(samplePath);
    const isDaily = activeSnapshotId.toLowerCase().startsWith('daily');
    const source = isDaily ? 'daily' : isBuiltInSample ? 'gallery' : 'custom_photo';
    const puzzleSlug = isBuiltInSample
      ? samplePath.split('/').pop()?.replace(/\.[^.]+$/, '') || 'gallery'
      : 'custom';

    if (prev.snapshotId !== activeSnapshotId) {
      const isColdOrCompletedResume = prev.snapshotId === null && (filledCount > 0 || isCompleted);
      puzzleStateRef.current = {
        snapshotId: activeSnapshotId,
        startedAtMs: Date.now(),
        wasCompleted: isCompleted,
        lastFilledCount: filledCount,
        unloaded: false,
      };
      if (!isColdOrCompletedResume) {
        trackGameEvent('puzzle_start', {
          contextPrimary: source,
          contextSecondary: puzzleSlug,
          valuePrimary: totalCount,
          valueSecondary: isFreeColorMode ? 1 : 0,
        });
      }
      return;
    }

    if (prev.unloaded) {
      prev.unloaded = false;
      prev.lastFilledCount = filledCount;
      prev.wasCompleted = isCompleted;
      return;
    }

    if (prev.unloaded) {
      prev.unloaded = false;
      prev.lastFilledCount = filledCount;
      prev.wasCompleted = isCompleted;
      return;
    }

    if (filledCount > prev.lastFilledCount) {
      const delta = filledCount - prev.lastFilledCount;
      accumulateGameCounter('paint_activity', source, puzzleSlug, delta, {
        valuePrimary: filledCount,
        valueSecondary: progressPercentage,
      });
    }
    prev.lastFilledCount = filledCount;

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
    isLoading,
    activeSnapshotId,
    activeSave?.sampleAssetPath,
    filledCount,
    isCompleted,
    isFreeColorMode,
    progressPercentage,
    puzzle,
    totalCount,
  ]);

  useEffect(() => {
    const tabName = SETTINGS_TAB_NAMES[activeSettingsTab] ?? `tab_${activeSettingsTab}`;
    if (showSettings && !prevShowSettingsRef.current) {
      trackGameEvent('menu_action', {
        contextPrimary: 'settings_open',
        contextSecondary: tabName,
      });
    } else if (showSettings && prevSettingsTabRef.current !== activeSettingsTab) {
      trackGameEvent('menu_action', {
        contextPrimary: 'settings_tab',
        contextSecondary: tabName,
      });
    }
    prevShowSettingsRef.current = showSettings;
    prevSettingsTabRef.current = activeSettingsTab;
  }, [showSettings, activeSettingsTab]);

  useEffect(() => {
    if (isPreviewMode !== prevPreviewRef.current) {
      prevPreviewRef.current = isPreviewMode;
      trackGameEvent('menu_action', {
        contextPrimary: 'preview_toggle',
        contextSecondary: isPreviewMode ? 'on' : 'off',
      });
    }
  }, [isPreviewMode]);

  useEffect(() => {
    if (isReplaying && !prevReplayingRef.current) {
      trackGameEvent('menu_action', {
        contextPrimary: 'replay_start',
        contextSecondary: isCompleted ? 'completed' : 'in_progress',
      });
    }
    prevReplayingRef.current = isReplaying;
  }, [isReplaying, isCompleted]);

  useEffect(() => {
    if (isFreeColorMode !== prevFreeColorRef.current) {
      prevFreeColorRef.current = isFreeColorMode;
      trackGameEvent('menu_action', {
        contextPrimary: 'free_color_toggle',
        contextSecondary: isFreeColorMode ? 'on' : 'off',
      });
    }
  }, [isFreeColorMode]);

  useEffect(() => {
    const active = Boolean(coopRoomCode && isCoopSessionActive() && coopParticipantCount > 0);
    if (!coopRoomCode || !active) {
      lastCoopRoomRef.current = null;
      return;
    }
    if (lastCoopRoomRef.current === coopRoomCode) return;
    lastCoopRoomRef.current = coopRoomCode;
    trackGameEvent('coop_room_join', {
      contextPrimary: 'active',
      valuePrimary: coopParticipantCount,
    });
  }, [coopRoomCode, isCoopSessionActive, coopParticipantCount]);
}
