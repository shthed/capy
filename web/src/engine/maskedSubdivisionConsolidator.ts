import { LineHandlingMode, PaletteColor, Region } from '../types';
import { ColorQuantizer } from './ColorQuantizer';
import { RegionSegmenter } from './RegionSegmenter';

const INTERIOR_SMOOTH_RGB_DIFF = 28;
const INTERIOR_MERGE_DELTA_E_SQ = 18 * 18;
const HIGH_RES_MASK_THRESHOLD = 40_000;
const HIGH_RES_SLIVER_RATIO = 0.78;
const SMALL_MASK_SLIVER_RATIO = 2.0;

export interface InteriorColorComplexity {
  dominantColorCount: number;
  smoothRatio: number;
}

interface ColorBinSummary {
  count: number;
  r: number;
  g: number;
  b: number;
}

function isSmoothInteriorPixel(
  rgba: Uint8ClampedArray,
  activeMask: Uint8Array,
  idx: number,
  width: number
): boolean {
  const n0 = idx - 1;
  const n1 = idx + 1;
  const n2 = idx - width;
  const n3 = idx + width;
  if (
    activeMask[n0] !== 1 ||
    activeMask[n1] !== 1 ||
    activeMask[n2] !== 1 ||
    activeMask[n3] !== 1
  ) {
    return false;
  }

  const off = idx * 4;
  const r = rgba[off];
  const g = rgba[off + 1];
  const b = rgba[off + 2];
  const neighbors = [n0 * 4, n1 * 4, n2 * 4, n3 * 4];
  for (let i = 0; i < 4; i++) {
    const nOff = neighbors[i];
    const diff =
      Math.abs(r - rgba[nOff]) + Math.abs(g - rgba[nOff + 1]) + Math.abs(b - rgba[nOff + 2]);
    if (diff > INTERIOR_SMOOTH_RGB_DIFF) return false;
  }
  return true;
}

function mergeDominantColorBins(bins: ColorBinSummary[]): number {
  bins.sort((a, b) => b.count - a.count);
  const accepted: ColorBinSummary[] = [];
  for (let i = 0; i < bins.length; i++) {
    const candidate = bins[i];
    let matched = false;
    for (let j = 0; j < accepted.length; j++) {
      const ref = accepted[j];
      if (
        ColorQuantizer.perceptualDistanceSq(
          candidate.r,
          candidate.g,
          candidate.b,
          ref.r,
          ref.g,
          ref.b
        ) <= INTERIOR_MERGE_DELTA_E_SQ
      ) {
        matched = true;
        break;
      }
    }
    if (!matched) accepted.push(candidate);
  }
  return accepted.length;
}

/**
 * Estimates the true number of distinct flat/shaded color fields inside `activeMask`
 * while excluding high-gradient anti-aliased edge transitions and thin ink outlines.
 * Prevents K-Means++ from inventing fake halo clusters on simple cel/line-art zoom patches.
 */
export function estimateInteriorDominantColors(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  activeMask: Uint8Array,
  maskedCount: number
): InteriorColorComplexity {
  if (width < 3 || height < 3 || maskedCount <= 0) {
    return { dominantColorCount: 0, smoothRatio: 0 };
  }

  const step = maskedCount > 65_536 ? 2 : 1;
  const binCounts = new Int32Array(4096);
  const binSumR = new Float64Array(4096);
  const binSumG = new Float64Array(4096);
  const binSumB = new Float64Array(4096);

  let evaluatedCount = 0;
  let smoothCount = 0;

  for (let y = 1; y < height - 1; y += step) {
    const rowOff = y * width;
    for (let x = 1; x < width - 1; x += step) {
      const idx = rowOff + x;
      if (activeMask[idx] !== 1) continue;
      evaluatedCount++;
      if (!isSmoothInteriorPixel(rgba, activeMask, idx, width)) continue;

      smoothCount++;
      const off = idx * 4;
      const r = rgba[off];
      const g = rgba[off + 1];
      const b = rgba[off + 2];
      const bin = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      binCounts[bin]++;
      binSumR[bin] += r;
      binSumG[bin] += g;
      binSumB[bin] += b;
    }
  }

  if (smoothCount === 0) {
    return { dominantColorCount: 0, smoothRatio: 0 };
  }

  const minBinPixels = Math.max(2, Math.floor(smoothCount * 0.003));
  const significantBins: ColorBinSummary[] = [];
  for (let bin = 0; bin < 4096; bin++) {
    const count = binCounts[bin];
    if (count < minBinPixels) continue;
    significantBins.push({
      count,
      r: binSumR[bin] / count,
      g: binSumG[bin] / count,
      b: binSumB[bin] / count,
    });
  }

  return {
    dominantColorCount: mergeDominantColorBins(significantBins),
    smoothRatio: smoothCount / Math.max(1, evaluatedCount),
  };
}

function buildClusterMapFromRegions(
  localRegionMap: Int32Array,
  regions: Region[],
  palette: PaletteColor[],
  activeMask: Uint8Array
): Int32Array {
  const total = localRegionMap.length;
  const colorIdToCluster = new Map<number, number>();
  for (let i = 0; i < palette.length; i++) {
    colorIdToCluster.set(palette[i].id, i);
  }

  let maxRegionId = 0;
  for (let i = 0; i < regions.length; i++) {
    if (regions[i].id > maxRegionId) maxRegionId = regions[i].id;
  }
  const regionIdToCluster = new Int32Array(maxRegionId + 1);
  regionIdToCluster.fill(-1);
  for (let i = 0; i < regions.length; i++) {
    const cIdx = colorIdToCluster.get(regions[i].colorId);
    regionIdToCluster[regions[i].id] = cIdx !== undefined ? cIdx : 0;
  }

  const pixelClusters = new Int32Array(total);
  pixelClusters.fill(-1);
  for (let i = 0; i < total; i++) {
    if (activeMask[i] !== 1) continue;
    const rid = localRegionMap[i];
    if (rid > 0 && rid <= maxRegionId && regionIdToCluster[rid] >= 0) {
      pixelClusters[i] = regionIdToCluster[rid];
    } else {
      pixelClusters[i] = 0;
    }
  }
  return pixelClusters;
}

function remapClusterColorIdsToPalette(regions: Region[], palette: PaletteColor[]): void {
  for (let i = 0; i < regions.length; i++) {
    const palEntry = palette[regions[i].colorId - 1];
    if (palEntry) {
      regions[i].colorId = palEntry.id;
    }
  }
}

function hasAdjacentSameColorRegions(
  regionMap: Int32Array,
  regions: Region[],
  width: number,
  height: number
): boolean {
  if (regions.length <= 1) return false;
  let maxId = 0;
  for (let i = 0; i < regions.length; i++) {
    if (regions[i].id > maxId) maxId = regions[i].id;
  }
  const colorByRegionId = new Int32Array(maxId + 1);
  for (let i = 0; i < regions.length; i++) {
    colorByRegionId[regions[i].id] = regions[i].colorId;
  }
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const r1 = regionMap[idx];
      if (r1 <= 0) continue;
      const c1 = colorByRegionId[r1];
      if (x < width - 1) {
        const r2 = regionMap[idx + 1];
        if (r2 > 0 && r2 !== r1 && colorByRegionId[r2] === c1) return true;
      }
      if (y < height - 1) {
        const r3 = regionMap[idx + width];
        if (r3 > 0 && r3 !== r1 && colorByRegionId[r3] === c1) return true;
      }
    }
  }
  return false;
}

export interface ConsolidateHarmonizedParams {
  localRegionMap: Int32Array;
  regions: Region[];
  palette: PaletteColor[];
  width: number;
  height: number;
  activeMask: Uint8Array;
  maskedCount: number;
  minRegionArea: number;
  maxRegions: number;
  lineHandling: LineHandlingMode;
}

/**
 * Post-harmonization consolidation pass for Infinite Zoom sub-regions:
 *  1. Re-traces true 4-connected components by harmonized palette colorId, fusing adjacent
 *     regions that snapped to the same swatch and isolating pinched shards left by line alignment.
 *  2. Enforces `minRegionArea` strictly AFTER line alignment and palette harmonization.
 *  3. Dissolves razor-thin anti-aliased edge/outline slivers on high-res patches while
 *     preserving compact features (eye highlights, nostrils, petals) and unified-black outlines.
 */
export function consolidateHarmonizedSubRegions(params: ConsolidateHarmonizedParams): {
  localRegionMap: Int32Array;
  regions: Region[];
} {
  const {
    localRegionMap,
    regions,
    palette,
    width,
    height,
    activeMask,
    maskedCount,
    minRegionArea,
    maxRegions,
    lineHandling,
  } = params;

  if (regions.length <= 1 || palette.length === 0 || maskedCount <= 0) {
    return { localRegionMap, regions };
  }

  const sliverRatio =
    lineHandling === 'UNIFIED_BLACK_REGION'
      ? SMALL_MASK_SLIVER_RATIO
      : maskedCount >= HIGH_RES_MASK_THRESHOLD
        ? HIGH_RES_SLIVER_RATIO
        : SMALL_MASK_SLIVER_RATIO;

  const initialClusters = buildClusterMapFromRegions(localRegionMap, regions, palette, activeMask);
  let consolidated = RegionSegmenter.segment(
    width,
    height,
    palette,
    initialClusters,
    minRegionArea,
    8,
    sliverRatio,
    undefined,
    'ABSORB_LINES',
    undefined,
    maxRegions,
    undefined,
    undefined,
    activeMask
  );
  remapClusterColorIdsToPalette(consolidated.regions, palette);

  // If dissolving slivers brought two regions of the same palette color into contact, fuse them cleanly.
  if (hasAdjacentSameColorRegions(consolidated.regionMap, consolidated.regions, width, height)) {
    const fuseClusters = buildClusterMapFromRegions(
      consolidated.regionMap,
      consolidated.regions,
      palette,
      activeMask
    );
    consolidated = RegionSegmenter.segment(
      width,
      height,
      palette,
      fuseClusters,
      minRegionArea,
      4,
      0,
      undefined,
      'ABSORB_LINES',
      undefined,
      maxRegions,
      undefined,
      undefined,
      activeMask
    );
    remapClusterColorIdsToPalette(consolidated.regions, palette);
  }

  return {
    localRegionMap: consolidated.regionMap,
    regions: consolidated.regions,
  };
}
