# Capy Vector Color-by-Number -- Puzzle Generation Engine (`PUZZLE.md`)

This document provides the complete technical reference for Capy's adaptive multi-strategy vector quantization and region segmentation engine in [`web/src/engine/`](./web/src/engine/).

**Related Guides**: [`README.md`](./README.md) | [`ROADMAP.md`](./ROADMAP.md) | [`DEV.md`](./DEV.md) | [`AGENTS.md`](./AGENTS.md) | [`WEB.md`](./WEB.md) | [`APP.md`](./APP.md) | [`CLOUD.md`](./CLOUD.md) | [`TESTING.md`](./TESTING.md) | [`CHANGELOG.md`](./CHANGELOG.md)

**Table of Contents**:
1. [Architectural Overview](#1-architectural-overview)
2. [Available Generation Algorithms](#2-available-generation-algorithms)
3. [Black Border & Outline Handling Modes](#3-black-border--outline-handling-modes)
4. [Mathematical Foundations](#4-mathematical-foundations)
5. [Web Worker Execution & 6-Stage Pipeline Telemetry](#5-web-worker-execution--6-stage-pipeline-telemetry)
6. [Configuration Reference (`GeneratorConfig`)](#6-configuration-reference-generatorconfig)

---

## 1. Architectural Overview

Traditional paint-by-numbers algorithms rely on naive color quantization (such as uniform octree or basic K-Means) followed by simple 4-connected flood fills. When applied to real-world artwork with drawn ink outlines or photographic textures, naive approaches suffer from severe visual defects:

* **Line Art Fragmentation**: Anti-aliased black outlines get fractured into random color clusters or smudged into adjacent regions.
* **Border Bleed**: Region boundaries zig-zag haphazardly across black lines instead of following the drawn strokes.
* **Jagged Pixel Staircases & Sliver Regions**: High-frequency gradient noise produces hundreds of 1-pixel slivers and spiderweb tendrils.
* **Centroid Occlusion**: Numbers are placed at bounding box centers rather than the deepest interior point of concave regions.

Capy solves these challenges using a **strategy-pattern pipeline** with dedicated computer-vision extractors:

```mermaid
flowchart TD
  Source["Source Canvas (HTML5 / Android Bitmap)"] --> LineExt["LineArtExtractor (Luminance & Sobel Gradient Analysis)"]
  LineExt --> LineMask["Binary Ink Line Mask M_line(x, y)"]
  Source --> Dispatcher["Strategy Dispatcher (Auto / Line Art / Painterly / Posterized / Mosaic)"]
  Dispatcher --> PreFilter["1. Pre-Filtering (Kuwahara / Median / Cel-Smoothing)"]
  PreFilter --> Quantizer["2. Perceptual Red-Mean K-Means++ Color Quantization"]
  Quantizer --> Segmenter["3. Line-Aware & Cell-Partitioned Region Segmentation"]
  LineMask --> Segmenter
  Segmenter --> LineHandling["Line Art Handling (Absorb to Centerline vs. Unified Black Region)"]
  LineHandling --> Centroid["Interior Centroid Placement (Pole of Inaccessibility BFS)"]
  Centroid --> Output["Emits PuzzleData (Palette, Regions, RegionMap, BorderMap)"]
```

---

## 2. Available Generation Algorithms

Capy provides 5 distinct segmentation algorithms in [`PuzzleGenerator.ts`](./web/src/engine/PuzzleGenerator.ts) tailored for different visual styles:

### 1. `AUTO` -- Adaptive Multi-Strategy Classifier
* **Best for**: General use, automated pipelines, mixed artwork galleries.
* **How it works**:
  1. Samples a downscaled proxy (`<= 512px` longest edge) of the source artwork so classification executes in milliseconds even on 4K photos.
  2. Analyzes continuous ink line presence via [`LineArtExtractor.ts`](./web/src/engine/LineArtExtractor.ts).
  3. Evaluates local vs. global variance ratio ($\text{Var}_{\text{local}} / \text{Var}_{\text{global}}$) and color cluster diversity via [`ImageAnalyzer.ts`](./web/src/engine/ImageAnalyzer.ts).
  4. Automatically delegates to `LINE_ART` for drawings/cartoons/coloring pages, `PAINTERLY` for photos, or `POSTERIZED` for flat vector graphics.

---

### 2. `LINE_ART` -- Contour & Ink Line Art Tracer
* **Best for**: Drawings, manga, cartoons, coloring book pages, comic art, and vector illustrations with black outlines.
* **Key Innovation**:
  * Extracts the crisp line mask $M_{\text{line}}$ directly from raw unblurred pixels before any spatial filtering, including 4-axis tangent-guarded bilateral colored-ink dark-ridge detection ($L \le 115$, contrast $\ge 32$) with Chebyshev core-erosion/dilation thickness suppression (preventing rim halos on thick dark patches and photo false positives while preserving Pass-2 medial-axis symmetry) and optional `activeMask?: Uint8Array` scoping in [`LineArtExtractor.ts`](./web/src/engine/LineArtExtractor.ts).
  * Treats drawn outlines as rigid barrier walls during interior cel clustering, preventing colors from bleeding across lines.
  * Symmetrically expands regions into black borders using a multi-source watershed distance transform so region borders align with the exact centerline of the artwork's ink lines.

---

### 3. `PAINTERLY` -- Edge-Preserving Kuwahara Cel-Shading
* **Best for**: Photographs, realistic oil/acrylic paintings, landscapes, and portraits.
* **Key Innovation**:
  * Evaluates variance across 4 overlapping quadrants in a $5\times 5$ window ($R=2$).
  * Assigns the mean color of the quadrant with the minimum variance:
    $$Q^* = \arg\min_{i \in \{1,2,3,4\}} \sigma_i^2$$
  * Flattens micro-textures (fur, grass, skin pores) into smooth, painterly cel patches while keeping silhouette edges razor-sharp.
  * Employs two-stage circular majority smoothing (`deltaE <= 50` hue guard in [`ColorQuantizer.ts`](./web/src/engine/ColorQuantizer.ts)) to eliminate 1-pixel pinch necks without smudging contrasting features.

---

### 4. `POSTERIZED` -- High-Precision Geometric Posterization
* **Best for**: Logos, typography, graphic art, pop art, and high-contrast illustrations.
* **Key Innovation**:
  * Uses $3\times 3$ median filtering to remove raster noise without rounding angular corners.
  * Runs deterministic K-Means++ (`0xca91ba7a` seed) with strict centroid convergence and minimal spatial blur, preserving geometric shapes and flat color transitions.

---

### 5. `MOSAIC_CEL` -- Cellular Superpixel Tessellation
* **Best for**: Stained-glass artwork, geometric mosaics, and relaxing casual puzzles.
* **Key Innovation**:
  * Seeds a deterministic uniform spatial grid (`halfStep + gy * step`) across the canvas and refines superpixel cells against their local neighborhood using a combined spatial-perceptual distance metric (SLIC-style superpixels):
    $$D(p, S_i) = \|x_p - x_{S_i}\|^2 + \|y_p - y_{S_i}\|^2 + w_c \Delta E_{\text{color}}(p, S_i)$$
  * Assigns each superpixel cell its dominant perceptual palette cluster and passes the resulting `cellPartitionMap` into [`RegionSegmenter.ts`](./web/src/engine/RegionSegmenter.ts) so adjacent stained-glass tiles of the same palette color remain distinct, convex regions rather than coalescing into flat blobs.

---

## 3. Black Border & Outline Handling Modes

When generating puzzles from artwork with black outlines, users can choose between two modes:

### Mode A: `ABSORB_LINES` (Boundaries Follow Artwork Lines)
* **Objective**: Region boundaries accurately follow the lines from the artwork with zero gaps.
* **Implementation**:
  1. Non-line pixels are clustered and segmented strictly within the boundaries of the black strokes.
  2. A multi-source Breadth-First Search (watershed distance transform) is initialized at all boundary pixels touching the line mask.
  3. Colored regions expand outwards into the black line pixels simultaneously.
  4. Where two opposing color regions meet inside the stroke, expansion halts.
  5. **Result**: The final vector boundary runs down the medial axis (centerline) of the artwork's line, giving 100% spatial coverage.

### Mode B: `UNIFIED_BLACK_REGION` (Continuous Black Outline Region)
* **Objective**: The black outlines themselves form playable line-art region(s).
* **Implementation**:
  1. Continuous line strokes ($L \le 55$ or high local edge contrast) are grouped into dedicated ink regions.
  2. The palette allocates a dedicated dark ink swatch (`#111827` or `#000000`).
  3. Players can color the black outline network directly, mirroring traditional comic inking.

---

## 4. Mathematical Foundations

### 4.1 Perceptual Color Distance (Red-Mean Metric)
Standard Euclidean distance in RGB space fails to match human vision. Capy uses the Red-Mean perceptual approximation ($\Delta E$) in [`ColorQuantizer.ts`](./web/src/engine/ColorQuantizer.ts):

$$\bar{r} = \frac{R_1 + R_2}{2}$$
$$\Delta R = R_1 - R_2, \quad \Delta G = G_1 - G_2, \quad \Delta B = B_1 - B_2$$
$$\Delta E^2 = \left(2 + \frac{\bar{r}}{256}\right)\Delta R^2 + 4\Delta G^2 + \left(2 + \frac{255 - \bar{r}}{256}\right)\Delta B^2$$

This closely approximates CIE Lab $\Delta E_{76}$ while executing in pure integer/float arithmetic with zero heap allocations in inner loops.

### 4.2 Perimeter-to-Area Sliver & Filament Prevention
To prevent narrow, 1-pixel serpentine filaments and jagged staircases along gradients, [`RegionSegmenter.ts`](./web/src/engine/RegionSegmenter.ts) evaluates the 4-connected boundary perimeter-to-area ratio ($P / A$) on candidate small/medium regions ($A \le \max(4 \cdot A_{\min}, 160)$):

$$\frac{P}{A} > \tau_{\text{ratio}}$$

* Strategy thresholds (`maxPerimeterToAreaRatio`): `1.8` for `PAINTERLY`, `2.0` for `LINE_ART` and `POSTERIZED`, and `2.2` for `MOSAIC_CEL`.
* Any region below `minRegionArea` (`AutoPuzzleGenerator` honors explicit `config.minRegionArea >= 12`), exceeding `maxPerimeterToAreaRatio`, or pruned to satisfy `maxRegions` is merged cleanly into its most harmonious neighboring region in Disjoint-Set Union-Find root tracking, using an $O(R \log R)$ `Int32Array` binary min-heap keyed by `(area, rootId)` with `isolatedRoots` tracking in Phase 2 so `maxRegions` (including `<= 2000` Max Detail caps on intricate artwork) is strictly satisfied without merge-count truncation.
* Optional `activeMask?: Uint8Array` support in [`RegionSegmenter.ts`](./web/src/engine/RegionSegmenter.ts) enforces `regionMap[i] === 0` exterior and `100%` interior coverage (`>= 1`), relaxes sliver/max-region floors to `>= 1` when masked, counts mask boundaries as perimeter, and stays bit-identical on unmasked puzzles.

### 4.3 Interior Centroid Placement (Pole of Inaccessibility)
Number labels are never placed at bounding box centers (which often fall outside crescent or concave shapes):
1. A distance transform queue is seeded at all region perimeter pixels.
2. Multi-source BFS measures the shortest Manhattan/chamfer distance $d(p)$ from every interior pixel to the region boundary.
3. The pixel achieving $\max d(p)$ is selected as `centroidX`, `centroidY`:
   $$\text{Centroid} = \arg\max_{p \in R} d(p)$$
4. The maximum inscribed distance $d_{\max}$ is stored as `region.maxRadius`, dynamically constraining label font sizes inside [`PuzzleCanvas.tsx`](./web/src/components/PuzzleCanvas.tsx) so numbers never touch region borders.

### 4.4 Hue-Preserving Neighbor Harmony & Source Recalibration
When small regions (such as red mushrooms, bright berries, or flowers) sit inside large contrasting backgrounds:
1. **Continuous Neighbor Harmony Scoring (`pickBestMergeNeighbor`)**: When an undersized sliver must be absorbed into a neighbor, [`RegionSegmenter.ts`](./web/src/engine/RegionSegmenter.ts) scores every adjacent region continuously by balancing shared border length ($B_{\text{shared}}$) against Red-Mean perceptual color distance ($\Delta E$):
   $$\text{Score}(N) = \frac{B_{\text{shared}}^{1.25}}{\Delta E + 8}$$
   Neighbors with matching or harmonious hues are strongly preferred over high-contrast neighbors, while spatial majority smoothing in [`ColorQuantizer.ts`](./web/src/engine/ColorQuantizer.ts) skips swaps whenever $\Delta E > 50$.
2. **True Source Pixel Recalibration**: Each surviving region's final palette color is recomputed from the true average RGB of the original source artwork pixels inside that region:
   $$R_{\text{avg}} = \frac{1}{|R|}\sum_{p \in R} R_p, \quad G_{\text{avg}} = \frac{1}{|R|}\sum_{p \in R} G_p, \quad B_{\text{avg}} = \frac{1}{|R|}\sum_{p \in R} B_p$$
   The region is then mapped to the closest palette swatch in Red-Mean perceptual space so vibrant focal details retain their authentic hue.

### 4.5 Free Color Mode & Black-and-White Coloring Book Segmentation
When opening black-and-white line art or hybrid coloring book pages:
1. **Black & White Detection**: [`ImageAnalyzer.ts`](./web/src/engine/ImageAnalyzer.ts) evaluates pixel saturation and color diversity; if chromatic pixels make up $< 8\%$ of the image, `isBlackAndWhite` is flagged.
2. **Adaptive Otsu Line Extraction for Paper Drawings**:
   * Evaluates paper background luminance ratio ($\ge 45\%$ pixels with luminance $\ge 190$).
   * Computes Otsu's optimal inter-class variance threshold ($\tau_{\text{eff}} = \min(125, \max(85, \text{round}(0.75 \times \text{Otsu})))$ in [`LineArtExtractor.ts`](./web/src/engine/LineArtExtractor.ts)) and expands gradient edge luminance limits to capture faint pencil or anti-aliased ink strokes without clipping.
   * Accommodates high-density line drawings (up to $35\%$ line pixels) so intricate coloring pages classify cleanly as `LINE_ART`.
3. **Natural Cell Preservation**:
   * Relaxes region caps (`maxRegions` up to `2,000`, `minRegionArea = 10`) so intricate closed cells (mushroom spots, leaf veins, grass blades) survive as distinct paintable regions.
4. **Two-Pass Source Accent Locking & Graph Coloring Cell Assignment**: When `isBwColoring` is active, `LineArtPuzzleGenerator.generateFromRgba` performs a two-pass coloring assignment:
   * **Pass 1 (Explicit Source Accent Fill Preservation)**: Inspects each segmented region's interior source pixels (`lineMask[pIdx] === 0`). If $> 25\%$ of a region's interior pixels are explicitly chromatic ($\max(R, G, B) - \min(R, G, B) > 35$ and $\max(R, G, B) > 50$, such as pre-colored eyes, berries, or spot accents on a hybrid coloring page), the engine computes the mean RGB of those chromatic pixels and locks `reg.colorId` to the closest perceptual palette color (`lockedSourceColor`).
   * **Pass 2 (Balanced Greedy Graph Coloring)**: Generates a vibrant 20-color curated starter palette and assigns distinct, non-clashing palette colors to all remaining uncolored paper regions while treating locked source-colored neighbor regions (`lockedSourceColor`) as fixed boundary constraints.
5. **Free Color Painting Engine**: When Free Color Mode is active:
   * Players can tap or drag with any selected color swatch to fill or repaint any region freely while preserving first-fill chronological replay order.
   * Custom colors can be added on the fly via the palette color picker (`+` button) or swapped with curated theme presets (Vibrant Classic, Mushroom Fantasy, Pastel Dreams, Earthy Nature, Neon Pop).
   * Region number labels are hidden by default for a clean coloring-page aesthetic.
6. **Multiply Composite Canvas Rendering**:
   * During active gameplay ([`PuzzleCanvas.tsx`](./web/src/components/PuzzleCanvas.tsx)) and high-resolution PNG export, the authentic source image is composited over painted fills with `ctx.globalCompositeOperation = 'multiply'` so white paper stays vibrant while artist ink outlines and cross-hatching remain razor-sharp.

---

## 5. Web Worker Execution & 6-Stage Pipeline Telemetry

To guarantee **zero UI frame drops and smooth touch responsiveness**:
* Puzzle generation (`GENERATE`) and masked Infinite Zoom subdivision (`SUBDIVIDE_MASKED_REGION`, delegating to [`MaskedRegionSubdivider.ts`](./web/src/engine/MaskedRegionSubdivider.ts), [`MaskedLayerComposer.ts`](./web/src/engine/MaskedLayerComposer.ts), and [`UnifiedPuzzleLayers.ts`](./web/src/engine/UnifiedPuzzleLayers.ts)) run inside a dedicated **Web Worker** ([`puzzle.worker.ts`](./web/src/engine/puzzle.worker.ts)) managed by [`PuzzleWorkerService.ts`](./web/src/services/PuzzleWorkerService.ts), which terminates idle workers automatically after a `15s` grace window or immediately when the tab becomes hidden (never cancelling active generations).
* Pixel arrays and region buffers cross thread boundaries via **zero-copy `Transferable` `ArrayBuffer` payloads**:
  * Inbound: `rgbaBuffer`.
  * Outbound: `regionMap`, `borderMap`, and a single contiguous `packedPixelsBuffer` unpacked into zero-copy `Int32Array.subarray` views via `pixelsOffset`/`pixelsLength`.
  * [`RegionSegmenter.ts`](./web/src/engine/RegionSegmenter.ts) uses a flat Compressed Sparse Row (`compPixels` + `compOffsets`) typed-array layout, intrusive singly-linked component lists (`rootHead`/`rootTail`/`compNext`), reusable ordered neighbor-touch arrays, and 2-pass counting-sort CSR producing zero-copy `Int32Array.subarray` `region.pixels` views alongside a single reusable `Int32Array(total)` `distGrid` and `bfsQueue` for Pole-of-Inaccessibility label placement, eliminating `number[][]` and per-region `Map` heap spikes.
* Progress updates stream back via `onProgress(pct, status, payload)` with a **strictly monotonic high-water mark** (`0.00` $\rightarrow$ `1.00`). In default **Simple Progress (Fast Mode)** (`detailedProgress = false`), progress IPC is throttled and diagnostic swatch cloning is skipped; toggling **Detailed Progress** sends `{ type: 'SET_DETAILED_PROGRESS', detailed: true }` live to the running worker.

### 5.1 Canonical 6-Stage Pipeline (`GENERATION_PIPELINE_STEPS`)

Defined in [`web/src/types/index.ts`](./web/src/types/index.ts) and rendered in [`LoadingOverlay.tsx`](./web/src/components/LoadingOverlay.tsx):

- **Step `1/6` (`0%` -- `14%`) -- Artwork Analysis & Style Detection**: Inspecting edge density, local/global variance, and color diversity on a `<= 512px` proxy to classify whether the image is line art, a B&W coloring page, flat graphic art, or a detailed photograph.
- **Step `2/6` (`14%` -- `22%`) -- Strategy Selection & Auto-Calibration**: Selecting the optimal segmentation algorithm (`LINE_ART`, `PAINTERLY`, `POSTERIZED`, or `MOSAIC_CEL`) and auto-calibrating palette detail, region limits, and working resolution.
- **Step `3/6` (`22%` -- `31%`) -- Pre-Filtering & Edge Preparation**: Extracting crisp Otsu/Sobel ink barriers or applying edge-preserving Kuwahara/Median smoothing to remove sensor noise while keeping contours sharp.
- **Step `4/6` (`31%` -- `64%`) -- Perceptual Color Palette Clustering**: Grouping pixels into harmonious perceptual colors in Red-Mean space via deterministic K-Means++ and circular majority smoothing.
- **Step `5/6` (`64%` -- `85%`) -- Connected Region Segmentation & Merging**: Tracing 4-connected cells (and `cellPartitionMap` superpixels), absorbing tiny sliver islands into harmonious neighbors, and enforcing `minRegionArea` and `maxRegions` bounds.
- **Step `6/6` (`85%` -- `100%`) -- Boundary Alignment & Label Placement**: Expanding regions symmetrically to ink centerlines (`ABSORB_LINES`) or uniting ink outlines (`UNIFIED_BLACK_REGION`), computing Pole of Inaccessibility centroids (`maxRadius`), and estimating compressed `.capy` save size.

### 5.2 Live Auto-Detection Telemetry (`GenerationInspectionDetails`)

When `detailedProgress` is enabled, `GenerationProgressPayload.inspection` (`GenerationInspectionDetails` in [`web/src/types/index.ts`](./web/src/types/index.ts)) exposes live diagnostic fields:
* **Style & Heuristics**: `detectedType` (`'Line Art / Illustration' | 'Photograph / Realism' | 'Flat Vector / Graphic'`), `isLineArt`, `isBlackAndWhite`, `edgeRatio`, `localVariance`, `globalVariance`, `colorClusterCount`, `chosenStrategy`, and `strategyRationale`.
* **Palette & Region Metrics**: `paletteDetail`, `colorCount`, `paletteColors` (`Array<{ r: number; g: number; b: number }>` emerging RGB swatches), `minRegionArea`, `maxRegions`, `finalRegionCount`, `minActualArea`, and `maxActualArea`.
* **Canvas & Footprint Metrics**: `sourceWidth`, `sourceHeight`, `targetWidth`, `targetHeight`, `resolution`, and `estimatedSaveSizeKb`.

### 5.3 Unified Multi-Layer Masked Subdivision & Outer Border Wrapping (`MaskedRegionSubdivider.ts`, `MaskedLayerComposer.ts` & `UnifiedPuzzleLayers.ts`)

Unified single-canvas Infinite Zoom extends the worker pipeline with masked subdivision, embedded high-resolution nested detail layers, and affine-rebased outer border wrapping while preserving zero UI frame drops:

- **Unified Shared `activeMask` Subdivision (`SUBDIVIDE_MASKED_REGION`)**: Transfers the cropped `rgbaBuffer`, binary `cropMaskBuffer`, and optional `generatorConfig?: Partial<GeneratorConfig>` zero-copy to [`puzzle.worker.ts`](./web/src/engine/puzzle.worker.ts) and routes both Zoom In and Zoom Out through Capy's shared unified `activeMask` engine (`AutoPuzzleGenerator.generateFromRgba(..., activeMask)` across `ImageAnalyzer`, `LineArtExtractor`, `ColorQuantizer`, and `RegionSegmenter`) with full `GeneratorConfig` parity (`DEFAULT_ZOOM_IN_TARGET_REGIONS = 200`, `MAX_SUBDIVIDE_TARGET_REGIONS = 800`, and `computeZoomInSubdivisionParams` matching whole-puzzle 200--400+ region density).
- **Harmonious Palette Growth (`mergePreservingBasePalette`)**: Reuses existing puzzle swatches whenever perceptual distance satisfies `deltaE <= 22` (`DEFAULT_REUSE_DELTA_E`), appends harmonious accent swatches (`DEFAULT_MAX_NEW_SWATCHES = 6`, up to `10` for full-density Zoom In layers) capped at `MAX_TOTAL_PALETTE_SWATCHES = 96` in Color-by-Number mode (keeping `MAX_GENERATOR_CONFIG.colorCount = 64` for initial/Daily puzzles, rejecting duplicate distances, pruning zero-region orphan swatches, and preserving `100%` `.capy` v2 backward & forward compatibility in [`CapyCodec.ts`](./web/src/services/CapyCodec.ts)), and preserves custom palettes unchanged in Free Colour Mode (utilizing all swatches cleanly via `assignFreeColorIds`).
- **Simple Line-Art Consolidation & Speckle Prevention ([`maskedSubdivisionConsolidator.ts`](./web/src/engine/maskedSubdivisionConsolidator.ts))**: Prevents over-segmenting flat/simple line art where no extra detail exists. `estimateInteriorDominantColors` samples smooth interior pixels (excluding anti-aliased edge transitions) to cap K-Means cluster count to true interior color complexity (`dominantColorCount + 2`), `computeZoomInSubdivisionParams` scales `minRegionArea` proportionally with high-res `maskedPixelCount` (`0.018%`--`0.06%`), and `consolidateHarmonizedSubRegions` re-traces 4-connected components after palette harmonization and line absorption to fuse adjacent same-color regions and dissolve pinched outline shards and razor-thin anti-aliased edge slivers while keeping compact features (eye highlights, nostrils, petals) intact.
- **Nested Detail Layer Embedding (`embedNestedDetailLayerIntoPuzzle`)**: For Zoom In selections (on the root layer or any existing nested layer up to `MAX_ZOOM_DEPTH = 32` and `MAX_NESTED_LAYERS = 64`), embeds a high-resolution `NestedPuzzleLayer` (preserving incoming AI resolution up to `NESTED_LAYER_MAX_DIM_PX = 1024` via `computeNestedLayerTargetDimensions`) at its exact normalized `worldBounds` (rebasing through `rebaseLayerWorldBounds` when zooming inside an existing nested layer), preserves untouched sibling/ancestor nested layers by structural reference (`WeakMap`-cached in `UnifiedPuzzleLayers.ts` & `CapyCodec.ts` RLE compression), carves replaced region cells out of the parent layer via `clearRegionsFromLayerGrid` + bounded `recomputeBorderMapInBounds` (pruning emptied intermediate nested layers via `prunedLayerIds`), unlocks `worldBounds`-aware deep zoom headroom up to `256x` (`resolvePuzzleMaxZoomScale`), and assigns globally unique monotonic region IDs so ONE puzzle, ONE palette, and ONE Undo/Redo stack cover every depth.
- **Unified Outer Border Wrapping (`wrapPuzzleWithOuterBorderLayer` & `buildOutpaintBorderMask`)**: For Zoom Out directional border extensions (`0.35x`/side, `2.5:1` max aspect guard, `2048px` cap), masks out the original artwork interior (`cropMask[i] = 0` inside `innerBoundsInOuter`), segments only the new Nano Banana border ring as the new outer root (`depth 0`), demotes the previous root and all existing `nestedLayers` by `+1` depth, and affinely rebases every layer's `worldBounds` via `rebaseLayerWorldBounds` so `100%` of previously painted `filledRegionIds`, `paintedRegionColors`, and nested detail layers remain intact bit-for-bit inside ONE unified puzzle.
- **Organic Cutout Detection & Alpha-Cutout Support (`isPuzzleOrganicCutout` & [`PuzzleGenerator.ts`](./web/src/engine/PuzzleGenerator.ts))**: `isPuzzleOrganicCutout` distinguishes real exterior perimeter cutouts from interior holes covered by a `NestedPuzzleLayer` (so Zoom In and Zoom Out never turn a rectangular canvas into a cutout), while `generateAlphaCutoutPuzzle` in [`PuzzleGenerator.ts`](./web/src/engine/PuzzleGenerator.ts) routes directly through the shared `activeMask` engine (`resolveMaskedInputAndProxy` + `extractOpaqueAlphaMask`, zero imports from `MaskedRegionSubdivider.ts`, leaving exterior cells as `rId <= 0`).

---

## 6. Configuration Reference (`GeneratorConfig`)

All fields of `GeneratorConfig` ([`DEFAULT_GENERATOR_CONFIG` in `web/src/types/index.ts`](./web/src/types/index.ts), persisted under `DEFAULT_SETTINGS.generatorConfig` in [`SettingsStorage.ts`](./web/src/services/storage/SettingsStorage.ts)):

- **`imageType`**: `'AUTO' | 'DRAWING' | 'PHOTO'` (default `'AUTO'`) -- High-level artwork hint guiding style classification.
- **`preset`**: `'LOW' | 'MEDIUM' | 'HIGH' | 'CUSTOM'` (default `'MEDIUM'`) -- Difficulty preset controlling default region density and minimum cell size.
- **`algorithm`**: `'AUTO' | 'LINE_ART' | 'PAINTERLY' | 'POSTERIZED' | 'MOSAIC_CEL'` (default `'AUTO'`) -- Segmentation strategy selector.
- **`lineHandling`**: `'ABSORB_LINES' | 'UNIFIED_BLACK_REGION'` (default `'ABSORB_LINES'`) -- Medial-axis centerline absorption vs. playable black ink outline region(s).
- **`paletteDetail`**: `'AUTO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CUSTOM'` (default `'AUTO'`) -- Automatic perceptual cluster sizing vs. manual swatch count.
- **`colorCount`**: `number` (default `16`, supported range `4`--`200`) -- Target quantized palette size when `paletteDetail` is customized or auto-calibrated.
- **`minRegionArea`**: `number` (default `48`, range `10`--`300` $\text{px}^2$) -- Minimum pixel area enforced per surviving region.
- **`maxRegions`**: `number` (default `200`, range `40`--`2000`) -- Upper bound on total puzzle regions.
- **`resolution`**: `number` (default `1024`) -- Working longest-edge canvas dimension in pixels (or percentage-scaled artwork target).
- **`smoothingPasses`**: `number` (default `2`) -- Circular morphological majority smoothing iterations.
- **`isFreeColor`** *(optional)*: `boolean` -- Flags puzzles created directly for Free Color / Coloring Page mode.
