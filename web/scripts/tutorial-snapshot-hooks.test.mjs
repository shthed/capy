import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');

function createRef(current) {
  return { current };
}

function createSamplePuzzle() {
  return {
    width: 4,
    height: 4,
    palette: [
      { id: 1, hex: '#ff0000', isLight: false, argb: 0xffff0000, r: 255, g: 0, b: 0 },
      { id: 2, hex: '#00ff00', isLight: true, argb: 0xff00ff00, r: 0, g: 255, b: 0 },
    ],
    regions: [
      { id: 10, colorId: 1, pixels: new Int32Array([0, 1]), centroidX: 1, centroidY: 1, maxRadius: 2 },
      { id: 11, colorId: 1, pixels: new Int32Array([2, 3]), centroidX: 3, centroidY: 1, maxRadius: 2 },
      { id: 12, colorId: 2, pixels: new Int32Array([4, 5]), centroidX: 1, centroidY: 3, maxRadius: 2 },
    ],
    regionMap: new Int32Array(16),
    borderMap: new Uint8Array(16),
    isFreeColor: false,
  };
}

export async function runTutorialSnapshotHooksTests(vite) {
  const exporter = await vite.ssrLoadModule('/src/services/artworkExporter.ts');
  const tutorialMod = await vite.ssrLoadModule('/src/hooks/useTutorialAndOffers.ts');
  const viewportMod = await vite.ssrLoadModule('/src/hooks/useViewportAndShortcuts.ts');
  const paintMod = await vite.ssrLoadModule('/src/hooks/usePaintController.ts');
  const snapshotMod = await vite.ssrLoadModule('/src/hooks/useSnapshotLibrary.ts');
  const typesMod = await vite.ssrLoadModule('/src/types/index.ts');
  const storageMod = await vite.ssrLoadModule('/src/services/StorageService.ts');
  const telemetryMod = await vite.ssrLoadModule('/src/services/telemetry.ts');
  const nativeBridgeMod = await vite.ssrLoadModule('/src/services/NativeBridge.ts');
  const cloudSectionMod = await vite.ssrLoadModule('/src/components/settings/CloudAccountSection.tsx');
  const gameTopBarMod = await vite.ssrLoadModule('/src/components/GameTopBar.tsx');

  // 1. artworkExporter.ts pure helpers & hardening
  assert.equal(exporter.buildArtworkPngFileName('Cozy Capybara! #1'), 'cozy-capybara-1.png');
  assert.equal(exporter.buildArtworkPngFileName('   '), 'capy-artwork.png');
  assert.equal(exporter.buildArtworkPngFileName('!!!'), 'capy-artwork.png');
  assert.equal(exporter.buildArtworkPngFileName('---Hello---'), 'hello.png');
  assert.equal(exporter.buildSnapshotArchiveFileName('My Save (2x)'), 'My_Save__2x_.capy');
  assert.equal(exporter.buildSnapshotArchiveFileName(''), 'puzzle.capy');

  const scaledDims = exporter.computePreviewDimensions(1600, 800, 320);
  assert.equal(scaledDims.width, 320);
  assert.equal(scaledDims.height, 160);
  assert.equal(scaledDims.scale, 0.2);

  const smallDims = exporter.computePreviewDimensions(100, 50, 320);
  assert.equal(smallDims.width, 100);
  assert.equal(smallDims.height, 50);
  assert.equal(smallDims.scale, 1);

  assert.deepEqual(exporter.computePreviewDimensions(NaN, 100), { width: 0, height: 0, scale: 0 });
  assert.deepEqual(exporter.computePreviewDimensions(0, 100), { width: 0, height: 0, scale: 0 });
  assert.deepEqual(exporter.computePreviewDimensions(-50, 100), { width: 0, height: 0, scale: 0 });
  assert.deepEqual(exporter.computePreviewDimensions(Infinity, 100), {
    width: 0,
    height: 0,
    scale: 0,
  });

  const puzzle = createSamplePuzzle();
  puzzle.regionMap.set([10, 10, 11, 11, 12, 12]);
  // SSR safety when document is undefined
  assert.equal(exporter.generatePreviewDataUrl(puzzle, {}, new Set()), '');
  assert.doesNotThrow(() =>
    exporter.exportColoredArtworkPng({
      puzzle,
      sourceImage: {},
      filledRegionIds: new Set(),
      paintedRegionColors: new Map(),
      title: 'SSR Test',
      hapticsEnabled: false,
    })
  );

  function createMockCanvasDocument(blobToEmit) {
    const createdCanvases = [];
    const doc = {
      createElement: (tag) => {
        assert.equal(tag, 'canvas', `Expected canvas element creation, got ${tag}`);
        const drawCalls = [];
        const putImageDataCalls = [];
        const toBlobMimeTypes = [];
        const ctx = {
          globalCompositeOperation: 'source-over',
          createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData: (imgData, x, y) => {
            putImageDataCalls.push({ data: new Uint8ClampedArray(imgData.data), x, y });
          },
          drawImage: (...args) => {
            drawCalls.push({
              arg0: args[0],
              args,
              compositeOp: ctx.globalCompositeOperation,
            });
          },
        };
        const canvas = {
          width: 0,
          height: 0,
          getContext: (kind) => (kind === '2d' ? ctx : null),
          toBlob: (cb, mimeType) => {
            toBlobMimeTypes.push(mimeType);
            toBlobDims.push({ width: canvas.width, height: canvas.height });
            cb(blobToEmit);
          },
        };
        const toBlobDims = [];
        createdCanvases.push({
          canvas,
          ctx,
          drawCalls,
          putImageDataCalls,
          toBlobMimeTypes,
          toBlobDims,
        });
        return canvas;
      },
    };
    return { doc, createdCanvases };
  }

  // Happy-path 100%-completed puzzle: skips mask canvas, passes PNG filename/MIME/Blob & fires haptic
  {
    const prevDoc = globalThis.document;
    const origShare = nativeBridgeMod.NativeBridge.exportOrShareFile;
    const origHaptic = nativeBridgeMod.NativeBridge.haptic;
    const shareCalls = [];
    const hapticCalls = [];
    const fakePngBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' });
    const fakeSourceImage = { id: 'source-img-complete' };
    try {
      const { doc, createdCanvases } = createMockCanvasDocument(fakePngBlob);
      globalThis.document = doc;
      nativeBridgeMod.NativeBridge.exportOrShareFile = async (opts) => {
        shareCalls.push(opts);
      };
      nativeBridgeMod.NativeBridge.haptic = (type, enabled) => {
        hapticCalls.push({ type, enabled });
      };

      exporter.exportColoredArtworkPng({
        puzzle,
        sourceImage: fakeSourceImage,
        filledRegionIds: new Set([10, 11, 12]),
        paintedRegionColors: new Map(),
        title: 'Cozy Capybara! #1',
        hapticsEnabled: true,
      });

      assert.equal(createdCanvases.length, 1, '100%-completed puzzle must skip mask canvas creation');
      assert.deepEqual(createdCanvases[0].toBlobDims, [{ width: puzzle.width, height: puzzle.height }]);
      assert.equal(createdCanvases[0].canvas.width, 0, 'Temporary export canvas must release GPU backing after toBlob');
      assert.equal(createdCanvases[0].canvas.height, 0, 'Temporary export canvas must release GPU backing after toBlob');
      assert.equal(createdCanvases[0].drawCalls.length, 1);
      assert.equal(createdCanvases[0].drawCalls[0].arg0, fakeSourceImage);
      assert.deepEqual(createdCanvases[0].toBlobMimeTypes, ['image/png']);
      assert.equal(shareCalls.length, 1);
      assert.equal(shareCalls[0].title, 'Cozy Capybara! #1');
      assert.equal(shareCalls[0].fileName, 'cozy-capybara-1.png');
      assert.equal(shareCalls[0].mimeType, 'image/png');
      assert.equal(shareCalls[0].data, fakePngBlob);
      assert.deepEqual(hapticCalls, [{ type: 'tick', enabled: true }]);
    } finally {
      globalThis.document = prevDoc;
      nativeBridgeMod.NativeBridge.exportOrShareFile = origShare;
      nativeBridgeMod.NativeBridge.haptic = origHaptic;
    }
  }

  // Partial-fill Color-by-Number: overlays translucent light-slate mask over unfilled pixels only
  {
    const prevDoc = globalThis.document;
    const origShare = nativeBridgeMod.NativeBridge.exportOrShareFile;
    const origHaptic = nativeBridgeMod.NativeBridge.haptic;
    const fakePngBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' });
    const fakeSourceImage = { id: 'source-img-partial' };
    try {
      const { doc, createdCanvases } = createMockCanvasDocument(fakePngBlob);
      globalThis.document = doc;
      nativeBridgeMod.NativeBridge.exportOrShareFile = async () => {};
      nativeBridgeMod.NativeBridge.haptic = () => {};

      exporter.exportColoredArtworkPng({
        puzzle,
        sourceImage: fakeSourceImage,
        filledRegionIds: new Set([10]),
        paintedRegionColors: new Map(),
        title: 'Partial Capy',
        hapticsEnabled: false,
      });

      assert.equal(createdCanvases.length, 2, 'Partial-fill puzzle must allocate a mask canvas');
      const [mainRecord, maskRecord] = createdCanvases;
      assert.equal(maskRecord.putImageDataCalls.length, 1);
      const maskData = maskRecord.putImageDataCalls[0].data;
      // Pixels 0 & 1 belong to filled region 10 -> remain transparent [0, 0, 0, 0]
      assert.deepEqual(Array.from(maskData.slice(0, 4)), [0, 0, 0, 0]);
      assert.deepEqual(Array.from(maskData.slice(4, 8)), [0, 0, 0, 0]);
      // Pixel 2 (unfilled region 11) and pixel 4 (unfilled region 12) -> light-slate mask;
      // Pixel 6 (region 0 cutout / carved nested-layer hole) -> remains transparent [0, 0, 0, 0]
      assert.deepEqual(Array.from(maskData.slice(8, 12)), [248, 250, 252, 230]);
      assert.deepEqual(Array.from(maskData.slice(16, 20)), [248, 250, 252, 230]);
      assert.deepEqual(Array.from(maskData.slice(24, 28)), [0, 0, 0, 0]);
      // Main canvas draws sourceImage first, then composites maskCanvas on top
      assert.equal(mainRecord.drawCalls.length, 2);
      assert.equal(mainRecord.drawCalls[0].arg0, fakeSourceImage);
      assert.equal(mainRecord.drawCalls[1].arg0, maskRecord.canvas);
    } finally {
      globalThis.document = prevDoc;
      nativeBridgeMod.NativeBridge.exportOrShareFile = origShare;
      nativeBridgeMod.NativeBridge.haptic = origHaptic;
    }
  }

  // Free-color (isFreeColor: true and paintedRegionColors.size > 0) multiply compositing path
  {
    const prevDoc = globalThis.document;
    const origShare = nativeBridgeMod.NativeBridge.exportOrShareFile;
    const origHaptic = nativeBridgeMod.NativeBridge.haptic;
    const fakePngBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' });
    const fakeSourceImage = { id: 'source-img-free-color' };
    try {
      nativeBridgeMod.NativeBridge.exportOrShareFile = async () => {};
      nativeBridgeMod.NativeBridge.haptic = () => {};

      // Case A: puzzle.isFreeColor === true
      const freeColorPuzzle = { ...createSamplePuzzle(), isFreeColor: true };
      const harnessA = createMockCanvasDocument(fakePngBlob);
      globalThis.document = harnessA.doc;
      exporter.exportColoredArtworkPng({
        puzzle: freeColorPuzzle,
        sourceImage: fakeSourceImage,
        filledRegionIds: new Set([10, 12]),
        paintedRegionColors: new Map(),
        title: 'Free Color Mode',
        hapticsEnabled: false,
      });
      assert.equal(harnessA.createdCanvases.length, 1, 'Free-color path must not create mask canvas');
      assert.equal(harnessA.createdCanvases[0].putImageDataCalls.length, 1);
      const freeDataA = harnessA.createdCanvases[0].putImageDataCalls[0].data;
      assert.deepEqual(Array.from(freeDataA.slice(0, 4)), [255, 0, 0, 255]);
      assert.deepEqual(Array.from(freeDataA.slice(8, 12)), [255, 255, 255, 255]);
      assert.deepEqual(Array.from(freeDataA.slice(16, 20)), [0, 255, 0, 255]);
      assert.equal(harnessA.createdCanvases[0].drawCalls.length, 1);
      assert.equal(harnessA.createdCanvases[0].drawCalls[0].arg0, fakeSourceImage);
      assert.equal(harnessA.createdCanvases[0].drawCalls[0].compositeOp, 'multiply');
      assert.equal(harnessA.createdCanvases[0].ctx.globalCompositeOperation, 'source-over');

      // Case B: standard puzzle with custom paintedRegionColors override
      const harnessB = createMockCanvasDocument(fakePngBlob);
      globalThis.document = harnessB.doc;
      exporter.exportColoredArtworkPng({
        puzzle,
        sourceImage: fakeSourceImage,
        filledRegionIds: new Set([10]),
        paintedRegionColors: new Map([[10, 2]]),
        title: 'Custom Painted Override',
        hapticsEnabled: false,
      });
      assert.equal(harnessB.createdCanvases.length, 1);
      const freeDataB = harnessB.createdCanvases[0].putImageDataCalls[0].data;
      assert.deepEqual(Array.from(freeDataB.slice(0, 4)), [0, 255, 0, 255]);
      assert.equal(harnessB.createdCanvases[0].drawCalls.length, 1);
      assert.equal(harnessB.createdCanvases[0].drawCalls[0].compositeOp, 'multiply');
      assert.equal(harnessB.createdCanvases[0].ctx.globalCompositeOperation, 'source-over');
    } finally {
      globalThis.document = prevDoc;
      nativeBridgeMod.NativeBridge.exportOrShareFile = origShare;
      nativeBridgeMod.NativeBridge.haptic = origHaptic;
    }
  }

  // Android native bridge dispatch: real NativeBridge.exportOrShareFile -> window.CapyAndroid.shareFile
  {
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    const origHaptic = nativeBridgeMod.NativeBridge.haptic;
    const pngSigBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const androidPngBlob = new Blob([pngSigBytes], { type: 'image/png' });
    let resolveAndroidShare;
    const androidSharePromise = new Promise((resolve) => {
      resolveAndroidShare = resolve;
    });
    let timeoutId;
    try {
      const { doc } = createMockCanvasDocument(androidPngBlob);
      globalThis.document = doc;
      globalThis.window = {
        CapyAndroid: {
          shareFile: (title, fileName, mimeType, base64Data) => {
            resolveAndroidShare({ title, fileName, mimeType, base64Data });
          },
        },
      };
      nativeBridgeMod.NativeBridge.haptic = () => {};

      exporter.exportColoredArtworkPng({
        puzzle,
        sourceImage: {},
        filledRegionIds: new Set([10, 11, 12]),
        paintedRegionColors: new Map(),
        title: 'Android Capy!',
        hapticsEnabled: false,
      });

      const androidCall = await Promise.race([
        androidSharePromise,
        new Promise((_, reject) => {
          timeoutId = setTimeout(
            () => reject(new Error('Timed out waiting for CapyAndroid.shareFile')),
            2000
          );
        }),
      ]);
      assert.equal(androidCall.title, 'Android Capy!');
      assert.equal(androidCall.fileName, 'android-capy.png');
      assert.equal(androidCall.mimeType, 'image/png');
      assert.deepEqual(
        Array.from(Buffer.from(androidCall.base64Data, 'base64')),
        Array.from(pngSigBytes),
        'Android shareFile must receive exact base64-encoded PNG bytes'
      );
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
      globalThis.document = prevDoc;
      if (prevWin === undefined) {
        delete globalThis.window;
      } else {
        globalThis.window = prevWin;
      }
      nativeBridgeMod.NativeBridge.haptic = origHaptic;
    }
  }

  // CloudAccountSection SSR markup: renders export-artwork-png-btn in both showCloudCoopUi modes when wired, omits when undefined
  {
    const { CloudAccountSection } = cloudSectionMod;
    const cloudHubWithPng = renderToStaticMarkup(
      React.createElement(CloudAccountSection, {
        cloudCoop: {
          showCloudCoopUi: true,
          onExportPrintableSvg: () => {},
          onExportArtwork: () => {},
        },
      })
    );
    assert.ok(cloudHubWithPng.includes('data-testid="cloud-coop-hub"'));
    assert.ok(cloudHubWithPng.includes('data-testid="export-artwork-png-btn"'));
    assert.ok(cloudHubWithPng.includes('Save PNG'));
    assert.ok(cloudHubWithPng.includes('title="Save colored artwork as a PNG image (.png)"'));

    const playStoreBarWithPng = renderToStaticMarkup(
      React.createElement(CloudAccountSection, {
        cloudCoop: {
          showCloudCoopUi: false,
          onExportPrintableSvg: () => {},
          onExportArtwork: () => {},
        },
      })
    );
    assert.ok(playStoreBarWithPng.includes('data-testid="saves-share-print-bar"'));
    assert.ok(playStoreBarWithPng.includes('data-testid="export-artwork-png-btn"'));
    assert.ok(playStoreBarWithPng.includes('Save PNG'));

    const cloudHubWithoutPng = renderToStaticMarkup(
      React.createElement(CloudAccountSection, {
        cloudCoop: {
          showCloudCoopUi: true,
          onExportPrintableSvg: () => {},
        },
      })
    );
    assert.equal(
      cloudHubWithoutPng.includes('data-testid="export-artwork-png-btn"'),
      false,
      'CloudAccountSection (cloud-coop-hub) must omit export-artwork-png-btn when onExportArtwork is undefined'
    );

    const playStoreBarWithoutPng = renderToStaticMarkup(
      React.createElement(CloudAccountSection, {
        cloudCoop: {
          showCloudCoopUi: false,
          onExportPrintableSvg: () => {},
        },
      })
    );
    assert.equal(
      playStoreBarWithoutPng.includes('data-testid="export-artwork-png-btn"'),
      false,
      'CloudAccountSection (saves-share-print-bar) must omit export-artwork-png-btn when onExportArtwork is undefined'
    );

    const cloudSectionSrc = fs.readFileSync(
      path.join(webRoot, 'src/components/settings/CloudAccountSection.tsx'),
      'utf8'
    );
    const pngBtnSectionIdx = cloudSectionSrc.indexOf('data-testid="export-artwork-png-btn"');
    assert.ok(pngBtnSectionIdx !== -1, 'CloudAccountSection.tsx must define export-artwork-png-btn');
    const pngBtnSnippet = cloudSectionSrc.slice(pngBtnSectionIdx, pngBtnSectionIdx + 650);
    assert.ok(
      /try\s*\{[\s\S]*?await onExportArtwork\(\)[\s\S]*?ok !== false[\s\S]*?Colored artwork \(\.png\) saved![\s\S]*?Unable to save colored artwork \(\.png\)\. Please try again\.[\s\S]*?catch\s*\(\w+\)\s*\{[\s\S]*?reportSwallowed\('CloudAccountSection\.exportArtwork'[\s\S]*?Unable to save colored artwork \(\.png\)\. Please try again\./.test(
        pngBtnSnippet
      ),
      'CloudAccountSection.tsx must guard await onExportArtwork() with try/catch, reportSwallowed telemetry, and error notice fallback on both false return and caught errors'
    );
  }

  // Share rejection inside canvas.toBlob must be caught and reported via reportSwallowed
  telemetryMod.clearSwallowedErrorLog();
  const prevDoc = globalThis.document;
  const origShare = nativeBridgeMod.NativeBridge.exportOrShareFile;
  try {
    nativeBridgeMod.NativeBridge.exportOrShareFile = async () => {
      throw new Error('simulated share failure');
    };
    globalThis.document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData: () => {},
          drawImage: () => {},
          globalCompositeOperation: 'source-over',
        }),
        toBlob: (cb) => cb(new Blob(['png'])),
      }),
    };
    exporter.exportColoredArtworkPng({
      puzzle,
      sourceImage: {},
      filledRegionIds: new Set([10, 11, 12]),
      paintedRegionColors: new Map(),
      title: 'Share Error Test',
      hapticsEnabled: false,
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(
      telemetryMod
        .getSwallowedErrorLog()
        .some((entry) => entry.scope === 'artworkExporter.exportColoredArtworkPng.share'),
      'exportColoredArtworkPng must report share rejections via reportSwallowed'
    );
  } finally {
    globalThis.document = prevDoc;
    nativeBridgeMod.NativeBridge.exportOrShareFile = origShare;
  }

  // Catch blocks in archive import/export report via reportSwallowed
  telemetryMod.clearSwallowedErrorLog();
  const failedImport = await exporter.importSnapshotsArchive(
    {
      arrayBuffer: async () => {
        throw new Error('simulated read failure');
      },
    },
    false
  );
  assert.equal(failedImport.ok, false);
  assert.ok(
    telemetryMod
      .getSwallowedErrorLog()
      .some((entry) => entry.scope === 'artworkExporter.importSnapshotsArchive'),
    'importSnapshotsArchive must report failures via reportSwallowed'
  );
  const rgba = new Uint8ClampedArray(16 * 4);
  exporter.writeFreeColorRegionPixels(rgba, puzzle, new Set([10, 12]), new Map([[10, 2]]));
  // Pixel 0 belongs to region 10 overridden to color 2 (0, 255, 0)
  assert.deepEqual(Array.from(rgba.slice(0, 4)), [0, 255, 0, 255]);
  // Pixel 2 belongs to unfilled region 11 -> remains opaque white
  assert.deepEqual(Array.from(rgba.slice(8, 12)), [255, 255, 255, 255]);
  // Pixel 4 belongs to region 12 default color 2 (0, 255, 0)
  assert.deepEqual(Array.from(rgba.slice(16, 20)), [0, 255, 0, 255]);

  // 2. useTutorialAndOffers.ts pure helpers + SSR smoke test
  assert.equal(tutorialMod.clampTutorialStepIndex(-5), 0);
  assert.equal(tutorialMod.clampTutorialStepIndex(999), 11);
  assert.equal(tutorialMod.clampTutorialStepIndex(NaN), 0);
  assert.equal(tutorialMod.clampTutorialStepIndex(Infinity), 0);
  assert.equal(tutorialMod.clampTutorialStepIndex(-Infinity), 0);
  assert.equal(tutorialMod.clampTutorialStepIndex(1.7), 1);

  const queue = ['paint_mode', 'free_color', 'saves_export'];
  const firstOffer = tutorialMod.dequeueNextUnseenOffer(queue, (id) => id === 'paint_mode');
  assert.equal(firstOffer?.id, 'free_color');
  assert.deepEqual(queue, ['saves_export']);
  const noneLeft = tutorialMod.dequeueNextUnseenOffer(queue, () => true);
  assert.equal(noneLeft, null);
  assert.deepEqual(queue, []);

  // Unknown offer IDs must be skipped instead of abandoning valid later offers
  const queueWithUnknown = ['nonexistent_offer_id', 'free_color', 'saves_export'];
  const skippedUnknownOffer = tutorialMod.dequeueNextUnseenOffer(queueWithUnknown, () => false);
  assert.equal(skippedUnknownOffer?.id, 'free_color');
  assert.deepEqual(queueWithUnknown, ['saves_export']);

  const baseSettings = storageMod.DEFAULT_SETTINGS;
  assert.deepEqual(
    tutorialMod.classifySettingsChangeForTutorial(
      { ...baseSettings, isFreeColorMode: false },
      { ...baseSettings, isFreeColorMode: true }
    ),
    { action: 'free_color', offer: 'free_color' }
  );
  assert.deepEqual(
    tutorialMod.classifySettingsChangeForTutorial(
      { ...baseSettings, isFreeColorMode: true },
      { ...baseSettings, isFreeColorMode: false }
    ),
    { action: 'free_color' }
  );
  assert.deepEqual(
    tutorialMod.classifySettingsChangeForTutorial(
      { ...baseSettings, hintIntensity: 0.5 },
      { ...baseSettings, hintIntensity: 0.9 }
    ),
    { action: 'hints' }
  );
  assert.deepEqual(
    tutorialMod.classifySettingsChangeForTutorial(
      { ...baseSettings, soundEnabled: true },
      { ...baseSettings, soundEnabled: false }
    ),
    { action: 'settings' }
  );

  const enabledLarge = tutorialMod.toggleTutorialLargeTextSettings({
    ...baseSettings,
    largeText: false,
    textScale: 1.0,
    uiScale: 1.0,
    fatFingerAssist: false,
  });
  assert.equal(enabledLarge.largeText, true);
  assert.equal(enabledLarge.textScale, 1.25);
  assert.equal(enabledLarge.uiScale, 1.25);
  assert.equal(enabledLarge.fatFingerAssist, true);

  const disabledLarge = tutorialMod.toggleTutorialLargeTextSettings(enabledLarge);
  assert.equal(disabledLarge.largeText, false);
  assert.equal(disabledLarge.textScale, 1.0);
  assert.equal(disabledLarge.uiScale, 1.0);

  const modalSpotlight = tutorialMod.deriveTutorialSpotlightState({
    isLoading: false,
    showTutorial: true,
    tutorialStep: 10, // settings modal step
    showSettings: true,
    showPaletteOptions: false,
    isPreviewMode: false,
    activeFeatureOffer: null,
    isFeatureOfferSuppressed: true,
  });
  assert.equal(modalSpotlight.isActive, true);
  assert.equal(modalSpotlight.isModalSpotlight, true);
  assert.equal(modalSpotlight.zIndexClass, 'z-[58]');
  assert.equal(modalSpotlight.variant, 'tutorial');

  const offerSpotlight = tutorialMod.deriveTutorialSpotlightState({
    isLoading: false,
    showTutorial: false,
    tutorialStep: 0,
    showSettings: false,
    showPaletteOptions: false,
    isPreviewMode: false,
    activeFeatureOffer: { id: 'paint_mode', title: 'Paint Mode', description: 'Drag to paint', tutorialStepIndex: 1 },
    isFeatureOfferSuppressed: false,
  });
  assert.equal(offerSpotlight.isActive, true);
  assert.equal(offerSpotlight.variant, 'offer');
  assert.equal(offerSpotlight.targetKey, 'paint_mode');
  assert.equal(offerSpotlight.zIndexClass, 'z-[38]');

  // SSR smoke test for useTutorialAndOffers
  let capturedTutorialApi = null;
  function TutorialHarness() {
    capturedTutorialApi = tutorialMod.useTutorialAndOffers({
      isLoading: false,
      puzzle: null,
      isPreviewMode: false,
      isPreviewModeRef: createRef(false),
      showSettings: false,
      showSettingsRef: createRef(false),
      showPaletteOptions: false,
      activeSettingsTab: 1,
      activeSettingsTabRef: createRef(1),
      settingsRef: createRef(baseSettings),
      exitTutorialReplayRef: createRef(() => {}),
      setIsPreviewMode: () => {},
      setShowSettings: () => {},
      setSettingsInitialTab: () => {},
      setSettingsTabRequestKey: () => {},
      setActiveSettingsTab: () => {},
      handleUpdateSettings: () => {},
    });
    return React.createElement('div', null, String(capturedTutorialApi.showTutorial));
  }
  const tutorialHtml = renderToStaticMarkup(React.createElement(TutorialHarness));
  assert.equal(tutorialHtml, '<div>false</div>');
  assert.equal(typeof capturedTutorialApi.completeTutorial, 'function');
  assert.equal(typeof capturedTutorialApi.triggerFeatureOffer, 'function');
  assert.equal(typeof capturedTutorialApi.handleSettingsTabOpened, 'function');

  // 3. useViewportAndShortcuts.ts pure helpers + SSR smoke test
  assert.equal(viewportMod.isEditableKeyboardTarget({ tagName: 'input' }), true);
  assert.equal(viewportMod.isEditableKeyboardTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(viewportMod.isEditableKeyboardTarget({ tagName: 'SELECT' }), true);
  assert.equal(viewportMod.isEditableKeyboardTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(viewportMod.isEditableKeyboardTarget({ tagName: 'DIV', contentEditable: 'true' }), true);
  assert.equal(
    viewportMod.isEditableKeyboardTarget({ tagName: 'DIV', contentEditable: 'plaintext-only' }),
    true
  );
  assert.equal(viewportMod.isEditableKeyboardTarget({ tagName: 'DIV', contentEditable: '' }), true);
  assert.equal(viewportMod.isEditableKeyboardTarget({ tagName: 'DIV', isContentEditable: false }), false);
  assert.equal(viewportMod.isEditableKeyboardTarget({ tagName: 123 }), false);
  assert.equal(viewportMod.isEditableKeyboardTarget(null), false);
  // Nested elements inside [contenteditable] via closest and parentElement fallback, plus explicit false override
  assert.equal(
    viewportMod.isEditableKeyboardTarget({
      tagName: 'SPAN',
      closest: (sel) => (sel === '[contenteditable]' ? { tagName: 'DIV', contentEditable: 'true' } : null),
    }),
    true
  );
  assert.equal(
    viewportMod.isEditableKeyboardTarget({
      tagName: 'SPAN',
      closest: (sel) =>
        sel === '[contenteditable]'
          ? { tagName: 'DIV', getAttribute: (name) => (name === 'contenteditable' ? 'false' : null) }
          : null,
    }),
    false
  );
  assert.equal(
    viewportMod.isEditableKeyboardTarget({
      tagName: 'SPAN',
      parentElement: {
        tagName: 'P',
        parentElement: { tagName: 'DIV', contentEditable: 'true' },
      },
    }),
    true
  );
  assert.equal(
    viewportMod.isEditableKeyboardTarget({
      tagName: 'SPAN',
      parentElement: {
        tagName: 'DIV',
        contentEditable: 'false',
        parentElement: { tagName: 'DIV', contentEditable: 'true' },
      },
    }),
    false
  );
  assert.equal(
    viewportMod.isEditableKeyboardTarget({
      tagName: 'SPAN',
      contentEditable: 'false',
      closest: (sel) => (sel === '[contenteditable]' ? { tagName: 'DIV', contentEditable: 'true' } : null),
      parentElement: { tagName: 'DIV', contentEditable: 'true' },
    }),
    false
  );

  const baseGameplayCtx = {
    key: 'h',
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    hasPuzzle: true,
    isBlockedOverlay: false,
    isEditableTarget: false,
    isAndroid: false,
  };
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'h' }), 'hint');
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'H' }), 'hint');
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'f' }), 'fullscreen');
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'F' }), 'fullscreen');
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'f', isAndroid: true }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'F', isAndroid: true }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'p' }), 'preview');
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'P' }), 'preview');
  // Key repeat suppression
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'h', repeat: true }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'f', repeat: true }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'p', repeat: true }), null);
  // Modifier bypass (never hijack Ctrl+F, Cmd+P, Alt+H, Ctrl+H, Meta+F, Alt+P)
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'f', ctrlKey: true }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'p', metaKey: true }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'h', altKey: true }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'h', ctrlKey: true }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'f', metaKey: true }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'p', altKey: true }), null);
  // Overlay, editable target, missing puzzle, unknown key, and non-string key guards
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, isBlockedOverlay: true }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, isEditableTarget: true }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, hasPuzzle: false }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 'q' }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: undefined }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: null }), null);
  assert.equal(viewportMod.resolveGameplayShortcutAction({ ...baseGameplayCtx, key: 123 }), null);

  // Runtime dispatch wiring via dispatchGameplayShortcutEvent (e.repeat, modifiers, preventDefault semantics)
  {
    const baseFlags = { hasPuzzle: true, isBlockedOverlay: false, isEditableTarget: false, isAndroid: false };
    const makeKeyEvent = (overrides) => {
      const ev = {
        key: 'h',
        repeat: false,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        defaultPrevented: false,
        preventDefault() {
          ev.defaultPrevented = true;
        },
        ...overrides,
      };
      return ev;
    };
    let hintCalls = 0;
    let fsCalls = 0;
    let previewCalls = 0;

    const repeatEv = makeKeyEvent({ key: 'h', repeat: true });
    assert.equal(
      viewportMod.dispatchGameplayShortcutEvent(repeatEv, baseFlags, {
        onTriggerHintShortcut: () => {
          hintCalls += 1;
          return true;
        },
        onToggleFullscreen: () => {
          fsCalls += 1;
        },
        onTogglePreviewShortcut: () => {
          previewCalls += 1;
        },
      }),
      false
    );
    assert.equal(repeatEv.defaultPrevented, false);
    assert.equal(hintCalls, 0);

    const ctrlFEv = makeKeyEvent({ key: 'f', ctrlKey: true });
    assert.equal(
      viewportMod.dispatchGameplayShortcutEvent(ctrlFEv, baseFlags, {
        onToggleFullscreen: () => {
          fsCalls += 1;
        },
      }),
      false
    );
    assert.equal(ctrlFEv.defaultPrevented, false);
    assert.equal(fsCalls, 0);

    // Already-prevented events must return false and invoke zero callbacks across all 6 keys
    for (const key of ['h', 'H', 'f', 'F', 'p', 'P']) {
      let preventedCallbacks = 0;
      let preventDefaultCalls = 0;
      const preventedEv = makeKeyEvent({
        key,
        defaultPrevented: true,
        preventDefault() {
          preventDefaultCalls += 1;
        },
      });
      assert.equal(
        viewportMod.dispatchGameplayShortcutEvent(preventedEv, baseFlags, {
          onTriggerHintShortcut: () => {
            preventedCallbacks += 1;
            return true;
          },
          onToggleFullscreen: () => {
            preventedCallbacks += 1;
          },
          onTogglePreviewShortcut: () => {
            preventedCallbacks += 1;
          },
        }),
        false
      );
      assert.equal(preventedCallbacks, 0);
      assert.equal(preventDefaultCalls, 0);
    }

    // Malformed non-string e.key values must return false without throwing
    for (const badKey of [undefined, null, 123]) {
      const badEv = makeKeyEvent({ key: badKey });
      assert.equal(
        viewportMod.dispatchGameplayShortcutEvent(badEv, baseFlags, {
          onTriggerHintShortcut: () => true,
          onToggleFullscreen: () => {},
          onTogglePreviewShortcut: () => {},
        }),
        false
      );
      assert.equal(badEv.defaultPrevented, false);
    }

    // Hint no-op (completed/unavailable puzzle) must NOT call preventDefault
    const hintNoopEv = makeKeyEvent({ key: 'h' });
    assert.equal(
      viewportMod.dispatchGameplayShortcutEvent(hintNoopEv, baseFlags, {
        onTriggerHintShortcut: () => false,
        onToggleFullscreen: () => {},
      }),
      true
    );
    assert.equal(hintNoopEv.defaultPrevented, false);

    // Hint triggered MUST call preventDefault
    const hintOkEv = makeKeyEvent({ key: 'H' });
    assert.equal(
      viewportMod.dispatchGameplayShortcutEvent(hintOkEv, baseFlags, {
        onTriggerHintShortcut: () => {
          hintCalls += 1;
          return true;
        },
        onToggleFullscreen: () => {},
      }),
      true
    );
    assert.equal(hintOkEv.defaultPrevented, true);
    assert.equal(hintCalls, 1);

    // Fullscreen web vs Android
    const fsWebEv = makeKeyEvent({ key: 'f' });
    assert.equal(
      viewportMod.dispatchGameplayShortcutEvent(fsWebEv, baseFlags, {
        onToggleFullscreen: () => {
          fsCalls += 1;
        },
      }),
      true
    );
    assert.equal(fsWebEv.defaultPrevented, true);
    assert.equal(fsCalls, 1);

    const fsAndroidEv = makeKeyEvent({ key: 'F' });
    assert.equal(
      viewportMod.dispatchGameplayShortcutEvent(fsAndroidEv, { ...baseFlags, isAndroid: true }, {
        onToggleFullscreen: () => {
          fsCalls += 1;
        },
      }),
      false
    );
    assert.equal(fsAndroidEv.defaultPrevented, false);
    assert.equal(fsCalls, 1);

    // Rejected Promise & synchronous throw from onToggleFullscreen must produce zero unhandledRejection / uncaught throw
    {
      const unhandledRejections = [];
      const warnCalls = [];
      const prevWarn = console.warn;
      const onUnhandled = (reason) => {
        unhandledRejections.push(reason);
      };
      process.on('unhandledRejection', onUnhandled);
      console.warn = (...args) => warnCalls.push(args);
      try {
        let rejectedCalls = 0;
        const rejectFsEv = makeKeyEvent({ key: 'f' });
        assert.equal(
          viewportMod.dispatchGameplayShortcutEvent(rejectFsEv, baseFlags, {
            onToggleFullscreen: () => {
              rejectedCalls += 1;
              return Promise.reject(new DOMException('Fullscreen denied by user', 'NotAllowedError'));
            },
          }),
          true
        );
        assert.equal(rejectFsEv.defaultPrevented, true);
        assert.equal(rejectedCalls, 1);

        let syncThrowCalls = 0;
        const throwFsEv = makeKeyEvent({ key: 'F' });
        assert.equal(
          viewportMod.dispatchGameplayShortcutEvent(throwFsEv, baseFlags, {
            onToggleFullscreen: () => {
              syncThrowCalls += 1;
              throw new Error('sync fullscreen boom');
            },
          }),
          true
        );
        assert.equal(throwFsEv.defaultPrevented, true);
        assert.equal(syncThrowCalls, 1);

        await new Promise((resolve) => setTimeout(resolve, 10));
        assert.equal(unhandledRejections.length, 0);
        assert.equal(warnCalls.length, 2);
      } finally {
        process.off('unhandledRejection', onUnhandled);
        console.warn = prevWarn;
      }
    }

    // Preview toggle
    const previewEv = makeKeyEvent({ key: 'P' });
    assert.equal(
      viewportMod.dispatchGameplayShortcutEvent(previewEv, baseFlags, {
        onToggleFullscreen: () => {},
        onTogglePreviewShortcut: () => {
          previewCalls += 1;
        },
      }),
      true
    );
    assert.equal(previewEv.defaultPrevented, true);
    assert.equal(previewCalls, 1);

    // Non-gameplay key falls through cleanly
    const plusEv = makeKeyEvent({ key: '+' });
    assert.equal(
      viewportMod.dispatchGameplayShortcutEvent(plusEv, baseFlags, {
        onToggleFullscreen: () => {},
      }),
      false
    );
    assert.equal(plusEv.defaultPrevented, false);
  }

  assert.deepEqual(viewportMod.resolveViewportShortcutAction('+'), { kind: 'zoom_in' });
  assert.deepEqual(viewportMod.resolveViewportShortcutAction('-'), { kind: 'zoom_out' });
  assert.deepEqual(viewportMod.resolveViewportShortcutAction('0'), { kind: 'reset_view' });
  assert.deepEqual(viewportMod.resolveViewportShortcutAction('w'), { kind: 'pan', dx: 0, dy: 64 });
  assert.deepEqual(viewportMod.resolveViewportShortcutAction('ArrowRight'), { kind: 'pan', dx: -64, dy: 0 });
  assert.equal(viewportMod.resolveViewportShortcutAction('q'), null);

  const savedExt = { snapshotId: 's1', zoomScale: 2.0, panOffsetX: 10.5, panOffsetY: -4.25 };
  assert.equal(viewportMod.isSameViewportExtent(savedExt, 's1', 2.0, 10.5, -4.25), true);
  assert.equal(viewportMod.isSameViewportExtent(savedExt, 's2', 2.0, 10.5, -4.25), false);
  assert.equal(viewportMod.isSameViewportExtent(savedExt, 's1', 2.1, 10.5, -4.25), false);

  const prevSet = new Set([1, 2, 3]);
  const sameSet = new Set([3, 2, 1]);
  const diffSet = new Set([1, 2, 4]);
  assert.equal(viewportMod.mergeNumberSetIfChanged(prevSet, sameSet), prevSet);
  assert.equal(viewportMod.mergeNumberSetIfChanged(prevSet, diffSet), diffSet);

  let capturedViewportApi = null;
  const viewportTutorialActions = [];
  function ViewportHarness() {
    capturedViewportApi = viewportMod.useViewportAndShortcuts({
      puzzle: null,
      isLoading: false,
      isLoadingRef: createRef(false),
      isReplaying: false,
      showSettings: false,
      showPaletteOptions: false,
      isUndoEnabled: true,
      viewportRef: createRef({ zoomScale: 1, panOffsetX: 0, panOffsetY: 0 }),
      canvasContainerSizeRef: createRef({ width: 800, height: 600 }),
      flushPendingViewportSaveRef: createRef(() => {}),
      snapshotTransitioningRef: createRef(false),
      liveCoopRef: createRef({
        puzzle: null,
        activeSnapshotId: null,
        activeSave: undefined,
        activeTitle: 'Capy',
        filledRegionIds: new Set(),
        paintedRegionColors: new Map(),
        isFreeColorMode: false,
        activeColorId: 1,
        settings: baseSettings,
      }),
      setSnapshots: () => {},
      setActiveColorId: () => {},
      setHintRegionId: () => {},
      handleUndo: () => {},
      handleRedo: () => {},
      dismissPostLoadReplayIfAwaiting: () => false,
      markTutorialActionTried: (action) => {
        viewportTutorialActions.push(action);
      },
      onTriggerHintShortcut: () => false,
      onTogglePreviewShortcut: () => {},
    });
    return React.createElement('div', null, String(capturedViewportApi.isFullscreen));
  }
  const viewportHtml = renderToStaticMarkup(React.createElement(ViewportHarness));
  assert.equal(viewportHtml, '<div>false</div>');
  assert.equal(typeof capturedViewportApi.applyViewport, 'function');
  assert.equal(typeof capturedViewportApi.flushPendingViewportSave, 'function');

  // Exercise handleToggleFullscreen across Android, web enter/exit, unavailable API, and rejected API
  {
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevWarn = console.warn;
    try {
      // 1) Android WebView: skips requestFullscreen and markTutorialActionTried
      let androidReqCalls = 0;
      globalThis.window = { CapyAndroid: {} };
      globalThis.document = {
        fullscreenElement: null,
        documentElement: {
          requestFullscreen: async () => {
            androidReqCalls += 1;
          },
        },
      };
      await capturedViewportApi.handleToggleFullscreen();
      assert.equal(androidReqCalls, 0);
      assert.equal(viewportTutorialActions.length, 0);

      // 2) Web enter fullscreen
      let webReqCalls = 0;
      globalThis.window = {};
      globalThis.document = {
        fullscreenElement: null,
        documentElement: {
          requestFullscreen: async () => {
            webReqCalls += 1;
          },
        },
      };
      await capturedViewportApi.handleToggleFullscreen();
      assert.equal(webReqCalls, 1);
      assert.deepEqual(viewportTutorialActions, ['peek_fullscreen']);

      // 3) Web exit fullscreen
      let webExitCalls = 0;
      globalThis.document = {
        fullscreenElement: {},
        exitFullscreen: async () => {
          webExitCalls += 1;
        },
        documentElement: {},
      };
      await capturedViewportApi.handleToggleFullscreen();
      assert.equal(webExitCalls, 1);

      // 4) Unavailable Fullscreen API: resolves cleanly without throwing
      globalThis.document = {
        fullscreenElement: null,
        documentElement: {},
      };
      await capturedViewportApi.handleToggleFullscreen();

      // 5) Denied/rejected Fullscreen API: caught cleanly without unhandled rejection
      const warnCalls = [];
      console.warn = (...args) => warnCalls.push(args);
      globalThis.document = {
        fullscreenElement: null,
        documentElement: {
          requestFullscreen: async () => {
            throw new Error('NotAllowedError');
          },
        },
      };
      await capturedViewportApi.handleToggleFullscreen();
      assert.equal(warnCalls.length, 1);

      // 6) GameTopBar SSR markup preserves exact aria-label while surfacing (P)/(F) tooltips & aria-keyshortcuts
      const baseTopBarProps = {
        progressPercentage: 42,
        isPreviewMode: false,
        isCompleted: false,
        isFullscreen: false,
        onPickImage: () => {},
        onTogglePreview: () => {},
        onToggleFullscreen: () => {},
        onOpenSettings: () => {},
        onOpenSaves: () => {},
      };
      globalThis.window = {};
      const topBarWebHtml = renderToStaticMarkup(
        React.createElement(gameTopBarMod.GameTopBar, baseTopBarProps)
      );
      assert.ok(topBarWebHtml.includes('aria-label="Show Original Preview"'));
      assert.ok(topBarWebHtml.includes('title="Show Original Preview (P)"'));
      assert.ok(topBarWebHtml.includes('aria-keyshortcuts="P"'));
      assert.ok(topBarWebHtml.includes('aria-label="Display Full Screen"'));
      assert.ok(topBarWebHtml.includes('title="Display Full Screen (F)"'));
      assert.ok(topBarWebHtml.includes('aria-keyshortcuts="F"'));

      const topBarActiveHtml = renderToStaticMarkup(
        React.createElement(gameTopBarMod.GameTopBar, {
          ...baseTopBarProps,
          isPreviewMode: true,
          isFullscreen: true,
        })
      );
      assert.ok(topBarActiveHtml.includes('aria-label="Return to Puzzle"'));
      assert.ok(topBarActiveHtml.includes('title="Return to Puzzle (P)"'));
      assert.ok(topBarActiveHtml.includes('aria-label="Exit Full Screen"'));
      assert.ok(topBarActiveHtml.includes('title="Exit Full Screen (F)"'));

      globalThis.window = { CapyAndroid: {} };
      const topBarAndroidHtml = renderToStaticMarkup(
        React.createElement(gameTopBarMod.GameTopBar, baseTopBarProps)
      );
      assert.ok(topBarAndroidHtml.includes('aria-label="Show Original Preview"'));
      assert.ok(topBarAndroidHtml.includes('title="Show Original Preview"'));
      assert.equal(topBarAndroidHtml.includes('Show Original Preview (P)'), false);
      assert.equal(topBarAndroidHtml.includes('aria-keyshortcuts'), false);
      assert.equal(topBarAndroidHtml.includes('topbar-fullscreen-btn'), false);
    } finally {
      console.warn = prevWarn;
      if (prevWindow === undefined) {
        delete globalThis.window;
      } else {
        globalThis.window = prevWindow;
      }
      if (prevDocument === undefined) {
        delete globalThis.document;
      } else {
        globalThis.document = prevDocument;
      }
    }
  }

  // 4. usePaintController.ts pure helpers + SSR smoke test
  const parsedWhite = paintMod.parseHexToPaletteFields('ffffff');
  assert.equal(parsedWhite?.hex, '#ffffff');
  assert.equal(parsedWhite?.isLight, true);
  assert.equal(parsedWhite?.argb, 0xffffffff);
  const parsedDark = paintMod.parseHexToPaletteFields('#112233');
  assert.equal(parsedDark?.isLight, false);
  assert.equal(parsedDark?.r, 0x11);
  assert.equal(parsedDark?.g, 0x22);
  assert.equal(parsedDark?.b, 0x33);
  const parsedShort = paintMod.parseHexToPaletteFields('#123');
  assert.equal(parsedShort?.hex, '#112233');
  assert.equal(parsedShort?.r, 0x11);
  assert.equal(parsedShort?.g, 0x22);
  assert.equal(parsedShort?.b, 0x33);
  const parsedShortNoHash = paintMod.parseHexToPaletteFields('AbC');
  assert.equal(parsedShortNoHash?.hex, '#aabbcc');
  assert.equal(parsedShortNoHash?.isLight, true);
  assert.equal(paintMod.parseHexToPaletteFields(''), null);
  assert.equal(paintMod.parseHexToPaletteFields('not-a-hex'), null);
  assert.equal(paintMod.parseHexToPaletteFields('#ZZZ'), null);
  assert.equal(paintMod.parseHexToPaletteFields('##ff0000'), null);
  assert.equal(paintMod.parseHexToPaletteFields('#12345'), null);

  assert.equal(paintMod.computeNextCustomColorId([]), 1);
  assert.equal(paintMod.computeNextCustomColorId(puzzle.palette), 3);

  // Prefer visible region 11 over off-screen region 10 for color 1
  const hintVisible = paintMod.selectHintTargetRegion(
    puzzle.regions,
    1,
    new Set(),
    new Set([11])
  );
  assert.equal(hintVisible?.id, 11);
  // Fallback to off-screen region 10 when region 11 is filled
  const hintFallback = paintMod.selectHintTargetRegion(
    puzzle.regions,
    1,
    new Set([11]),
    new Set([11])
  );
  assert.equal(hintFallback?.id, 10);
  // Null when all matching regions are filled
  assert.equal(
    paintMod.selectHintTargetRegion(puzzle.regions, 1, new Set([10, 11]), new Set()),
    null
  );

  const completedIds = paintMod.buildCompletedSnapshotIdSet([
    { id: 'done', filledCount: 10, totalCount: 10 },
    { id: 'wip', filledCount: 5, totalCount: 10 },
    { id: 'empty', filledCount: 0, totalCount: 0 },
  ]);
  assert.deepEqual(Array.from(completedIds), ['done']);

  let capturedPaintApi = null;
  function PaintHarness() {
    capturedPaintApi = paintMod.usePaintController({
      puzzle: null,
      isLoading: false,
      isReplaying: false,
      showSettings: false,
      showPaletteOptions: false,
      filledRegionCount: 0,
      initialSnapshots: [],
      liveCoopRef: createRef({
        puzzle: null,
        activeSnapshotId: null,
        activeSave: undefined,
        activeTitle: 'Capy',
        filledRegionIds: new Set(),
        paintedRegionColors: new Map(),
        isFreeColorMode: false,
        activeColorId: 1,
        settings: baseSettings,
      }),
      viewportRef: createRef({ zoomScale: 1, panOffsetX: 0, panOffsetY: 0 }),
      regionByIdRef: createRef(new Map()),
      visibleColorIdsRef: createRef(new Set()),
      visibleRegionIdsRef: createRef(new Set()),
      sourceImageRef: createRef(null),
      isReplayingRef: createRef(false),
      isPostLoadReplayRef: createRef(false),
      exitReplay: () => {},
      startReplay: () => {},
      emitCoopPaint: () => {},
      isCoopSessionActive: () => false,
      syncUndoStack: () => {},
      syncRedoStack: () => {},
      setPuzzle: () => {},
      setFilledRegionIds: () => {},
      setPaintedRegionColors: () => {},
      setActiveColorId: () => {},
      setHintRegionId: () => {},
      setSnapshots: () => {},
      setLifetimeStats: () => {},
      markTutorialActionTried: () => {},
    });
    return React.createElement('div', null, 'paint-ok');
  }
  assert.equal(renderToStaticMarkup(React.createElement(PaintHarness)), '<div>paint-ok</div>');
  assert.equal(typeof capturedPaintApi.attemptFillRegion, 'function');
  assert.equal(typeof capturedPaintApi.triggerHint, 'function');
  assert.equal(capturedPaintApi.triggerHint(), false);

  // Guard regressions on live usePaintController handlers
  let paintSetPuzzleCalls = 0;
  let paintSetActiveColorCalls = 0;
  let guardedHintRegionId = null;
  const guardedTutorialActions = [];
  const loadedPaintCoopRef = createRef({
    puzzle,
    activeSnapshotId: 'snap-guard',
    activeSave: undefined,
    activeTitle: 'Capy',
    filledRegionIds: new Set([12]), // color 2 is already 100% filled
    paintedRegionColors: new Map(),
    isFreeColorMode: false,
    activeColorId: 1,
    settings: baseSettings,
  });
  let guardedPaintApi = null;
  function GuardedPaintHarness() {
    guardedPaintApi = paintMod.usePaintController({
      puzzle,
      isLoading: false,
      isReplaying: false,
      showSettings: false,
      showPaletteOptions: false,
      filledRegionCount: 1,
      initialSnapshots: [],
      liveCoopRef: loadedPaintCoopRef,
      viewportRef: createRef({ zoomScale: 1, panOffsetX: 0, panOffsetY: 0 }),
      regionByIdRef: createRef(new Map(puzzle.regions.map((r) => [r.id, r]))),
      visibleColorIdsRef: createRef(new Set([1, 2])),
      visibleRegionIdsRef: createRef(new Set([10, 11])),
      sourceImageRef: createRef(null),
      isReplayingRef: createRef(false),
      isPostLoadReplayRef: createRef(false),
      exitReplay: () => {},
      startReplay: () => {},
      emitCoopPaint: () => {},
      isCoopSessionActive: () => false,
      syncUndoStack: () => {},
      syncRedoStack: () => {},
      setPuzzle: () => {
        paintSetPuzzleCalls += 1;
      },
      setFilledRegionIds: () => {},
      setPaintedRegionColors: () => {},
      setActiveColorId: () => {
        paintSetActiveColorCalls += 1;
      },
      setHintRegionId: (id) => {
        guardedHintRegionId = id;
      },
      setSnapshots: () => {},
      setLifetimeStats: () => {},
      markTutorialActionTried: (action) => {
        guardedTutorialActions.push(action);
      },
    });
    return React.createElement('div', null, 'paint-guard-ok');
  }
  assert.equal(
    renderToStaticMarkup(React.createElement(GuardedPaintHarness)),
    '<div>paint-guard-ok</div>'
  );

  assert.doesNotThrow(() =>
    guardedPaintApi.handleApplyPresetPalette({ id: 'empty', name: 'Empty', colors: [] })
  );
  assert.doesNotThrow(() =>
    guardedPaintApi.handleApplyPresetPalette({
      id: 'invalid',
      name: 'Invalid',
      colors: ['not-a-hex', '#ZZZ'],
    })
  );
  guardedPaintApi.handleAddCustomColor('');
  guardedPaintApi.handleAddCustomColor('not-a-hex');
  guardedPaintApi.handleAddCustomColor('##ff0000');
  guardedPaintApi.handleUpdateColor(999, '#112233'); // non-existent colorId
  guardedPaintApi.handleUpdateColor(1, '#ff0000'); // unchanged hex
  guardedPaintApi.handleUpdateColor(1, '#ZZZ'); // invalid hex
  assert.equal(paintSetPuzzleCalls, 0);
  assert.equal(paintSetActiveColorCalls, 0);

  // triggerHint must return false and not mutate activeColorId when target color has no unfilled regions
  assert.equal(guardedPaintApi.triggerHint(999), false);
  assert.equal(guardedPaintApi.triggerHint(2), false);
  assert.equal(loadedPaintCoopRef.current.activeColorId, 1);
  assert.equal(paintSetActiveColorCalls, 0);
  assert.equal(guardedHintRegionId, null);
  assert.equal(guardedTutorialActions.length, 0);

  // triggerHint returns true and records hint target + tutorial action when an unfilled region exists
  assert.equal(guardedPaintApi.triggerHint(1), true);
  assert.ok(guardedHintRegionId === 10 || guardedHintRegionId === 11);
  assert.deepEqual(guardedTutorialActions, ['hint']);

  // 5. useSnapshotLibrary.ts pure helpers + SSR smoke test
  assert.equal(snapshotMod.isDefaultGeneratorConfig(typesMod.DEFAULT_GENERATOR_CONFIG), true);
  assert.equal(snapshotMod.isMaxGeneratorConfig(typesMod.MAX_GENERATOR_CONFIG), true);
  assert.equal(snapshotMod.isDefaultGeneratorConfig(typesMod.MAX_GENERATOR_CONFIG), false);

  assert.equal(
    snapshotMod.resolveBlobIdForSnapshot({
      id: 'snap-1',
      sourceRef: { kind: 'blob', uri: 'blob-uri-9' },
    }),
    'blob-uri-9'
  );
  assert.equal(snapshotMod.resolveBlobIdForSnapshot({ id: 'snap-2' }), 'snap-2');

  assert.equal(
    snapshotMod.shouldUsePrebakedSample({
      skipBootstrap: true,
      prebakedSnapshotId: 'daily-1',
    }),
    false
  );
  assert.equal(
    snapshotMod.shouldUsePrebakedSample({
      skipBootstrap: false,
      forceGeneratorConfig: typesMod.DEFAULT_GENERATOR_CONFIG,
    }),
    true
  );
  assert.equal(
    snapshotMod.shouldUsePrebakedSample({
      skipBootstrap: false,
      forceGeneratorConfig: { ...typesMod.DEFAULT_GENERATOR_CONFIG, maxRegions: 123 },
    }),
    false
  );

  // Monotonic resetEpoch dominance across all 4 sources (including malformed epochs)
  assert.equal(snapshotMod.computeNextResetEpoch(0, 0, 0, 0), 1);
  assert.equal(snapshotMod.computeNextResetEpoch(2, 5, 3, 4), 6);
  assert.equal(snapshotMod.computeNextResetEpoch(undefined, 1, undefined, 7), 8);
  assert.equal(snapshotMod.computeNextResetEpoch(NaN, 2, 1, 0), 3);
  assert.equal(snapshotMod.computeNextResetEpoch(-5, -2, -3, -1), 1);
  assert.equal(snapshotMod.computeNextResetEpoch(-10, -20, -30, -40), 1);
  assert.equal(snapshotMod.computeNextResetEpoch(Infinity, 2, 1, 0), 3);
  assert.equal(snapshotMod.computeNextResetEpoch(1.9, 2.8, undefined, -4), 3);

  // Safe blob: URL commit & revocation plan without premature revocation
  const usedPlan = snapshotMod.resolveBlobUrlCommitPlan(
    'blob:new-1',
    'blob:new-1',
    'blob:old-1'
  );
  assert.equal(usedPlan.nextActiveBlobUrl, 'blob:new-1');
  assert.deepEqual(usedPlan.urlsToRevoke, ['blob:old-1']);

  const unusedPlan = snapshotMod.resolveBlobUrlCommitPlan(
    'blob:unused-1',
    'data:image/jpeg;base64,abc',
    'blob:old-2'
  );
  assert.equal(unusedPlan.nextActiveBlobUrl, null);
  assert.deepEqual(unusedPlan.urlsToRevoke, ['blob:unused-1', 'blob:old-2']);

  const sameUrlPlan = snapshotMod.resolveBlobUrlCommitPlan(
    'blob:same',
    'blob:same',
    'blob:same'
  );
  assert.equal(sameUrlPlan.nextActiveBlobUrl, 'blob:same');
  assert.deepEqual(sameUrlPlan.urlsToRevoke, []);

  // Non-blob URLs must never be placed in urlsToRevoke or nextActiveBlobUrl
  const nonBlobPlan = snapshotMod.resolveBlobUrlCommitPlan(
    'data:image/png;base64,AAA',
    './assets/capybara.webp',
    'https://example.com/old.png'
  );
  assert.equal(nonBlobPlan.nextActiveBlobUrl, null);
  assert.deepEqual(nonBlobPlan.urlsToRevoke, []);

  assert.deepEqual(snapshotMod.computeDetailTileCrop(1000, 600), {
    cropX: 250,
    cropY: 150,
    cropW: 500,
    cropH: 300,
  });
  assert.deepEqual(snapshotMod.computeDetailTileCrop(64, 64), {
    cropX: 0,
    cropY: 0,
    cropW: 64,
    cropH: 64,
  });
  assert.deepEqual(snapshotMod.computeDetailTileCrop(200, 100), {
    cropX: 36,
    cropY: 0,
    cropW: 128,
    cropH: 100,
  });
  assert.deepEqual(snapshotMod.computeDetailTileCrop(0, -10), {
    cropX: 0,
    cropY: 0,
    cropW: 0,
    cropH: 0,
  });
  assert.equal(snapshotMod.buildDetailTileTitle('Capybara'), 'Capybara (2x Detail)');
  assert.equal(
    snapshotMod.buildDetailTileTitle('Capybara (2x Detail)'),
    'Capybara (2x Detail)'
  );

  const mergedSample = snapshotMod.resolvePrebakedSampleProgress({
    sample: {
      id: 's1',
      title: 'Capybara',
      assetPath: './assets/capybara.webp',
      category: 'Animals',
    },
    prebakedSnap: {
      id: 'snap-prebaked',
      title: 'Capybara',
      timestamp: 100,
      lastOpened: 100,
      filledCount: 1,
      totalCount: 3,
      filledRegionIds: [10],
      resetEpoch: 1,
    },
    cachedPuzzle: puzzle,
    deltaFilledIds: [11, 999], // 999 is invalid and must be filtered out
    deltaResetEpoch: 2, // higher epoch dominates local [10]
  });
  assert.deepEqual(mergedSample.orderedIds, [11]);
  assert.equal(mergedSample.mergedEpoch, 2);
  assert.equal(mergedSample.isFree, false);

  let capturedSnapshotApi = null;
  function SnapshotHarness() {
    capturedSnapshotApi = snapshotMod.useSnapshotLibrary({
      puzzle: null,
      sourceImage: null,
      snapshots: [],
      activeSnapshotId: null,
      activeSave: undefined,
      activeTitle: 'Capy',
      filledRegionIds: new Set(),
      paintedRegionColors: new Map(),
      isFreeColorMode: false,
      settings: baseSettings,
      liveCoopRef: createRef({
        puzzle: null,
        activeSnapshotId: null,
        activeSave: undefined,
        activeTitle: 'Capy',
        filledRegionIds: new Set(),
        paintedRegionColors: new Map(),
        isFreeColorMode: false,
        activeColorId: 1,
        settings: baseSettings,
      }),
      latestRenderCoopRef: createRef({
        puzzle: null,
        activeSnapshotId: null,
        activeSave: undefined,
        activeTitle: 'Capy',
        filledRegionIds: new Set(),
        paintedRegionColors: new Map(),
        isFreeColorMode: false,
        activeColorId: 1,
        settings: baseSettings,
      }),
      viewportRef: createRef({ zoomScale: 1, panOffsetX: 0, panOffsetY: 0 }),
      snapshotTransitioningRef: createRef(false),
      snapshotTransitionSeqRef: createRef(0),
      activeBlobUrlRef: createRef(null),
      loadSampleForCoopRef: createRef(null),
      applyViewport: () => {},
      clearPendingViewportSave: () => {},
      resetReplayState: () => {},
      startReplay: () => {},
      syncUndoStack: () => {},
      syncRedoStack: () => {},
      resetActivePuzzleSessionStats: () => {},
      emitCoopUnfill: () => {},
      handleUpdateSettings: () => {},
      setSettings: () => {},
      setSnapshots: () => {},
      setActiveSnapshotId: () => {},
      setPuzzle: () => {},
      setSourceImage: () => {},
      setFilledRegionIds: () => {},
      setPaintedRegionColors: () => {},
      setActiveColorId: () => {},
      setHintRegionId: () => {},
      setIsLoading: () => {},
      setLoadingProgress: () => {},
      setLoadingStatus: () => {},
      setLoadingPayload: () => {},
      setShowSettings: () => {},
      setLifetimeStats: () => {},
      markTutorialActionTried: () => {},
      triggerFeatureOffer: () => {},
    });
    return React.createElement('div', null, 'snapshot-ok');
  }
  assert.equal(renderToStaticMarkup(React.createElement(SnapshotHarness)), '<div>snapshot-ok</div>');
  assert.equal(typeof capturedSnapshotApi.handleLoadSnapshot, 'function');
  assert.equal(typeof capturedSnapshotApi.handleResetProgress, 'function');
  assert.equal(typeof capturedSnapshotApi.handleImportSnapshots, 'function');

  // 6. Static regression & guardrail checks across App.tsx and all M5-6 extracted modules
  const filesToAudit = [
    'src/App.tsx',
    'src/services/artworkExporter.ts',
    'src/hooks/useTutorialAndOffers.ts',
    'src/hooks/useViewportAndShortcuts.ts',
    'src/hooks/usePaintController.ts',
    'src/hooks/useSnapshotLibrary.ts',
  ];

  for (const relPath of filesToAudit) {
    const src = fs.readFileSync(path.join(webRoot, relPath), 'utf8');
    assert.equal(
      /\b(?:localStorage|sessionStorage)\b/.test(src),
      false,
      `${relPath} must not access localStorage/sessionStorage directly`
    );
    assert.equal(
      /\bProviderRegistry\b/.test(src),
      false,
      `${relPath} must not reference ProviderRegistry directly`
    );
    assert.equal(
      /\b(?:oxlint-disable|eslint-disable)\b/.test(src),
      false,
      `${relPath} must not contain oxlint-disable or eslint-disable comments`
    );
    assert.equal(
      /\bcatch\s*\{/.test(src),
      false,
      `${relPath} must not contain parameterless catch { blocks`
    );
  }

  const appSrc = fs.readFileSync(path.join(webRoot, 'src/App.tsx'), 'utf8');
  const appLineCount = appSrc.split('\n').length;
  assert.ok(
    appLineCount < 1500,
    `Expected web/src/App.tsx to be < 1,500 LOC after Stage 5 completion, got ${appLineCount}`
  );
  assert.ok(appSrc.includes('useTutorialAndOffers('), 'App.tsx must wire useTutorialAndOffers');
  assert.ok(
    appSrc.includes('useViewportAndShortcuts('),
    'App.tsx must wire useViewportAndShortcuts'
  );
  assert.ok(appSrc.includes('usePaintController('), 'App.tsx must wire usePaintController');
  assert.ok(appSrc.includes('useSnapshotLibrary('), 'App.tsx must wire useSnapshotLibrary');
  assert.ok(
    appSrc.includes('onTogglePreviewShortcut: handleTopBarTogglePreview'),
    'App.tsx must wire onTogglePreviewShortcut through handleTopBarTogglePreview'
  );
  assert.ok(
    appSrc.includes('onTriggerHintShortcut: handleViewportHintShortcut'),
    'App.tsx must wire onTriggerHintShortcut through handleViewportHintShortcut'
  );
  assert.ok(
    /useIsomorphicLayoutEffect\(\s*\(\)\s*=>\s*\{\s*triggerHintShortcutRef\.current\s*=\s*handleHintShortcut;/.test(
      appSrc
    ),
    'App.tsx must sync triggerHintShortcutRef inside useIsomorphicLayoutEffect'
  );
}
