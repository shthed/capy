import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

export async function runEngineCanvasPerfTests(vite) {
  const segmenterMod = await vite.ssrLoadModule('/src/engine/RegionSegmenter.ts');
  const quantizerMod = await vite.ssrLoadModule('/src/engine/ColorQuantizer.ts');
  const lineArtMod = await vite.ssrLoadModule('/src/engine/LineArtExtractor.ts');
  const workerMod = await vite.ssrLoadModule('/src/engine/puzzle.worker.ts');
  const workerSvcMod = await vite.ssrLoadModule('/src/services/PuzzleWorkerService.ts');
  const serializerMod = await vite.ssrLoadModule('/src/services/storage/PuzzleSerializer.ts');

  const { RegionSegmenter } = segmenterMod;
  const { ColorQuantizer } = quantizerMod;
  const { LineArtExtractor } = lineArtMod;
  const { packPuzzleForTransfer } = workerMod;
  const { unpackPuzzleFromWorker } = workerSvcMod;
  const { serializePuzzle, deserializePuzzle } = serializerMod;

  // -------------------------------------------------------------------------
  // 1. RegionSegmenter: Reusable distGrid + bfsQueue (no per-region Map) & determinism
  // -------------------------------------------------------------------------
  {
    const segSrc = fs.readFileSync(
      path.join(projectRoot, 'src/engine/RegionSegmenter.ts'),
      'utf8'
    );
    assert.equal(
      segSrc.includes('idxToPos'),
      false,
      'RegionSegmenter.ts must not allocate per-region idxToPos Map'
    );
    assert.equal(
      segSrc.includes('pixelLists'),
      false,
      'RegionSegmenter.ts must not allocate boxed pixelLists: number[][]'
    );
    assert.equal(
      segSrc.includes('rootComponents'),
      false,
      'RegionSegmenter.ts must not allocate boxed rootComponents: number[][]'
    );
    assert.equal(
      segSrc.includes('finalRegionsList'),
      false,
      'RegionSegmenter.ts must not allocate boxed finalRegionsList pixel arrays'
    );
    assert.equal(
      /const\s+distGrid\s*=\s*new\s+Int32Array\(total\)/.test(segSrc),
      true,
      'RegionSegmenter.ts must allocate one reusable Int32Array(total) distGrid outside region loop'
    );
    assert.equal(
      /const\s+bfsQueue\s*=\s*new\s+Int32Array\(total\)/.test(segSrc),
      true,
      'RegionSegmenter.ts must allocate one reusable Int32Array(total) bfsQueue outside region loop'
    );

    // Build a deterministic 48x48 multi-region cluster grid:
    // - Cluster 0: large background surrounding everything
    // - Cluster 1: 18x18 interior square at x=[6..23], y=[6..23]
    // - Cluster 2: L-shaped region at x=[28..42], y=[10..38]
    const width = 48;
    const height = 48;
    const total = width * height;
    const clusters = new Int32Array(total);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (x >= 6 && x <= 23 && y >= 6 && y <= 23) {
          clusters[idx] = 1;
        } else if (
          (x >= 28 && x <= 34 && y >= 10 && y <= 38) ||
          (x >= 28 && x <= 42 && y >= 32 && y <= 38)
        ) {
          clusters[idx] = 2;
        } else {
          clusters[idx] = 0;
        }
      }
    }
    const palette = [
      { id: 1, r: 240, g: 240, b: 240, hex: '#f0f0f0' },
      { id: 2, r: 220, g: 60, b: 60, hex: '#dc3c3c' },
      { id: 3, r: 40, g: 120, b: 220, hex: '#2878dc' },
    ];

    const runA = RegionSegmenter.segment(width, height, palette, clusters, 4);
    const runB = RegionSegmenter.segment(width, height, palette, clusters, 4);

    assert.equal(runA.regions.length, 3, 'Expected 3 segmented regions');
    assert.equal(runB.regions.length, runA.regions.length);

    const sharedPixelsBuf = runA.regions[0].pixels.buffer;
    assert.equal(
      sharedPixelsBuf.byteLength,
      total * Int32Array.BYTES_PER_ELEMENT,
      'RegionSegmenter CSR backing buffer must hold exactly total pixels'
    );
    for (let i = 0; i < runA.regions.length; i++) {
      assert.equal(
        runA.regions[i].pixels.buffer,
        sharedPixelsBuf,
        `Region ${i + 1} pixels must be a zero-copy subarray view over the shared CSR buffer`
      );
    }

    for (let i = 0; i < runA.regions.length; i++) {
      const a = runA.regions[i];
      const b = runB.regions[i];
      assert.equal(a.id, b.id, `Region ${i} id must be deterministic`);
      assert.equal(a.centroidX, b.centroidX, `Region ${i} centroidX must be deterministic`);
      assert.equal(a.centroidY, b.centroidY, `Region ${i} centroidY must be deterministic`);
      assert.equal(a.maxRadius, b.maxRadius, `Region ${i} maxRadius must be deterministic`);
      assert.deepEqual(Array.from(a.pixels), Array.from(b.pixels));

      // Pole-of-inaccessibility centroid must lie strictly inside its own region
      const cx = Math.floor(a.centroidX);
      const cy = Math.floor(a.centroidY);
      assert.equal(
        runA.regionMap[cy * width + cx],
        a.id,
        `Region ${a.id} centroid (${cx}, ${cy}) must lie inside its own region`
      );
    }

    // The 18x18 interior square (colorId 2) must have maxRadius >= 8 and centroid near center (14.5, 14.5)
    const squareReg = runA.regions.find((r) => r.colorId === 2);
    assert.ok(squareReg, 'Expected 18x18 square region');
    assert.equal(squareReg.area, 18 * 18);
    assert.equal(
      squareReg.maxRadius >= 8 && squareReg.maxRadius <= 10,
      true,
      `Expected 18x18 square maxRadius in [8..10], got ${squareReg.maxRadius}`
    );
    assert.equal(
      Math.abs(squareReg.centroidX - 14.5) <= 2 && Math.abs(squareReg.centroidY - 14.5) <= 2,
      true,
      `Expected 18x18 square centroid near (14.5, 14.5), got (${squareReg.centroidX}, ${squareReg.centroidY})`
    );
  }

  // -------------------------------------------------------------------------
  // 2. ColorQuantizer: K-Means++ minDistances initialized against ALL pre-seeded centroids
  // -------------------------------------------------------------------------
  {
    const quantSrc = fs.readFileSync(
      path.join(projectRoot, 'src/engine/ColorQuantizer.ts'),
      'utf8'
    );
    assert.equal(
      /for\s*\(\s*let\s+c\s*=\s*0\s*;\s*c\s*<\s*effectiveK\s*-\s*1\s*;\s*c\+\+\s*\)/.test(quantSrc),
      true,
      'ColorQuantizer.ts must initialize minDistances against all pre-seeded centroids 0..effectiveK-2'
    );

    // Construct a 32x32 image with 6 large prominent color blocks (seeded into centroid[0..5])
    // plus 2 smaller distinct color blocks (must be picked by K-Means++ when targetColors = 8).
    const width = 32;
    const height = 32;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const prominentColors = [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [255, 255, 0],
      [255, 0, 255],
      [0, 255, 255],
    ];
    const rareColors = [
      [250, 128, 20],
      [20, 20, 20],
    ];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let rgb;
        if (y >= 28 && x < 16) {
          rgb = rareColors[0];
        } else if (y >= 28 && x >= 16) {
          rgb = rareColors[1];
        } else {
          const band = Math.min(5, Math.floor((x / width) * 6));
          rgb = prominentColors[band];
        }
        const p = (y * width + x) * 4;
        rgba[p] = rgb[0];
        rgba[p + 1] = rgb[1];
        rgba[p + 2] = rgb[2];
        rgba[p + 3] = 255;
      }
    }

    const q1 = ColorQuantizer.quantize(rgba, width, height, 8, 14, false);
    const q2 = ColorQuantizer.quantize(rgba, width, height, 8, 14, false);

    assert.equal(q1.palette.length, 8, 'Expected all 8 distinct colors in quantized palette');
    assert.deepEqual(q1.palette, q2.palette, 'ColorQuantizer must remain 100% deterministic');
    assert.deepEqual(Array.from(q1.assignments), Array.from(q2.assignments));

    // Verify every single one of the 8 true colors (including both rare colors) is matched closely
    const allExpected = [...prominentColors, ...rareColors];
    for (const [er, eg, eb] of allExpected) {
      const closest = q1.palette.reduce((best, c) => {
        const d = Math.hypot(c.r - er, c.g - eg, c.b - eb);
        return Math.min(best, d);
      }, Infinity);
      assert.equal(
        closest < 35,
        true,
        `Expected color rgb(${er},${eg},${eb}) to be represented in palette (closest dist=${closest.toFixed(1)})`
      );
    }
  }

  // -------------------------------------------------------------------------
  // 3. LineArtExtractor: Pass-2 watershed medial-axis symmetry (horizontal & vertical)
  // -------------------------------------------------------------------------
  {
    // 3a. Vertical 2-pixel-wide multi-touch boundary between Region 1 (left) and Region 2 (right):
    // Row 0 & Row 5 provide opposite-region vertical touch so Pass 1 marks both x=4 and x=5 as
    // multiTouchLine=1 / regionMap=-1. In Pass 2, x=4 touches Region 1 on the left and x=5 touches
    // Region 2 on the right. Without buffering, x=4 mutates regionMap in-place and x=5 reads x=4=1!
    const w = 10;
    const h = 6;
    const vertRegionMap = new Int32Array(w * h);
    const vertLineMask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (x < 4) {
          vertRegionMap[idx] = 1;
        } else if (x > 5) {
          vertRegionMap[idx] = 2;
        } else {
          vertLineMask[idx] = 1;
          // Assign alternating seeds so Pass 1 detects multi-touch on both x=4 and x=5
          vertRegionMap[idx] = x === 4 ? 2 : 1;
        }
      }
    }
    // Add top/bottom region borders so both x=4 and x=5 touch both regions in Pass 1
    for (let x = 4; x <= 5; x++) {
      vertLineMask[x] = 0;
      vertRegionMap[x] = x === 4 ? 2 : 1;
      vertLineMask[(h - 1) * w + x] = 0;
      vertRegionMap[(h - 1) * w + x] = x === 4 ? 2 : 1;
    }

    LineArtExtractor.alignBoundariesToLines(vertRegionMap, vertLineMask, w, h);
    // For interior rows (y = 2, 3), x=4 must belong to Region 1 and x=5 must belong to Region 2!
    for (const y of [2, 3]) {
      assert.equal(
        vertRegionMap[y * w + 4],
        1,
        `Vertical medial-axis symmetry failed at (4, ${y}): expected 1, got ${vertRegionMap[y * w + 4]}`
      );
      assert.equal(
        vertRegionMap[y * w + 5],
        2,
        `Vertical medial-axis symmetry failed at (5, ${y}): expected 2, got ${vertRegionMap[y * w + 5]}`
      );
    }

    // 3b. Horizontal 2-pixel-wide multi-touch boundary between Region 1 (top) and Region 2 (bottom):
    const hw = 6;
    const hh = 10;
    const horizRegionMap = new Int32Array(hw * hh);
    const horizLineMask = new Uint8Array(hw * hh);
    for (let y = 0; y < hh; y++) {
      for (let x = 0; x < hw; x++) {
        const idx = y * hw + x;
        if (y < 4) {
          horizRegionMap[idx] = 1;
        } else if (y > 5) {
          horizRegionMap[idx] = 2;
        } else {
          horizLineMask[idx] = 1;
          horizRegionMap[idx] = y === 4 ? 2 : 1;
        }
      }
    }
    for (let y = 4; y <= 5; y++) {
      horizLineMask[y * hw] = 0;
      horizRegionMap[y * hw] = y === 4 ? 2 : 1;
      horizLineMask[y * hw + (hw - 1)] = 0;
      horizRegionMap[y * hw + (hw - 1)] = y === 4 ? 2 : 1;
    }

    LineArtExtractor.alignBoundariesToLines(horizRegionMap, horizLineMask, hw, hh);
    for (const x of [2, 3]) {
      assert.equal(
        horizRegionMap[4 * hw + x],
        1,
        `Horizontal medial-axis symmetry failed at (${x}, 4): expected 1, got ${horizRegionMap[4 * hw + x]}`
      );
      assert.equal(
        horizRegionMap[5 * hw + x],
        2,
        `Horizontal medial-axis symmetry failed at (${x}, 5): expected 2, got ${horizRegionMap[5 * hw + x]}`
      );
    }

    // 3c. Strict H-mirror, V-mirror, and 180-degree rotation symmetry across 2px, 3px, and 4px
    // vertical lines, horizontal lines, and 4-quadrant crosses (guards Pass-1 mutation & Pass-2
    // interior-line tie-break regressions).
    const transformGrid = (grid, gw, gh, mode, remap) => {
      const out = new grid.constructor(gw * gh);
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          const sx = mode === 'h' || mode === 'rot180' ? gw - 1 - x : x;
          const sy = mode === 'v' || mode === 'rot180' ? gh - 1 - y : y;
          const v = grid[sy * gw + sx];
          out[y * gw + x] = remap ? (remap[v] ?? v) : v;
        }
      }
      return out;
    };

    const assertSymmetry = (label, baseRegionMap, baseLineMask, gw, gh, remaps) => {
      const origOut = new Int32Array(baseRegionMap);
      LineArtExtractor.alignBoundariesToLines(origOut, baseLineMask, gw, gh);

      for (const mode of ['h', 'v', 'rot180']) {
        const remap = remaps[mode];
        const tRegion = transformGrid(baseRegionMap, gw, gh, mode, remap);
        const tMask = transformGrid(baseLineMask, gw, gh, mode, null);
        LineArtExtractor.alignBoundariesToLines(tRegion, tMask, gw, gh);

        const expected = transformGrid(origOut, gw, gh, mode, remap);
        let diffs = 0;
        for (let i = 0; i < origOut.length; i++) {
          if (tRegion[i] !== expected[i]) diffs++;
        }
        assert.equal(
          diffs,
          0,
          `LineArtExtractor ${label} failed ${mode} symmetry with ${diffs} differing pixels`
        );
      }
    };

    for (const thickness of [2, 3, 4]) {
      // Vertical line (R3) separating R1 (left) and R2 (right)
      const vw = 12 + thickness;
      const vh = 12;
      const vReg = new Int32Array(vw * vh);
      const vMask = new Uint8Array(vw * vh);
      const xStart = 6;
      const xEnd = 6 + thickness - 1;
      for (let y = 0; y < vh; y++) {
        for (let x = 0; x < vw; x++) {
          const idx = y * vw + x;
          if (x < xStart) {
            vReg[idx] = 1;
          } else if (x > xEnd) {
            vReg[idx] = 2;
          } else {
            vReg[idx] = 3;
            vMask[idx] = 1;
          }
        }
      }
      assertSymmetry(`vertical_${thickness}px`, vReg, vMask, vw, vh, {
        h: { 1: 2, 2: 1, 3: 3 },
        v: { 1: 1, 2: 2, 3: 3 },
        rot180: { 1: 2, 2: 1, 3: 3 },
      });

      // Horizontal line (R3) separating R1 (top) and R2 (bottom)
      const hw2 = 12;
      const hh2 = 12 + thickness;
      const hReg = new Int32Array(hw2 * hh2);
      const hMask = new Uint8Array(hw2 * hh2);
      const yStart = 6;
      const yEnd = 6 + thickness - 1;
      for (let y = 0; y < hh2; y++) {
        for (let x = 0; x < hw2; x++) {
          const idx = y * hw2 + x;
          if (y < yStart) {
            hReg[idx] = 1;
          } else if (y > yEnd) {
            hReg[idx] = 2;
          } else {
            hReg[idx] = 3;
            hMask[idx] = 1;
          }
        }
      }
      assertSymmetry(`horizontal_${thickness}px`, hReg, hMask, hw2, hh2, {
        h: { 1: 1, 2: 2, 3: 3 },
        v: { 1: 2, 2: 1, 3: 3 },
        rot180: { 1: 2, 2: 1, 3: 3 },
      });

      // 4-quadrant cross (R5) separating R1 (TL), R2 (TR), R3 (BL), R4 (BR)
      const cw = 12 + thickness;
      const ch = 12 + thickness;
      const cReg = new Int32Array(cw * ch);
      const cMask = new Uint8Array(cw * ch);
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const idx = y * cw + x;
          const inX = x >= 6 && x < 6 + thickness;
          const inY = y >= 6 && y < 6 + thickness;
          if (inX || inY) {
            cReg[idx] = 5;
            cMask[idx] = 1;
          } else if (y < 6 && x < 6) {
            cReg[idx] = 1;
          } else if (y < 6 && x >= 6 + thickness) {
            cReg[idx] = 2;
          } else if (y >= 6 + thickness && x < 6) {
            cReg[idx] = 3;
          } else {
            cReg[idx] = 4;
          }
        }
      }
      assertSymmetry(`cross_${thickness}px`, cReg, cMask, cw, ch, {
        h: { 1: 2, 2: 1, 3: 4, 4: 3, 5: 5 },
        v: { 1: 3, 2: 4, 3: 1, 4: 2, 5: 5 },
        rot180: { 1: 4, 2: 3, 3: 2, 4: 1, 5: 5 },
      });
    }
  }

  // -------------------------------------------------------------------------
  // 4. Packed transferable worker buffers (puzzle.worker.ts + PuzzleWorkerService.ts)
  // -------------------------------------------------------------------------
  {
    const width = 50;
    const height = 10;
    const total = width * height;
    const regionMap = new Int32Array(total);
    const borderMap = new Uint8Array(total);
    const regions = [];

    // 50 distinct vertical-strip regions (10 pixels each)
    for (let r = 1; r <= 50; r++) {
      const pixels = new Int32Array(height);
      for (let y = 0; y < height; y++) {
        const idx = y * width + (r - 1);
        regionMap[idx] = r;
        pixels[y] = idx;
      }
      regions.push({
        id: r,
        colorId: ((r - 1) % 4) + 1,
        centroidX: r - 0.5,
        centroidY: 5,
        area: height,
        minX: r - 1,
        maxX: r - 1,
        minY: 0,
        maxY: height - 1,
        maxRadius: 1,
        pixels,
      });
    }

    const originalPuzzle = {
      width,
      height,
      palette: [
        { id: 1, r: 220, g: 50, b: 50, hex: '#dc3232' },
        { id: 2, r: 50, g: 220, b: 50, hex: '#32dc32' },
        { id: 3, r: 50, g: 50, b: 220, hex: '#3232dc' },
        { id: 4, r: 220, g: 220, b: 50, hex: '#dcdc32' },
      ],
      regions,
      regionMap,
      borderMap,
      isFreeColor: false,
    };

    const { payload, transferList } = packPuzzleForTransfer(originalPuzzle);
    assert.equal(
      transferList.length,
      3,
      `Expected exactly 3 Transferables (regionMap, borderMap, packedPixelsBuffer), got ${transferList.length}`
    );
    assert.equal(
      payload.packedPixelsBuffer instanceof ArrayBuffer,
      true,
      'packedPixelsBuffer must be an ArrayBuffer'
    );
    assert.equal(
      payload.packedPixelsBuffer.byteLength,
      total * Int32Array.BYTES_PER_ELEMENT,
      'packedPixelsBuffer byteLength must match total packed region pixels'
    );

    const unpacked = unpackPuzzleFromWorker(payload);
    assert.equal(unpacked.regions.length, 50);
    assert.deepEqual(Array.from(unpacked.regionMap), Array.from(regionMap));
    assert.deepEqual(Array.from(unpacked.borderMap), Array.from(borderMap));

    for (let i = 0; i < 50; i++) {
      const orig = originalPuzzle.regions[i];
      const rec = unpacked.regions[i];
      assert.equal(rec.id, orig.id);
      assert.equal(rec.colorId, orig.colorId);
      assert.equal(
        rec.pixels.buffer,
        payload.packedPixelsBuffer,
        'Unpacked region.pixels must be a zero-copy subarray view over packedPixelsBuffer'
      );
      assert.equal(rec.pixels.byteOffset, i * height * Int32Array.BYTES_PER_ELEMENT);
      assert.equal(rec.pixels.byteLength, height * Int32Array.BYTES_PER_ELEMENT);
      assert.deepEqual(Array.from(rec.pixels), Array.from(orig.pixels));
    }

    // Verify subarray views serialize & deserialize cleanly in BOTH v1 (pixelsB64) and v2 (RLE) modes
    const serializedV1 = serializePuzzle(unpacked, false);
    const roundTrippedV1 = deserializePuzzle(serializedV1);
    assert.equal(roundTrippedV1.regions.length, 50);
    for (let i = 0; i < 50; i++) {
      assert.deepEqual(
        Array.from(roundTrippedV1.regions[i].pixels),
        Array.from(originalPuzzle.regions[i].pixels),
        `v1 PuzzleSerializer corrupted subarray region ${i + 1}`
      );
    }

    const serializedV2 = serializePuzzle(unpacked, true);
    const roundTrippedV2 = deserializePuzzle(serializedV2);
    assert.equal(roundTrippedV2.regions.length, 50);
    for (let i = 0; i < 50; i++) {
      assert.deepEqual(
        Array.from(roundTrippedV2.regions[i].pixels),
        Array.from(originalPuzzle.regions[i].pixels),
        `v2 PuzzleSerializer corrupted subarray region ${i + 1}`
      );
    }
  }

  // -------------------------------------------------------------------------
  // 5. PuzzleCanvas.tsx hot-path & gesture invariants
  // -------------------------------------------------------------------------
  {
    const canvasSrc = fs.readFileSync(
      path.join(projectRoot, 'src/components/PuzzleCanvas.tsx'),
      'utf8'
    );

    // 5a. tapDot moved out of React useState + setInterval into useRef + rAF
    assert.equal(
      canvasSrc.includes('setTapDot'),
      false,
      'PuzzleCanvas.tsx must not use React setTapDot state'
    );
    assert.equal(
      canvasSrc.includes('setInterval'),
      false,
      'PuzzleCanvas.tsx must not use setInterval for tapDot decay'
    );
    assert.equal(
      canvasSrc.includes('tapDotRef') && canvasSrc.includes('tapDotRafIdRef'),
      true,
      'PuzzleCanvas.tsx must drive tapDot via tapDotRef and tapDotRafIdRef'
    );

    // Verify tapDot is NOT in drawCompositeFrame dependency array
    const drawDepsMatch = /drawCompositeFrame\s*=\s*useCallback\([\s\S]*?\n\s*\[([\s\S]*?)\]\s*\);/.exec(
      canvasSrc
    );
    assert.ok(drawDepsMatch, 'Expected drawCompositeFrame useCallback dependency array');
    assert.equal(
      /\btapDot\b/.test(drawDepsMatch[1]),
      false,
      'drawCompositeFrame deps must not include tapDot'
    );

    // 5b. highlightImageDataRef reused and cleared via fill(0)
    assert.equal(
      canvasSrc.includes('highlightImageDataRef.current = imgData') &&
        canvasSrc.includes('imgData.data.fill(0)'),
      true,
      'PuzzleCanvas.tsx must reuse highlightImageDataRef and clear via fill(0)'
    );

    // 5c. Native { passive: false } wheel listener instead of React JSX onWheel
    assert.equal(
      /addEventListener\(\s*['"]wheel['"]\s*,\s*\w+\s*,\s*\{\s*passive:\s*false\s*\}\s*\)/.test(
        canvasSrc
      ),
      true,
      'PuzzleCanvas.tsx must attach native wheel listener with { passive: false }'
    );
    assert.equal(
      canvasSrc.includes('onWheel={handleWheel}'),
      false,
      'PuzzleCanvas.tsx must not use passive React JSX onWheel={handleWheel}'
    );

    // 5d. handlePointerCancel resets isDoubleTapPanningRef.current = false
    const cancelMatch = /const\s+handlePointerCancel\s*=\s*\([\s\S]*?\n\s*\};/.exec(canvasSrc);
    assert.ok(cancelMatch, 'Expected handlePointerCancel handler');
    assert.equal(
      cancelMatch[0].includes('isDoubleTapPanningRef.current = false'),
      true,
      'handlePointerCancel must reset isDoubleTapPanningRef.current = false'
    );

    // 5e. screenToCanvasCoords uses getCachedCanvasRect() instead of canvas.getBoundingClientRect()
    const coordsMatch = /const\s+screenToCanvasCoords\s*=\s*useCallback\([\s\S]*?\n\s*\);/.exec(
      canvasSrc
    );
    assert.ok(coordsMatch, 'Expected screenToCanvasCoords callback');
    assert.equal(
      coordsMatch[0].includes('getCachedCanvasRect()'),
      true,
      'screenToCanvasCoords must call getCachedCanvasRect()'
    );
    assert.equal(
      coordsMatch[0].includes('getBoundingClientRect()'),
      false,
      'screenToCanvasCoords must not call getBoundingClientRect() directly'
    );
  }

  // -------------------------------------------------------------------------
  // 6. Infinite Zoom Multi-Depth Optimizations (Structural Sharing, Caching, Culling)
  // -------------------------------------------------------------------------
  {
    const composerMod = await vite.ssrLoadModule('/src/engine/MaskedLayerComposer.ts');
    const codecMod = await vite.ssrLoadModule('/src/services/CapyCodec.ts');
    const backupMod = await vite.ssrLoadModule('/src/services/storage/BackupEngine.ts');
    const statsMod = await vite.ssrLoadModule('/src/services/PlayerStatsService.ts');
    const unifiedMod = await vite.ssrLoadModule('/src/engine/UnifiedPuzzleLayers.ts');
    const pipelineMod = await vite.ssrLoadModule('/src/hooks/infiniteZoomPipeline.ts');
    const paletteDockMod = await vite.ssrLoadModule('/src/components/PaletteDock.tsx');
    const helpersMod = await vite.ssrLoadModule('/src/components/puzzleCanvasHelpers.ts');
    const exporterMod = await vite.ssrLoadModule('/src/services/artworkExporter.ts');

    const { embedNestedDetailLayerIntoPuzzle, wrapPuzzleWithOuterBorderLayer } = composerMod;
    const { compressPuzzleRecord, estimateCompactPuzzleBytes } = codecMod;
    const { isEmptySnapshotsPayload } = backupMod;
    const { PlayerStatsService, DEFAULT_PLAYER_STATS } = statsMod;
    const { buildUnifiedRegionIndex } = unifiedMod;
    const { computeRegionDragSelection } = pipelineMod;
    const { getDisplayNumberMap } = paletteDockMod;
    const {
      didExistingPaletteSwatchesChange,
      evictExcessHydratedLayerImages,
      extractLayerSilhouetteContours,
      hasLayerHighlightCandidates,
      partitionLayersForHydration,
      patchDirtyHighlightRegions,
      renderHighlightLayerToImageData,
      resolveLayerImageSmoothing,
    } = helpersMod;
    const activeSessionMod = await vite.ssrLoadModule('/src/services/storage/ActiveSessionStorage.ts');
    const snapshotStorageMod = await vite.ssrLoadModule('/src/services/storage/SnapshotStorage.ts');
    const idbMod = await vite.ssrLoadModule('/src/services/storage/IndexedDbStore.ts');
    const { generatePreviewDataUrl } = exporterMod;

    // 6a. Structural sharing in MaskedLayerComposer + WeakMap RLE reuse in CapyCodec
    const makeGridPuzzle = () => {
      const w = 16;
      const h = 16;
      const regionMap = new Int32Array(w * h);
      const borderMap = new Uint8Array(w * h);
      const pix1 = [];
      const pix2 = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = y * w + x;
          const id = x < 8 ? 1 : 2;
          regionMap[idx] = id;
          if (id === 1) pix1.push(idx);
          else pix2.push(idx);
        }
      }
      return {
        width: w,
        height: h,
        palette: [
          { id: 1, r: 220, g: 60, b: 60, hex: '#dc3c3c' },
          { id: 2, r: 60, g: 140, b: 220, hex: '#3c8cdc' },
        ],
        regions: [
          {
            id: 1,
            colorId: 1,
            area: pix1.length,
            pixels: new Int32Array(pix1),
            centroidX: 4,
            centroidY: 8,
            minX: 0,
            minY: 0,
            maxX: 7,
            maxY: 15,
            maxRadius: 4,
          },
          {
            id: 2,
            colorId: 2,
            area: pix2.length,
            pixels: new Int32Array(pix2),
            centroidX: 12,
            centroidY: 8,
            minX: 8,
            minY: 0,
            maxX: 15,
            maxY: 15,
            maxRadius: 4,
          },
        ],
        regionMap,
        borderMap,
        isFreeColor: false,
      };
    };

    const makeSubResult = (w = 8, h = 16) => {
      const localRegionMap = new Int32Array(w * h);
      const pix = [];
      for (let i = 0; i < w * h; i++) {
        localRegionMap[i] = 1;
        pix.push(i);
      }
      return {
        width: w,
        height: h,
        palette: [{ id: 1, r: 90, g: 180, b: 90, hex: '#5ab45a' }],
        addedSwatches: [],
        regions: [
          {
            id: 1,
            colorId: 1,
            area: pix.length,
            pixels: new Int32Array(pix),
            centroidX: w / 2,
            centroidY: h / 2,
            minX: 0,
            minY: 0,
            maxX: w - 1,
            maxY: h - 1,
            maxRadius: Math.min(w, h) / 2,
          },
        ],
        localRegionMap,
      };
    };

    const base = makeGridPuzzle();
    const firstEmbed = embedNestedDetailLayerIntoPuzzle({
      basePuzzle: base,
      targetLayerId: null,
      selectedRegionIds: new Set([1]),
      subResult: makeSubResult(8, 16),
      imageBlobKey: 'layer_iz_1',
      layerId: 'layer_1',
    });
    assert.equal(firstEmbed.puzzle.nestedLayers?.length, 1);
    const layer1Ref = firstEmbed.puzzle.nestedLayers[0];

    const secondEmbed = embedNestedDetailLayerIntoPuzzle({
      basePuzzle: firstEmbed.puzzle,
      targetLayerId: null,
      selectedRegionIds: new Set([2]),
      subResult: makeSubResult(8, 16),
      imageBlobKey: 'layer_iz_2',
      layerId: 'layer_2',
    });
    assert.equal(
      secondEmbed.puzzle.nestedLayers[0],
      layer1Ref,
      'embedNestedDetailLayerIntoPuzzle must share untouched nested layers by reference'
    );

    const wrapped = wrapPuzzleWithOuterBorderLayer({
      basePuzzle: secondEmbed.puzzle,
      outerSubResult: makeSubResult(24, 24),
      innerBoundsInOuter: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
      previousRootImageBlobKey: 'layer_iz_root_d1',
      previousRootLayerId: 'inner_root',
    });
    assert.equal(wrapped.puzzle.nestedLayers.length, 3);
    const rebasedLayer1 = wrapped.puzzle.nestedLayers.find((l) => l.layerId === 'layer_1');
    assert.ok(rebasedLayer1);
    assert.equal(
      rebasedLayer1.regionMap,
      layer1Ref.regionMap,
      'wrapPuzzleWithOuterBorderLayer must preserve nested layer regionMap reference'
    );
    assert.equal(
      rebasedLayer1.regions,
      layer1Ref.regions,
      'wrapPuzzleWithOuterBorderLayer must preserve nested layer regions array reference'
    );

    const compactA = compressPuzzleRecord(secondEmbed.puzzle);
    const compactB = compressPuzzleRecord(wrapped.puzzle);
    const compactedRebasedL1 = compactB.nestedLayers?.find((l) => l.layerId === 'layer_1');
    assert.ok(compactedRebasedL1);
    assert.equal(
      compactedRebasedL1.rleRegionMap,
      compactA.nestedLayers[0].rleRegionMap,
      'CapyCodec must reuse cached RLE bytes across shallow-copied rebased nested layers'
    );
    const estBytes1 = estimateCompactPuzzleBytes(wrapped.puzzle);
    const estBytes2 = estimateCompactPuzzleBytes(wrapped.puzzle, 'data:image/jpeg;base64,AAAA');
    assert.ok(estBytes2 > estBytes1 && estBytes1 > 0);

    // 6b. isEmptySnapshotsPayload fast scan parity
    assert.equal(isEmptySnapshotsPayload('[]'), true);
    assert.equal(isEmptySnapshotsPayload('  [ \n\t\r ] '), true);
    assert.equal(isEmptySnapshotsPayload('   '), true);
    assert.equal(isEmptySnapshotsPayload('[{"id":"a"}]'), false);
    assert.equal(isEmptySnapshotsPayload('[1]'), false);
    assert.equal(isEmptySnapshotsPayload('{"a":1}'), false);

    const withMockLocalStorage = (fn) => {
      const storeMap = new Map();
      const prevLsDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        writable: true,
        enumerable: true,
        value: {
          getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
          setItem: (k, v) => {
            storeMap.set(k, String(v));
          },
          removeItem: (k) => {
            storeMap.delete(k);
          },
          clear: () => storeMap.clear(),
          key: (i) => Array.from(storeMap.keys())[i] ?? null,
          get length() {
            return storeMap.size;
          },
        },
      });
      try {
        return fn();
      } finally {
        if (prevLsDesc) {
          Object.defineProperty(globalThis, 'localStorage', prevLsDesc);
        } else {
          delete globalThis.localStorage;
        }
      }
    };

    // 6c. PlayerStatsService cache consistency across updates & resetStats
    withMockLocalStorage(() => {
      PlayerStatsService.resetStats();
      assert.deepEqual(PlayerStatsService.loadStats(), DEFAULT_PLAYER_STATS);
      PlayerStatsService.recordRegionsColored(7);
      assert.equal(PlayerStatsService.loadStats().totalRegionsColored, 7);
      PlayerStatsService.resetStats();
      assert.equal(PlayerStatsService.loadStats().totalRegionsColored, 0);
    });

    // 6d. WeakMap buildUnifiedRegionIndex & computeRegionDragSelection early exit
    const idx1 = buildUnifiedRegionIndex(secondEmbed.puzzle);
    const idx2 = buildUnifiedRegionIndex(secondEmbed.puzzle);
    assert.equal(idx1, idx2, 'buildUnifiedRegionIndex must return cached index for same puzzle');

    const dragGrid = makeGridPuzzle();
    const noOpDrag = computeRegionDragSelection(dragGrid, new Set([1]), null, new Set([1]));
    assert.equal(
      noOpDrag,
      null,
      'computeRegionDragSelection must early-exit null when all candidates are already selected'
    );
    const addDrag = computeRegionDragSelection(dragGrid, new Set([1]), null, new Set([2]));
    assert.ok(addDrag && addDrag.changed && addDrag.nextSelected.has(1) && addDrag.nextSelected.has(2));

    // 6e. PaletteDock.getDisplayNumberMap O(R + C log C) REMAINING sort order
    const palCols = [
      { id: 10, r: 200, g: 20, b: 20, hex: '#c81414' },
      { id: 20, r: 20, g: 200, b: 20, hex: '#14c814' },
      { id: 30, r: 20, g: 20, b: 200, hex: '#1414c8' },
    ];
    const palRegs = [
      { id: 1, colorId: 20 },
      { id: 2, colorId: 20 },
      { id: 3, colorId: 20 },
      { id: 4, colorId: 10 },
    ];
    const dispMap = getDisplayNumberMap(palCols, palRegs, 'REMAINING');
    assert.equal(dispMap.get(20), '1');
    assert.equal(dispMap.get(10), '2');
    assert.equal(dispMap.get(30), '3');

    // 6f. Silhouette contours, adaptive gesture smoothing, & dirty-rect highlights
    const silMap = new Int32Array([
      0, 1, 1, 0,
      1, 1, 0, 0,
      0, 1, 1, 0,
      0, 0, 0, 0,
    ]);
    const contours = extractLayerSilhouetteContours(silMap, 4, 4, null);
    assert.ok(
      contours instanceof Float32Array && contours.length >= 4 && contours.length % 4 === 0,
      'extractLayerSilhouetteContours must return packed Float32Array segment quads'
    );
    const openChainMap = new Int32Array([
      1, 1, 2, 2,
      1, 1, 2, 2,
      1, 1, 2, 2,
      0, 0, 0, 0,
    ]);
    const openContours = extractLayerSilhouetteContours(openChainMap, 4, 4, new Set([2]));
    assert.ok(
      openContours instanceof Float32Array &&
        openContours.length >= 4 &&
        openContours.length % 4 === 0,
      'extractLayerSilhouetteContours must extract open boundary chains when skipping filled regions'
    );

    const activeSmooth = resolveLayerImageSmoothing(2, true, false, undefined, true);
    assert.equal(activeSmooth.imageSmoothingEnabled, true);
    assert.equal(activeSmooth.imageSmoothingQuality, 'low');
    const activeDown = resolveLayerImageSmoothing(0.5, false, false, undefined, true);
    assert.equal(activeDown.imageSmoothingEnabled, true);
    assert.equal(activeDown.imageSmoothingQuality, 'medium');

    const hRegById = new Map(base.regions.map((r) => [r.id, r]));
    assert.equal(hasLayerHighlightCandidates(base.regions, new Set([1, 2]), 1, null, true), false);
    assert.equal(hasLayerHighlightCandidates(base.regions, new Set([2]), 1, null, true), true);
    const hData = new Uint8ClampedArray(base.width * base.height * 4);
    const dirtyBox = patchDirtyHighlightRegions(
      hData,
      base.width,
      base.height,
      base.borderMap,
      hRegById,
      new Set([1]),
      new Set(),
      1,
      null,
      true,
      'FULL_REGION',
      'OVERLAY',
      0xfffbbf24,
      base.palette[0]
    );
    assert.deepEqual(dirtyBox, { minX: 0, minY: 0, maxX: 7, maxY: 15 });
    assert.equal(
      patchDirtyHighlightRegions(
        hData,
        base.width,
        base.height,
        base.borderMap,
        hRegById,
        new Set(),
        new Set(),
        1,
        null,
        true,
        'FULL_REGION',
        'OVERLAY',
        0xfffbbf24,
        base.palette[0]
      ),
      null
    );

    const sharedColorPuzzle = makeGridPuzzle();
    sharedColorPuzzle.regions[1].colorId = 1;
    const sharedById = new Map(sharedColorPuzzle.regions.map((r) => [r.id, r]));
    const sharedHData = new Uint8ClampedArray(sharedColorPuzzle.width * sharedColorPuzzle.height * 4);
    assert.equal(
      renderHighlightLayerToImageData(
        sharedHData,
        sharedColorPuzzle.width,
        sharedColorPuzzle.height,
        sharedColorPuzzle.borderMap,
        sharedColorPuzzle.regions,
        new Set(),
        1,
        null,
        true,
        'FULL_REGION',
        'OVERLAY',
        0xfffbbf24,
        sharedColorPuzzle.palette[0]
      ),
      true
    );
    assert.equal(sharedHData[0 * 4 + 3], 255);
    assert.equal(sharedHData[8 * 4 + 3], 255);
    patchDirtyHighlightRegions(
      sharedHData,
      sharedColorPuzzle.width,
      sharedColorPuzzle.height,
      sharedColorPuzzle.borderMap,
      sharedById,
      new Set([1]),
      new Set([1]),
      1,
      null,
      true,
      'FULL_REGION',
      'OVERLAY',
      0xfffbbf24,
      sharedColorPuzzle.palette[0]
    );
    assert.equal(sharedHData[0 * 4 + 3], 0, 'Filled dirty region must clear its highlight pixels');
    assert.equal(
      sharedHData[8 * 4 + 3],
      255,
      'Neighbor highlighted region must keep its highlight pixels intact'
    );
    assert.equal(
      renderHighlightLayerToImageData(
        new Uint8ClampedArray(sharedColorPuzzle.width * sharedColorPuzzle.height * 4),
        sharedColorPuzzle.width,
        sharedColorPuzzle.height,
        sharedColorPuzzle.borderMap,
        sharedColorPuzzle.regions,
        new Set(),
        1,
        null,
        true,
        'BOUNDARY_ONLY',
        'OVERLAY',
        0xfffbbf24,
        sharedColorPuzzle.palette[0]
      ),
      false,
      'BOUNDARY_ONLY without border pixels must report anyPixel === false'
    );

    // 6f-2. didExistingPaletteSwatchesChange skips pure AI swatch appends but catches edits/removals
    const palBefore = [
      { id: 1, r: 200, g: 40, b: 40, hex: '#c82828' },
      { id: 2, r: 40, g: 200, b: 40, hex: '#28c828' },
    ];
    const palAppended = [...palBefore, { id: 3, r: 40, g: 40, b: 200, hex: '#2828c8' }];
    const palEdited = [palBefore[0], { id: 2, r: 45, g: 200, b: 40, hex: '#2dc828' }];
    const palRemoved = [palBefore[0]];
    assert.equal(didExistingPaletteSwatchesChange(palBefore, palBefore), false);
    assert.equal(didExistingPaletteSwatchesChange(palBefore, palAppended), false);
    assert.equal(didExistingPaletteSwatchesChange(palBefore, palEdited), true);
    assert.equal(didExistingPaletteSwatchesChange(palBefore, palRemoved), true);

    // 6f-3. >24 nested layer hydration partitioning & visible-pinned eviction
    {
      const layers30 = Array.from({ length: 30 }, (_, idx) => ({
        layerId: `layer_${idx}`,
        imageBlobKey: `blob_${idx}`,
        depth: 1,
        worldBounds:
          idx < 5
            ? { x: 0.2 + idx * 0.05, y: 0.2, width: 0.1, height: 0.1 }
            : { x: 4.0 + idx * 0.2, y: 4.0, width: 0.1, height: 0.1 },
        width: 4,
        height: 4,
        regions: [],
        regionMap: new Int32Array(16),
        borderMap: new Uint8Array(16),
      }));
      const part = partitionLayersForHydration(
        layers30,
        { width: 100, height: 100 },
        1,
        { x: 0, y: 0 },
        200,
        200
      );
      assert.equal(part.visible.length, 5);
      assert.equal(part.offscreen.length, 25);
      assert.equal(part.visibleKeys.size, 5);

      const hydratedMap = new Map();
      const ownedUrlMap = new Map();
      for (let i = 0; i < layers30.length; i++) {
        hydratedMap.set(layers30[i].imageBlobKey, { id: i });
        ownedUrlMap.set(layers30[i].imageBlobKey, `blob:mock_${i}`);
      }
      const pinnedCacheMap = new Map([
        ['layer_10', { layerId: 'layer_10', layerRef: layers30[10], sourceImage: { id: 10 } }],
      ]);
      evictExcessHydratedLayerImages(hydratedMap, ownedUrlMap, pinnedCacheMap, part.visibleKeys, 24);
      assert.equal(hydratedMap.size, 24);
      for (const vKey of part.visibleKeys) {
        assert.equal(hydratedMap.has(vKey), true, `Visible key ${vKey} must remain pinned`);
      }
      assert.equal(hydratedMap.has('blob_10'), true, 'Active offscreen cache key must outlive cold entries');

      const largeVisible = new Set(layers30.slice(0, 28).map((l) => l.imageBlobKey));
      const hydrated32 = new Map(layers30.map((l, i) => [l.imageBlobKey, { id: i }]));
      const owned32 = new Map(layers30.map((l, i) => [l.imageBlobKey, `blob:mock2_${i}`]));
      evictExcessHydratedLayerImages(hydrated32, owned32, new Map(), largeVisible, 24);
      assert.equal(hydrated32.size, 28, 'Eviction must spare >24 visible keys to avoid thrashing loops');
      assert.equal(hydrated32.has('blob_28'), false);
      assert.equal(hydrated32.has('blob_29'), false);
    }

    // 6g. artworkExporter skips < 0.5px nested layers during preview generation
    let createdCanvases = 0;
    const prevDocDesc = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const noopCtx = {
      fillStyle: '',
      globalCompositeOperation: 'source-over',
      fillRect() {},
      drawImage() {},
      createImageData: (cw, ch) => ({
        width: cw,
        height: ch,
        data: new Uint8ClampedArray(cw * ch * 4),
      }),
      getImageData: (_x, _y, cw, ch) => ({ data: new Uint8ClampedArray(cw * ch * 4) }),
      putImageData() {},
    };
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      writable: true,
      enumerable: true,
      value: {
        createElement: () => {
          createdCanvases += 1;
          return {
            width: 0,
            height: 0,
            getContext: () => noopCtx,
            toDataURL: () => 'data:image/jpeg;base64,OK',
          };
        },
      },
    });
    try {
      const bigPuzzle = makeGridPuzzle();
      bigPuzzle.width = 1000;
      bigPuzzle.height = 1000;
      bigPuzzle.nestedLayers = [
        {
          layerId: 'vis_layer',
          depth: 1,
          worldBounds: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
          width: 4,
          height: 4,
          regions: [],
          regionMap: new Int32Array(16),
          borderMap: new Uint8Array(16),
        },
        {
          layerId: 'tiny_layer',
          depth: 2,
          worldBounds: { x: 0.2, y: 0.2, width: 0.001, height: 0.001 },
          width: 4,
          height: 4,
          regions: [],
          regionMap: new Int32Array(16),
          borderMap: new Uint8Array(16),
        },
      ];
      createdCanvases = 0;
      const previewUrl = generatePreviewDataUrl(bigPuzzle, {}, new Set());
      assert.equal(previewUrl, 'data:image/jpeg;base64,OK');
      // 1 preview canvas + 1 fullCanvas + ONLY 1 layer canvas (tiny_layer < 0.5px skipped)
      assert.equal(
        createdCanvases,
        3,
        `Expected 3 canvases (preview + full + 1 visible nested layer), got ${createdCanvases}`
      );
    } finally {
      if (prevDocDesc) {
        Object.defineProperty(globalThis, 'document', prevDocDesc);
      } else {
        delete globalThis.document;
      }
    }

    // 6h. ActiveSessionStorage & SnapshotStorage read-cache hardening (normalization, cloning, preview freshness)
    withMockLocalStorage(() => {
      idbMod.clearAllPreviewCaches();
      activeSessionMod.clearActiveState();
      activeSessionMod.saveActiveState({
        activeSnapshotId: 'snap-cache-1',
        activeColorId: 2,
        filledRegionIds: [1],
        zoomScale: 0,
        panOffsetX: 0,
        panOffsetY: 0,
        resetEpoch: 3,
      });
      const cachedActive = activeSessionMod.loadActiveState();
      assert.ok(cachedActive);
      assert.equal('savedAt' in cachedActive, false, 'Cached active state must strip internal savedAt');
      assert.equal(cachedActive.zoomScale, 1, 'Cached active state must normalize zoomScale <= 0 to 1');
      assert.equal(cachedActive.resetEpoch, 3);
      cachedActive.filledRegionIds.push(999);
      const reloadedActive = activeSessionMod.loadActiveState();
      assert.deepEqual(reloadedActive?.filledRegionIds, [1]);

      activeSessionMod.saveActiveState({
        activeSnapshotId: 'snap-cache-1',
        activeColorId: 2,
        filledRegionIds: [1, 2],
        zoomScale: 1,
        panOffsetX: 0,
        panOffsetY: 0,
      });
      assert.equal(
        activeSessionMod.loadActiveState()?.resetEpoch,
        3,
        'Saving active state without resetEpoch must preserve existing resetEpoch'
      );

      const origFilled = [1];
      const origColors = { 1: 2 };
      snapshotStorageMod.saveSnapshots(
        [
          {
            id: 'snap-cache-1',
            title: 'Cache Garden (Max Detail (Auto))',
            timestamp: 100,
            lastOpened: 100,
            filledCount: 1,
            totalCount: 4,
            filledRegionIds: origFilled,
            paintedRegionColors: origColors,
            zoomScale: 1,
            panOffsetX: 0,
            panOffsetY: 0,
            resetEpoch: 3,
          },
        ],
        { immediateBackup: true }
      );
      origFilled.push(888);
      origColors[99] = 5;
      idbMod.setCachedPreview('snap-cache-1', 'data:image/png;base64,FRESH');
      const cachedSnaps1 = snapshotStorageMod.loadSnapshots();
      assert.equal(cachedSnaps1.length, 1);
      assert.equal(cachedSnaps1[0].title, 'Cache Garden');
      assert.deepEqual(cachedSnaps1[0].filledRegionIds, [1]);
      assert.deepEqual(cachedSnaps1[0].paintedRegionColors, { 1: 2 });
      assert.equal(cachedSnaps1[0].previewDataUrl, 'data:image/png;base64,FRESH');

      cachedSnaps1[0].filledRegionIds.push(777);
      idbMod.deleteCachedPreview('snap-cache-1');
      const cachedSnaps2 = snapshotStorageMod.loadSnapshots();
      assert.deepEqual(cachedSnaps2[0].filledRegionIds, [1]);
      assert.equal(cachedSnaps2[0].previewDataUrl, undefined);

      activeSessionMod.clearActiveState();
      snapshotStorageMod.saveSnapshots([], { allowEmptyBackup: true, immediateBackup: true });
      idbMod.clearAllPreviewCaches();
    });
  }
}
