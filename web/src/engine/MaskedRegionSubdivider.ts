import {
  DEFAULT_GENERATOR_CONFIG,
  GeneratorConfig,
  PaletteColor,
  Region,
} from '../types';
import { ColorQuantizer } from './ColorQuantizer';
import { AutoPuzzleGenerator } from './PuzzleGenerator';
import {
  consolidateHarmonizedSubRegions,
  estimateInteriorDominantColors,
} from './maskedSubdivisionConsolidator';
import { MAX_PUZZLE_PIXELS } from './UnifiedPuzzleLayers';
import {
  DEFAULT_MAX_NEW_SWATCHES,
  DEFAULT_REUSE_DELTA_E,
  DEFAULT_ZOOM_IN_TARGET_REGIONS,
  MAX_SUBDIVIDE_TARGET_REGIONS,
  MAX_TOTAL_PALETTE_SWATCHES,
  type MaskedSubdivisionResult,
  type SubdivideMaskedRegionParams,
  type SubdivisionBbox,
  buildOutpaintBorderMask,
  embedNestedDetailLayerIntoPuzzle,
  mergePreservingBasePalette,
  wrapPuzzleWithOuterBorderLayer,
  type EmbedNestedDetailLayerParams,
  type EmbedNestedDetailLayerResult,
  type WrapPuzzleWithOuterBorderParams,
  type WrapPuzzleWithOuterBorderResult,
} from './MaskedLayerComposer';

export {
  DEFAULT_MAX_NEW_SWATCHES,
  DEFAULT_REUSE_DELTA_E,
  DEFAULT_ZOOM_IN_TARGET_REGIONS,
  MAX_SUBDIVIDE_TARGET_REGIONS,
  MAX_TOTAL_PALETTE_SWATCHES,
  type MaskedSubdivisionResult,
  type SubdivideMaskedRegionParams,
  type SubdivisionBbox,
  buildOutpaintBorderMask,
  embedNestedDetailLayerIntoPuzzle,
  mergePreservingBasePalette,
  wrapPuzzleWithOuterBorderLayer,
  type EmbedNestedDetailLayerParams,
  type EmbedNestedDetailLayerResult,
  type WrapPuzzleWithOuterBorderParams,
  type WrapPuzzleWithOuterBorderResult,
};

export function createPaletteColor(id: number, r: number, g: number, b: number): PaletteColor {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  const lum = 0.299 * cr + 0.587 * cg + 0.114 * cb;
  const hex = `#${((1 << 24) | (cr << 16) | (cg << 8) | cb).toString(16).slice(1).toUpperCase()}`;
  const argb = ((0xff << 24) | (cr << 16) | (cg << 8) | cb) >>> 0;
  return { id, hex, isLight: lum > 140, argb, r: cr, g: cg, b: cb };
}

function buildLocalRegionAdjacency(
  localRegionMap: Int32Array,
  width: number,
  height: number
): Map<number, Set<number>> {
  const adj = new Map<number, Set<number>>();
  const addEdge = (a: number, b: number) => {
    let setA = adj.get(a);
    if (!setA) {
      setA = new Set<number>();
      adj.set(a, setA);
    }
    setA.add(b);
    let setB = adj.get(b);
    if (!setB) {
      setB = new Set<number>();
      adj.set(b, setB);
    }
    setB.add(a);
  };

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const rid = localRegionMap[idx];
      if (rid <= 0) continue;
      if (x < width - 1) {
        const right = localRegionMap[idx + 1];
        if (right > 0 && right !== rid) addEdge(rid, right);
      }
      if (y < height - 1) {
        const down = localRegionMap[idx + width];
        if (down > 0 && down !== rid) addEdge(rid, down);
      }
    }
  }
  return adj;
}

export function assignFreeColorIds(
  regions: Region[],
  localRegionMap: Int32Array,
  width: number,
  height: number,
  existingPalette: PaletteColor[],
  reserveLastInkSwatch: boolean = false
): { palette: PaletteColor[]; addedSwatches: PaletteColor[] } {
  const palette = existingPalette.map((c) => ({ ...c }));
  const usable =
    reserveLastInkSwatch && palette.length > 1 ? palette.slice(0, palette.length - 1) : palette;
  if (usable.length === 0) {
    for (let i = 0; i < regions.length; i++) {
      regions[i].colorId = 1;
    }
    return { palette, addedSwatches: [] };
  }

  const candidateIds = usable.map((s) => s.id);
  const usage = new Map<number, number>();
  for (const cid of candidateIds) usage.set(cid, 0);

  const adj = buildLocalRegionAdjacency(localRegionMap, width, height);
  const assignedByRegionId = new Map<number, number>();

  for (let i = 0; i < regions.length; i++) {
    const reg = regions[i];
    const usedByNeighbors = new Set<number>();
    const neighbors = adj.get(reg.id);
    if (neighbors) {
      for (const nId of neighbors) {
        const nColor = assignedByRegionId.get(nId);
        if (nColor !== undefined) usedByNeighbors.add(nColor);
      }
    }
    let chosen = candidateIds[i % candidateIds.length];
    let bestUse = Number.MAX_SAFE_INTEGER;
    for (let c = 0; c < candidateIds.length; c++) {
      const cid = candidateIds[c];
      if (usedByNeighbors.has(cid)) continue;
      const count = usage.get(cid) ?? 0;
      if (count < bestUse) {
        bestUse = count;
        chosen = cid;
      }
    }
    reg.colorId = chosen;
    assignedByRegionId.set(reg.id, chosen);
    usage.set(chosen, (usage.get(chosen) ?? 0) + 1);
  }

  return { palette, addedSwatches: [] };
}

interface UnmatchedRegionColor {
  regionIdx: number;
  r: number;
  g: number;
  b: number;
  weight: number;
}

function findClosestPaletteSwatch(
  r: number,
  g: number,
  b: number,
  palette: PaletteColor[]
): { id: number; distSq: number } {
  let bestId = palette[0].id;
  let bestDistSq = ColorQuantizer.perceptualDistanceSq(r, g, b, palette[0].r, palette[0].g, palette[0].b);
  for (let i = 1; i < palette.length; i++) {
    const p = palette[i];
    const d = ColorQuantizer.perceptualDistanceSq(r, g, b, p.r, p.g, p.b);
    if (d < bestDistSq) {
      bestDistSq = d;
      bestId = p.id;
    }
  }
  return { id: bestId, distSq: bestDistSq };
}

function clusterUnmatchedColors(
  unmatched: UnmatchedRegionColor[],
  maxClusters: number,
  reuseDeltaE: number
): Array<{ r: number; g: number; b: number }> {
  const kLimit = Math.min(maxClusters, unmatched.length);
  if (kLimit <= 0) return [];

  let seed0 = 0;
  for (let i = 1; i < unmatched.length; i++) {
    if (unmatched[i].weight > unmatched[seed0].weight) {
      seed0 = i;
    }
  }
  const seeds: Array<{ r: number; g: number; b: number }> = [
    { r: unmatched[seed0].r, g: unmatched[seed0].g, b: unmatched[seed0].b },
  ];
  const minSepSq = Math.pow(Math.max(1, reuseDeltaE * 0.5), 2);

  while (seeds.length < kLimit) {
    let farthestIdx = -1;
    let farthestDistSq = -1;
    for (let i = 0; i < unmatched.length; i++) {
      const u = unmatched[i];
      let nearestSq = Number.MAX_VALUE;
      for (let s = 0; s < seeds.length; s++) {
        const d = ColorQuantizer.perceptualDistanceSq(u.r, u.g, u.b, seeds[s].r, seeds[s].g, seeds[s].b);
        if (d < nearestSq) nearestSq = d;
      }
      if (nearestSq > farthestDistSq) {
        farthestDistSq = nearestSq;
        farthestIdx = i;
      }
    }
    if (farthestIdx < 0 || farthestDistSq <= minSepSq) break;
    seeds.push({
      r: unmatched[farthestIdx].r,
      g: unmatched[farthestIdx].g,
      b: unmatched[farthestIdx].b,
    });
  }

  const k = seeds.length;
  for (let pass = 0; pass < 6; pass++) {
    const sumR = new Float64Array(k);
    const sumG = new Float64Array(k);
    const sumB = new Float64Array(k);
    const sumW = new Float64Array(k);
    for (let i = 0; i < unmatched.length; i++) {
      const u = unmatched[i];
      let bestC = 0;
      let bestD = ColorQuantizer.perceptualDistanceSq(u.r, u.g, u.b, seeds[0].r, seeds[0].g, seeds[0].b);
      for (let c = 1; c < k; c++) {
        const d = ColorQuantizer.perceptualDistanceSq(u.r, u.g, u.b, seeds[c].r, seeds[c].g, seeds[c].b);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      sumR[bestC] += u.r * u.weight;
      sumG[bestC] += u.g * u.weight;
      sumB[bestC] += u.b * u.weight;
      sumW[bestC] += u.weight;
    }
    for (let c = 0; c < k; c++) {
      if (sumW[c] > 0) {
        seeds[c].r = sumR[c] / sumW[c];
        seeds[c].g = sumG[c] / sumW[c];
        seeds[c].b = sumB[c] / sumW[c];
      }
    }
  }
  return seeds;
}

function sanitizeFiniteNumber(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function isSwatchDuplicateOrClose(
  candidate: PaletteColor,
  finalPalette: PaletteColor[],
  reuseThresholdSq: number
): boolean {
  if (finalPalette.length === 0) return false;
  const closest = findClosestPaletteSwatch(
    candidate.r,
    candidate.g,
    candidate.b,
    finalPalette
  );
  if (closest.distSq <= reuseThresholdSq) return true;
  for (let j = 0; j < finalPalette.length; j++) {
    const p = finalPalette[j];
    if (p.r === candidate.r && p.g === candidate.g && p.b === candidate.b) {
      return true;
    }
  }
  return false;
}

function pruneUnusedAddedSwatches(
  regions: Region[],
  existingPalette: PaletteColor[],
  finalPalette: PaletteColor[],
  addedSwatches: PaletteColor[]
): { palette: PaletteColor[]; addedSwatches: PaletteColor[] } {
  if (addedSwatches.length === 0) {
    return { palette: finalPalette, addedSwatches };
  }
  const usedIds = new Set<number>();
  for (let i = 0; i < regions.length; i++) {
    usedIds.add(regions[i].colorId);
  }
  const keptAdded = addedSwatches.filter((s) => usedIds.has(s.id));
  if (keptAdded.length === addedSwatches.length) {
    return { palette: finalPalette, addedSwatches };
  }
  const baseLen = existingPalette.length;
  const baseMaxId = existingPalette.reduce((m, c) => Math.max(m, c.id), 0);
  const idRemap = new Map<number, number>();
  const remappedAdded: PaletteColor[] = [];
  let remappedNextId = baseMaxId;
  for (let i = 0; i < keptAdded.length; i++) {
    const oldSwatch = keptAdded[i];
    const newId = ++remappedNextId;
    idRemap.set(oldSwatch.id, newId);
    remappedAdded.push({ ...oldSwatch, id: newId });
  }
  for (let i = 0; i < regions.length; i++) {
    const mapped = idRemap.get(regions[i].colorId);
    if (mapped !== undefined) {
      regions[i].colorId = mapped;
    }
  }
  return {
    palette: [...finalPalette.slice(0, baseLen), ...remappedAdded],
    addedSwatches: remappedAdded,
  };
}

function assignHarmoniousPaletteColors(
  regions: Region[],
  rgbaData: Uint8ClampedArray,
  existingPalette: PaletteColor[],
  maxNewSwatches: number,
  reuseDeltaE: number
): { palette: PaletteColor[]; addedSwatches: PaletteColor[] } {
  const finalPalette = existingPalette.map((c) => ({ ...c }));
  let nextPaletteId = existingPalette.reduce((m, c) => Math.max(m, c.id), 0);
  const safeMaxNewSwatches = Math.max(
    0,
    Math.floor(sanitizeFiniteNumber(maxNewSwatches, DEFAULT_MAX_NEW_SWATCHES))
  );
  const safeReuseDeltaE = Math.max(0, sanitizeFiniteNumber(reuseDeltaE, DEFAULT_REUSE_DELTA_E));
  const remainingSlots = Math.max(0, MAX_TOTAL_PALETTE_SWATCHES - existingPalette.length);
  let allowedNew = Math.min(safeMaxNewSwatches, remainingSlots);
  if (existingPalette.length === 0 && allowedNew === 0) {
    allowedNew = 1;
  }

  const unmatched: UnmatchedRegionColor[] = [];
  const reuseThresholdSq = safeReuseDeltaE * safeReuseDeltaE;

  for (let i = 0; i < regions.length; i++) {
    const reg = regions[i];
    let sR = 0;
    let sG = 0;
    let sB = 0;
    for (let p = 0; p < reg.pixels.length; p++) {
      const off = reg.pixels[p] * 4;
      sR += rgbaData[off];
      sG += rgbaData[off + 1];
      sB += rgbaData[off + 2];
    }
    const meanR = sR / Math.max(1, reg.pixels.length);
    const meanG = sG / Math.max(1, reg.pixels.length);
    const meanB = sB / Math.max(1, reg.pixels.length);

    if (existingPalette.length > 0) {
      const match = findClosestPaletteSwatch(meanR, meanG, meanB, existingPalette);
      if (match.distSq <= reuseThresholdSq) {
        reg.colorId = match.id;
        continue;
      }
    }
    unmatched.push({ regionIdx: i, r: meanR, g: meanG, b: meanB, weight: reg.area });
  }

  const addedSwatches: PaletteColor[] = [];
  if (unmatched.length > 0 && allowedNew > 0) {
    const accents = clusterUnmatchedColors(unmatched, allowedNew, safeReuseDeltaE);
    for (let i = 0; i < accents.length; i++) {
      const candidate = createPaletteColor(
        nextPaletteId + 1,
        accents[i].r,
        accents[i].g,
        accents[i].b
      );
      if (isSwatchDuplicateOrClose(candidate, finalPalette, reuseThresholdSq)) continue;
      nextPaletteId += 1;
      addedSwatches.push(candidate);
      finalPalette.push(candidate);
    }
  }

  if (unmatched.length > 0 && finalPalette.length > 0) {
    for (let i = 0; i < unmatched.length; i++) {
      const u = unmatched[i];
      regions[u.regionIdx].colorId = findClosestPaletteSwatch(u.r, u.g, u.b, finalPalette).id;
    }
  }

  return pruneUnusedAddedSwatches(regions, existingPalette, finalPalette, addedSwatches);
}

function prepareMaskedSubdivisionBuffers(
  rgbaData: Uint8ClampedArray,
  cropWidth: number,
  cropHeight: number,
  cropMask: Uint8Array
): {
  safeWidth: number;
  safeHeight: number;
  maskedCount: number;
  activeMask: Uint8Array;
  effectiveRgba: Uint8ClampedArray;
} {
  const safeWidth = Number.isSafeInteger(cropWidth) && cropWidth > 0 ? cropWidth : 0;
  const safeHeight = Number.isSafeInteger(cropHeight) && cropHeight > 0 ? cropHeight : 0;
  const total = safeWidth * safeHeight;
  if (
    safeWidth === 0 ||
    safeHeight === 0 ||
    !Number.isSafeInteger(total) ||
    total > MAX_PUZZLE_PIXELS
  ) {
    return {
      safeWidth: 0,
      safeHeight: 0,
      maskedCount: 0,
      activeMask: new Uint8Array(0),
      effectiveRgba: rgbaData,
    };
  }
  const limit = Math.min(total, cropMask.length, Math.floor(rgbaData.length / 4));
  let maskedCount = 0;
  for (let i = 0; i < limit; i++) {
    if (cropMask[i] === 1) maskedCount++;
  }
  if (maskedCount === 0) {
    return {
      safeWidth,
      safeHeight,
      maskedCount: 0,
      activeMask: new Uint8Array(total),
      effectiveRgba: rgbaData,
    };
  }
  if (cropMask.length === total && rgbaData.length >= total * 4) {
    return { safeWidth, safeHeight, maskedCount, activeMask: cropMask, effectiveRgba: rgbaData };
  }

  const activeMask = new Uint8Array(total);
  for (let i = 0; i < limit; i++) {
    if (cropMask[i] === 1) activeMask[i] = 1;
  }
  const effectiveRgba = new Uint8ClampedArray(total * 4);
  effectiveRgba.set(rgbaData.subarray(0, Math.min(rgbaData.length, total * 4)));
  return { safeWidth, safeHeight, maskedCount, activeMask, effectiveRgba };
}

function buildSubdivisionGeneratorConfig(
  effectiveRgba: Uint8ClampedArray,
  activeMask: Uint8Array,
  cropWidth: number,
  cropHeight: number,
  maskedCount: number,
  targetSubRegions: number,
  minRegionArea: number,
  rawConfig?: Partial<GeneratorConfig>
): GeneratorConfig {
  const cfg =
    rawConfig && typeof rawConfig === 'object' && !Array.isArray(rawConfig)
      ? rawConfig
      : undefined;
  const rawDesiredK =
    targetSubRegions <= 1
      ? 1
      : Math.min(
          24,
          Math.max(2, Math.min(targetSubRegions, Math.ceil(targetSubRegions * 0.75) + 1))
        );
  const areaLimitedK = Math.max(
    1,
    Math.min(maskedCount, Math.floor(maskedCount / minRegionArea) || 1)
  );
  const requestedColorCount =
    cfg && typeof cfg.colorCount === 'number' && Number.isFinite(cfg.colorCount)
      ? Math.max(1, Math.min(64, Math.floor(cfg.colorCount)))
      : rawDesiredK;
  let effectiveColorCount = Math.max(1, Math.min(requestedColorCount, areaLimitedK));
  let paletteDetail: GeneratorConfig['paletteDetail'] =
    cfg?.paletteDetail && cfg.paletteDetail !== 'CUSTOM' ? cfg.paletteDetail : 'CUSTOM';

  // On flat/cel line art, avoid forcing 12..24 K-Means clusters onto a 4..6 color patch
  // (which otherwise invents fake clusters along anti-aliased ink/outline transitions).
  if (cfg?.paletteDetail !== 'CUSTOM' && maskedCount >= 4096 && effectiveColorCount > 2) {
    const complexity = estimateInteriorDominantColors(
      effectiveRgba,
      cropWidth,
      cropHeight,
      activeMask,
      maskedCount
    );
    if (complexity.dominantColorCount > 0 && complexity.smoothRatio >= 0.45) {
      const interiorCap = Math.max(2, complexity.dominantColorCount + 2);
      if (interiorCap < effectiveColorCount) {
        effectiveColorCount = interiorCap;
        paletteDetail = 'CUSTOM';
      }
    }
  }

  return {
    algorithm: cfg?.algorithm ?? DEFAULT_GENERATOR_CONFIG.algorithm,
    lineHandling: cfg?.lineHandling ?? DEFAULT_GENERATOR_CONFIG.lineHandling,
    imageType: cfg?.imageType ?? DEFAULT_GENERATOR_CONFIG.imageType,
    paletteDetail,
    colorCount: effectiveColorCount,
    minRegionArea,
    maxRegions: targetSubRegions,
    resolution: Math.max(cropWidth, cropHeight),
    smoothingPasses: Math.max(
      0,
      Math.floor(
        sanitizeFiniteNumber(cfg?.smoothingPasses, DEFAULT_GENERATOR_CONFIG.smoothingPasses)
      )
    ),
    // Always keep isFreeColor: false inside the shared generator so K-Means++, colored-ink
    // ridges, and user-chosen strategies run faithfully; Free Colour graph coloring runs below.
    isFreeColor: false,
  };
}

export function subdivideMaskedRegion(
  params: SubdivideMaskedRegionParams
): MaskedSubdivisionResult {
  const {
    rgbaData,
    cropWidth,
    cropHeight,
    cropMask,
    existingPalette,
    isFreeColor = false,
    generatorConfig,
    onProgress,
  } = params;

  const { safeWidth, safeHeight, maskedCount, activeMask, effectiveRgba } =
    prepareMaskedSubdivisionBuffers(rgbaData, cropWidth, cropHeight, cropMask);
  if (maskedCount === 0) {
    onProgress?.(1.0, 'No masked pixels to subdivide.');
    return {
      width: safeWidth,
      height: safeHeight,
      localRegionMap: new Int32Array(safeWidth * safeHeight),
      regions: [],
      palette: existingPalette.map((c) => ({ ...c })),
      addedSwatches: [],
    };
  }

  onProgress?.(0.1, 'Preparing masked detail region...');

  const targetSubRegions = Math.max(
    1,
    Math.min(
      MAX_SUBDIVIDE_TARGET_REGIONS,
      Math.floor(sanitizeFiniteNumber(params.targetSubRegions, DEFAULT_ZOOM_IN_TARGET_REGIONS))
    )
  );
  const minRegionArea = Math.max(1, Math.floor(sanitizeFiniteNumber(params.minRegionArea, 24)));
  const maxNewSwatches = Math.max(
    0,
    Math.floor(sanitizeFiniteNumber(params.maxNewSwatches, DEFAULT_MAX_NEW_SWATCHES))
  );
  const reuseDeltaE = Math.max(0, sanitizeFiniteNumber(params.reuseDeltaE, DEFAULT_REUSE_DELTA_E));

  const effectiveConfig = buildSubdivisionGeneratorConfig(
    effectiveRgba,
    activeMask,
    safeWidth,
    safeHeight,
    maskedCount,
    targetSubRegions,
    minRegionArea,
    generatorConfig
  );

  const mappedProgress = onProgress
    ? (p: number, status: string) => {
        const clamped = Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0;
        onProgress(0.12 + clamped * 0.78, status);
      }
    : undefined;

  const generated = new AutoPuzzleGenerator().generateFromRgba(
    effectiveRgba,
    safeWidth,
    safeHeight,
    effectiveConfig,
    mappedProgress,
    false,
    activeMask
  );

  onProgress?.(0.94, 'Harmonizing sub-region palette...');
  const initialColors = isFreeColor
    ? assignFreeColorIds(
        generated.regions,
        generated.regionMap,
        safeWidth,
        safeHeight,
        existingPalette,
        false
      )
    : assignHarmoniousPaletteColors(
        generated.regions,
        effectiveRgba,
        existingPalette,
        maxNewSwatches,
        reuseDeltaE
      );

  let finalRegionMap = generated.regionMap;
  let finalRegions = generated.regions;
  let finalPalette = initialColors.palette;
  let finalAddedSwatches = initialColors.addedSwatches;

  if (!isFreeColor && finalRegions.length > 1 && finalPalette.length > 0) {
    const consolidated = consolidateHarmonizedSubRegions({
      localRegionMap: finalRegionMap,
      regions: finalRegions,
      palette: finalPalette,
      width: safeWidth,
      height: safeHeight,
      activeMask,
      maskedCount,
      minRegionArea,
      maxRegions: targetSubRegions,
      lineHandling: effectiveConfig.lineHandling || 'ABSORB_LINES',
    });
    finalRegionMap = consolidated.localRegionMap;
    finalRegions = consolidated.regions;
    const pruned = pruneUnusedAddedSwatches(
      finalRegions,
      existingPalette,
      finalPalette,
      finalAddedSwatches
    );
    finalPalette = pruned.palette;
    finalAddedSwatches = pruned.addedSwatches;
  }

  onProgress?.(1.0, `Subdivided into ${finalRegions.length} detail regions.`);
  return {
    width: safeWidth,
    height: safeHeight,
    localRegionMap: finalRegionMap,
    regions: finalRegions,
    palette: finalPalette,
    addedSwatches: finalAddedSwatches,
  };
}
