import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
import {
  COOP_RIPPLE_DURATION_MS,
  CoopRippleBuffer,
  MAX_COOP_RIPPLES,
} from '../engine/CoopRippleBuffer';
import {
  CANVAS_BG_MAP,
  CanvasBgColor,
  HintFillStyle,
  PaletteColor,
  PaletteSortOrder,
  Difficulty,
  PuzzleData,
  Region,
  RegionColorMode,
  RegionHighlightStyle,
} from '../types';

export interface FocusRegionRequest {
  seq: number;
  regionId: number;
  kind: 'undo' | 'redo';
}

interface PuzzleCanvasProps {
  puzzle: PuzzleData | null;
  sourceImage: HTMLImageElement | null;
  activeColorId: number;
  filledRegionIds: Set<number>;
  hintRegionId: number | null;
  focusRegionRequest?: FocusRegionRequest | null;
  isPreviewMode: boolean;
  isPaintMode: boolean;
  isFreeColorMode?: boolean;
  difficulty?: Difficulty;
  fatFingerAssist?: boolean;
  touchReachRadiusPx?: number;
  paintedRegionColors?: Map<number, number>;
  canvasBgColor: CanvasBgColor;
  canvasBgArgb: number;
  sortOrder: PaletteSortOrder;
  regionColorMode: RegionColorMode;
  showRegionLabels: boolean;
  showPreviewLabels: boolean;
  showPreviewBorders: boolean;
  labelScale: number;
  minLabelSize?: number;
  maxLabelSize?: number;
  highlightMatching: boolean;
  highlightStyle: RegionHighlightStyle;
  hintColorArgb: number;
  hintFillStyle: HintFillStyle;
  animateHint: boolean;
  showNextRegionHint: boolean;
  hintIntensity: number;
  panMomentum?: boolean;
  reverseDoubleTapZoom?: boolean;
  zoomSensitivity?: number;
  snapZoomLevels?: boolean;
  reducedMotion?: boolean;
  displayNumberMap: Map<number, string>;
  zoomInTrigger?: number;
  zoomOutTrigger?: number;
  stepZoomTrigger?: number;
  resetViewTrigger?: number;
  restoreViewTrigger?: number;
  panStepRequest?: { seq: number; dx: number; dy: number };
  initialZoomScale?: number;
  initialPanOffsetX?: number;
  initialPanOffsetY?: number;
  isGenerating?: boolean;
  detailedProgress?: boolean;
  generationProgress?: number;
  generationStepIndex?: number;
  replayFollowRegionId?: number | null;
  replayFollowSequence?: number[] | null;
  replayFollowStep?: number;
  replaySpeed?: number;
  coopRippleBuffer?: CoopRippleBuffer;
  onViewExtentChanged?: (
    zoom: number,
    panX: number,
    panY: number,
    containerWidth?: number,
    containerHeight?: number
  ) => void;
  onManualPanStart?: () => void;
  onPuzzleInteraction?: () => void;
  onViewportGesture?: () => void;
  onRegionClicked: (regionId: number) => void;
  onBatchRegionsClicked: (regionIds: Set<number>) => void;
  onVisibleColorsChanged: (colorIds: Set<number>) => void;
  onVisibleRegionsChanged: (regionIds: Set<number>) => void;
  onTogglePreview: () => void;
}

export const ZOOM_DETENT_STOPS = [1, 2, 4, 8, 12] as const;
const ZOOM_SNAP_TOLERANCE = 0.04;

/**
 * Snaps relative zoom scale to the nearest magnetic stop (1x, 2x, 4x, 8x, 12x)
 * whenever snapEnabled is true and rawScale falls within +-4% of a stop.
 */
export function applyZoomSnapDetent(rawScale: number, snapEnabled: boolean): number {
  if (!snapEnabled) return rawScale;
  for (let i = 0; i < ZOOM_DETENT_STOPS.length; i++) {
    const stop = ZOOM_DETENT_STOPS[i];
    if (Math.abs(rawScale - stop) <= stop * ZOOM_SNAP_TOLERANCE) {
      return stop;
    }
  }
  return rawScale;
}

/**
 * Returns the next discrete relative zoom stop in [1, 2, 4, 8, 12],
 * wrapping back to 1x once at or past 12x.
 */
export function getNextZoomStop(currentScale: number): number {
  for (let i = 0; i < ZOOM_DETENT_STOPS.length; i++) {
    const stop = ZOOM_DETENT_STOPS[i];
    if (stop > currentScale * (1 + ZOOM_SNAP_TOLERANCE)) {
      return stop;
    }
  }
  return ZOOM_DETENT_STOPS[0];
}

export const TOUCH_REACH_RADIUS_MIN = 8;
export const TOUCH_REACH_RADIUS_MAX = 40;
export const TOUCH_REACH_RADIUS_DEFAULT = 22;
export const TOUCH_REACH_RADIUS_PRESETS = [12, 22, 34] as const;

export interface ResolveNearTapParams {
  width: number;
  height: number;
  regionMap: Int32Array;
  regionById: Map<number, Region>;
  filledRegionIds: Set<number>;
  canvasX: number;
  canvasY: number;
  activeColorId: number;
  difficulty: Difficulty;
  fatFingerAssist: boolean;
  touchReachRadiusPx: number;
  totalScreenScale: number;
  isFreeColorMode?: boolean;
}

/**
 * Zero-allocation radial near-tap hit-testing.
 * - O(1) fast-path when (floor(canvasX), floor(canvasY)) lands on a playable unfilled region.
 * - When fatFingerAssist is enabled and direct hit misses (border/filled/wrong-color),
 *   scans integer offsets inside Math.min(64, touchReachRadiusPx / totalScreenScale)
 *   using scalar distance registers with zero heap allocations.
 */
export function resolveNearTapRegionId(params: ResolveNearTapParams): number {
  const {
    width,
    height,
    regionMap,
    regionById,
    filledRegionIds,
    canvasX,
    canvasY,
    activeColorId,
    difficulty,
    fatFingerAssist,
    touchReachRadiusPx,
    totalScreenScale,
    isFreeColorMode = false,
  } = params;

  const lx = Math.floor(canvasX);
  const ly = Math.floor(canvasY);
  if (!Number.isFinite(lx) || !Number.isFinite(ly)) return 0;
  const allowAnyColor = difficulty === 'EASY' || isFreeColorMode;

  if (lx >= 0 && lx < width && ly >= 0 && ly < height) {
    const exactId = regionMap[ly * width + lx];
    if (exactId > 0) {
      if (isFreeColorMode) return exactId;
      if (!filledRegionIds.has(exactId)) {
        if (difficulty === 'EASY') return exactId;
        const exactReg = regionById.get(exactId);
        if (exactReg && exactReg.colorId === activeColorId) return exactId;
      }
    }
  }

  if (!fatFingerAssist || !(totalScreenScale > 0) || !(touchReachRadiusPx > 0)) {
    return 0;
  }

  const rawRadius = touchReachRadiusPx / totalScreenScale;
  const maxRFloat = rawRadius > 64 ? 64 : rawRadius;
  if (!(maxRFloat > 0)) return 0;

  const maxR = Math.ceil(maxRFloat);
  const maxRSq = maxRFloat * maxRFloat;

  let bestActiveId = 0;
  let bestActiveDistSq = Infinity;
  let bestAnyId = 0;
  let bestAnyDistSq = Infinity;

  for (let dy = -maxR; dy <= maxR; dy++) {
    const ny = ly + dy;
    if (ny < 0 || ny >= height) continue;
    const dySq = dy * dy;
    const rowOffset = ny * width;
    for (let dx = -maxR; dx <= maxR; dx++) {
      const distSq = dx * dx + dySq;
      if (distSq > maxRSq) continue;
      const nx = lx + dx;
      if (nx < 0 || nx >= width) continue;
      const candId = regionMap[rowOffset + nx];
      if (candId <= 0 || filledRegionIds.has(candId)) continue;
      const reg = regionById.get(candId);
      if (!reg) continue;
      if (reg.colorId === activeColorId) {
        if (distSq < bestActiveDistSq) {
          bestActiveDistSq = distSq;
          bestActiveId = candId;
        }
      } else if (allowAnyColor) {
        if (distSq < bestAnyDistSq) {
          bestAnyDistSq = distSq;
          bestAnyId = candId;
        }
      }
    }
  }

  return bestActiveId > 0 ? bestActiveId : allowAnyColor ? bestAnyId : 0;
}

/**
 * Writes a single region's pixels into a base RGBA ImageData buffer.
 * Completed (filled) regions never draw region boundaries so finished artwork
 * renders seamlessly; unfilled regions keep 1px slate borders in standard mode.
 */
export function writeRegionPixelsToImageData(
  data: Uint8ClampedArray,
  borderMap: Uint8Array,
  pixels: Int32Array | number[],
  r: number,
  g: number,
  b: number,
  isFilled: boolean,
  isDetailMode: boolean,
  srcPixels: Uint8ClampedArray | null,
  isColoring: boolean
): void {
  for (let i = 0; i < pixels.length; i++) {
    const pIndex = pixels[i];
    const idx = pIndex * 4;

    if (isFilled) {
      if (isColoring) {
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      } else if (isDetailMode && srcPixels) {
        data[idx] = srcPixels[idx];
        data[idx + 1] = srcPixels[idx + 1];
        data[idx + 2] = srcPixels[idx + 2];
        data[idx + 3] = 255;
      } else {
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    } else if (!isColoring && borderMap[pIndex] === 1) {
      data[idx] = 51;
      data[idx + 1] = 65;
      data[idx + 2] = 85;
      data[idx + 3] = 255;
    } else {
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = 255;
    }
  }
}

/**
 * Populates the full base RGBA ImageData buffer for a puzzle.
 * Completed (filled) regions omit boundary lines; unfilled regions retain 1px
 * slate borders in standard mode.
 */
export function writeBaseCanvasPixels(
  data: Uint8ClampedArray,
  regionMap: Int32Array,
  borderMap: Uint8Array,
  filledRegionIds: Set<number>,
  regMap: Map<number, Region>,
  palMap: Map<number, PaletteColor>,
  paintedRegionColors: Map<number, number> | undefined,
  isDetailMode: boolean,
  srcPixels: Uint8ClampedArray | null,
  isColoring: boolean
): void {
  const total = regionMap.length;
  for (let i = 0; i < total; i++) {
    const rId = regionMap[i];
    const isFilled = filledRegionIds.has(rId);
    const idx = i * 4;

    if (isFilled) {
      const reg = regMap.get(rId);
      const targetColorId = reg ? (paintedRegionColors?.get(rId) ?? reg.colorId) : undefined;
      const col = targetColorId !== undefined ? palMap.get(targetColorId) : undefined;
      if (isColoring) {
        data[idx] = col ? col.r : 255;
        data[idx + 1] = col ? col.g : 255;
        data[idx + 2] = col ? col.b : 255;
        data[idx + 3] = 255;
      } else if (isDetailMode && srcPixels) {
        data[idx] = srcPixels[idx];
        data[idx + 1] = srcPixels[idx + 1];
        data[idx + 2] = srcPixels[idx + 2];
        data[idx + 3] = 255;
      } else {
        data[idx] = col ? col.r : 255;
        data[idx + 1] = col ? col.g : 255;
        data[idx + 2] = col ? col.b : 255;
        data[idx + 3] = 255;
      }
    } else if (!isColoring && borderMap[i] === 1) {
      data[idx] = 51;
      data[idx + 1] = 65;
      data[idx + 2] = 85;
      data[idx + 3] = 255;
    } else {
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = 255;
    }
  }
}

/**
 * Strict viewport bounding for pan/zoom offsets.
 * Guarantees that the artwork cannot be panned away into empty void
 * while allowing full edge-to-edge navigation when zoomed in.
 */
export function clampCanvasOffset(
  rawOffset: { x: number; y: number },
  scale: number,
  puzzleWidth: number,
  puzzleHeight: number,
  containerWidth: number,
  containerHeight: number,
  out?: { x: number; y: number }
): { x: number; y: number } {
  if (containerWidth <= 0 || containerHeight <= 0 || puzzleWidth <= 0 || puzzleHeight <= 0) {
    if (out) {
      out.x = rawOffset.x;
      out.y = rawOffset.y;
      return out;
    }
    return rawOffset;
  }

  const baseScale = Math.min(containerWidth / puzzleWidth, containerHeight / puzzleHeight) * 0.92;
  const effScale = scale * baseScale;
  const artW = puzzleWidth * effScale;
  const artH = puzzleHeight * effScale;
  const baseOffsetX = (containerWidth - puzzleWidth * baseScale) / 2;
  const baseOffsetY = (containerHeight - puzzleHeight * baseScale) / 2;

  // Generous boundary margin: allows panning corners deep into view past the viewport center
  const isZoomed = scale > 1.05;
  const marginX = isZoomed ? containerWidth * 0.72 : containerWidth * 0.45;
  const marginY = isZoomed ? containerHeight * 0.72 : containerHeight * 0.45;

  const centeredOffsetX = (containerWidth - artW) / 2 - baseOffsetX;
  const centeredOffsetY = (containerHeight - artH) / 2 - baseOffsetY;

  let minOffsetX: number;
  let maxOffsetX: number;
  let minOffsetY: number;
  let maxOffsetY: number;

  if (artW <= containerWidth) {
    minOffsetX = centeredOffsetX - marginX;
    maxOffsetX = centeredOffsetX + marginX;
  } else {
    minOffsetX = containerWidth - marginX - baseOffsetX - artW;
    maxOffsetX = marginX - baseOffsetX;
  }

  if (artH <= containerHeight) {
    minOffsetY = centeredOffsetY - marginY;
    maxOffsetY = centeredOffsetY + marginY;
  } else {
    minOffsetY = containerHeight - marginY - baseOffsetY - artH;
    maxOffsetY = marginY - baseOffsetY;
  }

  const cx = Math.max(minOffsetX, Math.min(maxOffsetX, rawOffset.x));
  const cy = Math.max(minOffsetY, Math.min(maxOffsetY, rawOffset.y));
  if (out) {
    out.x = cx;
    out.y = cy;
    return out;
  }
  return { x: cx, y: cy };
}

export interface RegionFocusViewportInput {
  region: Pick<Region, 'centroidX' | 'centroidY' | 'minX' | 'maxX' | 'minY' | 'maxY'>;
  puzzleWidth: number;
  puzzleHeight: number;
  containerWidth: number;
  containerHeight: number;
  currentScale: number;
  currentOffset: { x: number; y: number };
}

export interface RegionFocusViewportResult {
  scale: number;
  offset: { x: number; y: number };
  safeCenterX: number;
  safeCenterY: number;
  shouldMove: boolean;
}

const MAX_AUTO_FOCUS_ZOOM = 6.0;
const FOCUS_MOVE_EPSILON_PX = 12;

/**
 * Pure camera framing helper for Undo/Redo focus:
 * - Centers the affected region inside the unobstructed safe viewport (clearing TopBar, PaletteDock & FloatingActions).
 * - Zooms in smoothly (up to 6x, capped by full-region fit) when the region would be too small on screen to notice.
 * - Zooms out just enough to frame the region (floored at 1x) when tightly zoomed into an overflowing region.
 * - Keeps fit-to-screen (~1x) artwork centered when a comfortably-sized region is already fully unobstructed.
 */
export function computeRegionFocusViewport(
  input: RegionFocusViewportInput
): RegionFocusViewportResult {
  const {
    region,
    puzzleWidth,
    puzzleHeight,
    containerWidth,
    containerHeight,
    currentScale,
    currentOffset,
  } = input;

  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    !Number.isFinite(puzzleWidth) ||
    !Number.isFinite(puzzleHeight) ||
    !Number.isFinite(currentScale) ||
    !Number.isFinite(currentOffset.x) ||
    !Number.isFinite(currentOffset.y) ||
    !Number.isFinite(region.centroidX) ||
    !Number.isFinite(region.centroidY) ||
    !Number.isFinite(region.minX) ||
    !Number.isFinite(region.maxX) ||
    !Number.isFinite(region.minY) ||
    !Number.isFinite(region.maxY) ||
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    puzzleWidth <= 0 ||
    puzzleHeight <= 0 ||
    currentScale <= 0
  ) {
    return {
      scale: currentScale,
      offset: { x: currentOffset.x, y: currentOffset.y },
      safeCenterX: Number.isFinite(containerWidth) ? containerWidth * 0.5 : 0,
      safeCenterY: Number.isFinite(containerHeight) ? containerHeight * 0.5 : 0,
      shouldMove: false,
    };
  }

  const baseScale = Math.min(containerWidth / puzzleWidth, containerHeight / puzzleHeight) * 0.92;
  if (baseScale <= 0) {
    return {
      scale: currentScale,
      offset: { x: currentOffset.x, y: currentOffset.y },
      safeCenterX: containerWidth * 0.5,
      safeCenterY: containerHeight * 0.5,
      shouldMove: false,
    };
  }

  const baseOffsetX = (containerWidth - puzzleWidth * baseScale) / 2;
  const baseOffsetY = (containerHeight - puzzleHeight * baseScale) / 2;

  const safeLeft = Math.min(containerWidth * 0.16, Math.max(60, containerWidth * 0.08));
  const safeRight = containerWidth - safeLeft;
  const safeTop = Math.min(containerHeight * 0.22, Math.max(64, containerHeight * 0.1));
  const safeBottom =
    containerHeight - Math.min(containerHeight * 0.28, Math.max(96, containerHeight * 0.14));
  const availW = Math.max(40, safeRight - safeLeft);
  const availH = Math.max(40, safeBottom - safeTop);
  const safeCenterX = (safeLeft + safeRight) * 0.5;
  const safeCenterY = (safeTop + safeBottom) * 0.5;

  const regionW = Math.max(1, region.maxX - region.minX + 1);
  const regionH = Math.max(1, region.maxY - region.minY + 1);
  const regionMaxDim = Math.max(regionW, regionH);

  const curEffScale = currentScale * baseScale;
  const curScreenW = regionW * curEffScale;
  const curScreenH = regionH * curEffScale;
  const curScreenMaxDim = regionMaxDim * curEffScale;

  const minTargetPx = Math.min(56, Math.max(36, Math.min(availW, availH) * 0.11));
  const fitEffScale = Math.min((availW * 0.75) / regionW, (availH * 0.75) / regionH);
  const fitScale = Math.max(1.0, Math.min(12.0, fitEffScale / baseScale));

  let targetScale = currentScale;
  if (curScreenMaxDim < minTargetPx) {
    const desiredScale = minTargetPx / (regionMaxDim * baseScale);
    const cappedZoomIn = Math.min(MAX_AUTO_FOCUS_ZOOM, fitScale, desiredScale);
    const nextZoomIn = Math.max(currentScale, Math.min(12.0, Math.max(1.0, cappedZoomIn)));
    // Avoid subtle <12% micro-zooms when already at >= 1x
    if (!(currentScale >= 1.0 && nextZoomIn > currentScale && nextZoomIn / currentScale < 1.12)) {
      targetScale = nextZoomIn;
    }
  } else if (
    currentScale > 1.05 &&
    (curScreenW > availW * 0.92 || curScreenH > availH * 0.92)
  ) {
    targetScale = Math.min(currentScale, fitScale);
  }
  targetScale = Math.max(0.5, Math.min(12.0, targetScale));

  const targetEffScale = targetScale * baseScale;
  const targetScreenW = regionW * targetEffScale;
  const targetScreenH = regionH * targetEffScale;
  const fitsInSafeViewport = targetScreenW <= availW * 0.85 && targetScreenH <= availH * 0.85;
  const focusX = fitsInSafeViewport ? (region.minX + region.maxX + 1) * 0.5 : region.centroidX;
  const focusY = fitsInSafeViewport ? (region.minY + region.maxY + 1) * 0.5 : region.centroidY;

  const curMinX = currentOffset.x + baseOffsetX + region.minX * curEffScale;
  const curMaxX = currentOffset.x + baseOffsetX + (region.maxX + 1) * curEffScale;
  const curMinY = currentOffset.y + baseOffsetY + region.minY * curEffScale;
  const curMaxY = currentOffset.y + baseOffsetY + (region.maxY + 1) * curEffScale;
  const curCentroidScreenX = currentOffset.x + baseOffsetX + region.centroidX * curEffScale;
  const curCentroidScreenY = currentOffset.y + baseOffsetY + region.centroidY * curEffScale;

  const isCentroidInSafeFrame =
    curCentroidScreenX >= safeLeft &&
    curCentroidScreenX <= safeRight &&
    curCentroidScreenY >= safeTop &&
    curCentroidScreenY <= safeBottom;
  const isBoundsInSafeFrame =
    curMinX >= safeLeft &&
    curMaxX <= safeRight &&
    curMinY >= safeTop &&
    curMaxY <= safeBottom;

  const scaleChanged = Math.abs(targetScale - currentScale) >= 0.02;

  if (
    !scaleChanged &&
    targetScale <= 1.05 &&
    (isBoundsInSafeFrame || (!fitsInSafeViewport && isCentroidInSafeFrame))
  ) {
    return {
      scale: currentScale,
      offset: { x: currentOffset.x, y: currentOffset.y },
      safeCenterX,
      safeCenterY,
      shouldMove: false,
    };
  }

  const clampedTarget = clampCanvasOffset(
    {
      x: safeCenterX - baseOffsetX - focusX * targetEffScale,
      y: safeCenterY - baseOffsetY - focusY * targetEffScale,
    },
    targetScale,
    puzzleWidth,
    puzzleHeight,
    containerWidth,
    containerHeight
  );

  const moveDist = Math.hypot(
    clampedTarget.x - currentOffset.x,
    clampedTarget.y - currentOffset.y
  );

  if (!scaleChanged && moveDist < FOCUS_MOVE_EPSILON_PX) {
    return {
      scale: currentScale,
      offset: { x: currentOffset.x, y: currentOffset.y },
      safeCenterX,
      safeCenterY,
      shouldMove: false,
    };
  }

  return {
    scale: targetScale,
    offset: clampedTarget,
    safeCenterX,
    safeCenterY,
    shouldMove: true,
  };
}

export const PuzzleCanvas: React.FC<PuzzleCanvasProps> = React.memo(({
  puzzle,
  sourceImage,
  activeColorId,
  filledRegionIds,
  hintRegionId,
  focusRegionRequest = null,
  isPreviewMode,
  isPaintMode,
  isFreeColorMode = false,
  difficulty = 'EASY',
  fatFingerAssist = true,
  touchReachRadiusPx = TOUCH_REACH_RADIUS_DEFAULT,
  paintedRegionColors,
  canvasBgColor,
  canvasBgArgb,
  regionColorMode,
  showRegionLabels,
  showPreviewLabels,
  showPreviewBorders,
  labelScale,
  minLabelSize = 6,
  maxLabelSize = 18,
  highlightMatching,
  highlightStyle,
  hintColorArgb,
  hintFillStyle,
  animateHint,
  showNextRegionHint,
  hintIntensity,
  panMomentum = true,
  reverseDoubleTapZoom = false,
  zoomSensitivity = 1.0,
  snapZoomLevels = false,
  reducedMotion = false,
  displayNumberMap,
  zoomInTrigger = 0,
  zoomOutTrigger = 0,
  stepZoomTrigger = 0,
  resetViewTrigger = 0,
  restoreViewTrigger = 0,
  panStepRequest,
  initialZoomScale = 1.0,
  initialPanOffsetX = 0,
  initialPanOffsetY = 0,
  isGenerating = false,
  detailedProgress = false,
  generationProgress = 0,
  generationStepIndex = 1,
  replayFollowRegionId = null,
  replayFollowSequence = null,
  replayFollowStep = 0,
  replaySpeed = 1,
  coopRippleBuffer,
  onViewExtentChanged,
  onManualPanStart,
  onPuzzleInteraction,
  onViewportGesture,
  onRegionClicked,
  onBatchRegionsClicked,
  onVisibleColorsChanged,
  onVisibleRegionsChanged,
  onTogglePreview,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Offscreen cached layer canvases (prevents 60 FPS full-pixel iteration)
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseImageDataRef = useRef<ImageData | null>(null);
  const paintedCacheRef = useRef<Set<number>>(new Set());
  const sourcePixelsRef = useRef<Uint8ClampedArray | null>(null);
  const regionByIdRef = useRef<Map<number, Region>>(new Map());
  const paletteByIdRef = useRef<Map<number, PaletteColor>>(new Map());
  const lastBasePuzzleRef = useRef<PuzzleData | null>(null);
  const lastBaseModeRef = useRef<RegionColorMode | null>(null);
  const lastBaseImageRef = useRef<HTMLImageElement | null>(null);
  const lastBaseFreeColorRef = useRef<boolean>(false);
  const prevColorsRef = useRef<Map<number, number>>(new Map());

  const highlightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const highlightImageDataRef = useRef<ImageData | null>(null);
  const hasHighlightPixelsRef = useRef<boolean>(false);
  const borderCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastBorderPuzzleRef = useRef<PuzzleData | null>(null);

  // Cached canvas bounding rect for zero-layout-thrash pointer coordinate mapping
  const canvasRectRef = useRef<DOMRect | null>(null);
  const refreshCanvasRect = useCallback((): DOMRect | null => {
    const rect = canvasRef.current?.getBoundingClientRect() ?? null;
    canvasRectRef.current = rect;
    return rect;
  }, []);
  const getCachedCanvasRect = useCallback((): DOMRect | null => {
    if (canvasRectRef.current) return canvasRectRef.current;
    return refreshCanvasRect();
  }, [refreshCanvasRect]);

  // Transform state
  const [scale, setScale] = useState(initialZoomScale);
  const [offset, setOffset] = useState({ x: initialPanOffsetX, y: initialPanOffsetY });
  const scaleRef = useRef(initialZoomScale);
  const offsetRef = useRef({ x: initialPanOffsetX, y: initialPanOffsetY });

  const redrawRafIdRef = useRef<number | null>(null);
  const drawCompositeFrameRef = useRef<(pulseAlpha: number) => void>(() => {});
  const transformCommitTimerRef = useRef<number | null>(null);
  const lastTransformCommitMsRef = useRef<number>(0);

  const scheduleCanvasRedraw = useCallback(() => {
    if (typeof requestAnimationFrame !== 'function') {
      drawCompositeFrameRef.current(pulseAlphaRef.current);
      return;
    }
    if (redrawRafIdRef.current !== null) return;
    redrawRafIdRef.current = requestAnimationFrame(() => {
      redrawRafIdRef.current = null;
      drawCompositeFrameRef.current(pulseAlphaRef.current);
    });
  }, []);

  const commitTransformState = useCallback(
    (force: boolean = false) => {
      const flush = () => {
        if (transformCommitTimerRef.current !== null) {
          window.clearTimeout(transformCommitTimerRef.current);
          transformCommitTimerRef.current = null;
        }
        lastTransformCommitMsRef.current = performance.now();
        const s = scaleRef.current;
        const o = offsetRef.current;
        setScale((prev) => (prev === s ? prev : s));
        setOffset((prev) =>
          prev !== o && prev.x === o.x && prev.y === o.y ? prev : { x: o.x, y: o.y }
        );
      };
      if (force) {
        flush();
        return;
      }
      const elapsed = performance.now() - lastTransformCommitMsRef.current;
      if (elapsed >= 16) {
        flush();
      } else if (transformCommitTimerRef.current === null) {
        transformCommitTimerRef.current = window.setTimeout(flush, Math.max(1, 16 - elapsed));
      }
    },
    []
  );

  const effectiveZoomSensitivity = Math.min(
    2.0,
    Math.max(0.5, Number.isFinite(zoomSensitivity) ? zoomSensitivity : 1.0)
  );
  const effectiveZoomSensitivityRef = useRef(effectiveZoomSensitivity);
  const snapZoomLevelsRef = useRef(snapZoomLevels);
  const reducedMotionRef = useRef(reducedMotion);
  effectiveZoomSensitivityRef.current = effectiveZoomSensitivity;
  snapZoomLevelsRef.current = snapZoomLevels;
  reducedMotionRef.current = reducedMotion;

  // Pre-allocated scratch vectors for zero-allocation hot zoom/pan gesture math
  const gestureRawOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const gestureClampedOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Interactive feedback dot (stored in ref + demand-driven rAF loop; zero React state updates)
  const tapDotRef = useRef<{ x: number; y: number; alpha: number; lastTimeMs: number }>({
    x: 0,
    y: 0,
    alpha: 0,
    lastTimeMs: 0,
  });
  const tapDotRafIdRef = useRef<number | null>(null);

  // Animation pulse (stored in ref to avoid 60 FPS React state reconciliation)
  const pulseAlphaRef = useRef(0.7);

  // Drag & Pinch interaction tracking
  const isDraggingRef = useRef(false);
  const paintedInGestureRef = useRef(false);
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastPointerPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const totalDragDistanceRef = useRef(0);
  const isRightClickRef = useRef(false);
  const touchStartDistRef = useRef<number | null>(null);
  const initialTouchCenterRef = useRef<{ x: number; y: number } | null>(null);
  const initialTouchScaleRef = useRef(1);
  const initialTouchOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const wasPinchingRef = useRef(false);
  const isPinchPanningRef = useRef(false);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const touchPointerCountRef = useRef(0);

  // One-finger double-tap-and-drag zoom tracking (Google Maps style)
  const lastTapUpTimeRef = useRef(0);
  const lastTapUpPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isDoubleTapCandidateRef = useRef(false);
  const isOneFingerZoomingRef = useRef(false);
  const isDoubleTapPanningRef = useRef(false);
  const doubleTapFocalRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragZoomStartYRef = useRef(0);
  const initialDragZoomScaleRef = useRef(1);
  const initialDragZoomOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isTouchingOutsideImageRef = useRef(false);

  // Smooth Pan Momentum tracking via fixed 16-slot circular buffer (zero per-move allocations)
  const POINTER_RING_CAPACITY = 16;
  const pointerRingRef = useRef<Array<{ x: number; y: number; time: number }>>(
    Array.from({ length: POINTER_RING_CAPACITY }, () => ({ x: 0, y: 0, time: 0 }))
  );
  const pointerRingHeadRef = useRef(0);
  const pointerRingCountRef = useRef(0);
  const momentumAnimIdRef = useRef<number | null>(null);

  // Undo/Redo focus camera glide & visual focus ring (zero-allocation ref-driven rAF loop)
  const lastHandledFocusSeqRef = useRef<number>(0);
  const focusAnimIdRef = useRef<number | null>(null);
  const focusRawScratchRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const focusClampedScratchRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const focusCameraAnimRef = useRef<{
    active: boolean;
    startTimeMs: number;
    durationMs: number;
    startScale: number;
    targetScale: number;
    startWorldX: number;
    startWorldY: number;
    endWorldX: number;
    endWorldY: number;
    safeCenterX: number;
    safeCenterY: number;
    baseScale: number;
    baseOffsetX: number;
    baseOffsetY: number;
    targetOffsetX: number;
    targetOffsetY: number;
    puzzleWidth: number;
    puzzleHeight: number;
    containerWidth: number;
    containerHeight: number;
  }>({
    active: false,
    startTimeMs: 0,
    durationMs: 260,
    startScale: 1,
    targetScale: 1,
    startWorldX: 0,
    startWorldY: 0,
    endWorldX: 0,
    endWorldY: 0,
    safeCenterX: 0,
    safeCenterY: 0,
    baseScale: 1,
    baseOffsetX: 0,
    baseOffsetY: 0,
    targetOffsetX: 0,
    targetOffsetY: 0,
    puzzleWidth: 1,
    puzzleHeight: 1,
    containerWidth: 1,
    containerHeight: 1,
  });
  const focusPulseRef = useRef<{
    x: number;
    y: number;
    baseRadius: number;
    startTimeMs: number;
    durationMs: number;
    kind: 'undo' | 'redo';
  }>({
    x: 0,
    y: 0,
    baseRadius: 12,
    startTimeMs: 0,
    durationMs: 650,
    kind: 'undo',
  });

  const resetPointerRing = useCallback((x: number, y: number, time: number) => {
    const slot = pointerRingRef.current[0];
    slot.x = x;
    slot.y = y;
    slot.time = time;
    pointerRingHeadRef.current = 1;
    pointerRingCountRef.current = 1;
  }, []);

  const pushPointerSample = useCallback((x: number, y: number, time: number) => {
    const idx = pointerRingHeadRef.current;
    const slot = pointerRingRef.current[idx];
    slot.x = x;
    slot.y = y;
    slot.time = time;
    pointerRingHeadRef.current = (idx + 1) % POINTER_RING_CAPACITY;
    if (pointerRingCountRef.current < POINTER_RING_CAPACITY) {
      pointerRingCountRef.current++;
    }
  }, []);

  const stopFocusCamera = useCallback(
    (clearPulse: boolean = false, commitIfActive: boolean = false) => {
      const wasActive = focusCameraAnimRef.current.active;
      focusCameraAnimRef.current.active = false;
      if (clearPulse) {
        focusPulseRef.current.startTimeMs = 0;
      }
      if (
        focusAnimIdRef.current !== null &&
        !focusCameraAnimRef.current.active &&
        focusPulseRef.current.startTimeMs <= 0
      ) {
        cancelAnimationFrame(focusAnimIdRef.current);
        focusAnimIdRef.current = null;
      }
      if (wasActive && commitIfActive) {
        commitTransformState(true);
        const w =
          containerRef.current?.clientWidth ||
          (typeof window !== 'undefined' ? window.innerWidth : 0);
        const h =
          containerRef.current?.clientHeight ||
          (typeof window !== 'undefined' ? window.innerHeight : 0);
        onViewExtentChangedRef.current?.(
          scaleRef.current,
          offsetRef.current.x,
          offsetRef.current.y,
          w,
          h
        );
      }
    },
    [commitTransformState]
  );

  const stopMomentum = useCallback(() => {
    if (momentumAnimIdRef.current !== null) {
      cancelAnimationFrame(momentumAnimIdRef.current);
      momentumAnimIdRef.current = null;
    }
    stopFocusCamera(false, true);
  }, [stopFocusCamera]);

  useEffect(() => {
    return () => {
      stopFocusCamera(true, false);
      stopMomentum();
      if (redrawRafIdRef.current !== null) {
        cancelAnimationFrame(redrawRafIdRef.current);
        redrawRafIdRef.current = null;
      }
      if (transformCommitTimerRef.current !== null) {
        window.clearTimeout(transformCommitTimerRef.current);
        transformCommitTimerRef.current = null;
      }
    };
  }, [stopMomentum, stopFocusCamera]);

  // Reset or restore zoom/offset when a brand-new puzzle geometry is loaded or viewport restoration triggers
  useEffect(() => {
    stopFocusCamera(true, false);
    stopMomentum();
    let targetOffset = { x: initialPanOffsetX, y: initialPanOffsetY };
    const w = containerRef.current?.clientWidth || window.innerWidth;
    const h = containerRef.current?.clientHeight || window.innerHeight;
    if (containerRef.current && puzzle && w > 0 && h > 0) {
      targetOffset = clampCanvasOffset(
        targetOffset,
        initialZoomScale,
        puzzle.width,
        puzzle.height,
        w,
        h
      );
    }
    scaleRef.current = initialZoomScale;
    offsetRef.current.x = targetOffset.x;
    offsetRef.current.y = targetOffset.y;
    setScale(initialZoomScale);
    setOffset(targetOffset);
    onViewExtentChangedRef.current?.(initialZoomScale, targetOffset.x, targetOffset.y, w, h);
  }, [
    puzzle?.regionMap,
    initialZoomScale,
    initialPanOffsetX,
    initialPanOffsetY,
    restoreViewTrigger,
    stopMomentum,
    stopFocusCamera,
  ]);

  // Handle FloatingActions & keyboard zoom in/out triggers synchronously on discrete events
  useIsomorphicLayoutEffect(() => {
    if (zoomInTrigger <= 0 || !containerRef.current || !puzzle) return;
    stopMomentum();
    const currentScale = scaleRef.current;
    const currentOffset = offsetRef.current;
    const rawScale = Math.min(12.0, currentScale * Math.pow(1.25, effectiveZoomSensitivityRef.current));
    const newScale = applyZoomSnapDetent(rawScale, snapZoomLevelsRef.current);
    const actualZoom = newScale / currentScale;
    const w = containerRef.current.clientWidth;
    const h = containerRef.current.clientHeight;
    const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
    const baseOffsetX = (w - puzzle.width * baseScale) / 2;
    const baseOffsetY = (h - puzzle.height * baseScale) / 2;

    const focalX = w / 2 - (currentOffset.x + baseOffsetX);
    const focalY = h / 2 - (currentOffset.y + baseOffsetY);
    const targetOffset = {
      x: currentOffset.x - focalX * (actualZoom - 1),
      y: currentOffset.y - focalY * (actualZoom - 1),
    };
    const clamped = clampCanvasOffset(targetOffset, newScale, puzzle.width, puzzle.height, w, h);
    scaleRef.current = newScale;
    offsetRef.current.x = clamped.x;
    offsetRef.current.y = clamped.y;
    setScale(newScale);
    setOffset(clamped);
    onViewExtentChangedRef.current?.(newScale, clamped.x, clamped.y, w, h);
  }, [zoomInTrigger, stopMomentum]);

  useIsomorphicLayoutEffect(() => {
    if (zoomOutTrigger <= 0 || !containerRef.current || !puzzle) return;
    stopMomentum();
    const currentScale = scaleRef.current;
    const currentOffset = offsetRef.current;
    const rawScale = Math.max(0.5, currentScale * Math.pow(0.8, effectiveZoomSensitivityRef.current));
    const newScale = applyZoomSnapDetent(rawScale, snapZoomLevelsRef.current);
    const actualZoom = newScale / currentScale;
    const w = containerRef.current.clientWidth;
    const h = containerRef.current.clientHeight;
    const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
    const baseOffsetX = (w - puzzle.width * baseScale) / 2;
    const baseOffsetY = (h - puzzle.height * baseScale) / 2;

    const focalX = w / 2 - (currentOffset.x + baseOffsetX);
    const focalY = h / 2 - (currentOffset.y + baseOffsetY);
    const targetOffset = {
      x: currentOffset.x - focalX * (actualZoom - 1),
      y: currentOffset.y - focalY * (actualZoom - 1),
    };
    const clamped = clampCanvasOffset(targetOffset, newScale, puzzle.width, puzzle.height, w, h);
    scaleRef.current = newScale;
    offsetRef.current.x = clamped.x;
    offsetRef.current.y = clamped.y;
    setScale(newScale);
    setOffset(clamped);
    onViewExtentChangedRef.current?.(newScale, clamped.x, clamped.y, w, h);
  }, [zoomOutTrigger, stopMomentum]);

  // Handle GameTopBar zoom badge tap stepping through [1x, 2x, 4x, 8x, 12x] anchored at viewport center
  useIsomorphicLayoutEffect(() => {
    if (stepZoomTrigger <= 0 || !containerRef.current || !puzzle) return;
    stopMomentum();
    const currentScale = scaleRef.current;
    const currentOffset = offsetRef.current;
    const newScale = getNextZoomStop(currentScale);
    const actualZoom = newScale / currentScale;
    const w = containerRef.current.clientWidth;
    const h = containerRef.current.clientHeight;
    const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
    const baseOffsetX = (w - puzzle.width * baseScale) / 2;
    const baseOffsetY = (h - puzzle.height * baseScale) / 2;

    const focalX = w / 2 - (currentOffset.x + baseOffsetX);
    const focalY = h / 2 - (currentOffset.y + baseOffsetY);
    const targetOffset = {
      x: currentOffset.x - focalX * (actualZoom - 1),
      y: currentOffset.y - focalY * (actualZoom - 1),
    };
    const clamped = clampCanvasOffset(targetOffset, newScale, puzzle.width, puzzle.height, w, h);
    scaleRef.current = newScale;
    offsetRef.current.x = clamped.x;
    offsetRef.current.y = clamped.y;
    setScale(newScale);
    setOffset(clamped);
    onViewExtentChangedRef.current?.(newScale, clamped.x, clamped.y, w, h);
  }, [stepZoomTrigger, stopMomentum]);

  useIsomorphicLayoutEffect(() => {
    if (resetViewTrigger <= 0) return;
    stopMomentum();
    const startScale = scaleRef.current;
    const startOffset = { ...offsetRef.current };
    const w = containerRef.current?.clientWidth || window.innerWidth;
    const h = containerRef.current?.clientHeight || window.innerHeight;
    if (
      reducedMotionRef.current ||
      (Math.abs(startScale - 1.0) < 0.01 && Math.hypot(startOffset.x, startOffset.y) < 1)
    ) {
      scaleRef.current = 1.0;
      offsetRef.current.x = 0;
      offsetRef.current.y = 0;
      setScale(1.0);
      setOffset({ x: 0, y: 0 });
      onViewExtentChangedRef.current?.(1.0, 0, 0, w, h);
      return;
    }

    let animId: number;
    const duration = 280;
    const startTime = performance.now();

    const stepZoomOut = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const ease = 1 - Math.pow(1 - t, 3); // Cubic ease-out
      const nextScale = startScale + (1.0 - startScale) * ease;
      const nextOffset = {
        x: startOffset.x * (1 - ease),
        y: startOffset.y * (1 - ease),
      };
      scaleRef.current = nextScale;
      offsetRef.current.x = nextOffset.x;
      offsetRef.current.y = nextOffset.y;
      setScale(nextScale);
      setOffset(nextOffset);
      onViewExtentChangedRef.current?.(nextScale, nextOffset.x, nextOffset.y, w, h);
      if (t < 1) {
        animId = requestAnimationFrame(stepZoomOut);
      }
    };

    animId = requestAnimationFrame(stepZoomOut);
    return () => cancelAnimationFrame(animId);
  }, [resetViewTrigger, stopMomentum]);

  // Handle crisp keyboard pan steps (Arrow keys / WASD) clamped via clampCanvasOffset
  useIsomorphicLayoutEffect(() => {
    if (!panStepRequest || panStepRequest.seq <= 0 || !containerRef.current || !puzzle) return;
    stopMomentum();
    onManualPanStartRef.current?.();
    onViewportGestureRef.current?.();
    onPuzzleInteractionRef.current?.();
    const w = containerRef.current.clientWidth;
    const h = containerRef.current.clientHeight;
    if (w <= 0 || h <= 0) return;
    const cur = offsetRef.current;
    const clamped = clampCanvasOffset(
      { x: cur.x + panStepRequest.dx, y: cur.y + panStepRequest.dy },
      scaleRef.current,
      puzzle.width,
      puzzle.height,
      w,
      h
    );
    offsetRef.current.x = clamped.x;
    offsetRef.current.y = clamped.y;
    setOffset(clamped);
    onViewExtentChangedRef.current?.(scaleRef.current, clamped.x, clamped.y, w, h);
  }, [panStepRequest, stopMomentum]);

  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  // Ensure offset is strictly clamped whenever scale, puzzle, or container size changes
  useEffect(() => {
    if (!containerRef.current || !puzzle) return;
    const w = containerRef.current.clientWidth;
    const h = containerRef.current.clientHeight;
    if (w <= 0 || h <= 0) return;
    const cur = offsetRef.current;
    const clamped = clampCanvasOffset(cur, scaleRef.current, puzzle.width, puzzle.height, w, h);
    if (clamped.x !== cur.x || clamped.y !== cur.y) {
      offsetRef.current.x = clamped.x;
      offsetRef.current.y = clamped.y;
      setOffset(clamped);
    }
  }, [scale, puzzle, containerSize]);

  // Smooth predictive camera controller for Replay Follow Mode:
  // - Safe-frame dead-zone: never moves the viewport while upcoming regions remain comfortably inside the screen
  // - Predictive lookahead: anticipates upcoming region completions (up to 10 steps ahead) to frame clusters in a single glide
  // - Critically-damped 2D spring-damper (SmoothDamp): C1-continuous velocity with smooth ease-in and ease-out (zero jerk)
  const onManualPanStartRef = useRef(onManualPanStart);
  onManualPanStartRef.current = onManualPanStart;
  const onPuzzleInteractionRef = useRef(onPuzzleInteraction);
  onPuzzleInteractionRef.current = onPuzzleInteraction;
  const onViewportGestureRef = useRef(onViewportGesture);
  onViewportGestureRef.current = onViewportGesture;
  const hasNotifiedManualPanRef = useRef(false);
  const replayFollowRegionIdRef = useRef<number | null>(replayFollowRegionId ?? null);
  replayFollowRegionIdRef.current = replayFollowRegionId ?? null;
  const replayFollowSequenceRef = useRef<number[] | null>(replayFollowSequence ?? null);
  replayFollowSequenceRef.current = replayFollowSequence ?? null;
  const replayFollowStepRef = useRef<number>(replayFollowStep ?? 0);
  replayFollowStepRef.current = replayFollowStep ?? 0;
  const replaySpeedRef = useRef<number>(replaySpeed || 1);
  replaySpeedRef.current = replaySpeed || 1;
  const followRawScratchRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const followClampedScratchRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const followAnchorOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const followVelRef = useRef<{ vx: number; vy: number }>({ vx: 0, vy: 0 });
  const isFollowingReplay = replayFollowRegionId !== null && replayFollowRegionId !== undefined;
  const isSmoothFollowingReplay = isFollowingReplay && !reducedMotion;

  // Reduced-motion Replay Follow: snap directly without multi-frame SmoothDamp glide or rAF loop
  useEffect(() => {
    if (!isFollowingReplay || !reducedMotion || !puzzle || !containerRef.current) return;
    if (replayFollowRegionId === null || replayFollowRegionId === undefined) return;
    const isUserInteracting =
      isDraggingRef.current ||
      activePointersRef.current.size > 0 ||
      isOneFingerZoomingRef.current ||
      isDoubleTapPanningRef.current;
    if (isUserInteracting) return;

    const curScale = scaleRef.current;
    const reg = regionByIdRef.current.get(replayFollowRegionId);
    const w = containerRef.current.clientWidth;
    const h = containerRef.current.clientHeight;
    if (!reg || w <= 0 || h <= 0 || curScale <= 1.05) return;

    const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
    const baseOffsetX = (w - puzzle.width * baseScale) / 2;
    const baseOffsetY = (h - puzzle.height * baseScale) / 2;
    const effScale = curScale * baseScale;
    const safeLeft = w * 0.18;
    const safeRight = w * 0.82;
    const safeTop = Math.max(68, h * 0.18);
    const safeBottom = h - Math.max(92, h * 0.22);
    const curOff = offsetRef.current;
    const regScreenX = curOff.x + baseOffsetX + reg.centroidX * effScale;
    const regScreenY = curOff.y + baseOffsetY + reg.centroidY * effScale;
    if (
      regScreenX < safeLeft ||
      regScreenX > safeRight ||
      regScreenY < safeTop ||
      regScreenY > safeBottom
    ) {
      const safeCenterX = w * 0.5;
      const safeCenterY = (safeTop + safeBottom) * 0.5;
      const clamped = clampCanvasOffset(
        {
          x: safeCenterX - baseOffsetX - reg.centroidX * effScale,
          y: safeCenterY - baseOffsetY - reg.centroidY * effScale,
        },
        curScale,
        puzzle.width,
        puzzle.height,
        w,
        h
      );
      offsetRef.current.x = clamped.x;
      offsetRef.current.y = clamped.y;
      setOffset(clamped);
      onViewExtentChangedRef.current?.(curScale, clamped.x, clamped.y, w, h);
    }
  }, [isFollowingReplay, reducedMotion, puzzle, replayFollowRegionId]);

  useEffect(() => {
    if (!isSmoothFollowingReplay || !puzzle) return;
    let animId: number;
    let lastTime = performance.now();

    // Initialize anchor to current viewport offset and zero velocity so camera starts completely still
    followAnchorOffsetRef.current.x = offsetRef.current.x;
    followAnchorOffsetRef.current.y = offsetRef.current.y;
    followVelRef.current.vx = 0;
    followVelRef.current.vy = 0;

    const stepFollow = (now: number) => {
      const dt = Math.min(64, Math.max(0, now - lastTime));
      lastTime = now;

      const targetRegionId = replayFollowRegionIdRef.current;
      const isUserInteracting =
        isDraggingRef.current ||
        activePointersRef.current.size > 0 ||
        isOneFingerZoomingRef.current ||
        isDoubleTapPanningRef.current ||
        momentumAnimIdRef.current !== null;

      if (targetRegionId !== null && !isUserInteracting && containerRef.current) {
        const curScale = scaleRef.current;
        const reg = regionByIdRef.current.get(targetRegionId);
        const w = containerRef.current.clientWidth;
        const h = containerRef.current.clientHeight;
        // Only pan when zoomed in (> 1.05x); never change scale or shift a fit-to-screen puzzle
        if (reg && w > 0 && h > 0 && curScale > 1.05) {
          const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
          const baseOffsetX = (w - puzzle.width * baseScale) / 2;
          const baseOffsetY = (h - puzzle.height * baseScale) / 2;
          const effScale = curScale * baseScale;

          // Inner Safe-Frame Dead-Zone: do not move camera while upcoming regions stay inside this frame
          const safeLeft = w * 0.18;
          const safeRight = w * 0.82;
          const safeTop = Math.max(68, h * 0.18);
          const safeBottom = h - Math.max(92, h * 0.22);
          const safeCenterX = w * 0.5;
          const safeCenterY = (safeTop + safeBottom) * 0.5;
          const safeHalfW = Math.max(60, (safeRight - safeLeft) * 0.45);
          const safeHalfH = Math.max(60, (safeBottom - safeTop) * 0.45);

          const anchor = followAnchorOffsetRef.current;
          const regAnchorX = anchor.x + baseOffsetX + reg.centroidX * effScale;
          const regAnchorY = anchor.y + baseOffsetY + reg.centroidY * effScale;
          const isCurrentOutsideSafeZone =
            regAnchorX < safeLeft ||
            regAnchorX > safeRight ||
            regAnchorY < safeTop ||
            regAnchorY > safeBottom;

          // Predictive lookahead: check if the next few upcoming regions (steps +1..+4) are about to exit the safe zone
          const seq = replayFollowSequenceRef.current;
          const curStep = replayFollowStepRef.current;
          let isLookaheadApproachingEdge = false;
          if (!isCurrentOutsideSafeZone && seq && curStep < seq.length) {
            const lookTriggerEnd = Math.min(seq.length, curStep + 5);
            for (let i = curStep + 1; i < lookTriggerEnd; i++) {
              const futureReg = regionByIdRef.current.get(seq[i]);
              if (!futureReg) continue;
              // Only anticipate if the future region is part of a nearby progression (fits in safe frame with current region)
              if (
                Math.abs(futureReg.centroidX - reg.centroidX) * effScale <= safeHalfW &&
                Math.abs(futureReg.centroidY - reg.centroidY) * effScale <= safeHalfH
              ) {
                const fx = anchor.x + baseOffsetX + futureReg.centroidX * effScale;
                const fy = anchor.y + baseOffsetY + futureReg.centroidY * effScale;
                if (fx < safeLeft || fx > safeRight || fy < safeTop || fy > safeBottom) {
                  isLookaheadApproachingEdge = true;
                  break;
                }
              } else {
                break;
              }
            }
          }

          // Only update the camera anchor when current or anticipated upcoming regions approach the screen edge
          if (isCurrentOutsideSafeZone || isLookaheadApproachingEdge) {
            let sumWX = reg.centroidX;
            let sumWY = reg.centroidY;
            let sumW = 1.0;

            // Predict future region completions (up to 10 steps ahead) that fit in the same safe frame as reg
            if (seq && curStep < seq.length) {
              const horizonEnd = Math.min(seq.length, curStep + 10);
              for (let i = curStep + 1; i < horizonEnd; i++) {
                const futureReg = regionByIdRef.current.get(seq[i]);
                if (!futureReg) continue;
                const dxPx = Math.abs(futureReg.centroidX - reg.centroidX) * effScale;
                const dyPx = Math.abs(futureReg.centroidY - reg.centroidY) * effScale;
                if (dxPx <= safeHalfW && dyPx <= safeHalfH) {
                  const weight = 1 / (1 + (i - curStep) * 0.22);
                  sumWX += futureReg.centroidX * weight;
                  sumWY += futureReg.centroidY * weight;
                  sumW += weight;
                } else {
                  break;
                }
              }
            }

            const predCentroidX = sumWX / sumW;
            const predCentroidY = sumWY / sumW;

            const rawScratch = followRawScratchRef.current;
            rawScratch.x = safeCenterX - baseOffsetX - predCentroidX * effScale;
            rawScratch.y = safeCenterY - baseOffsetY - predCentroidY * effScale;
            const clampedTarget = clampCanvasOffset(
              rawScratch,
              curScale,
              puzzle.width,
              puzzle.height,
              w,
              h,
              followClampedScratchRef.current
            );
            anchor.x = clampedTarget.x;
            anchor.y = clampedTarget.y;
          }

          // Critically-damped 2D spring-damper (SmoothDamp) toward anchor
          const curOff = offsetRef.current;
          const dx = curOff.x - anchor.x;
          const dy = curOff.y - anchor.y;
          const dist = Math.hypot(dx, dy);
          const vel = followVelRef.current;
          const speed = Math.hypot(vel.vx, vel.vy);

          if (dist > 0.35 || speed > 2.0) {
            const dtSec = Math.max(0.001, dt / 1000);
            const spd = replaySpeedRef.current;
            const smoothTime = Math.max(0.12, Math.min(0.32, 0.26 / Math.sqrt(Math.max(0.5, spd))));
            const omega = 2 / smoothTime;
            const xParam = omega * dtSec;
            const exp =
              1 / (1 + xParam + 0.48 * xParam * xParam + 0.235 * xParam * xParam * xParam);

            const tempX = (vel.vx + omega * dx) * dtSec;
            const tempY = (vel.vy + omega * dy) * dtSec;
            vel.vx = (vel.vx - omega * tempX) * exp;
            vel.vy = (vel.vy - omega * tempY) * exp;

            const nextOffset = {
              x: anchor.x + (dx + tempX) * exp,
              y: anchor.y + (dy + tempY) * exp,
            };
            offsetRef.current.x = nextOffset.x;
            offsetRef.current.y = nextOffset.y;
            setOffset(nextOffset);
            onViewExtentChangedRef.current?.(curScale, nextOffset.x, nextOffset.y, w, h);
          } else if (dist > 0) {
            vel.vx = 0;
            vel.vy = 0;
          }
        }
      }

      animId = requestAnimationFrame(stepFollow);
    };

    animId = requestAnimationFrame(stepFollow);
    return () => cancelAnimationFrame(animId);
  }, [isSmoothFollowingReplay, puzzle]);

  // Demand-driven tap dot decay rAF loop (zero React state updates; sleeps completely when expired)
  const stepTapDotRef = useRef<(now: number) => void>(() => {});
  const stepTapDot = useCallback((now: number) => {
    tapDotRafIdRef.current = null;
    const dot = tapDotRef.current;
    if (dot.alpha <= 0) return;

    const dt = Math.max(0, now - dot.lastTimeMs);
    dot.lastTimeMs = now;
    const nextAlpha = dot.alpha * Math.pow(0.75, dt / 30);
    if (nextAlpha <= 0.05) {
      dot.alpha = 0;
      drawCompositeFrameRef.current(pulseAlphaRef.current);
      return;
    }
    dot.alpha = nextAlpha;
    drawCompositeFrameRef.current(pulseAlphaRef.current);
    if (typeof requestAnimationFrame === 'function') {
      tapDotRafIdRef.current = requestAnimationFrame(stepTapDotRef.current);
    }
  }, []);
  stepTapDotRef.current = stepTapDot;

  const triggerTapDot = useCallback((x: number, y: number) => {
    const dot = tapDotRef.current;
    dot.x = x;
    dot.y = y;
    dot.alpha = 1;
    dot.lastTimeMs = performance.now();
    drawCompositeFrameRef.current(pulseAlphaRef.current);
    if (typeof requestAnimationFrame === 'function' && tapDotRafIdRef.current === null) {
      tapDotRafIdRef.current = requestAnimationFrame(stepTapDotRef.current);
    }
  }, []);

  // Helper to paint a single region into baseImageData
  const writeRegionToImageData = useCallback(
    (
      data: Uint8ClampedArray,
      puzzleData: PuzzleData,
      region: Region,
      isFilled: boolean,
      isDetailMode: boolean,
      srcPixels: Uint8ClampedArray | null,
      paletteMap: Map<number, PaletteColor>,
      customColors?: Map<number, number>,
      isFreeColor?: boolean
    ) => {
      const targetColorId = customColors?.get(region.id) ?? region.colorId;
      const col = paletteMap.get(targetColorId);
      const r = col?.r ?? 71;
      const g = col?.g ?? 85;
      const b = col?.b ?? 105;
      const isColoring = Boolean(isFreeColor || puzzleData.isFreeColor);

      writeRegionPixelsToImageData(
        data,
        puzzleData.borderMap,
        region.pixels,
        r,
        g,
        b,
        isFilled,
        isDetailMode,
        srcPixels,
        isColoring
      );
    },
    []
  );

  // 1. Update Offscreen Base Canvas (Incremental Dirty-Rect on region fill!)
  useEffect(() => {
    if (!puzzle) {
      if (baseCanvasRef.current) {
        baseCanvasRef.current.width = 0;
        baseCanvasRef.current.height = 0;
        baseCanvasRef.current = null;
      }
      baseImageDataRef.current = null;
      sourcePixelsRef.current = null;
      lastBasePuzzleRef.current = null;
      return;
    }

    const { width, height, regions, palette, regionMap, borderMap } = puzzle;
    const isDetailMode = regionColorMode === 'DETAIL';

    const needsFullRebuild =
      lastBasePuzzleRef.current !== puzzle ||
      lastBaseModeRef.current !== regionColorMode ||
      lastBaseImageRef.current !== sourceImage ||
      lastBaseFreeColorRef.current !== isFreeColorMode ||
      !baseCanvasRef.current ||
      !baseImageDataRef.current;

    if (needsFullRebuild) {
      // Cache lookup maps
      const regMap = new Map<number, Region>();
      for (const r of regions) regMap.set(r.id, r);
      regionByIdRef.current = regMap;

      const palMap = new Map<number, PaletteColor>();
      for (const p of palette) palMap.set(p.id, p);
      paletteByIdRef.current = palMap;

      // Extract source pixels only when DETAIL mode is active (avoids retaining ~4-16 MB in flat mode)
      if (
        isDetailMode &&
        sourceImage &&
        sourceImage.complete &&
        (sourceImage.naturalWidth > 0 || sourceImage.width > 0)
      ) {
        const tmpCanvas = document.createElement('canvas');
        tmpCanvas.width = width;
        tmpCanvas.height = height;
        const tmpCtx = tmpCanvas.getContext('2d', { willReadFrequently: true }) || tmpCanvas.getContext('2d');
        if (tmpCtx) {
          tmpCtx.drawImage(sourceImage, 0, 0, width, height);
          sourcePixelsRef.current = tmpCtx.getImageData(0, 0, width, height).data;
        }
        tmpCanvas.width = 0;
        tmpCanvas.height = 0;
      } else {
        sourcePixelsRef.current = null;
      }

      if (!baseCanvasRef.current) {
        baseCanvasRef.current = document.createElement('canvas');
      }
      baseCanvasRef.current.width = width;
      baseCanvasRef.current.height = height;
      const baseCtx = baseCanvasRef.current.getContext('2d')!;
      const imgData = baseCtx.createImageData(width, height);
      const data = imgData.data;
      const srcPixels = sourcePixelsRef.current;

      const isColoring = Boolean(isFreeColorMode || puzzle.isFreeColor);
      writeBaseCanvasPixels(
        data,
        regionMap,
        borderMap,
        filledRegionIds,
        regMap,
        palMap,
        paintedRegionColors,
        isDetailMode,
        srcPixels,
        isColoring
      );

      baseCtx.putImageData(imgData, 0, 0);
      baseImageDataRef.current = imgData;
      paintedCacheRef.current = new Set(filledRegionIds);
      prevColorsRef.current = new Map(paintedRegionColors || []);
      lastBasePuzzleRef.current = puzzle;
      lastBaseModeRef.current = regionColorMode;
      lastBaseImageRef.current = sourceImage;
      lastBaseFreeColorRef.current = isFreeColorMode;
      return;
    }

    // Incremental update: repaint regions whose filled status or painted color changed!
    const prevPainted = paintedCacheRef.current;
    const prevColors = prevColorsRef.current;
    const baseCtx = baseCanvasRef.current!.getContext('2d')!;
    const imgData = baseImageDataRef.current!;
    const data = imgData.data;
    const regMap = regionByIdRef.current;
    const palMap = paletteByIdRef.current;
    const srcPixels = sourcePixelsRef.current;

    let minDirtyX = width;
    let minDirtyY = height;
    let maxDirtyX = -1;
    let maxDirtyY = -1;

    // Check newly filled or repainted regions (in-place cache mutation, zero Set/Map cloning)
    for (const rId of filledRegionIds) {
      const curCol = paintedRegionColors?.get(rId);
      const prevCol = prevColors.get(rId);
      const colorChanged = curCol !== prevCol;

      if (!prevPainted.has(rId) || colorChanged) {
        const reg = regMap.get(rId);
        if (reg) {
          writeRegionToImageData(
            data,
            puzzle,
            reg,
            true,
            isDetailMode,
            srcPixels,
            palMap,
            paintedRegionColors,
            isFreeColorMode
          );
          if (reg.minX < minDirtyX) minDirtyX = reg.minX;
          if (reg.minY < minDirtyY) minDirtyY = reg.minY;
          if (reg.maxX > maxDirtyX) maxDirtyX = reg.maxX;
          if (reg.maxY > maxDirtyY) maxDirtyY = reg.maxY;
        }
        prevPainted.add(rId);
        if (curCol !== undefined) {
          prevColors.set(rId, curCol);
        } else {
          prevColors.delete(rId);
        }
      }
    }

    // Check any regions that were unfilled (e.g., Replay backward scrubbing, Undo, or Reset Progress)
    for (const rId of prevPainted) {
      if (!filledRegionIds.has(rId)) {
        const reg = regMap.get(rId);
        if (reg) {
          writeRegionToImageData(
            data,
            puzzle,
            reg,
            false,
            isDetailMode,
            srcPixels,
            palMap,
            paintedRegionColors,
            isFreeColorMode
          );
          if (reg.minX < minDirtyX) minDirtyX = reg.minX;
          if (reg.minY < minDirtyY) minDirtyY = reg.minY;
          if (reg.maxX > maxDirtyX) maxDirtyX = reg.maxX;
          if (reg.maxY > maxDirtyY) maxDirtyY = reg.maxY;
        }
        prevPainted.delete(rId);
        prevColors.delete(rId);
      }
    }

    if (maxDirtyX >= minDirtyX && maxDirtyY >= minDirtyY) {
      baseCtx.putImageData(
        imgData,
        0,
        0,
        minDirtyX,
        minDirtyY,
        maxDirtyX - minDirtyX + 1,
        maxDirtyY - minDirtyY + 1
      );
    }

    lastBaseFreeColorRef.current = isFreeColorMode;
  }, [puzzle, sourceImage, regionColorMode, filledRegionIds, paintedRegionColors, isFreeColorMode, writeRegionToImageData]);

  // 2. Update Offscreen Highlight Layer (Only rebuilt when activeColorId/hintRegionId/style changes)
  useEffect(() => {
    if (
      !puzzle ||
      (highlightStyle !== 'FULL_REGION' && highlightStyle !== 'BOUNDARY_ONLY') ||
      (!highlightMatching && hintRegionId === null)
    ) {
      hasHighlightPixelsRef.current = false;
      if (highlightCanvasRef.current) {
        highlightCanvasRef.current.width = 0;
        highlightCanvasRef.current.height = 0;
        highlightCanvasRef.current = null;
      }
      highlightImageDataRef.current = null;
      return;
    }

    const { width, height, borderMap } = puzzle;
    if (!highlightCanvasRef.current) {
      highlightCanvasRef.current = document.createElement('canvas');
    }
    if (highlightCanvasRef.current.width !== width || highlightCanvasRef.current.height !== height) {
      highlightCanvasRef.current.width = width;
      highlightCanvasRef.current.height = height;
      highlightImageDataRef.current = null;
    }

    const hCtx = highlightCanvasRef.current.getContext('2d')!;
    let imgData = highlightImageDataRef.current;
    if (!imgData || imgData.width !== width || imgData.height !== height) {
      imgData = hCtx.createImageData(width, height);
      highlightImageDataRef.current = imgData;
    } else {
      imgData.data.fill(0);
    }
    const data = imgData.data;

    const hr = (hintColorArgb >> 16) & 0xff;
    const hg = (hintColorArgb >> 8) & 0xff;
    const hb = hintColorArgb & 0xff;

    // Use active colour for active matching regions, hint colour for hinted region
    const activePal = puzzle.palette.find((c) => c.id === activeColorId);
    const ar = activePal ? activePal.r : hr;
    const ag = activePal ? activePal.g : hg;
    const ab = activePal ? activePal.b : hb;

    const isBoundaryOnly = highlightStyle === 'BOUNDARY_ONLY';
    let anyPixel = false;

    for (const reg of puzzle.regions) {
      if (filledRegionIds.has(reg.id)) continue;
      const isHinted = reg.id === hintRegionId;
      const isActive = reg.colorId === activeColorId;

      if (!isHinted && (!highlightMatching || !isActive)) continue;

      const fillR = isHinted ? hr : ar;
      const fillG = isHinted ? hg : ag;
      const fillB = isHinted ? hb : ab;

      const pixels = reg.pixels;
      for (let i = 0; i < pixels.length; i++) {
        const idx = pixels[i];
        if (isBoundaryOnly && borderMap[idx] !== 1) continue;

        const px = idx % width;
        const py = Math.floor(idx / width);

        let shouldFill = true;
        if (!isBoundaryOnly) {
          if (hintFillStyle === 'CHECKER') {
            shouldFill = ((px >> 2) + (py >> 2)) % 2 === 0;
          } else if (hintFillStyle === 'STRIPES') {
            shouldFill = ((px + py) >> 2) % 2 === 0;
          }
        }

        if (shouldFill) {
          const pIdx = idx * 4;
          data[pIdx] = fillR;
          data[pIdx + 1] = fillG;
          data[pIdx + 2] = fillB;
          data[pIdx + 3] = 255;
          anyPixel = true;
        }
      }
    }

    if (anyPixel) {
      hCtx.putImageData(imgData, 0, 0);
    }
    hasHighlightPixelsRef.current = anyPixel;
  }, [
    puzzle,
    activeColorId,
    hintRegionId,
    filledRegionIds,
    highlightMatching,
    highlightStyle,
    hintFillStyle,
    hintColorArgb,
  ]);

  // 3. Update Offscreen Preview Border Layer (built lazily once per puzzle)
  useEffect(() => {
    if (!puzzle || !showPreviewBorders) {
      if (borderCanvasRef.current) {
        borderCanvasRef.current.width = 0;
        borderCanvasRef.current.height = 0;
        borderCanvasRef.current = null;
      }
      lastBorderPuzzleRef.current = null;
      return;
    }
    if (lastBorderPuzzleRef.current === puzzle && borderCanvasRef.current) return;

    const { width, height, borderMap } = puzzle;
    if (!borderCanvasRef.current) {
      borderCanvasRef.current = document.createElement('canvas');
    }
    borderCanvasRef.current.width = width;
    borderCanvasRef.current.height = height;
    const bCtx = borderCanvasRef.current.getContext('2d')!;
    const imgData = bCtx.createImageData(width, height);
    const data = imgData.data;
    const total = width * height;

    for (let i = 0; i < total; i++) {
      if (borderMap[i] === 1) {
        const idx = i * 4;
        data[idx] = 51;
        data[idx + 1] = 65;
        data[idx + 2] = 85;
        data[idx + 3] = 255;
      }
    }
    bCtx.putImageData(imgData, 0, 0);
    lastBorderPuzzleRef.current = puzzle;
  }, [puzzle, showPreviewBorders]);

  // Pan to center hinted region
  useEffect(() => {
    if (!puzzle || hintRegionId === null || !containerRef.current) return;
    const region = regionByIdRef.current.get(hintRegionId) || puzzle.regions.find((r) => r.id === hintRegionId);
    if (!region) return;

    const { clientWidth: w, clientHeight: h } = containerRef.current;
    if (w <= 0 || h <= 0) return;

    const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
    const baseOffsetX = (w - puzzle.width * baseScale) / 2;
    const baseOffsetY = (h - puzzle.height * baseScale) / 2;
    const effScale = scale * baseScale;

    if (effScale <= 0) return;

    const visLeft = (-offset.x - baseOffsetX) / effScale;
    const visTop = (-offset.y - baseOffsetY) / effScale;
    const visRight = visLeft + w / effScale;
    const visBottom = visTop + h / effScale;

    const isOnScreen =
      region.maxX >= visLeft &&
      region.minX <= visRight &&
      region.maxY >= visTop &&
      region.minY <= visBottom;

    // Only auto-pan if the canvas is zoomed in AND the region is outside the visible viewport
    const isZoomedIn = scaleRef.current > 1.05;
    if (showNextRegionHint && isZoomedIn && !isOnScreen) {
      const targetX = w / 2 - baseOffsetX - region.centroidX * effScale;
      const targetY = h / 2 - baseOffsetY - region.centroidY * effScale;
      const clamped = clampCanvasOffset({ x: targetX, y: targetY }, scaleRef.current, puzzle.width, puzzle.height, w, h);
      offsetRef.current.x = clamped.x;
      offsetRef.current.y = clamped.y;
      setOffset(clamped);
    }
  }, [hintRegionId, puzzle, showNextRegionHint]);

  // Demand-driven Undo/Redo focus camera glide & focus ring rAF loop (zero per-frame heap allocations)
  const stepFocusAnimationRef = useRef<(now: number) => void>(() => {});
  const stepFocusAnimation = useCallback(
    (now: number) => {
      focusAnimIdRef.current = null;
      const cam = focusCameraAnimRef.current;
      const pulse = focusPulseRef.current;

      if (cam.active) {
        const t = Math.min(1, Math.max(0, (now - cam.startTimeMs) / cam.durationMs));
        if (t >= 1) {
          cam.active = false;
          scaleRef.current = cam.targetScale;
          offsetRef.current.x = cam.targetOffsetX;
          offsetRef.current.y = cam.targetOffsetY;
          commitTransformState(true);
          onViewExtentChangedRef.current?.(
            cam.targetScale,
            cam.targetOffsetX,
            cam.targetOffsetY,
            cam.containerWidth,
            cam.containerHeight
          );
        } else {
          const ease = 1 - Math.pow(1 - t, 3); // Cubic ease-out
          const nextScale =
            cam.startScale > 0 && cam.targetScale > 0
              ? cam.startScale * Math.pow(cam.targetScale / cam.startScale, ease)
              : cam.targetScale;
          const curWorldX = cam.startWorldX + (cam.endWorldX - cam.startWorldX) * ease;
          const curWorldY = cam.startWorldY + (cam.endWorldY - cam.startWorldY) * ease;
          const eff = nextScale * cam.baseScale;
          const raw = focusRawScratchRef.current;
          raw.x = cam.safeCenterX - cam.baseOffsetX - curWorldX * eff;
          raw.y = cam.safeCenterY - cam.baseOffsetY - curWorldY * eff;
          const clamped = clampCanvasOffset(
            raw,
            nextScale,
            cam.puzzleWidth,
            cam.puzzleHeight,
            cam.containerWidth,
            cam.containerHeight,
            focusClampedScratchRef.current
          );
          scaleRef.current = nextScale;
          offsetRef.current.x = clamped.x;
          offsetRef.current.y = clamped.y;
        }
      }

      if (pulse.startTimeMs > 0 && now - pulse.startTimeMs >= pulse.durationMs) {
        pulse.startTimeMs = 0;
      }

      drawCompositeFrameRef.current(pulseAlphaRef.current);

      if ((cam.active || pulse.startTimeMs > 0) && typeof requestAnimationFrame === 'function') {
        focusAnimIdRef.current = requestAnimationFrame(stepFocusAnimationRef.current);
      }
    },
    [commitTransformState]
  );
  stepFocusAnimationRef.current = stepFocusAnimation;

  // Focus viewport (smooth pan + smart zoom + brief pulse ring) on the region modified by Undo or Redo
  useEffect(() => {
    if (!focusRegionRequest || focusRegionRequest.seq <= lastHandledFocusSeqRef.current) return;
    lastHandledFocusSeqRef.current = focusRegionRequest.seq;
    if (!puzzle || !containerRef.current) return;

    const region =
      regionByIdRef.current.get(focusRegionRequest.regionId) ||
      puzzle.regions.find((r) => r.id === focusRegionRequest.regionId);
    if (!region) return;

    const w = containerRef.current.clientWidth;
    const h = containerRef.current.clientHeight;
    if (w <= 0 || h <= 0) return;

    stopMomentum();

    const startScale = scaleRef.current;
    const startOffsetX = offsetRef.current.x;
    const startOffsetY = offsetRef.current.y;

    const target = computeRegionFocusViewport({
      region,
      puzzleWidth: puzzle.width,
      puzzleHeight: puzzle.height,
      containerWidth: w,
      containerHeight: h,
      currentScale: startScale,
      currentOffset: { x: startOffsetX, y: startOffsetY },
    });

    if (reducedMotionRef.current || typeof requestAnimationFrame !== 'function') {
      focusPulseRef.current.startTimeMs = 0;
      if (target.shouldMove) {
        scaleRef.current = target.scale;
        offsetRef.current.x = target.offset.x;
        offsetRef.current.y = target.offset.y;
        setScale(target.scale);
        setOffset(target.offset);
        onViewExtentChangedRef.current?.(target.scale, target.offset.x, target.offset.y, w, h);
      }
      drawCompositeFrameRef.current(pulseAlphaRef.current);
      return;
    }

    const now = performance.now();
    const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
    const baseOffsetX = (w - puzzle.width * baseScale) / 2;
    const baseOffsetY = (h - puzzle.height * baseScale) / 2;

    const pulse = focusPulseRef.current;
    pulse.x = region.centroidX;
    pulse.y = region.centroidY;
    const regionHalfMin = Math.min(
      Math.max(1, region.maxX - region.minX + 1),
      Math.max(1, region.maxY - region.minY + 1)
    ) * 0.45;
    pulse.baseRadius = Math.max(region.maxRadius, regionHalfMin);
    pulse.startTimeMs = now;
    pulse.durationMs = 650;
    pulse.kind = focusRegionRequest.kind;

    const cam = focusCameraAnimRef.current;
    if (target.shouldMove && baseScale > 0 && startScale > 0 && target.scale > 0) {
      const startEff = startScale * baseScale;
      const targetEff = target.scale * baseScale;
      cam.active = true;
      cam.startTimeMs = now;
      cam.durationMs = 260;
      cam.startScale = startScale;
      cam.targetScale = target.scale;
      cam.startWorldX = (target.safeCenterX - baseOffsetX - startOffsetX) / startEff;
      cam.startWorldY = (target.safeCenterY - baseOffsetY - startOffsetY) / startEff;
      cam.endWorldX = (target.safeCenterX - baseOffsetX - target.offset.x) / targetEff;
      cam.endWorldY = (target.safeCenterY - baseOffsetY - target.offset.y) / targetEff;
      cam.safeCenterX = target.safeCenterX;
      cam.safeCenterY = target.safeCenterY;
      cam.baseScale = baseScale;
      cam.baseOffsetX = baseOffsetX;
      cam.baseOffsetY = baseOffsetY;
      cam.targetOffsetX = target.offset.x;
      cam.targetOffsetY = target.offset.y;
      cam.puzzleWidth = puzzle.width;
      cam.puzzleHeight = puzzle.height;
      cam.containerWidth = w;
      cam.containerHeight = h;
    } else {
      cam.active = false;
    }

    drawCompositeFrameRef.current(pulseAlphaRef.current);
    if (focusAnimIdRef.current === null) {
      focusAnimIdRef.current = requestAnimationFrame(stepFocusAnimationRef.current);
    }
  }, [focusRegionRequest, puzzle, stopMomentum]);

  // Notify view extent updates only when scale or offset actually changes
  const onViewExtentChangedRef = useRef(onViewExtentChanged);
  onViewExtentChangedRef.current = onViewExtentChanged;
  useEffect(() => {
    const w = containerRef.current?.clientWidth || window.innerWidth;
    const h = containerRef.current?.clientHeight || window.innerHeight;
    onViewExtentChangedRef.current?.(scale, offset.x, offset.y, w, h);
  }, [scale, offset]);

  // Coordinate conversion helper
  const screenToCanvasCoords = useCallback(
    (clientX: number, clientY: number) => {
      const container = containerRef.current;
      if (!container || !puzzle) return null;

      const rect = getCachedCanvasRect();
      if (!rect) return null;
      const screenX = clientX - rect.left;
      const screenY = clientY - rect.top;

      const w = container.clientWidth;
      const h = container.clientHeight;
      const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
      const baseOffsetX = (w - puzzle.width * baseScale) / 2;
      const baseOffsetY = (h - puzzle.height * baseScale) / 2;
      const effScale = scaleRef.current * baseScale;

      if (effScale <= 0) return null;

      const canvasX = (screenX - offsetRef.current.x - baseOffsetX) / effScale;
      const canvasY = (screenY - offsetRef.current.y - baseOffsetY) / effScale;

      return { x: canvasX, y: canvasY, screenX, screenY, effScale };
    },
    [puzzle, getCachedCanvasRect]
  );

  // Bresenham line painting for smooth drag strokes; returns true when at least one eligible region is dispatched
  const hitTestAndPaintLine = useCallback(
    (x1: number, y1: number, x2: number, y2: number): boolean => {
      if (!puzzle) return false;
      const { width, height, regionMap } = puzzle;

      const dx = x2 - x1;
      const dy = y2 - y1;
      const dist = Math.hypot(dx, dy);
      const steps = Math.max(1, Math.floor(dist * 0.8));

      const intersected = new Set<number>();
      let didPaintEligible = false;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const lx = Math.floor(x1 + t * dx);
        const ly = Math.floor(y1 + t * dy);

        if (lx >= 0 && lx < width && ly >= 0 && ly < height) {
          const rId = regionMap[ly * width + lx];
          if (rId > 0) {
            intersected.add(rId);
            if (
              !didPaintEligible &&
              (isFreeColorMode ||
                (!filledRegionIds.has(rId) &&
                  (difficulty === 'EASY' ||
                    regionByIdRef.current.get(rId)?.colorId === activeColorId)))
            ) {
              didPaintEligible = true;
            }
          }
        }
      }

      if (intersected.size > 0) {
        onBatchRegionsClicked(intersected);
      }
      return didPaintEligible;
    },
    [puzzle, onBatchRegionsClicked, isFreeColorMode, filledRegionIds, difficulty, activeColorId]
  );

  // Calculate visible regions/colors with debouncing
  useEffect(() => {
    if (!puzzle || !containerRef.current) return;
    const { clientWidth: w, clientHeight: h } = containerRef.current;
    if (w <= 0 || h <= 0) return;

    const timer = setTimeout(() => {
      const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
      const baseOffsetX = (w - puzzle.width * baseScale) / 2;
      const baseOffsetY = (h - puzzle.height * baseScale) / 2;
      const effScale = scale * baseScale;

      if (effScale <= 0) return;

      const visLeft = (-offset.x - baseOffsetX) / effScale;
      const visTop = (-offset.y - baseOffsetY) / effScale;
      const visRight = visLeft + w / effScale;
      const visBottom = visTop + h / effScale;

      const colorSet = new Set<number>();
      const regionSet = new Set<number>();

      for (const region of puzzle.regions) {
        if (filledRegionIds.has(region.id)) continue;
        if (
          region.maxX >= visLeft &&
          region.minX <= visRight &&
          region.maxY >= visTop &&
          region.minY <= visBottom
        ) {
          colorSet.add(region.colorId);
          regionSet.add(region.id);
        }
      }

      // Never hide or deprioritize active colour, even if no regions of it are on screen
      if (activeColorId) {
        colorSet.add(activeColorId);
      }

      onVisibleColorsChanged(colorSet);
      onVisibleRegionsChanged(regionSet);
    }, 80);

    return () => clearTimeout(timer);
  }, [scale, offset, containerSize, puzzle, activeColorId, filledRegionIds, onVisibleColorsChanged, onVisibleRegionsChanged]);

  // Main GPU-Accelerated Composite Rendering Routine (invocable directly from rAF without React state updates)
  const drawCompositeFrame = useCallback(
    (currentPulseAlpha: number) => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;

      const rawDpr = Math.max(1, window.devicePixelRatio || 1);
      const MAX_BACKING_DIM = 4096;
      const effDpr = Math.max(
        1,
        Math.min(rawDpr, MAX_BACKING_DIM / Math.max(1, w), MAX_BACKING_DIM / Math.max(1, h))
      );
      const targetWidth = Math.max(1, Math.round(w * effDpr));
      const targetHeight = Math.max(1, Math.round(h * effDpr));
      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(targetWidth / w, targetHeight / h);

      // Canvas stage background
      const bgHex =
        canvasBgColor === 'CUSTOM' || !CANVAS_BG_MAP[canvasBgColor]
          ? `#${(canvasBgArgb & 0x00ffffff).toString(16).padStart(6, '0')}`
          : CANVAS_BG_MAP[canvasBgColor].hex;
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, w, h);

      if (!puzzle) {
        if (
          sourceImage &&
          sourceImage.complete &&
          (sourceImage.naturalWidth > 0 || sourceImage.width > 0)
        ) {
          const imgW = sourceImage.naturalWidth || sourceImage.width;
          const imgH = sourceImage.naturalHeight || sourceImage.height;
          const baseScale = Math.min(w / imgW, h / imgH) * 0.92;
          const baseOffsetX = (w - imgW * baseScale) / 2;
          const baseOffsetY = (h - imgH * baseScale) / 2;
          const artW = imgW * baseScale;
          const artH = imgH * baseScale;

          // Draw artwork drop shadow framing on stage
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
          ctx.shadowBlur = 24;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 6;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(baseOffsetX, baseOffsetY, artW, artH);
          ctx.restore();

          // Draw source image cleanly
          ctx.save();
          ctx.translate(baseOffsetX, baseOffsetY);
          ctx.drawImage(sourceImage, 0, 0, artW, artH);
          ctx.restore();
        }
        ctx.restore();
        return;
      }

      const curScale = scaleRef.current;
      const curOffset = offsetRef.current;
      const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
      const baseOffsetX = (w - puzzle.width * baseScale) / 2;
      const baseOffsetY = (h - puzzle.height * baseScale) / 2;
      const effScale = curScale * baseScale;

      // Draw artwork drop shadow framing on stage
      const artScreenX = curOffset.x + baseOffsetX;
      const artScreenY = curOffset.y + baseOffsetY;
      const artScreenW = puzzle.width * effScale;
      const artScreenH = puzzle.height * effScale;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(artScreenX, artScreenY, artScreenW, artScreenH);
      ctx.restore();

      ctx.save();
      ctx.translate(curOffset.x + baseOffsetX, curOffset.y + baseOffsetY);
      ctx.scale(effScale, effScale);

      const isEffectivePreview = isPreviewMode;

      // 1. Draw Base Layer from cached offscreen canvas (0 CPU pixel loops!)
      if (isEffectivePreview) {
        if (sourceImage && sourceImage.complete) {
          ctx.drawImage(sourceImage, 0, 0, puzzle.width, puzzle.height);
        } else if (baseCanvasRef.current) {
          ctx.drawImage(baseCanvasRef.current, 0, 0);
        }

        if (showPreviewBorders && borderCanvasRef.current) {
          ctx.drawImage(borderCanvasRef.current, 0, 0);
        }
      } else {
        if (baseCanvasRef.current) {
          ctx.drawImage(baseCanvasRef.current, 0, 0);
        }

        // 2. Draw Highlight Overlay Layer with hardware-accelerated alpha pulse (steady high-contrast when reducedMotion is enabled)
        const effectiveAnimateHint = Boolean(animateHint && !reducedMotion);
        if (
          hasHighlightPixelsRef.current &&
          highlightCanvasRef.current &&
          (highlightStyle === 'FULL_REGION' || highlightStyle === 'BOUNDARY_ONLY')
        ) {
          ctx.save();
          ctx.globalAlpha = effectiveAnimateHint
            ? Math.min(1, Math.max(0.05, currentPulseAlpha * hintIntensity))
            : Math.min(
                1,
                Math.max(0.05, reducedMotion ? Math.max(0.88, hintIntensity) : hintIntensity * 0.78)
              );
          ctx.drawImage(highlightCanvasRef.current, 0, 0);
          ctx.restore();
        }

        // 3. For coloring book / free color mode: composite authentic ink artwork on top with multiply blend!
        const isColoring = Boolean(isFreeColorMode || puzzle.isFreeColor);
        if (
          isColoring &&
          sourceImage &&
          sourceImage.complete &&
          (sourceImage.naturalWidth > 0 || sourceImage.width > 0)
        ) {
          ctx.save();
          ctx.globalCompositeOperation = 'multiply';
          ctx.drawImage(sourceImage, 0, 0, puzzle.width, puzzle.height);
          ctx.restore();
        }
      }

      // 3. Draw Visible Number Labels & Centroid Glows
      const drawLabelsNow = isEffectivePreview
        ? showRegionLabels && showPreviewLabels
        : isFreeColorMode
        ? false
        : showRegionLabels;

      if (drawLabelsNow || highlightMatching || hintRegionId !== null) {
        const visLeft = (-curOffset.x - baseOffsetX) / effScale;
        const visTop = (-curOffset.y - baseOffsetY) / effScale;
        const visRight = visLeft + w / effScale;
        const visBottom = visTop + h / effScale;

        renderLabels(
          ctx,
          puzzle,
          filledRegionIds,
          activeColorId,
          hintRegionId,
          displayNumberMap,
          drawLabelsNow,
          highlightMatching,
          highlightStyle,
          hintColorArgb,
          hintIntensity,
          currentPulseAlpha,
          Boolean(animateHint && !reducedMotion),
          effScale,
          labelScale,
          minLabelSize,
          maxLabelSize,
          visLeft,
          visTop,
          visRight,
          visBottom,
          isEffectivePreview
        );
      }

      // 4. Tap feedback animation dot (ref-driven, zero React state updates)
      const tapDot = tapDotRef.current;
      if (tapDot.alpha > 0) {
        ctx.beginPath();
        ctx.arc(tapDot.x, tapDot.y, 7 / effScale, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(56, 189, 248, ${tapDot.alpha * 0.9})`;
        ctx.fill();
      }

      // 5. Zero-allocation Co-op Collaborator Paint Ripples (typed ring buffer, zero heap allocs)
      if (coopRippleBuffer) {
        const nowMs = performance.now();
        ctx.save();
        ctx.lineWidth = 2.5 / effScale;
        for (let i = 0; i < MAX_COOP_RIPPLES; i++) {
          const started = coopRippleBuffer.startTimeMs[i];
          if (started <= 0) continue;
          const age = nowMs - started;
          if (age < 0 || age >= COOP_RIPPLE_DURATION_MS) {
            coopRippleBuffer.startTimeMs[i] = 0;
            continue;
          }
          const progress = age / COOP_RIPPLE_DURATION_MS;
          const ease = 1 - (1 - progress) * (1 - progress);
          const radius = (8 + ease * 26) / effScale;
          ctx.globalAlpha = (1 - progress) * 0.92;
          ctx.strokeStyle = coopRippleBuffer.strokeHex[i];
          ctx.beginPath();
          ctx.arc(coopRippleBuffer.x[i], coopRippleBuffer.y[i], radius, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 6. Zero-allocation Undo/Redo Focus Pulse Ring (draws user's eye to what changed)
      const focusPulse = focusPulseRef.current;
      if (focusPulse.startTimeMs > 0) {
        const nowMs = performance.now();
        const age = nowMs - focusPulse.startTimeMs;
        if (age < 0 || age >= focusPulse.durationMs) {
          focusPulse.startTimeMs = 0;
        } else {
          const progress = age / focusPulse.durationMs;
          const ease = 1 - (1 - progress) * (1 - progress);
          const clampedBase = Math.min(focusPulse.baseRadius, 34 / effScale);
          const minStartRadius = 10 / effScale;
          const radius = Math.max(minStartRadius, clampedBase * 0.75) + (ease * 24) / effScale;
          const alpha = (1 - progress) * 0.92;
          ctx.save();
          ctx.globalAlpha = alpha;
          // Crisp light outer halo for visibility on both dark and light artwork
          ctx.lineWidth = 5 / effScale;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.beginPath();
          ctx.arc(focusPulse.x, focusPulse.y, radius, 0, Math.PI * 2);
          ctx.stroke();
          // Distinct accent ring: amber for Undo, emerald for Redo
          ctx.lineWidth = 2.75 / effScale;
          ctx.strokeStyle = focusPulse.kind === 'undo' ? '#f59e0b' : '#10b981';
          ctx.beginPath();
          ctx.arc(focusPulse.x, focusPulse.y, radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.restore(); // Transform restore
      ctx.restore(); // DPR scale restore
    },
    [
      puzzle,
      sourceImage,
      activeColorId,
      filledRegionIds,
      paintedRegionColors,
      hintRegionId,
      isPreviewMode,
      isFreeColorMode,
      canvasBgColor,
      canvasBgArgb,
      regionColorMode,
      showRegionLabels,
      showPreviewLabels,
      showPreviewBorders,
      labelScale,
      minLabelSize,
      maxLabelSize,
      highlightMatching,
      highlightStyle,
      hintColorArgb,
      hintFillStyle,
      animateHint,
      reducedMotion,
      hintIntensity,
      displayNumberMap,
      isGenerating,
      detailedProgress,
      generationProgress,
      generationStepIndex,
      coopRippleBuffer,
    ]
  );
  drawCompositeFrameRef.current = drawCompositeFrame;

  // Observe container dimension changes (window resize, mobile orientation change, fullscreen toggle)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleResize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;

      refreshCanvasRect();
      setContainerSize((prev) =>
        prev.width === w && prev.height === h ? prev : { width: w, height: h }
      );

      if (puzzle) {
        const curOffset = offsetRef.current;
        const clamped = clampCanvasOffset(
          curOffset,
          scaleRef.current,
          puzzle.width,
          puzzle.height,
          w,
          h
        );
        if (clamped.x !== curOffset.x || clamped.y !== curOffset.y) {
          offsetRef.current.x = clamped.x;
          offsetRef.current.y = clamped.y;
          setOffset(clamped);
        }
        onViewExtentChangedRef.current?.(scaleRef.current, clamped.x, clamped.y, w, h);
      }
      drawCompositeFrame(pulseAlphaRef.current);
    };

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => handleResize())
        : null;
    observer?.observe(container);
    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);

    let disposed = false;
    let currentDprCleanup: (() => void) | null = null;
    const attachDprListener = () => {
      currentDprCleanup?.();
      currentDprCleanup = null;
      if (disposed || typeof window.matchMedia !== 'function') return;
      const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      if (!mq) return;
      const onDprChange = () => {
        if (disposed) return;
        handleResize();
        attachDprListener();
      };
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onDprChange);
        currentDprCleanup = () => mq.removeEventListener('change', onDprChange);
      } else if (typeof mq.addListener === 'function') {
        mq.addListener(onDprChange);
        currentDprCleanup = () => mq.removeListener(onDprChange);
      }
    };
    attachDprListener();

    return () => {
      disposed = true;
      observer?.disconnect();
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
      currentDprCleanup?.();
      currentDprCleanup = null;
    };
  }, [puzzle, drawCompositeFrame, refreshCanvasRect]);

  // Release offscreen canvas backing buffers cleanly on unmount
  useEffect(() => {
    return () => {
      for (const ref of [baseCanvasRef, highlightCanvasRef, borderCanvasRef]) {
        if (ref.current) {
          ref.current.width = 0;
          ref.current.height = 0;
          ref.current = null;
        }
      }
      baseImageDataRef.current = null;
      highlightImageDataRef.current = null;
      canvasRectRef.current = null;
      sourcePixelsRef.current = null;
      if (tapDotRafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(tapDotRafIdRef.current);
        tapDotRafIdRef.current = null;
      }
    };
  }, []);

  // Redraw immediately whenever visual props or viewport state change
  useEffect(() => {
    drawCompositeFrame(pulseAlphaRef.current);
  }, [drawCompositeFrame, scale, offset]);

  // Demand-driven Co-op Ripple decay rAF loop (sleeps completely when idle; zero React state updates)
  useEffect(() => {
    if (!coopRippleBuffer) return;
    let rippleRafId = 0;
    const stepRipples = (now: number) => {
      rippleRafId = 0;
      drawCompositeFrame(pulseAlphaRef.current);
      if (coopRippleBuffer.hasActiveRipples(now)) {
        rippleRafId = requestAnimationFrame(stepRipples);
      }
    };
    coopRippleBuffer.setWakeCallback(() => {
      if (rippleRafId === 0) {
        rippleRafId = requestAnimationFrame(stepRipples);
      }
    });
    return () => {
      coopRippleBuffer.setWakeCallback(null);
      if (rippleRafId !== 0) cancelAnimationFrame(rippleRafId);
    };
  }, [coopRippleBuffer, drawCompositeFrame]);

  // Direct-to-canvas hint pulse rAF loop (zero React state updates; pauses completely when idle/completed or under reducedMotion)
  useEffect(() => {
    const hasActivePulseTarget =
      Boolean(puzzle) &&
      !isPreviewMode &&
      !isGenerating &&
      (hintRegionId !== null ||
        (!isFreeColorMode &&
          highlightMatching &&
          highlightStyle !== 'NUMBER_ONLY' &&
          filledRegionIds.size < (puzzle?.regions.length || 0)));

    if (!animateHint || reducedMotion || !hasActivePulseTarget) {
      const steadyAlpha = reducedMotion ? 0.95 : 0.7;
      pulseAlphaRef.current = steadyAlpha;
      drawCompositeFrame(steadyAlpha);
      return;
    }

    let animId = 0;
    const startTime = performance.now();
    let lastPulseDraw = 0;

    const loop = (now: number) => {
      animId = 0;
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }
      if (now - lastPulseDraw >= 50) {
        lastPulseDraw = now;
        const elapsed = now - startTime;
        const t = (Math.sin(elapsed / 250) + 1) / 2;
        const nextAlpha = 0.35 + t * 0.6;
        pulseAlphaRef.current = nextAlpha;
        drawCompositeFrame(nextAlpha);
      }
      animId = requestAnimationFrame(loop);
    };

    const startLoop = () => {
      if (animId !== 0) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      lastPulseDraw = 0;
      animId = requestAnimationFrame(loop);
    };

    const stopLoop = () => {
      if (animId !== 0) {
        cancelAnimationFrame(animId);
        animId = 0;
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    startLoop();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    return () => {
      stopLoop();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [
    animateHint,
    reducedMotion,
    puzzle,
    isPreviewMode,
    isGenerating,
    hintRegionId,
    isFreeColorMode,
    highlightMatching,
    highlightStyle,
    filledRegionIds.size,
    drawCompositeFrame,
  ]);

  // Pointer event handlers for touch/mouse
  const handlePointerDown = (e: React.PointerEvent) => {
    paintedInGestureRef.current = false;
    stopMomentum();
    refreshCanvasRect();
    resetPointerRing(e.clientX, e.clientY, performance.now());
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const isRightClick = e.button === 2 || (e.buttons & 2) !== 0;
    isRightClickRef.current = isRightClick;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignored if pointer capture is not supported
    }

    if (e.pointerType === 'touch') {
      touchPointerCountRef.current = activePointersRef.current.size;
      if (touchPointerCountRef.current > 1) {
        // Multi-touch: cancel single pointer drag, zoom, and do not paint
        isDraggingRef.current = false;
        isPinchPanningRef.current = false;
        isDoubleTapCandidateRef.current = false;
        isOneFingerZoomingRef.current = false;
        return;
      }
    }

    isDraggingRef.current = true;
    isPinchPanningRef.current = false;
    hasNotifiedManualPanRef.current = false;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
    totalDragDistanceRef.current = 0;

    // Detect if pointer touched inside image bounds or on the canvas background
    const coords = screenToCanvasCoords(e.clientX, e.clientY);
    const isInsideImage = Boolean(
      coords &&
      puzzle &&
      coords.x >= 0 &&
      coords.x < puzzle.width &&
      coords.y >= 0 &&
      coords.y < puzzle.height
    );
    isTouchingOutsideImageRef.current = !isInsideImage;

    // Check if this pointer down is a candidate for one-finger double-tap (vertical zoom or horizontal pan)
    const now = Date.now();
    const timeSinceTapUp = now - lastTapUpTimeRef.current;
    const distFromLastTap = Math.hypot(
      e.clientX - lastTapUpPosRef.current.x,
      e.clientY - lastTapUpPosRef.current.y
    );

    if (timeSinceTapUp < 350 && distFromLastTap < 40 && !isRightClick) {
      isDoubleTapCandidateRef.current = true;
      isOneFingerZoomingRef.current = false;
      isDoubleTapPanningRef.current = false;
      doubleTapFocalRef.current = { x: e.clientX, y: e.clientY };
      dragZoomStartYRef.current = e.clientY;
      initialDragZoomScaleRef.current = scaleRef.current;
      initialDragZoomOffsetRef.current = { ...offsetRef.current };
      // Defer immediate paint until drag direction / gesture resolves
      return;
    } else {
      isDoubleTapCandidateRef.current = false;
      isOneFingerZoomingRef.current = false;
      isDoubleTapPanningRef.current = false;
    }

    if (!coords || !puzzle) return;

    // Only start continuous paint if touching inside the image region
    if (!isRightClick && isPaintMode && !isPreviewMode && isInsideImage) {
      onPuzzleInteractionRef.current?.();
      if (hitTestAndPaintLine(coords.x, coords.y, coords.x, coords.y)) {
        paintedInGestureRef.current = true;
      }
      triggerTapDot(coords.x, coords.y);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const trackedPointer = activePointersRef.current.get(e.pointerId);
    if (trackedPointer) {
      trackedPointer.x = e.clientX;
      trackedPointer.y = e.clientY;
    }

    if (!isDraggingRef.current || touchStartDistRef.current !== null || touchPointerCountRef.current > 1) return;

    // One-finger double-tap drag:
    // Left/Right: horizontal pan (especially in paint mode)
    // Up/Down: zoom in/out
    if (isDoubleTapCandidateRef.current) {
      const dx = e.clientX - doubleTapFocalRef.current.x;
      const dy = e.clientY - dragZoomStartYRef.current;

      if (!isOneFingerZoomingRef.current && !isDoubleTapPanningRef.current) {
        if (Math.abs(dx) >= 8 || Math.abs(dy) >= 8) {
          if (isPaintMode && Math.abs(dx) >= Math.abs(dy)) {
            // Horizontal drag in paint mode enables one-finger panning!
            isDoubleTapPanningRef.current = true;
          } else if (Math.abs(dx) > Math.abs(dy) * 1.25) {
            // Predominantly horizontal drag triggers panning
            isDoubleTapPanningRef.current = true;
          } else {
            // Predominantly vertical drag triggers zoom
            isOneFingerZoomingRef.current = true;
            onViewportGestureRef.current?.();
            onPuzzleInteractionRef.current?.();
          }
        }
      }

      if (isDoubleTapPanningRef.current && containerRef.current && puzzle) {
        if (!hasNotifiedManualPanRef.current) {
          hasNotifiedManualPanRef.current = true;
          onPuzzleInteractionRef.current?.();
          onManualPanStartRef.current?.();
          onViewportGestureRef.current?.();
        }
        const moveDx = e.clientX - lastPointerPosRef.current.x;
        const moveDy = e.clientY - lastPointerPosRef.current.y;
        lastPointerPosRef.current.x = e.clientX;
        lastPointerPosRef.current.y = e.clientY;

        const w = containerRef.current.clientWidth;
        const h = containerRef.current.clientHeight;
        const rawTarget = gestureRawOffsetRef.current;
        rawTarget.x = offsetRef.current.x + moveDx;
        rawTarget.y = offsetRef.current.y + moveDy;
        const clamped = clampCanvasOffset(
          rawTarget,
          scaleRef.current,
          puzzle.width,
          puzzle.height,
          w,
          h,
          gestureClampedOffsetRef.current
        );
        if (clamped.x !== offsetRef.current.x || clamped.y !== offsetRef.current.y) {
          offsetRef.current.x = clamped.x;
          offsetRef.current.y = clamped.y;
          scheduleCanvasRedraw();
          commitTransformState(false);
        }
        return;
      }

      if (isOneFingerZoomingRef.current && containerRef.current && canvasRef.current && puzzle) {
        // By default: Drag up (dy < 0) zooms out, drag down (dy > 0) zooms in.
        // If reverseDoubleTapZoom is true: inverted (drag up zooms in, drag down zooms out).
        const sensitivity = 220;
        const directionMultiplier = reverseDoubleTapZoom ? -1 : 1;
        const zoomFactor = Math.exp(
          ((directionMultiplier * dy) / sensitivity) * effectiveZoomSensitivity
        );
        const clampedRawScale = Math.min(
          12.0,
          Math.max(0.5, initialDragZoomScaleRef.current * zoomFactor)
        );
        const newScale = applyZoomSnapDetent(clampedRawScale, snapZoomLevels);
        const actualZoom = newScale / initialDragZoomScaleRef.current;

        const rect = getCachedCanvasRect();
        if (!rect) return;
        const focalScreenX = doubleTapFocalRef.current.x - rect.left;
        const focalScreenY = doubleTapFocalRef.current.y - rect.top;

        const w = containerRef.current.clientWidth;
        const h = containerRef.current.clientHeight;
        const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
        const baseOffsetX = (w - puzzle.width * baseScale) / 2;
        const baseOffsetY = (h - puzzle.height * baseScale) / 2;

        const focalX = focalScreenX - (initialDragZoomOffsetRef.current.x + baseOffsetX);
        const focalY = focalScreenY - (initialDragZoomOffsetRef.current.y + baseOffsetY);

        const rawTarget = gestureRawOffsetRef.current;
        rawTarget.x = initialDragZoomOffsetRef.current.x - focalX * (actualZoom - 1);
        rawTarget.y = initialDragZoomOffsetRef.current.y - focalY * (actualZoom - 1);

        const clamped = clampCanvasOffset(
          rawTarget,
          newScale,
          puzzle.width,
          puzzle.height,
          w,
          h,
          gestureClampedOffsetRef.current
        );
        if (
          newScale !== scaleRef.current ||
          clamped.x !== offsetRef.current.x ||
          clamped.y !== offsetRef.current.y
        ) {
          scaleRef.current = newScale;
          offsetRef.current.x = clamped.x;
          offsetRef.current.y = clamped.y;
          scheduleCanvasRedraw();
          commitTransformState(false);
        }

        lastPointerPosRef.current.x = e.clientX;
        lastPointerPosRef.current.y = e.clientY;
        return;
      }

      // If evaluating candidate and movement is small (< 8px), hold without painting
      if (!isOneFingerZoomingRef.current && !isDoubleTapPanningRef.current && Math.abs(dy) < 8 && Math.abs(dx) < 8) {
        return;
      }
    }

    const now = performance.now();
    pushPointerSample(e.clientX, e.clientY, now);

    const dx = e.clientX - lastPointerPosRef.current.x;
    const dy = e.clientY - lastPointerPosRef.current.y;
    totalDragDistanceRef.current += Math.hypot(dx, dy);

    const prevCoords = screenToCanvasCoords(lastPointerPosRef.current.x, lastPointerPosRef.current.y);
    const currCoords = screenToCanvasCoords(e.clientX, e.clientY);

    lastPointerPosRef.current.x = e.clientX;
    lastPointerPosRef.current.y = e.clientY;

    const isRightClick = isRightClickRef.current || (e.buttons & 2) !== 0;
    const isTouchingOutsideImage = isTouchingOutsideImageRef.current;

    // If touching outside the image region on the background canvas, drag always pans!
    if (!isPinchPanningRef.current && !isRightClick && !isTouchingOutsideImage && isPaintMode && !isPreviewMode && prevCoords && currCoords) {
      if (hitTestAndPaintLine(prevCoords.x, prevCoords.y, currCoords.x, currCoords.y)) {
        paintedInGestureRef.current = true;
      }
      triggerTapDot(currCoords.x, currCoords.y);
    } else {
      const container = containerRef.current;
      if (!container || !puzzle) return;
      if (!hasNotifiedManualPanRef.current && totalDragDistanceRef.current >= 6) {
        hasNotifiedManualPanRef.current = true;
        onPuzzleInteractionRef.current?.();
        onManualPanStartRef.current?.();
        onViewportGestureRef.current?.();
      }
      const w = container.clientWidth;
      const h = container.clientHeight;
      const rawTarget = gestureRawOffsetRef.current;
      rawTarget.x = offsetRef.current.x + dx;
      rawTarget.y = offsetRef.current.y + dy;
      const clamped = clampCanvasOffset(
        rawTarget,
        scaleRef.current,
        puzzle.width,
        puzzle.height,
        w,
        h,
        gestureClampedOffsetRef.current
      );
      if (clamped.x !== offsetRef.current.x || clamped.y !== offsetRef.current.y) {
        offsetRef.current.x = clamped.x;
        offsetRef.current.y = clamped.y;
        scheduleCanvasRedraw();
        commitTransformState(false);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignored
    }

    activePointersRef.current.delete(e.pointerId);

    if (e.pointerType === 'touch') {
      touchPointerCountRef.current = activePointersRef.current.size;
      if (touchPointerCountRef.current > 0) {
        // One or more fingers are still on the screen!
        if (wasPinchingRef.current) {
          isDraggingRef.current = true;
          isPinchPanningRef.current = true;
          touchStartDistRef.current = null;
          initialTouchCenterRef.current = null;
          const remainingPos = activePointersRef.current.values().next().value;
          if (remainingPos) {
            lastPointerPosRef.current = { x: remainingPos.x, y: remainingPos.y };
            dragStartRef.current = { x: remainingPos.x, y: remainingPos.y };
            resetPointerRing(remainingPos.x, remainingPos.y, performance.now());
          }
          totalDragDistanceRef.current = 100;
        }
        return;
      }
    }

    // If one-finger double-tap zoom or pan was active, finish cleanly without clicks
    if (isOneFingerZoomingRef.current || isDoubleTapPanningRef.current) {
      paintedInGestureRef.current = false;
      isOneFingerZoomingRef.current = false;
      isDoubleTapPanningRef.current = false;
      isDoubleTapCandidateRef.current = false;
      isDraggingRef.current = false;
      isRightClickRef.current = false;
      lastTapUpTimeRef.current = 0; // Consume double-tap gesture
      commitTransformState(true);
      return;
    }

    isDoubleTapCandidateRef.current = false;
    isDoubleTapPanningRef.current = false;

    if (!isDraggingRef.current) {
      paintedInGestureRef.current = false;
      if (touchPointerCountRef.current === 0) {
        wasPinchingRef.current = false;
        isPinchPanningRef.current = false;
      }
      commitTransformState(true);
      return;
    }

    const wasRightClick = isRightClickRef.current;
    const wasPinchPan = isPinchPanningRef.current;
    isDraggingRef.current = false;
    isRightClickRef.current = false;

    if (touchPointerCountRef.current === 0) {
      wasPinchingRef.current = false;
      isPinchPanningRef.current = false;
    }

    if (wasRightClick || touchStartDistRef.current !== null) {
      paintedInGestureRef.current = false;
      commitTransformState(true);
      return;
    }

    // Trigger smooth pan momentum if dragged sufficiently
    if (totalDragDistanceRef.current >= 12) {
      paintedInGestureRef.current = false;
      commitTransformState(true);
      if (panMomentum && !reducedMotionRef.current && (!isPaintMode || isPreviewMode || wasPinchPan)) {
        const count = pointerRingCountRef.current;
        if (count >= 2) {
          const ring = pointerRingRef.current;
          const newestIdx = (pointerRingHeadRef.current - 1 + POINTER_RING_CAPACITY) % POINTER_RING_CAPACITY;
          const newest = ring[newestIdx];
          let oldest = newest;
          for (let i = count - 1; i >= 0; i--) {
            const idx = (pointerRingHeadRef.current - 1 - i + POINTER_RING_CAPACITY * 2) % POINTER_RING_CAPACITY;
            const candidate = ring[idx];
            if (newest.time - candidate.time <= 100) {
              oldest = candidate;
              break;
            }
          }
          const dt = newest.time - oldest.time;
          const timeSinceLast = performance.now() - newest.time;

          if (dt > 12 && timeSinceLast < 80) {
            let vx = (newest.x - oldest.x) / dt;
            let vy = (newest.y - oldest.y) / dt;
            const initialSpeed = Math.hypot(vx, vy);

            if (initialSpeed > 0.18) {
              const maxSpeed = 3.5;
              if (initialSpeed > maxSpeed) {
                vx = (vx / initialSpeed) * maxSpeed;
                vy = (vy / initialSpeed) * maxSpeed;
              }

              let lastTime = performance.now();
              const stepMomentum = (nowTime: number) => {
                const frameDt = Math.min(32, nowTime - lastTime);
                lastTime = nowTime;

                const decay = Math.pow(0.92, frameDt / 16);
                vx *= decay;
                vy *= decay;

                const curOffset = offsetRef.current;
                const container = containerRef.current;
                if (!container || !puzzle) return;
                const w = container.clientWidth;
                const h = container.clientHeight;

                const rawTarget = gestureRawOffsetRef.current;
                rawTarget.x = curOffset.x + vx * frameDt;
                rawTarget.y = curOffset.y + vy * frameDt;
                const clamped = clampCanvasOffset(
                  rawTarget,
                  scaleRef.current,
                  puzzle.width,
                  puzzle.height,
                  w,
                  h,
                  gestureClampedOffsetRef.current
                );

                if (clamped.x === curOffset.x && Math.abs(vx) > 0.1) vx = 0;
                if (clamped.y === curOffset.y && Math.abs(vy) > 0.1) vy = 0;

                curOffset.x = clamped.x;
                curOffset.y = clamped.y;
                scheduleCanvasRedraw();

                if (Math.hypot(vx, vy) > 0.02) {
                  commitTransformState(false);
                  momentumAnimIdRef.current = requestAnimationFrame(stepMomentum);
                } else {
                  momentumAnimIdRef.current = null;
                  commitTransformState(true);
                }
              };

              momentumAnimIdRef.current = requestAnimationFrame(stepMomentum);
            }
          }
        }
      }
      return;
    }

    // Single tap / click detection (instant double-tap jump zoom removed per design)
    if (totalDragDistanceRef.current < 12) {
      // Record this tap release so a subsequent tap within 350ms can trigger double-tap drag zoom
      lastTapUpTimeRef.current = Date.now();
      lastTapUpPosRef.current = { x: e.clientX, y: e.clientY };

      const alreadyPaintedInGesture = paintedInGestureRef.current;
      paintedInGestureRef.current = false;

      if (isPreviewMode) {
        onTogglePreview();
      } else if (!alreadyPaintedInGesture) {
        const coords = screenToCanvasCoords(e.clientX, e.clientY);
        if (coords && puzzle) {
          triggerTapDot(coords.x, coords.y);
          const lx = Math.floor(coords.x);
          const ly = Math.floor(coords.y);
          onPuzzleInteractionRef.current?.();
          const rId = resolveNearTapRegionId({
            width: puzzle.width,
            height: puzzle.height,
            regionMap: puzzle.regionMap,
            regionById: regionByIdRef.current,
            filledRegionIds,
            canvasX: coords.x,
            canvasY: coords.y,
            activeColorId,
            difficulty,
            fatFingerAssist,
            touchReachRadiusPx,
            totalScreenScale: coords.effScale,
            isFreeColorMode,
          });
          const inBounds = lx >= 0 && lx < puzzle.width && ly >= 0 && ly < puzzle.height;
          const exactId = inBounds ? puzzle.regionMap[ly * puzzle.width + lx] : 0;
          if (rId > 0) {
            if (isPaintMode) {
              if (inBounds && exactId === rId) {
                hitTestAndPaintLine(coords.x, coords.y, coords.x, coords.y);
              } else {
                onRegionClicked(rId);
              }
            } else {
              onRegionClicked(rId);
            }
          }
        }
      }
    }
  };

  const handlePointerCancel = (e: React.PointerEvent) => {
    paintedInGestureRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignored
    }

    activePointersRef.current.delete(e.pointerId);

    if (e.pointerType === 'touch') {
      touchPointerCountRef.current = activePointersRef.current.size;
      if (touchPointerCountRef.current > 0) {
        if (wasPinchingRef.current) {
          isDraggingRef.current = true;
          isPinchPanningRef.current = true;
          touchStartDistRef.current = null;
          initialTouchCenterRef.current = null;
          const remainingPos = activePointersRef.current.values().next().value;
          if (remainingPos) {
            lastPointerPosRef.current = { x: remainingPos.x, y: remainingPos.y };
            dragStartRef.current = { x: remainingPos.x, y: remainingPos.y };
            resetPointerRing(remainingPos.x, remainingPos.y, performance.now());
          }
          totalDragDistanceRef.current = 100;
        }
        return;
      }
    }

    isDraggingRef.current = false;
    isRightClickRef.current = false;
    isPinchPanningRef.current = false;
    isDoubleTapCandidateRef.current = false;
    isOneFingerZoomingRef.current = false;
    isDoubleTapPanningRef.current = false;
    if (touchPointerCountRef.current === 0) {
      wasPinchingRef.current = false;
    }
    commitTransformState(true);
  };

  // Wheel zoom around cursor (attached natively with { passive: false } so preventDefault works cleanly)
  const handleWheelRef = useRef<(e: WheelEvent) => void>(() => {});
  const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!containerRef.current || !puzzle || e.deltaY === 0) return;
    stopMomentum();

    const baseWheelFactor = e.deltaY < 0 ? 1.2 : 0.82;
    const zoomFactor = Math.pow(baseWheelFactor, effectiveZoomSensitivity);
    const currentScale = scaleRef.current;
    const currentOffset = offsetRef.current;
    const clampedRawScale = Math.min(12.0, Math.max(0.5, currentScale * zoomFactor));
    const newScale = applyZoomSnapDetent(clampedRawScale, snapZoomLevels);
    const actualZoom = newScale / currentScale;

    const rect = refreshCanvasRect();
    if (!rect) return;

    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const w = containerRef.current.clientWidth;
    const h = containerRef.current.clientHeight;
    const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
    const baseOffsetX = (w - puzzle.width * baseScale) / 2;
    const baseOffsetY = (h - puzzle.height * baseScale) / 2;

    const focalX = mouseX - (currentOffset.x + baseOffsetX);
    const focalY = mouseY - (currentOffset.y + baseOffsetY);

    const rawTarget = gestureRawOffsetRef.current;
    rawTarget.x = currentOffset.x - focalX * (actualZoom - 1);
    rawTarget.y = currentOffset.y - focalY * (actualZoom - 1);
    const clamped = clampCanvasOffset(
      rawTarget,
      newScale,
      puzzle.width,
      puzzle.height,
      w,
      h,
      gestureClampedOffsetRef.current
    );
    if (
      newScale !== currentScale ||
      clamped.x !== currentOffset.x ||
      clamped.y !== currentOffset.y
    ) {
      scaleRef.current = newScale;
      offsetRef.current.x = clamped.x;
      offsetRef.current.y = clamped.y;
      scheduleCanvasRedraw();
      commitTransformState(true);
      onViewportGestureRef.current?.();
      onPuzzleInteractionRef.current?.();
    }
  };
  handleWheelRef.current = handleWheel;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onNativeWheel = (e: WheelEvent) => handleWheelRef.current(e);
    canvas.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', onNativeWheel);
    };
  }, []);

  // Multi-touch 2-finger focal-point pinch-to-zoom & pan
  const handleTouchStart = (e: React.TouchEvent) => {
    refreshCanvasRect();
    if (e.touches.length >= 2) {
      stopMomentum();
      onViewportGestureRef.current?.();
      onPuzzleInteractionRef.current?.();
      isDraggingRef.current = false;
      wasPinchingRef.current = true;
      isPinchPanningRef.current = false;
      isDoubleTapCandidateRef.current = false;
      isOneFingerZoomingRef.current = false;
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
      touchStartDistRef.current = Math.max(1, dist);
      initialTouchCenterRef.current = {
        x: (t0.clientX + t1.clientX) / 2,
        y: (t0.clientY + t1.clientY) / 2,
      };
      initialTouchScaleRef.current = scaleRef.current;
      initialTouchOffsetRef.current = { ...offsetRef.current };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length >= 2 && containerRef.current && canvasRef.current && puzzle) {
      const t0 = e.touches[0];
      const t1 = e.touches[1];

      if (touchStartDistRef.current === null || initialTouchCenterRef.current === null) {
        touchStartDistRef.current = Math.max(1, Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY));
        initialTouchCenterRef.current = {
          x: (t0.clientX + t1.clientX) / 2,
          y: (t0.clientY + t1.clientY) / 2,
        };
        initialTouchScaleRef.current = scaleRef.current;
        initialTouchOffsetRef.current = { ...offsetRef.current };
        isDraggingRef.current = false;
        wasPinchingRef.current = true;
        isPinchPanningRef.current = false;
        return;
      }

      const dist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
      const currentCenterX = (t0.clientX + t1.clientX) / 2;
      const currentCenterY = (t0.clientY + t1.clientY) / 2;

      const rawRatio = Math.max(0.01, dist / touchStartDistRef.current);
      const scaledRatio = Math.pow(rawRatio, effectiveZoomSensitivity);
      const clampedRawScale = Math.min(
        12.0,
        Math.max(0.5, initialTouchScaleRef.current * scaledRatio)
      );
      const newScale = applyZoomSnapDetent(clampedRawScale, snapZoomLevels);
      const zoomRatio = newScale / initialTouchScaleRef.current;

      const rect = getCachedCanvasRect();
      if (!rect) return;
      const focalScreenX = initialTouchCenterRef.current.x - rect.left;
      const focalScreenY = initialTouchCenterRef.current.y - rect.top;

      const panDx = currentCenterX - initialTouchCenterRef.current.x;
      const panDy = currentCenterY - initialTouchCenterRef.current.y;

      const w = containerRef.current.clientWidth;
      const h = containerRef.current.clientHeight;
      const baseScale = Math.min(w / puzzle.width, h / puzzle.height) * 0.92;
      const baseOffsetX = (w - puzzle.width * baseScale) / 2;
      const baseOffsetY = (h - puzzle.height * baseScale) / 2;

      const focalX = focalScreenX - (initialTouchOffsetRef.current.x + baseOffsetX);
      const focalY = focalScreenY - (initialTouchOffsetRef.current.y + baseOffsetY);

      const rawTarget = gestureRawOffsetRef.current;
      rawTarget.x = initialTouchOffsetRef.current.x + panDx - focalX * (zoomRatio - 1);
      rawTarget.y = initialTouchOffsetRef.current.y + panDy - focalY * (zoomRatio - 1);

      const clamped = clampCanvasOffset(
        rawTarget,
        newScale,
        puzzle.width,
        puzzle.height,
        w,
        h,
        gestureClampedOffsetRef.current
      );
      if (
        newScale !== scaleRef.current ||
        clamped.x !== offsetRef.current.x ||
        clamped.y !== offsetRef.current.y
      ) {
        scaleRef.current = newScale;
        offsetRef.current.x = clamped.x;
        offsetRef.current.y = clamped.y;
        scheduleCanvasRedraw();
        commitTransformState(false);
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    touchPointerCountRef.current = e.touches.length;
    if (e.touches.length === 1) {
      touchStartDistRef.current = null;
      initialTouchCenterRef.current = null;
      if (wasPinchingRef.current) {
        isDraggingRef.current = true;
        isPinchPanningRef.current = true;
        const remaining = e.touches[0];
        lastPointerPosRef.current = { x: remaining.clientX, y: remaining.clientY };
        dragStartRef.current = { x: remaining.clientX, y: remaining.clientY };
        resetPointerRing(remaining.clientX, remaining.clientY, performance.now());
        totalDragDistanceRef.current = 100;
      }
    } else if (e.touches.length === 0) {
      activePointersRef.current.clear();
      touchStartDistRef.current = null;
      initialTouchCenterRef.current = null;
      touchPointerCountRef.current = 0;
      isDraggingRef.current = false;
      isPinchPanningRef.current = false;
      wasPinchingRef.current = false;
      commitTransformState(true);
    }
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden select-none touch-none ${
        isPaintMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
      }`}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      <canvas
        ref={canvasRef}
        data-testid="puzzle-canvas"
        data-hint-region-id={hintRegionId !== null ? String(hintRegionId) : undefined}
        className="block w-full h-full"
      />
    </div>
  );
});

// --- Canvas Label & Centroid Glow Renderer ---

function renderLabels(
  ctx: CanvasRenderingContext2D,
  puzzle: PuzzleData,
  filledRegionIds: Set<number>,
  activeColorId: number,
  hintRegionId: number | null,
  displayNumberMap: Map<number, string>,
  drawLabelsNow: boolean,
  highlightMatching: boolean,
  highlightStyle: RegionHighlightStyle,
  hintColorArgb: number,
  hintIntensity: number,
  pulseAlpha: number,
  animateHint: boolean,
  effScale: number,
  labelScale: number,
  minLabelSize: number,
  maxLabelSize: number,
  visLeft: number,
  visTop: number,
  visRight: number,
  visBottom: number,
  isEffectivePreview: boolean
) {
  const drawGlowCircle = highlightStyle === 'CENTROID_GLOW';

  const hr = (hintColorArgb >> 16) & 0xff;
  const hg = (hintColorArgb >> 8) & 0xff;
  const hb = hintColorArgb & 0xff;

  const activePal = puzzle.palette.find((c) => c.id === activeColorId);
  const ar = activePal ? activePal.r : 251;
  const ag = activePal ? activePal.g : 191;
  const ab = activePal ? activePal.b : 36;

  // Pre-calculate effective min/max bounds in artwork coordinates
  const effMinArtwork = (minLabelSize * labelScale) / effScale;
  const effMaxArtwork = (maxLabelSize * labelScale) / effScale;

  // Pre-calculate text colors (zero per-frame allocations)
  const normalTextColor = isEffectivePreview ? '#0f172a' : '#334155';
  const activeTextColor = '#d97706';
  const hintAlpha = animateHint ? Math.min(1, Math.max(0.4, pulseAlpha * 1.1)) : 1.0;
  const hintTextColor = `rgba(${hr}, ${hg}, ${hb}, ${hintAlpha})`;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(1, 2 / effScale);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineJoin = 'round';

  for (const region of puzzle.regions) {
    if (filledRegionIds.has(region.id)) continue;

    const isActive = region.colorId === activeColorId;
    const isHinted = region.id === hintRegionId;

    // Viewport frustum culling
    if (!isActive && !isHinted) {
      if (
        region.centroidX < visLeft ||
        region.centroidX > visRight ||
        region.centroidY < visTop ||
        region.centroidY > visBottom
      ) {
        continue;
      }
    }

    const regW = region.maxX - region.minX + 1;
    const regH = region.maxY - region.minY + 1;
    const minDim = Math.min(regW, regH);

    // Glowing matching circle (only in CENTROID_GLOW mode)
    if (!isEffectivePreview && isActive && highlightMatching && drawGlowCircle) {
      const alpha = animateHint ? pulseAlpha * hintIntensity * 0.8 : hintIntensity * 0.7;
      ctx.beginPath();
      const radius = Math.max(4 / effScale, minDim * 0.18);
      ctx.arc(region.centroidX, region.centroidY, radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, ${alpha})`;
      ctx.fill();
    }

    // Glowing hinted region circle (only in CENTROID_GLOW mode)
    if (!isEffectivePreview && isHinted && drawGlowCircle) {
      const alpha = animateHint ? pulseAlpha * hintIntensity * 0.95 : hintIntensity * 0.9;
      ctx.beginPath();
      const radius = Math.max(8 / effScale, minDim * 0.45);
      ctx.arc(region.centroidX, region.centroidY, radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${hr}, ${hg}, ${hb}, ${alpha})`;
      ctx.fill();
    }

    if (!drawLabelsNow) continue;

    const labelText = displayNumberMap.get(region.colorId) || region.colorId.toString();
    const charCount = labelText.length;
    const cornerFactor =
      charCount === 1
        ? 0.4841
        : charCount === 2
        ? 0.7099
        : charCount === 3
        ? 0.9767
        : Math.sqrt(0.09 * charCount * charCount + 0.1444);

    const safetyMargin = 0.9;
    const maxFittingArtworkSize =
      region.maxRadius > 0
        ? (region.maxRadius * safetyMargin) / cornerFactor
        : (minDim * 0.4 * safetyMargin) / cornerFactor;

    // If region cannot fit minimum legible label size at current zoom level, skip normal regions
    if (!isActive && !isHinted && maxFittingArtworkSize < effMinArtwork) {
      continue;
    }

    // Determine target font size in artwork coordinates guaranteeing fit within the region
    let targetTextSize: number;
    if (isActive || isHinted) {
      const fitSize = Math.min(effMaxArtwork, maxFittingArtworkSize);
      targetTextSize = Math.max(Math.min(effMinArtwork, 2 / effScale), fitSize);
    } else {
      targetTextSize = Math.min(effMaxArtwork, maxFittingArtworkSize);
    }

    // Label font
    ctx.font = isHinted
      ? `700 ${targetTextSize}px "Inter", -apple-system, sans-serif`
      : `600 ${targetTextSize}px "Inter", -apple-system, sans-serif`;

    // Redo label hint effect: changes text colour, does NOT draw a circle around it
    const isMatch = isActive && highlightMatching;
    ctx.fillStyle = isHinted
      ? hintTextColor
      : isMatch
      ? activeTextColor
      : normalTextColor;

    // Stroke outline scaled proportionally for tiny fonts so glyphs remain crisp on high-DPI screens
    ctx.lineWidth = Math.max(0.5, Math.min(1.5 / effScale, targetTextSize * 0.22));
    ctx.strokeText(labelText, region.centroidX, region.centroidY);
    ctx.fillText(labelText, region.centroidX, region.centroidY);
  }
}
