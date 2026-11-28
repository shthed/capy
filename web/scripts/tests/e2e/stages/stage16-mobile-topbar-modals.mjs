/**
 * [E2E Stage 16] 360x780 mobile GameTopBar lanes (ALPHA #520), OnboardingTutorial, SettingsModal tabs, 2-col Saves layout, FeatureOfferBanner & Create tab hints.
 */
import assert from 'node:assert/strict';
import {
  assertSpotlightAligned,
  captureV3012Screenshot,
  getStableBoundingBox,
  waitForAnimationFrames,
  waitForPuzzleLoaded,
  withContext,
} from '../helpers.mjs';

export async function runStage16MobileTopbarModals(ctx) {
  const { browser, BASE_URL, attachErrorListeners, logE2eStart, logE2ePass } = ctx;
  logE2eStart('Verifying 360x780 mobile GameTopBar lanes (ALPHA #520), OnboardingTutorial, SettingsModal tabs, Saves grid & FeatureOfferBanner...');
  await withContext(browser, { viewport: { width: 360, height: 780 }, hasTouch: true }, async (mobileTopbarContext) => {
    await mobileTopbarContext.addInitScript(() => {
      localStorage.setItem('capy_dev_debug', '1');
    });
    const mobileTopbarPage = await mobileTopbarContext.newPage();
    attachErrorListeners(mobileTopbarPage, 'mobileTopbarPage');
    await mobileTopbarPage.goto(`${BASE_URL}/?capy_channel=alpha&pr=520`, { waitUntil: 'domcontentloaded' });
    await mobileTopbarPage.locator('canvas').first().waitFor({ state: 'visible', timeout: 15000 });
    await mobileTopbarPage.getByTestId('topbar-channel-badge').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(
      (await mobileTopbarPage.getByTestId('topbar-channel-badge').innerText()).trim().toUpperCase(),
      'ALPHA #520',
      'Expected ?capy_channel=alpha&pr=520 to render ALPHA #520 badge'
    );
    await mobileTopbarPage.getByTestId('onboarding-tutorial').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(
      await mobileTopbarPage.getByTestId('topbar-zoom-badge').count(),
      0,
      'Expected topbar-zoom-badge to be absent on 360x780 mobile'
    );

    const leftLaneBox = await mobileTopbarPage.getByTestId('topbar-left-lane').boundingBox();
    const rightLaneBox = await mobileTopbarPage.getByTestId('topbar-right-lane').boundingBox();
    const savesBox = await mobileTopbarPage.getByTestId('topbar-saves-btn').boundingBox();
    const channelBox = await mobileTopbarPage.getByTestId('topbar-channel-badge').boundingBox();
    const settingsBox = await mobileTopbarPage.getByTestId('topbar-settings-btn').boundingBox();
    const leftLaneScrollCheck = await mobileTopbarPage.getByTestId('topbar-left-lane').evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));

    assert.ok(leftLaneBox && rightLaneBox && savesBox && channelBox && settingsBox);
    assert.equal(
      leftLaneBox.x + leftLaneBox.width <= rightLaneBox.x,
      true,
      `topbar-left-lane (${leftLaneBox.x + leftLaneBox.width}) must not overlap topbar-right-lane (${rightLaneBox.x}) at 360x780`
    );
    assert.equal(
      leftLaneScrollCheck.scrollWidth <= leftLaneScrollCheck.clientWidth &&
        channelBox.x + channelBox.width <= leftLaneBox.x + leftLaneBox.width + 1,
      true,
      `ALPHA #520 pill must fit cleanly inside topbar-left-lane without horizontal clipping at 360x780 (${JSON.stringify({ leftLaneScrollCheck, channelBox, leftLaneBox })})`
    );
    assert.equal(
      rightLaneBox.x + rightLaneBox.width <= 360,
      true,
      `topbar-right-lane (${rightLaneBox.x + rightLaneBox.width}) must fit within 360px mobile viewport`
    );
    assert.equal(
      settingsBox.x + settingsBox.width <= 360 && settingsBox.x >= rightLaneBox.x,
      true,
      'Settings button must fit inside right lane and 360px viewport'
    );

    const titleOverflow = await mobileTopbarPage.getByTestId('topbar-saves-title').evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      text: el.textContent || '',
    }));
    assert.equal(
      titleOverflow.scrollWidth <= titleOverflow.clientWidth + 1,
      true,
      `topbar-saves-title ("${titleOverflow.text}") should expand to fit without premature clipping (scrollWidth=${titleOverflow.scrollWidth}, clientWidth=${titleOverflow.clientWidth})`
    );
    await assertSpotlightAligned(mobileTopbarPage, 'tutorial');
    await captureV3012Screenshot(mobileTopbarPage, 'mobile_360x780_step1.png');
    const normalDocOverflow = await mobileTopbarPage.evaluate(() => ({
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
    }));
    assert.equal(
      normalDocOverflow.docOverflow <= 0,
      true,
      `Normal mode at 360x780 with OnboardingTutorial must have zero horizontal document overflow (got ${normalDocOverflow.docOverflow})`
    );
    const mobileTutorialBox = await getStableBoundingBox(mobileTopbarPage.getByTestId('onboarding-tutorial'));
    assert.ok(mobileTutorialBox, 'Expected onboarding-tutorial boundingBox at 360x780');
    assert.equal(
      mobileTutorialBox.x >= 0 && mobileTutorialBox.x + mobileTutorialBox.width <= 360,
      true,
      `OnboardingTutorial (${mobileTutorialBox.x}..${mobileTutorialBox.x + mobileTutorialBox.width}) must fit within 360px mobile viewport`
    );
    assert.equal(
      mobileTutorialBox.height <= 210,
      true,
      `Step 1 compact OnboardingTutorial card height (${mobileTutorialBox.height}px) must stay slim <= 210px on 360x780`
    );
    // Verify Next button stays at exact same (x, y, width, height) <= 1px across basic-feature Steps 1-7 on 360x780 mobile
    const mobileNextRefBox = await getStableBoundingBox(mobileTopbarPage.getByTestId('tutorial-next-btn'));
    assert.ok(mobileNextRefBox, 'Expected Step 1 tutorial-next-btn boundingBox on 360x780 mobile');
    for (let stepNum = 2; stepNum <= 7; stepNum++) {
      await mobileTopbarPage.getByTestId('tutorial-next-btn').click();
      await mobileTopbarPage.waitForFunction(
        (expected) =>
          document.querySelector('[data-testid="tutorial-step-indicator"]')?.textContent?.trim().toUpperCase() ===
          `STEP ${expected} OF 12`,
        stepNum,
        { timeout: 3000 }
      );
      const nextBox = await getStableBoundingBox(mobileTopbarPage.getByTestId('tutorial-next-btn'));
      assert.ok(nextBox, `Expected Step ${stepNum} tutorial-next-btn boundingBox on 360x780 mobile`);
      assert.equal(
        Math.abs(nextBox.x - mobileNextRefBox.x) <= 1 &&
          Math.abs(nextBox.y - mobileNextRefBox.y) <= 1 &&
          Math.abs(nextBox.width - mobileNextRefBox.width) <= 1 &&
          Math.abs(nextBox.height - mobileNextRefBox.height) <= 1,
        true,
        `Mobile 360x780 Step ${stepNum} tutorial-next-btn shifted beyond 1px (ref=${JSON.stringify(mobileNextRefBox)}, got=${JSON.stringify(nextBox)})`
      );
    }
    // Verify Next button stays unclipped and <=1px stable across Steps 1-7 at 125%/125% (Large Text) and 150%/140% (max scale)
    const verifyScaledTutorialSteps1To7 = async (label) => {
      await mobileTopbarPage.getByTestId('tutorial-topics-btn').click();
      await mobileTopbarPage.getByTestId('tutorial-topic-item-0').click();
      await mobileTopbarPage.waitForFunction(
        () =>
          document.querySelector('[data-testid="tutorial-step-indicator"]')?.textContent?.trim().toUpperCase() ===
          'STEP 1 OF 12',
        undefined,
        { timeout: 3000 }
      );
      const refBox = await getStableBoundingBox(mobileTopbarPage.getByTestId('tutorial-next-btn'));
      assert.ok(refBox, `Expected Step 1 tutorial-next-btn boundingBox (${label})`);
      for (let stepNum = 1; stepNum <= 7; stepNum++) {
        if (stepNum > 1) {
          await mobileTopbarPage.getByTestId('tutorial-next-btn').click();
          await mobileTopbarPage.waitForFunction(
            (expected) =>
              document.querySelector('[data-testid="tutorial-step-indicator"]')?.textContent?.trim().toUpperCase() ===
              `STEP ${expected} OF 12`,
            stepNum,
            { timeout: 3000 }
          );
        }
        const metrics = await mobileTopbarPage.evaluate(() => {
          const card = document.querySelector('[data-testid="onboarding-tutorial"]');
          const next = document.querySelector('[data-testid="tutorial-next-btn"]');
          if (!card || !next) return null;
          const cr = card.getBoundingClientRect();
          const nr = next.getBoundingClientRect();
          return {
            vOver: card.scrollHeight - card.clientHeight,
            nextBottom: nr.bottom,
            cardBottom: cr.bottom,
            x: nr.x,
            y: nr.y,
            width: nr.width,
            height: nr.height,
          };
        });
        assert.ok(metrics, `Expected tutorial metrics on Step ${stepNum} (${label})`);
        assert.equal(
          metrics.vOver <= 1 && metrics.nextBottom <= metrics.cardBottom + 1,
          true,
          `${label} Step ${stepNum} tutorial-next-btn clipped or card overflowed (${JSON.stringify(metrics)})`
        );
        assert.equal(
          Math.abs(metrics.x - refBox.x) <= 1 &&
            Math.abs(metrics.y - refBox.y) <= 1 &&
            Math.abs(metrics.width - refBox.width) <= 1 &&
            Math.abs(metrics.height - refBox.height) <= 1,
          true,
          `${label} Step ${stepNum} tutorial-next-btn shifted beyond 1px (ref=${JSON.stringify(refBox)}, got=${JSON.stringify(metrics)})`
        );
      }
    };
    await mobileTopbarPage.getByTestId('tutorial-large-text-btn').click();
    await mobileTopbarPage.waitForFunction(() => document.documentElement.dataset.largeText === 'true', undefined, { timeout: 3000 });
    await verifyScaledTutorialSteps1To7('360x780 Large Text 125%/125%');
    await mobileTopbarPage.evaluate(() => {
      document.documentElement.style.setProperty('--capy-text-scale', '1.5');
      document.documentElement.style.setProperty('--capy-ui-scale', '1.4');
    });
    await verifyScaledTutorialSteps1To7('360x780 Max Scale 150%/140%');
    await mobileTopbarPage.getByTestId('tutorial-large-text-btn').click();
    await mobileTopbarPage.waitForFunction(() => document.documentElement.dataset.largeText === 'false', undefined, { timeout: 3000 });
    await mobileTopbarPage.getByTestId('tutorial-topics-btn').click();
    await mobileTopbarPage.getByTestId('tutorial-topic-item-0').click();
    await mobileTopbarPage.waitForFunction(
      () =>
        document.querySelector('[data-testid="tutorial-step-indicator"]')?.textContent?.trim().toUpperCase() ===
        'STEP 1 OF 12',
      undefined,
      { timeout: 3000 }
    );
    await mobileTopbarPage.getByTestId('tutorial-topics-btn').click();
    await mobileTopbarPage.getByTestId('tutorial-topics-drawer').waitFor({ state: 'visible', timeout: 3000 });
    const normalTopicsBox = await getStableBoundingBox(mobileTopbarPage.getByTestId('tutorial-topics-drawer'));
    assert.ok(normalTopicsBox, 'Expected normal tutorial-topics-drawer boundingBox at 360x780');
    assert.equal(
      normalTopicsBox.x >= 0 && normalTopicsBox.x + normalTopicsBox.width <= 360,
      true,
      `Normal tutorial-topics-drawer (${normalTopicsBox.x}..${normalTopicsBox.x + normalTopicsBox.width}) must fit within 360px mobile viewport`
    );
    const normalTopicsOverflow = await mobileTopbarPage.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    assert.equal(normalTopicsOverflow <= 0, true, `Normal tutorial-topics-drawer must have zero overflow (got ${normalTopicsOverflow})`);
    await mobileTopbarPage.getByTestId('tutorial-topic-item-6').click();
    await mobileTopbarPage.getByTestId('tutorial-topics-drawer').waitFor({ state: 'hidden', timeout: 3000 });
    const mobileStep7Metrics = await assertSpotlightAligned(mobileTopbarPage, 'tutorial');
    assert.equal(mobileStep7Metrics.ringCount, 2, 'Mobile Step 7 must highlight both Eye and Full Screen');
    assert.equal(
      mobileStep7Metrics.pointerSpan >= 10,
      true,
      `Mobile Step 7 topbar pointer must have uncrushed stem (${mobileStep7Metrics.pointerSpan}px)`
    );
    await captureV3012Screenshot(mobileTopbarPage, 'mobile_360x780_step7_spotlight.png');

    // Open SettingsModal on 360x780 mobile and verify all header tabs fit without horizontal clipping
    await mobileTopbarPage.getByTestId('topbar-settings-btn').click();
    const tabsContainer = mobileTopbarPage.getByTestId('settings-modal-tabs');
    const closeBtn = mobileTopbarPage.getByTestId('settings-modal-close');
    await tabsContainer.waitFor({ state: 'visible', timeout: 5000 });
    await closeBtn.waitFor({ state: 'visible', timeout: 5000 });

    const tabsOverflow = await tabsContainer.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    assert.equal(
      tabsOverflow.scrollWidth <= tabsOverflow.clientWidth,
      true,
      `SettingsModal tabs must not overflow horizontally at 360x780 (scrollWidth=${tabsOverflow.scrollWidth}, clientWidth=${tabsOverflow.clientWidth})`
    );

    const tabsBox = await tabsContainer.boundingBox();
    const closeBox = await closeBtn.boundingBox();
    assert.ok(tabsBox && closeBox);
    for (const tabKey of ['about', 'settings', 'hints', 'create', 'saves']) {
      const tabBox = await mobileTopbarPage.getByTestId(`settings-tab-${tabKey}`).boundingBox();
      assert.ok(tabBox, `Expected settings-tab-${tabKey} boundingBox to exist`);
      assert.equal(
        tabBox.x >= tabsBox.x && tabBox.x + tabBox.width <= closeBox.x,
        true,
        `settings-tab-${tabKey} (${tabBox.x}..${tabBox.x + tabBox.width}) must fit inside tabs container (${tabsBox.x}) and to the left of close button (${closeBox.x})`
      );
    }

    // Toggle Large Text (Low-Vision) mode at 360x780 and verify zero clipping in SettingsModal and GameTopBar (including ALPHA #520)
    await mobileTopbarPage.getByTestId('settings-tab-settings').click();
    const largeTextSwitch = mobileTopbarPage.getByTestId('setting-large-text');
    await largeTextSwitch.waitFor({ state: 'visible', timeout: 5000 });
    await largeTextSwitch.click();
    await mobileTopbarPage.waitForFunction(
      () => document.documentElement.dataset.largeText === 'true',
      undefined,
      { timeout: 3000 }
    );
    assert.equal(
      await mobileTopbarPage.evaluate(() => document.documentElement.dataset.largeText),
      'true',
      'setting-large-text must set data-large-text="true"'
    );
    const largeTabsOverflow = await tabsContainer.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    assert.equal(
      largeTabsOverflow.scrollWidth <= largeTabsOverflow.clientWidth,
      true,
      `Large Text SettingsModal tabs must not overflow at 360x780 (scrollWidth=${largeTabsOverflow.scrollWidth}, clientWidth=${largeTabsOverflow.clientWidth})`
    );
    await closeBtn.click();
    await closeBtn.waitFor({ state: 'hidden', timeout: 3000 });
    const [largeLeftLaneBox, largeRightLaneBox, largeChannelBox] = await Promise.all([
      getStableBoundingBox(mobileTopbarPage.getByTestId('topbar-left-lane')),
      getStableBoundingBox(mobileTopbarPage.getByTestId('topbar-right-lane')),
      getStableBoundingBox(mobileTopbarPage.getByTestId('topbar-channel-badge')),
    ]);
    const largeLeftScrollCheck = await mobileTopbarPage.getByTestId('topbar-left-lane').evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    assert.ok(largeLeftLaneBox && largeRightLaneBox && largeChannelBox);
    assert.equal(
      largeLeftLaneBox.x + largeLeftLaneBox.width <= largeRightLaneBox.x &&
        largeRightLaneBox.x + largeRightLaneBox.width <= 360,
      true,
      'Large Text GameTopBar lanes must not overlap or exceed 360px viewport'
    );
    assert.equal(
      largeLeftScrollCheck.scrollWidth <= largeLeftScrollCheck.clientWidth &&
        largeChannelBox.x + largeChannelBox.width <= largeLeftLaneBox.x + largeLeftLaneBox.width + 1,
      true,
      `Large Text ALPHA #520 pill must fit cleanly inside topbar-left-lane at 360x780 (${JSON.stringify({ largeLeftScrollCheck, largeChannelBox, largeLeftLaneBox })})`
    );
    await assertSpotlightAligned(mobileTopbarPage, 'tutorial');
    await captureV3012Screenshot(mobileTopbarPage, 'mobile_360x780_step7_largetext.png');
    const largeDocOverflow = await mobileTopbarPage.evaluate(() => ({
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
    }));
    assert.equal(
      largeDocOverflow.docOverflow <= 0,
      true,
      `Large Text mode at 360x780 must have zero horizontal document overflow (got ${largeDocOverflow.docOverflow})`
    );
    const largeTutorialBox = await getStableBoundingBox(mobileTopbarPage.getByTestId('onboarding-tutorial'));
    assert.ok(largeTutorialBox, 'Expected Large Text onboarding-tutorial boundingBox at 360x780');
    assert.equal(
      largeTutorialBox.x >= 0 && largeTutorialBox.x + largeTutorialBox.width <= 360,
      true,
      `Large Text OnboardingTutorial (${largeTutorialBox.x}..${largeTutorialBox.x + largeTutorialBox.width}) must fit within 360px mobile viewport`
    );
    await mobileTopbarPage.getByTestId('tutorial-topics-btn').click();
    await mobileTopbarPage.getByTestId('tutorial-topics-drawer').waitFor({ state: 'visible', timeout: 3000 });
    const largeTopicsBox = await getStableBoundingBox(mobileTopbarPage.getByTestId('tutorial-topics-drawer'));
    assert.ok(largeTopicsBox, 'Expected Large Text tutorial-topics-drawer boundingBox at 360x780');
    assert.equal(
      largeTopicsBox.x >= 0 && largeTopicsBox.x + largeTopicsBox.width <= 360,
      true,
      `Large Text tutorial-topics-drawer (${largeTopicsBox.x}..${largeTopicsBox.x + largeTopicsBox.width}) must fit within 360px mobile viewport`
    );
    const largeTopicsOverflow = await mobileTopbarPage.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    assert.equal(largeTopicsOverflow <= 0, true, `Large Text tutorial-topics-drawer must have zero overflow (got ${largeTopicsOverflow})`);
    await mobileTopbarPage.getByTestId('tutorial-topics-btn').click();
    await mobileTopbarPage.getByTestId('tutorial-topics-drawer').waitFor({ state: 'hidden', timeout: 3000 });
    // Re-open SettingsModal, turn off Large Text, and continue Saves tab verification
    await mobileTopbarPage.getByTestId('topbar-settings-btn').click();
    await mobileTopbarPage.getByTestId('settings-tab-settings').waitFor({ state: 'visible', timeout: 3000 });
    await mobileTopbarPage.getByTestId('settings-tab-settings').click();
    await mobileTopbarPage.getByTestId('setting-large-text').waitFor({ state: 'visible', timeout: 3000 });
    await mobileTopbarPage.getByTestId('setting-large-text').click();
    await mobileTopbarPage.waitForFunction(
      () => document.documentElement.dataset.largeText !== 'true',
      undefined,
      { timeout: 3000 }
    );

    // Verify 360x780 Saves tab renders Thumbnails grid first, 2-column mobile grid, static action bar, and zero horizontal overflow
    await mobileTopbarPage.getByTestId('settings-tab-saves').click();
    await mobileTopbarPage.getByTestId('saves-list-thumbnails').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(
      await mobileTopbarPage.getByTestId('saves-list-section').getAttribute('data-view-mode'),
      'THUMBNAILS'
    );
    assert.equal(
      await mobileTopbarPage.getByTestId('saves-view-thumbnails-btn').getAttribute('aria-pressed'),
      'true'
    );
    assert.equal(await mobileTopbarPage.getByTestId('cloud-coop-hub').count(), 0);
    assert.equal(await mobileTopbarPage.getByTestId('topbar-coop-btn').count(), 0);
    const [mSavesListBox, mSavesActionBox, mSavesShareBox] = await Promise.all([
      mobileTopbarPage.getByTestId('saves-list-section').boundingBox(),
      mobileTopbarPage.getByTestId('selected-save-action-bar').boundingBox(),
      mobileTopbarPage.getByTestId('saves-share-print-bar').boundingBox(),
    ]);
    assert.ok(mSavesListBox && mSavesActionBox && mSavesShareBox);
    assert.equal(
      mSavesListBox.y + mSavesListBox.height <= mSavesActionBox.y + 1,
      true,
      `360x780 Saves list (${mSavesListBox.y + mSavesListBox.height}) must appear above selected-save-action-bar (${mSavesActionBox.y})`
    );
    assert.equal(
      mSavesActionBox.y + mSavesActionBox.height <= mSavesShareBox.y + 1,
      true,
      `360x780 selected-save-action-bar (${mSavesActionBox.y + mSavesActionBox.height}) must appear above saves-share-print-bar (${mSavesShareBox.y})`
    );
    const firstTwoSaveCards = mobileTopbarPage.locator('[data-testid="saves-list-thumbnails"] [data-testid^="save-card-"]');
    if ((await firstTwoSaveCards.count()) >= 2) {
      const [c0, c1] = await Promise.all([
        firstTwoSaveCards.nth(0).boundingBox(),
        firstTwoSaveCards.nth(1).boundingBox(),
      ]);
      assert.ok(c0 && c1);
      assert.equal(
        Math.abs(c0.y - c1.y) < 4 && c1.x > c0.x && c1.x + c1.width <= 360,
        true,
        `360x780 Saves Thumbnails must place 2 cards side-by-side within 360px (c0=${JSON.stringify(c0)}, c1=${JSON.stringify(c1)})`
      );
    }
    const mobileSavesHorizontalOverflow = await mobileTopbarPage.getByTestId('saves-list-section').evaluate((el) => {
      let node = el.parentElement;
      let scroller = null;
      while (node && node !== document.body) {
        const oy = window.getComputedStyle(node).overflowY;
        if (oy === 'auto' || oy === 'scroll') {
          scroller = node;
          break;
        }
        if (node.getAttribute('role') === 'dialog') break;
        node = node.parentElement;
      }
      return scroller ? scroller.scrollWidth > scroller.clientWidth : false;
    });
    assert.equal(
      mobileSavesHorizontalOverflow,
      false,
      '360x780 Saves tab must have zero horizontal overflow'
    );
    const actionBarPosition = await mobileTopbarPage.getByTestId('selected-save-action-bar').evaluate((el) => {
      const ownPos = window.getComputedStyle(el).position;
      const parentPos = el.parentElement ? window.getComputedStyle(el.parentElement).position : '';
      return { ownPos, parentPos };
    });
    assert.equal(
      actionBarPosition.ownPos !== 'sticky' && actionBarPosition.parentPos !== 'sticky',
      true,
      `selected-save-action-bar must not be sticky (${JSON.stringify(actionBarPosition)})`
    );
    await mobileTopbarPage.getByTestId('saves-share-print-bar').scrollIntoViewIfNeeded();
    await waitForAnimationFrames(mobileTopbarPage, 2);
    const [mActionAfterScroll, mShareAfterScroll] = await Promise.all([
      mobileTopbarPage.getByTestId('selected-save-action-bar').boundingBox(),
      mobileTopbarPage.getByTestId('saves-share-print-bar').boundingBox(),
    ]);
    assert.ok(mActionAfterScroll && mShareAfterScroll);
    assert.equal(
      mActionAfterScroll.y + mActionAfterScroll.height <= mShareAfterScroll.y + 1,
      true,
      `After scrolling to saves-share-print-bar, non-sticky selected-save-action-bar (${mActionAfterScroll.y + mActionAfterScroll.height}) must remain above bar (${mShareAfterScroll.y})`
    );

    // Close SettingsModal, skip OnboardingTutorial, and verify FeatureOfferBanner fits within 360x780 with zero overflow in both normal & Large Text mode
    await closeBtn.click();
    await mobileTopbarPage.getByTestId('tutorial-skip-btn').click();
    await mobileTopbarPage.getByTestId('onboarding-tutorial').waitFor({ state: 'hidden', timeout: 3000 });
    await mobileTopbarPage.locator('[data-testid="paint-mode-btn"]').click();
    await mobileTopbarPage.getByTestId('feature-offer-banner').waitFor({ state: 'visible', timeout: 3000 });
    await assertSpotlightAligned(mobileTopbarPage, 'offer');
    const mobileOfferBox = await getStableBoundingBox(mobileTopbarPage.getByTestId('feature-offer-banner'));
    assert.ok(mobileOfferBox, 'Expected feature-offer-banner boundingBox at 360x780');
    assert.equal(
      mobileOfferBox.x >= 0 && mobileOfferBox.x + mobileOfferBox.width <= 360,
      true,
      `FeatureOfferBanner (${mobileOfferBox.x}..${mobileOfferBox.x + mobileOfferBox.width}) must fit within 360px mobile viewport`
    );
    const mobileOfferOverflow = await mobileTopbarPage.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    assert.equal(mobileOfferOverflow <= 0, true, `FeatureOfferBanner at 360x780 must have zero overflow (got ${mobileOfferOverflow})`);
    await mobileTopbarPage.getByTestId('feature-offer-dismiss-btn').click();
    await mobileTopbarPage.getByTestId('feature-offer-banner').waitFor({ state: 'hidden', timeout: 3000 });

    // Enable Large Text and trigger create_gallery offer to verify FeatureOfferBanner bounds & overflow in Large Text mode at 360x780
    await mobileTopbarPage.getByTestId('topbar-settings-btn').click();
    await mobileTopbarPage.getByTestId('settings-tab-settings').click();
    await mobileTopbarPage.getByTestId('setting-large-text').click();
    await mobileTopbarPage.getByTestId('settings-tab-create').click();
    await closeBtn.click();
    await mobileTopbarPage.getByTestId('feature-offer-banner').waitFor({ state: 'visible', timeout: 3000 });
    await assertSpotlightAligned(mobileTopbarPage, 'offer');
    const largeOfferBox = await getStableBoundingBox(mobileTopbarPage.getByTestId('feature-offer-banner'));
    assert.ok(largeOfferBox, 'Expected Large Text feature-offer-banner boundingBox at 360x780');
    assert.equal(
      largeOfferBox.x >= 0 && largeOfferBox.x + largeOfferBox.width <= 360,
      true,
      `Large Text FeatureOfferBanner (${largeOfferBox.x}..${largeOfferBox.x + largeOfferBox.width}) must fit within 360px mobile viewport`
    );
    const largeOfferOverflow = await mobileTopbarPage.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    assert.equal(largeOfferOverflow <= 0, true, `Large Text FeatureOfferBanner at 360x780 must have zero overflow (got ${largeOfferOverflow})`);

    // Verify 100% progress pill + ALPHA #520 fits cleanly at 360x780 in both Large Text and Normal modes
    const seededComplete = await mobileTopbarPage.evaluate(async () => {
      const snaps = window.capyStorage.loadSnapshots();
      const active = window.capyStorage.loadActiveState();
      const targetId = active?.activeSnapshotId || snaps[0]?.id;
      const puz = targetId ? await window.capyStorage.loadPuzzleData(targetId) : null;
      if (!targetId || !puz || !Array.isArray(puz.regions) || puz.regions.length === 0) return null;
      const allIds = puz.regions.map((r) => r.id);
      window.capyStorage.updateSnapshotProgress(targetId, allIds.length, allIds.length, allIds);
      window.capyStorage.saveActiveState({
        ...(active || {}),
        activeSnapshotId: targetId,
        filledRegionIds: allIds,
      });
      const verifiedActive = window.capyStorage.loadActiveState();
      const verifiedSnap = window.capyStorage.loadSnapshots().find((s) => s.id === targetId);
      return {
        targetId,
        expectedCount: allIds.length,
        activeCount: verifiedActive?.filledRegionIds?.length ?? 0,
        snapCount: verifiedSnap?.filledCount ?? 0,
      };
    });
    assert.ok(seededComplete && seededComplete.expectedCount > 0, 'Expected non-empty puzzle regions for 100% progress test');
    assert.equal(seededComplete.activeCount, seededComplete.expectedCount, 'Expected activeState filledRegionIds to persist before reload');
    assert.equal(seededComplete.snapCount, seededComplete.expectedCount, 'Expected snapshot filledCount to persist before reload');
    await mobileTopbarPage.reload({ waitUntil: 'domcontentloaded' });
    await waitForPuzzleLoaded(mobileTopbarPage);
    if (await mobileTopbarPage.getByTestId('replay-exit-btn').isVisible()) {
      await mobileTopbarPage.getByTestId('replay-exit-btn').click();
    }
    await mobileTopbarPage.waitForFunction(
      () => document.querySelector('[data-testid="topbar-saves-btn"]')?.textContent?.includes('100%'),
      { timeout: 5000 }
    );
    assert.equal(
      (await mobileTopbarPage.getByTestId('topbar-saves-btn').innerText()).includes('100%'),
      true,
      'Expected topbar-saves-btn to display 100% after completing puzzle'
    );
    const [large100LaneBox, large100ChannelBox] = await Promise.all([
      getStableBoundingBox(mobileTopbarPage.getByTestId('topbar-left-lane')),
      getStableBoundingBox(mobileTopbarPage.getByTestId('topbar-channel-badge')),
    ]);
    const large100ScrollCheck = await mobileTopbarPage.getByTestId('topbar-left-lane').evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    assert.ok(large100LaneBox && large100ChannelBox);
    assert.equal(
      large100ScrollCheck.scrollWidth <= large100ScrollCheck.clientWidth &&
        large100ChannelBox.x + large100ChannelBox.width <= large100LaneBox.x + large100LaneBox.width + 1,
      true,
      `Large Text ALPHA #520 + 100% must fit inside topbar-left-lane at 360x780 (${JSON.stringify({ large100ScrollCheck, large100ChannelBox, large100LaneBox })})`
    );
    // Toggle Large Text back OFF and verify Normal 100% + ALPHA #520
    await mobileTopbarPage.getByTestId('topbar-settings-btn').click();
    await mobileTopbarPage.getByTestId('settings-tab-settings').click();
    await mobileTopbarPage.getByTestId('setting-large-text').click();
    await mobileTopbarPage.getByTestId('settings-modal-close').click();
    await mobileTopbarPage.waitForFunction(() => document.documentElement.dataset.largeText !== 'true', { timeout: 3000 });
    await mobileTopbarPage.getByTestId('settings-modal-close').waitFor({ state: 'hidden', timeout: 3000 });
    const [normal100LaneBox, normal100ChannelBox] = await Promise.all([
      getStableBoundingBox(mobileTopbarPage.getByTestId('topbar-left-lane')),
      getStableBoundingBox(mobileTopbarPage.getByTestId('topbar-channel-badge')),
    ]);
    const normal100ScrollCheck = await mobileTopbarPage.getByTestId('topbar-left-lane').evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    assert.ok(normal100LaneBox && normal100ChannelBox);
    assert.equal(
      normal100ScrollCheck.scrollWidth <= normal100ScrollCheck.clientWidth &&
        normal100ChannelBox.x + normal100ChannelBox.width <= normal100LaneBox.x + normal100LaneBox.width + 1,
      true,
      `Normal ALPHA #520 + 100% must fit inside topbar-left-lane at 360x780 (${JSON.stringify({ normal100ScrollCheck, normal100ChannelBox, normal100LaneBox })})`
    );

    // Verify Create tab above-the-fold style/hint bar, Style Guide reorder, and (i) hint tooltips at 360x780
    await mobileTopbarPage.getByTestId('topbar-settings-btn').click();
    await mobileTopbarPage.getByTestId('settings-tab-create').click();
    const mobileHintBar = mobileTopbarPage.getByTestId('create-style-hint-bar');
    await mobileHintBar.waitFor({ state: 'visible', timeout: 3000 });
    const defaultHintBarText = await mobileHintBar.innerText();
    assert.equal(
      defaultHintBarText.includes('Built-in Gallery: Max Detail') && defaultHintBarText.includes('Photo Uploads: Auto'),
      true,
      `create-style-hint-bar must clearly show Gallery Max vs Custom Uploads default mode (got '${defaultHintBarText}')`
    );

    const mobileDailyBox = await mobileTopbarPage.getByTestId('daily-puzzle-card').boundingBox();
    const mobileHintBarBox = await mobileHintBar.boundingBox();
    const mobileSearchBox = await mobileTopbarPage.getByTestId('gallery-search-input').boundingBox();
    assert.ok(mobileDailyBox && mobileHintBarBox && mobileSearchBox, 'Expected daily card, hint bar, and search boxes at 360x780');
    assert.equal(
      mobileDailyBox.y < mobileHintBarBox.y && mobileHintBarBox.y < mobileSearchBox.y,
      true,
      'create-style-hint-bar must sit between daily-puzzle-card and gallery-search-input'
    );
    assert.equal(
      mobileHintBarBox.y + mobileHintBarBox.height <= 780,
      true,
      `create-style-hint-bar must be visible above the fold on 360x780 (bottom=${mobileHintBarBox.y + mobileHintBarBox.height})`
    );

    await mobileTopbarPage.getByTestId('hint-toggle-daily-puzzle').click();
    await mobileTopbarPage.getByTestId('hint-tooltip-daily-puzzle').waitFor({ state: 'visible', timeout: 3000 });

    const mobileUploadHintToggle = mobileTopbarPage.getByTestId('hint-toggle-upload-photo');
    await mobileUploadHintToggle.scrollIntoViewIfNeeded();
    await mobileUploadHintToggle.click();
    await mobileTopbarPage.getByTestId('hint-tooltip-upload-photo').waitFor({ state: 'visible', timeout: 3000 });

    await mobileTopbarPage.getByTestId('create-hint-style-guide-btn').click();
    await mobileTopbarPage.getByTestId('preset-gallery-panel').waitFor({ state: 'visible', timeout: 3000 });

    // Hint & Options must jump straight to options AND automatically open hint-tooltip-algorithm
    const mobileOptionsJumpBtn = mobileTopbarPage.getByTestId('create-hint-options-btn');
    await mobileOptionsJumpBtn.scrollIntoViewIfNeeded();
    await mobileOptionsJumpBtn.click();
    await mobileTopbarPage.getByTestId('hint-tooltip-algorithm').waitFor({ state: 'visible', timeout: 3000 });

    const mobileColorHintToggle = mobileTopbarPage.getByTestId('hint-toggle-color-count');
    await mobileColorHintToggle.scrollIntoViewIfNeeded();
    await mobileColorHintToggle.click();
    await mobileTopbarPage.getByTestId('hint-tooltip-color-count').waitFor({ state: 'visible', timeout: 3000 });

    // Detail Level Preset High must sync colorCount + maxRegions + minRegionArea
    const mobileHighPresetBtn = mobileTopbarPage.getByTestId('detail-preset-high');
    await mobileHighPresetBtn.scrollIntoViewIfNeeded();
    await mobileHighPresetBtn.click();
    const afterHighHintText = await mobileHintBar.innerText();
    assert.equal(
      afterHighHintText.includes('38 colors') && afterHighHintText.includes('500 pieces'),
      true,
      `Detail Level Preset High must sync 38 colors and 500 pieces (got '${afterHighHintText}')`
    );

    // Quick Max Detail button must jump directly to 64c / 2000 pcs / 2048p
    const mobileMaxPresetBtn = mobileTopbarPage.getByTestId('create-max-detail-preset-btn');
    await mobileMaxPresetBtn.scrollIntoViewIfNeeded();
    await mobileMaxPresetBtn.click();
    const afterMaxHintText = await mobileHintBar.innerText();
    assert.equal(
      afterMaxHintText.includes('Max Detail') &&
        afterMaxHintText.includes('64 colors') &&
        afterMaxHintText.includes('2000 pieces'),
      true,
      `Max Detail preset button must apply 64 colors / 2000 pieces Max Detail config (got '${afterMaxHintText}')`
    );

    assert.equal(await mobileTopbarPage.getByText('Optional Ad').count(), 0, '360x780 Create tab must hide Optional Ad');
    assert.equal(await mobileTopbarPage.getByText('AI Credits').count(), 0, '360x780 Create tab must hide AI Credits');
    assert.equal(await mobileTopbarPage.locator('[data-testid^="vote-idea-"]').count(), 0, '360x780 Create tab must hide vote-idea-*');

    const createHintsOverflow = await mobileTopbarPage.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    assert.equal(
      createHintsOverflow <= 0,
      true,
      `Create tab with Style Guide and (i) hint tooltips must have 0px horizontal overflow at 360x780 (got ${createHintsOverflow})`
    );
    await mobileTopbarPage.getByTestId('settings-modal-close').click();

    // Closing SettingsModal without saving/regenerating must discard unsaved slider edits on next open
    await mobileTopbarPage.getByTestId('topbar-settings-btn').click();
    await mobileTopbarPage.getByTestId('settings-tab-create').click();
    const reopenedHintBarText = await mobileTopbarPage.getByTestId('create-style-hint-bar').innerText();
    assert.equal(
      reopenedHintBarText.includes('Built-in Gallery: Max Detail'),
      true,
      `Reopening SettingsModal without regenerating must resync localConfig to persisted settings (got '${reopenedHintBarText}')`
    );
    await mobileTopbarPage.getByTestId('settings-modal-close').click();
  });
  logE2ePass('360x780 mobile GameTopBar two-lane non-overlap, ALPHA #520 fit, OnboardingTutorial, SettingsModal tabs, 2-col Saves layout & FeatureOfferBanner bounds verified.');
}
