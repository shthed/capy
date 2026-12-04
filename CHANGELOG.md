### 3.4.1 - 2026-12-04 (Production, Beta)

- [#757](../../pull/757) Add CI unit test coverage for automated issue workflow close and reopen state transitions, Pull Request safety checks, and input validation
- [#755](../../pull/755) Fix Google Analytics 4 reporting with region-aware Consent Mode v2 (cookieless in EEA/UK/CH, first-party analytics elsewhere with ad signals denied), `app_name` event tagging, `?ga_debug=1` DebugView support, and updated privacy disclosures
- [#756](../../pull/756) Reduce paint-tap storage overhead, reuse unchanged nested layer buffers and cached RLE records across Infinite Zoom transitions, add dirty-rect highlight patching, viewport-cropped canvas rendering, and screen-space labels for smoother deep zoom

### 3.4.0 - 2026-12-03

- [#739](../../pull/739) Fix cookieless analytics session and WebView guards, align CSP rules, harden Worker origin/413 checks, split MaskedLayerComposer to fix Vite chunk warnings, and make Windows tests portable
- [#744](../../pull/744) Harden canvas rAF/2D context safety and scoped error boundaries, clear Co-op undo/redo/hint on epoch advance, detect Free-Color recolors and mid-flight sign-out in cloud sync, guard file export/share errors, clear Play Games cache on sign-out, and add the GCS Maven mirror
- [#730](../../pull/730) Add privacy-first, cookie-less Cloudflare Web Analytics (RUM) CSP support and optional anonymous gameplay metrics with a Settings opt-out toggle
- [#743](../../pull/743) Configure the default cookieless Google Analytics 4 tag (`G-PB9QNQCD7Q`) for production builds while preserving `VITE_GA_MEASUREMENT_ID` overrides and `off`/`none` disable tokens
- [#750](../../pull/750) Update Play Store listing and Privacy Policy disclosures, add root lint and test forwarding scripts, retire legacy EPIC-N sanity enforcement, and align Web, Android, Puzzle, Cloud, and Testing documentation
- [#733](../../pull/733) Add optional cookieless Google Analytics 4 (Consent Mode v2) forwarding and anonymous menu and paint activity monitoring governed by the Settings opt-out toggle

### 3.3.1 - 2026-12-02

- [#719](../../pull/719) Update Android Gradle Plugin from 9.5.2 to 9.5.3 in the Android build catalog *(Est. ~0.5h by hand / ~3m AI)*
- [#720](../../pull/720) Update web build and icon dependencies including Vite 8.4.0, lucide-react 1.83.0, oxlint 1.95.0, and TypeScript Node/React type definitions *(Est. ~1h by hand / ~5m AI)*

### 3.3.0 - 2026-12-02

- [#656](../../pull/656) Upgrade Infinite Zoom to a unified nested-layer canvas (up to 256x zoom, smooth auto-focus, seam smoothing, .capy v2 saves) powered by Puter.js, OpenRouter (1-click OAuth PKCE), Free Guided Handoff (Gemini, ChatGPT, Grok), or device-local Gemini, ChatGPT (OpenAI), and Grok (xAI) API keys *(Est. ~6w by hand / ~6h AI)*

### 3.2.0 - 2026-11-29

- [#700](../../pull/700) Recover gracefully from Android WebView renderer crashes or low-memory terminations by recreating the WebView cleanly (with a 2-per-minute loop guard and Tap to reload fallback) instead of closing the app *(Est. ~2d by hand / ~25m AI)*
- [#701](../../pull/701) Protect local puzzle progress from cross-device clock skew during cloud sync by applying a 10-minute tolerance window before deleting saves for remote tombstones *(Est. ~1.5d by hand / ~20m AI)*
- [#703](../../pull/703) Ensure two-device cloud sync converges cleanly after clock-skew tombstone recovery by bumping re-uploaded timestamps above cleared tombstones and dropping superseded peer tombstones *(Est. ~2.5d by hand / ~30m AI)*
- [#709](../../pull/709) Expand Playwright E2E and unit test coverage across `.capy` roundtrip imports, 2-finger pinch-to-zoom, custom color editing, live Create regeneration, organic puzzle completion, BYOC provider switching, and local WebSocket Co-op sync while decomposing large E2E stages into modular helpers *(Est. ~1w by hand / ~1h AI)*
- [#702](../../pull/702) Harden Playwright E2E reliability, scheduling, and hygiene with non-destructive Replay preservation, deterministic Auto-Loop and Follow Painting checks, finite CSS animation waits, leak-proof context and drag wrappers, calibrated 4-worker weights, and cleaner test selectors *(Est. ~1.5d by hand / ~30m AI)*
- [#698](../../pull/698) Enforce the 8 KB body size cap while streaming /api/feedback requests so oversized payloads without Content-Length abort early with HTTP 413 *(Est. ~6h by hand / ~15m AI)*
- [#694](../../pull/694) Align Capy Paint sitemap and canonical privacy policy URL with Cloudflare extensionless /privacy-policy (HTTP 200) and mirror the strict script-src none CSP header on /privacy-policy *(Est. ~1h by hand / ~3m AI)*
- [#690](../../pull/690) Target Android 17 (API 37), add Google Play foldable screenshots (1:1, 4:3, and 10:16), and verify foldable and multi-window live-resize continuity in automated tests *(Est. ~1.5d by hand / ~25m AI)*
- [#713](../../pull/713) Add H, F, and P desktop keyboard shortcuts to trigger hints, toggle fullscreen on web, and toggle original artwork preview without hijacking browser modifier shortcuts or text inputs *(Est. ~1d by hand / ~15m AI)*
- [#712](../../pull/712) Add Tab and Shift+Tab keyboard focus trapping and focus restoration across Settings, Browser Storage, and Color Picker modals *(Est. ~2d by hand / ~25m AI)*
- [#711](../../pull/711) Pin all 69 GitHub Actions workflow references to immutable 40-character commit SHAs with version comments and add an automated CI test preventing unpinned action tags *(Est. ~4h by hand / ~10m AI)*
- [#699](../../pull/699) Prevent premature PWA update reloads by waiting up to 5 seconds for the waiting service worker to clear before fallback reloading, with a 10-second hard cap *(Est. ~1d by hand / ~15m AI)*
- [#704](../../pull/704) Require an active service worker controller before the 5-second PWA update fallback reloads, waiting up to the 10-second hard cap on uncontrolled clients *(Est. ~4h by hand / ~10m AI)*
- [#710](../../pull/710) Raise Android minimum supported version to Android 8.0 (API 26) so every supported device receives WebView renderer crash recovery, Safe Browsing, atomic NIO backup saves, and modern hardware haptics *(Est. ~3h by hand / ~5m AI)*
- [#705](../../pull/705) Add a Save PNG button in the Saves tab share and print bar to download or share the active colored artwork as a full-resolution PNG image across Web and Android *(Est. ~1d by hand / ~15m AI)*
- [#715](../../pull/715) Speed up CI and local development by skipping browser E2E on unit-test-only PRs, running fast smoke E2E on standard beta PRs, reserving full 4-worker E2E for main releases and E2E harness changes, and documenting fast E2E verification guidelines *(Est. ~6h by hand / ~15m AI)*
- [#695](../../pull/695) Smoothly pan and zoom the canvas with a brief focus ring whenever you Undo or Redo so you can immediately see which region changed *(Est. ~1.5d by hand / ~20m AI)*

### 3.1.6 - 2026-11-27

- [#679](../../pull/679) Fix Playwright E2E `getStableBoundingBox` CSS-transition and tutorial auto-advance timing races that caused intermittent timeouts during 4-worker parallel CI runs *(Est. ~6h by hand / ~15m AI)*
- [#686](../../pull/686) Reduce idle memory and background activity by lazily allocating optional puzzle canvas buffers, terminating idle generation workers, and pausing background animation and local co-op heartbeat loops when tabs are hidden *(Est. ~1d by hand / ~25m AI)*
- [#677](../../pull/677) Replace boxed pixel arrays in puzzle region segmentation with a flat typed-array CSR layout and zero-copy pixel views, reducing peak worker memory on high-resolution custom images while preserving bit-identical puzzle output *(Est. ~3d by hand / ~30m AI)*
- [#683](../../pull/683) Optimize Capy Paint search visibility with robots.txt, sitemap.xml, plain-English metadata, 1200x630 Open Graph and Twitter preview cards, schema.org JSON-LD structured data, and noindex guards on 404 and PR preview pages *(Est. ~6h by hand / ~15m AI)*

### 3.1.5 - 2026-11-26

- [#672](../../pull/672) Add automated Markdown `#anchor` validation to the sanity gate and prune retired `TODO.md` cleanup logic from the changelog compiler *(Est. ~3h by hand / ~10m AI)*

### 3.1.4 - 2026-11-26

- [#667](../../pull/667) Switch all automated GitHub Actions PR merges, beta syncs, and puzzle regeneration strictly to github-actions[bot] via GITHUB_TOKEN with post-merge workflow dispatch so personal user accounts never appear on automated actions *(Est. ~6h by hand / ~15m AI)*
- [#666](../../pull/666) Sync player, store, community, and technical architecture documentation by updating stack/toolchain versions, adding omitted services and storage keys, standardizing US English, and breaking mega-bullets into scannable sections *(Est. ~6h by hand / ~20m AI)*

### 3.1.3 - 2026-11-26

- [#662](../../pull/662) Remove the victory confetti burst and `canvas-confetti` dependency on puzzle completion, keeping the golden 100% badge and automatic chronological timelapse replay *(Est. ~2h by hand / ~10m AI)*
- [#661](../../pull/661) Refresh the README with high-DPI screenshots, an animated puzzle-completion timelapse showcase, and a cleaner player-focused feature overview *(Est. ~6h by hand / ~15m AI)*

### 3.1.2 - 2026-11-23

- [#657](../../pull/657) Remove the redundant TODO.md backlog file and slim ROADMAP.md into a concise Now, Next, and Later vision doc linked to GitHub Issues and CHANGELOG.md *(Est. ~2h by hand / ~10m AI)*
- [#655](../../pull/655) Update Android Gradle plugin (9.5.2), `fragment-ktx` (1.9.1), and Gradle wrapper (9.9.2) *(Est. ~1h by hand / ~5m AI)*
- [#654](../../pull/654) Update web dependencies `lucide-react` (1.77.0), `tailwind-merge` (3.7.1), and `playwright` (1.65.1) *(Est. ~1h by hand / ~5m AI)*

### 3.1.1 - 2026-11-22

- [#651](../../pull/651) Retire umbrella GitHub Epic tracking issues and epic label rules, standardizing planning around ROADMAP.md milestones and focused GitHub Issues *(Est. ~2h by hand / ~10m AI)*
- [#650](../../pull/650) Parallelized the 24-stage Playwright E2E suite across 10 isolated worker suites with targeted `--suite`/`--smoke` CLI controls, smart tiered CI path gating, and unblocked Alpha/Beta Pages previews *(Est. ~1w by hand / ~1h AI)*
- [#649](../../pull/649) Complete Stage 5 modularization by extracting tutorial/offers, viewport/shortcuts, paint controller, snapshot library hooks, and artwork exporter from App.tsx *(Est. ~4d by hand / ~45m AI)*
- [#648](../../pull/648) Extracted cloud library and active-slot sync controller, auto-sync scheduler, and startup auth sync effects from App.tsx into useCloudSyncController wired via ProviderContext with resetEpoch reconciliation and fast unit tests *(Est. ~2.5d by hand / ~45m AI)*
- [#646](../../pull/646) Extracted Co-op session management, room subscriptions, seed-token sync, and share-link actions from App.tsx into useCoopSession wired via ProviderContext with reportSwallowed telemetry and fast unit tests *(Est. ~2.5d by hand / ~1h AI)*
- [#645](../../pull/645) Extracted undo/redo history management and animated replay playback from App.tsx into dedicated useUndoRedo and useReplayController hooks with pure transition and zero-allocation viewport-follow helpers plus fast unit tests *(Est. ~2.5d by hand / ~45m AI)*
- [#644](../../pull/644) Extracted app-launch session restoration into a modular, AbortController-guarded 4-phase pipeline and useSessionRestore hook with unit tests covering share-link merges, active snapshot hydration, cache-eviction fallback, starter bootstrap, and cancellation *(Est. ~2.5d by hand / ~45m AI)*
- [#642](../../pull/642) Modularized the web unit, release-hardening, and browser E2E test suites into domain modules, replaced Python workflow/manifest test subprocesses with pure Node.js parsers, and swapped fixed E2E sleeps for deterministic waits *(Est. ~4d by hand / ~45m AI)*
- [#640](../../pull/640) Eliminated unnecessary zoom re-renders, deduplicated ColorPickerPopover back-button handling, replaced render-time ref mirrors with useLatest, memoized hot child callbacks, and unified paint completion and persistence into finishPaintStroke *(Est. ~2d by hand / ~40m AI)*
- [#639](../../pull/639) Optimized puzzle engine memory and canvas hot paths with reusable RegionSegmenter BFS buffers, multi-centroid K-Means++ distance initialization, symmetric LineArtExtractor watershed seeding, single-buffer worker pixel transfers, and zero-allocation PuzzleCanvas tap-dot/highlight/wheel/gesture updates *(Est. ~2d by hand / ~40m AI)*
- [#638](../../pull/638) Hardened Co-op relay rooms against unjoined eavesdropping, duplicate player spoofing, and slot squatting while adding server-issued host tokens, automatic host handoff on disconnect, deferred room storage, dynamic health hostname, and declarative frame validation *(Est. ~1w by hand / ~1h AI)*
- [#637](../../pull/637) Decomposed Android CapyAndroidBridge into four internal delegates, offloaded Play Games snapshot I/O off the UI thread, hardened incoming ACTION_SEND image validation and shareFile exports, allowlisted capy_saves in Auto Backup rules, and made consumePending bridge reads atomic *(Est. ~2.5d by hand / ~45m AI)*
- [#636](../../pull/636) Decomposed SettingsModal into focused per-tab modules, reusable toggle/slider/save-card primitives, and preset gallery data while completing dialog aria-labelledby, focus restoration on close, and accessible slider labeling *(Est. ~1w by hand / ~1.5h AI)*
- [#635](../../pull/635) Decompose `ProviderRegistry` into focused auth, cloud sync, Co-op, and catalog domain modules, enforce per-slot deletion tombstones and cross-account `signOut()` isolation, harden OAuth 401/One Tap validation, Drive 404 retry, and Co-op wire whitelisting, and instrument swallowed catches with `reportSwallowed` *(Est. ~1.5w by hand / ~1.5h AI)*

### 3.1.0 - 2026-11-22

- [#632](../../pull/632) Add a Browser Storage analyzer and targeted cleanup tool in Saves, automatically prune stale preview caches and slim down initial offline precaching, and compress oversized custom photo uploads to minimize browser storage usage *(Est. ~1w by hand / ~1h AI)*
- [#631](../../pull/631) Harden Content-Security-Policy and XSS defenses across Cloudflare `_headers`, Vite build-time `<meta>` CSP, standalone HTML pages, Worker API responses, OAuth/Feedback/Avatar URL validation, and Android WebView asset headers and `JSON.parse` bridge delivery *(Est. ~1w by hand / ~1h AI)*
- [#628](../../pull/628) Keep the interactive tutorial docked above Settings with live tab and control guidance, stabilize the Next button position across early tips, regroup Accessibility first with UI and Hints sections, and add independent Text Size and UI Size sliders *(Est. ~2d by hand / ~45m AI)*

### 3.0.9 - 2026-11-21

- [#627](../../pull/627) Decompose the browser storage layer into focused modules, fail closed on IndexedDB quota and reclaimed-handle errors, lift the multi-puzzle `.capy` archive limit to 256 MiB, enforce legacy puzzle pixel bounds, centralize `localStorage` access, and clear Android stats backups on reset *(Est. ~1w by hand / ~1h AI)*
- [#622](../../pull/622) Pass OAuth build variables into `Playwright E2E`, gate `main` Production Pages deploys and `beta -> main` auto-merges on `Playwright E2E` and `Android APK`, guard stacked-PR merge fallbacks with `headChecksGreen()`, and retire the completed one-time issue migration step *(Est. ~1d by hand / ~20m AI)*
- [#621](../../pull/621) Polish Play Store UI with grouped responsive Settings, fixed defaults, 12-step modal-aware Settings and Hints tutorial, larger mobile touch targets with full ARIA accessibility, US English copy, and Android edge-to-edge and App Links updates *(Est. ~1.5d by hand / ~40m AI)*
- [#620](../../pull/620) Keep the fast-forward skip button visible (disabled at replay end) in ReplayControls so the replay scrubber and action buttons never shift horizontally when playback finishes *(Est. ~2h by hand / ~5m AI)*
- [#619](../../pull/619) Eliminate the Android Play Games `game_services_project_id` AAPT2 duplicate-resource conflict, disable cleartext HTTP on Android 7--8, split App Links `autoVerify` onto `capypaint.com` and `paint.capyboop.com`, and redirect `/capy.apk` to the public `capyboop/paint` release *(Est. ~6h by hand / ~15m AI)*

### 3.0.8 - 2026-11-20

- [#612](../../pull/612) Reorganize repository documentation and harden CI workflow checks *(Est. ~1.5d by hand / ~25m AI)*
- [#610](../../pull/610) Standardize changelog formatting with sequential daily versions (`3.0.2`--`3.0.8`), leading PR links, and concise 1--2 sentence bullets, plus tooling, GitHub Releases gating, `SECURITY.md`, and project documentation sync *(Est. ~1.5d by hand / ~30m AI)*
- [#608](../../pull/608) Omit region boundary lines on completed regions so finished artwork renders seamlessly while unpainted regions keep crisp borders *(Est. ~4h by hand / ~10m AI)*
- [#604](../../pull/604) Add Bring-Your-Own-Cloud account login and automatic cross-device sync for Microsoft OneDrive, Apple CloudKit, and Google Drive with Android OAuth PKCE support *(Est. ~2w by hand / ~2h AI)*
- [#605](../../pull/605) Scale interactive buttons, icons, sliders, and palette swatches in Large Text mode, enable Fat-Finger assist by default, and fix single-tap double-paint and free-colour repaint regressions *(Est. ~2d by hand / ~40m AI)*
- [#603](../../pull/603) Add an anonymous in-game feedback card in Settings backed by a rate-limited Cloudflare Worker relay with a graceful prefilled fallback *(Est. ~2d by hand / ~40m AI)*
- [#595](../../pull/595) Bind the `paint.capyboop.com` custom domain on Cloudflare Workers and allowlist it across Co-op relay, channel detection, and CSP headers *(Est. ~2h by hand / ~5m AI)*
- [#601](../../pull/601) Rename the Android package, namespace, FileProvider authority, and store/architecture docs from `com.capypaint.capy` to `com.capyboop.paint` *(Est. ~4h by hand / ~10m AI)*
- [#602](../../pull/602) Add Fat-Finger Mode with configurable touch reach radius presets (`12px`, `22px`, `34px`) and zero-allocation radial near-miss hit-testing on small regions *(Est. ~1d by hand / ~20m AI)*

### 3.0.7 - 2026-11-19

- [#598](../../pull/598) Align the root `README.md` heading (`# Capy Paint`) with the standalone `capyboop/paint` repository *(Est. ~0.5h by hand / ~3m AI)*
- [#596](../../pull/596) Retarget the public repository links, in-app Report Bug / Ideas link, privacy policy, and project docs to `capyboop/paint` *(Est. ~4h by hand / ~10m AI)*
- [#590](../../pull/590) Allow the top-bar puzzle save title pill to expand across available left-lane width on mobile and desktop instead of truncating at fixed caps *(Est. ~2h by hand / ~3m AI)*
- [#589](../../pull/589) Replace the daily puzzle-regeneration cron schedule with on-demand and path-filtered triggers on `beta` *(Est. ~3h by hand / ~5m AI)*
- [#588](../../pull/588) Add `oxlint` guardrails, crash-safe `<ErrorBoundary>` recovery with emergency backup export, and consolidated storage/cloud helpers while migrating brittle source-string tests to behavioral checks *(Est. ~2.5d by hand / ~45m AI)*
- [#587](../../pull/587) Add public community documentation (`CONTRIBUTING.md`, `SUPPORT.md`, `SECURITY.md`, and PR/issue templates) *(Est. ~6h by hand / ~15m AI)*

### 3.0.6 - 2026-11-18

- [#579](../../pull/579) Harden CSP/HSTS headers, service worker caching, local storage schema validation, Co-op burst sync and Worker rate limits, and Android WebView security invariants *(Est. ~1.5w by hand / ~1.5h AI)*
- [#578](../../pull/578) Promote Production channel markers, update the Play Store listing metadata, and align CI check titles and roadmap docs for release *(Est. ~2h by hand / ~10m AI)*
- [#577](../../pull/577) Harden local and native backup durability with monotonic timestamps, separated backup/heal retry queues, and empty-overwrite protection across Web, iOS, and Android *(Est. ~4d by hand / ~1h AI)*
- [#576](../../pull/576) Gracefully skip tag-triggered Android release builds when signing secrets are absent and harden release export filtering and origin checks *(Est. ~1d by hand / ~15m AI)*
- [#575](../../pull/575) Add public GitHub issue templates and an About-tab Report Bug / Ideas button linking directly to the public issue tracker *(Est. ~4h by hand / ~10m AI)*
- [#573](../../pull/573) Fix high-resolution `maxRegions` segmentation overflow with a binary min-heap, regenerate Max-detail sample and daily `.capy` archives, and polish Create-tab preset controls and tooltips *(Est. ~1.5d by hand / ~30m AI)*
- [#571](../../pull/571) Remove legacy rewarded-ad UI hooks, replace placeholder community votes with a local Puzzle Idea Notebook, gate Android startup prompts, and refresh Play Store screenshots *(Est. ~1.5d by hand / ~25m AI)*

### 3.0.5 - 2026-11-16

- [#569](../../pull/569) Fix intermittent Play Daily E2E failures by waiting for the prebaked daily snapshot to mount before asserting *(Est. ~1h by hand / ~3m AI)*
- [#568](../../pull/568) Update changelog channel markers for the Production release promotion *(Est. ~0.5h by hand / ~3m AI)*
- [#566](../../pull/566) Fix signed Android release `lintVitalRelease` failures by pinning `androidx.fragment:fragment-ktx` `1.8.9` and running release lint in per-PR Android CI *(Est. ~2h by hand / ~5m AI)*
- [#565](../../pull/565) Pre-generate Max-detail sample and rolling daily `.capy` archives with selective zero-wait loading, and add tap-friendly Create-tab style hints and tooltips *(Est. ~1.5d by hand / ~30m AI)*
- [#563](../../pull/563) Standardize unit and E2E test stage numbering with execution-count assertions, opt-in screenshot capture, and isolated subprocess environments *(Est. ~6h by hand / ~15m AI)*
- [#550](../../pull/550) Enable Cloudflare Worker deployment directly from CI with health-check retries, remove redundant `_redirects` rules, and document Cloudflare Workers setup *(Est. ~3h by hand / ~5m AI)*
- [#560](../../pull/560) Improve CI merge workflow handling when branch rulesets block auto-merge after required checks pass *(Est. ~3h by hand / ~10m AI)*
- [#559](../../pull/559) Update changelog channel markers and sync roadmap docs for the Production release promotion *(Est. ~0.5h by hand / ~3m AI)*
- [#557](../../pull/557) Add an interactive Preset Style Gallery with 10 real segmented previews in the Create tab, sync manual palette counts to `Custom`, and add a matching tutorial step *(Est. ~1.5d by hand / ~30m AI)*
- [#555](../../pull/555) Set default colour mode to Original Detail and default palette sort order to Rainbow / Hue *(Est. ~2h by hand / ~5m AI)*
- [#554](../../pull/554) Keep replay controls in the compact single-row scrubber bar by removing the expandable two-row deck toggle *(Est. ~6h by hand / ~15m AI)*
- [#553](../../pull/553) Improve CI workflow handling for stacked pull requests and draft checklist validation *(Est. ~4h by hand / ~10m AI)*
- [#548](../../pull/548) Update changelog channel markers and sync roadmap docs for the Production release promotion *(Est. ~0.5h by hand / ~3m AI)*
- [#547](../../pull/547) Hide unfinished Cloud/Co-op UI behind opt-in dev flags while keeping share links and printable SVG visible, and add Google Play Store assets and listing copy *(Est. ~6h by hand / ~20m AI)*

### 3.0.4 - 2026-11-15

- [#546](../../pull/546) Reconcile Production and Beta changelog channels and archive shipped Epic 2 pull requests in `ROADMAP.md` *(Est. ~1h by hand / ~5m AI)*
- [#545](../../pull/545) Declare Android TV Leanback launcher support with a TV banner, update the privacy policy for 100% ad-free builds, and expand Android TV and CI workflow tests *(Est. ~1d by hand / ~20m AI)*
- [#544](../../pull/544) Add repository environment setup configuration and update cloud and roadmap docs with clickable production domain links *(Est. ~2h by hand / ~5m AI)*
- [#540](../../pull/540) Wait two animation frames after wheel zoom in E2E tests to eliminate a viewport-save debounce race before reload *(Est. ~1h by hand / ~3m AI)*
- [#539](../../pull/539) Replace brittle fixed sleeps across the E2E suite with deterministic Playwright locator, attribute, IndexedDB, and URL-hash waits *(Est. ~1d by hand / ~20m AI)*
- [#537](../../pull/537) Target Android API 36 with edge-to-edge insets, hardened WebView navigation, isolated share cache cleanup, cold-start bridge queuing, and release-signing secret checks *(Est. ~1.5d by hand / ~30m AI)*
- [#535](../../pull/535) Offload save thumbnails to IndexedDB with quota alerts, optimize canvas rendering and HUD memoization, code-split the puzzle generator, and harden Co-op checkpoints *(Est. ~2d by hand / ~40m AI)*
- [#534](../../pull/534) Harden PR workflow validation, include `.well-known/assetlinks.json` in GitHub Pages deploys, and improve deployment sync reliability *(Est. ~1d by hand / ~20m AI)*
- [#530](../../pull/530) Preserve active puzzle progress across debounced and `beforeunload` viewport saves, remove idle spotlight polling, and speed up CI with async heavy jobs *(Est. ~3d by hand / ~1h AI)*

### 3.0.3 - 2026-11-14

- [#523](../../pull/523) Add a non-blocking `TargetSpotlightOverlay` ring and arrow across all 14 tutorial steps and 9 feature tips, plus tighter mobile top-bar fit and synchronous Co-op state updates *(Est. ~2.5d by hand / ~1h AI)*
- [#519](../../pull/519) Upgrade the onboarding tutorial to a 14-step interactive guide with topic jumping and 9 contextual feature-offer tips *(Est. ~1.5d by hand / ~30m AI)*
- [#518](../../pull/518) Add Low-Vision Large Text accessibility mode, keep the palette dock sorted and centered when scrollable, and enable Undo by default *(Est. ~1d by hand / ~20m AI)*
- [#517](../../pull/517) Keep the palette dock visible above replay controls with swatch auto-dismiss and default the Saves tab to a thumbnail-first layout *(Est. ~2.5d by hand / ~45m AI)*

### 3.0.2 - 2026-11-13

- [#521](../../pull/521) Add CapyBoop Games studio organization documentation *(Est. ~3h by hand / ~10m AI)*
- [#501](../../pull/501) Promote the beta release to Production *(Est. ~0.5h by hand / ~3m AI)*
- [#497](../../pull/497) Remove the top-bar zoom pill badge, fix `360px` mobile Settings tab clipping, and add an E2E overflow guard *(Est. ~4h by hand / ~10m AI)*
- [#495](../../pull/495) Isolate alpha/beta preview storage namespaces, harden canvas DPR listeners, add the `.changelog/` fragment compiler, and fix palette accessibility labels *(Est. ~2d by hand / ~40m AI)*
- [#489](../../pull/489) Keep post-load replay controls visible until interaction, set Capy Forest as the default puzzle, add the first-run tutorial, and move the About tab first *(Est. ~2d by hand / ~40m AI)*
- [#491](../../pull/491) Serve the `/capy/alpha/` preview index manifest with `404.html` redirects from legacy `/PR/` and `/pull/` paths *(Est. ~1.5d by hand / ~25m AI)*
- [#492](../../pull/492) Standardize GitHub Pages PR preview URLs to lowercase `/capy/alpha/<num>/` and prune stale legacy preview directories *(Est. ~4h by hand / ~10m AI)*
- [#494](../../pull/494) Harden CI workflow retries, Playwright caching on beta PRs, main-to-beta syncing, and changelog/guide sanity checks *(Est. ~2d by hand / ~45m AI)*
- [#493](../../pull/493) Establish the `PROJECT.md` governance charter, split `3.0.1` vs `3.0.2` changelog channels, and reconcile Epic backlog links *(Est. ~4h by hand / ~15m AI)*
- [#490](../../pull/490) Add CI workflow automation tests and prebaked sample viewport resets *(Est. ~2d by hand / ~40m AI)*
- [#487](../../pull/487) Add Android Play Store release to `v3.0.1` scope and clear shipped Sprint 1 bugfixes from the active queue *(Est. ~2h by hand / ~5m AI)*

### 3.0.1 - 2026-11-12

- [#488](../../pull/488) Promote v3.0.1 mobile topbar and progress cap fixes to Production *(Est. ~0.5h by hand / ~3m AI)*
- [#486](../../pull/486) Fix mobile topbar badge overlap, cap incomplete puzzle progress at 99%, and log capypaint.com DNS cutover *(Est. ~4h by hand / ~10m AI)*
- [#485](../../pull/485) Prepare v3.0.0 beta release with Cloudflare Worker, Co-op relay hardening, mobile replay controls, and CI sanity gate *(Est. ~2d by hand / ~25m AI)*

### 2.7 - 2026-11-12

- [#484](../../pull/484) Fix Co-op save and rewind sync, Android large cloud saves, CRDT reset epochs, and mobile replay controls *(Est. ~3d by hand / ~1h AI)*

### 2.6 - 2026-11-12

- [#482](../../pull/482) Add capypaint.com Cloudflare Worker, Co-op relay security hardening, and CI workflow checks *(Est. ~1.5w by hand / ~1.5h AI)*

### 2.5 - 2026-11-11

- [#483](../../pull/483) Document 3-artefact roadmap triad, GitHub Epic Issue CLI playbooks, and sprint lifecycle *(Est. ~3h by hand / ~5m AI)*
- [#481](../../pull/481) Add 3-tier Alpha/Beta/Production release pipeline, channel switcher, and GitHub Agile tracking *(Est. ~1.5d by hand / ~30m AI)*
- [#475](../../pull/475) Add sub-tile parent breadcrumbs, printable SVG sheets, and Co-op undo sync *(Est. ~2d by hand / ~40m AI)*
- [#473](../../pull/473) Split strategic ROADMAP.md from Sprint 1 TODO.md and organize sprint planning documentation *(Est. ~6h by hand / ~20m AI)*
- [#474](../../pull/474) Add daily featured puzzle, reduced motion, keyboard shortcuts, and lifetime stats *(Est. ~2d by hand / ~40m AI)*
- [#472](../../pull/472) Add zoom sensitivity, magnetic zoom stops, and procedural Web Audio tap effects *(Est. ~1.5d by hand / ~30m AI)*
- [#471](../../pull/471) Fix cache-eviction E2E test, replay speed grid, and atomic Android backups *(Est. ~6h by hand / ~15m AI)*
- [#470](../../pull/470) Standardize TODO.md under Lean Agile epics, stories, and collapsible task specs *(Est. ~6h by hand / ~15m AI)*
- [#467](../../pull/467) Add DEV.md and overhaul repository documentation and privacy policy *(Est. ~1.5d by hand / ~25m AI)*
- [#469](../../pull/469) Compact changelog headings for mobile, remove preamble, and group same-day patch releases *(Est. ~6h by hand / ~15m AI)*
- [#468](../../pull/468) Standardize historical PR metadata, document changelog rules, and add full PR history *(Est. ~6h by hand / ~15m AI)*
- [#466](../../pull/466) Resolve all remaining audit bugfixes from TODO *(Est. ~1d by hand / ~20m AI)*
- [#465](../../pull/465) Fix resize clamping, IndexedDB palette recovery, and Pixel API 33+ haptics *(Est. ~1d by hand / ~20m AI)*
- [#464](../../pull/464) Add YouTube-style playback scrubber and preserve viewport on replay *(Est. ~1d by hand / ~20m AI)*
- [#463](../../pull/463) Consolidate test suite, enhance save-load replay, and add AAA TODO roadmap *(Est. ~2.5d by hand / ~45m AI)*

### 2.4 - 2026-11-10

- [#461](../../pull/461) Add modular cloud provider drivers and Google Drive cross-device sync *(Est. ~3d by hand / ~1h AI)*

### 2.3 - 2026-11-10

- [#462](../../pull/462) Fix runtime sample resolution, canvas undo repaint, bundle splitting, and prioritize TODO.md *(Est. ~6h by hand / ~15m AI)*

### 2.2 - 2026-11-10

- [#460](../../pull/460) Add shareable progress links, simultaneous Co-op, CRDT Cloud Sync, and Play Store compliance *(Est. ~3w by hand / ~2.5h AI)*

### 2.1 - 2026-11-10

- [#459](../../pull/459) Preload sample save archive for instant first-launch gameplay *(Est. ~1.5d by hand / ~25m AI)*

### 2.0 - 2026-11-10

- [#458](../../pull/458) Add Compact Binary Storage v2 (.capy v2) and fix engine edge cases *(Est. ~1.5w by hand / ~1.5h AI)*

### 1.4 - 2026-11-09

- [#457](../../pull/457) Add min/max label size options, guarantee region fit, and redo circle-free hint color *(Est. ~6h by hand / ~15m AI)*
- [#456](../../pull/456) Set Fast Mode puzzle generation progress as default *(Est. ~3h by hand / ~5m AI)*
- [#455](../../pull/455) Show real generation metrics and live palette swatches during segmentation *(Est. ~4h by hand / ~10m AI)*
- [#454](../../pull/454) Add loading progress detail toggle and fast mode *(Est. ~6h by hand / ~15m AI)*

### 1.3 - 2026-11-09

- [#453](../../pull/453) Refine contributor and repository operational documentation *(Est. ~2h by hand / ~5m AI)*
- [#452](../../pull/452) Add PWA offline support and manifest *(Est. ~1.5d by hand / ~30m AI)*
- [#451](../../pull/451) Document Web engine conventions and development guidelines *(Est. ~2h by hand / ~5m AI)*
- [#450](../../pull/450) Document ci and deps GitHub pull request labels *(Est. ~0.5h by hand / ~3m AI)*
- [#449](../../pull/449) Add thumbnails grid view, save pinning, and toolbar to Saves gallery *(Est. ~1d by hand / ~25m AI)*

### 1.2 - 2026-11-09

- [#448](../../pull/448) Fix Undo/Redo state synchronization and add post-replay auto-resume *(Est. ~6h by hand / ~15m AI)*
- [#447](../../pull/447) Add undo timeline scrubber and multi-step redo *(Est. ~1.5d by hand / ~20m AI)*
- [#446](../../pull/446) Add animated puzzle replay and region undo *(Est. ~3d by hand / ~1h AI)*

### 1.1 - 2026-11-09

- [#445](../../pull/445) Add screenshot showcase gallery and capture script *(Est. ~1d by hand / ~20m AI)*
- [#444](../../pull/444) Improve zoom pan gestures and color pickers *(Est. ~1.5d by hand / ~30m AI)*
- [#443](../../pull/443) Add PR merge approval rule and preview lifecycle docs *(Est. ~0.5h by hand / ~3m AI)*
- [#442](../../pull/442) Calibrate pan zoom gestures and sync preview assets *(Est. ~4h by hand / ~10m AI)*

### 1.0 - 2026-11-08

- [#441](../../pull/441) Add web architecture documentation *(Est. ~4h by hand / ~10m AI)*
- [#440](../../pull/440) Optimize CI builds and Pages deployment pipeline *(Est. ~4h by hand / ~10m AI)*
- [#439](../../pull/439) Add Free Colour mode, custom palette swatches, and Mushroom Forest sample *(Est. ~2d by hand / ~45m AI)*
- [#438](../../pull/438) Parallelize Web and Android CI workflows and streamline target execution *(Est. ~3h by hand / ~5m AI)*
- [#437](../../pull/437) Update Web dependencies, enable parallel Gradle sync, and add maintenance guides *(Est. ~1h by hand / ~5m AI)*
- [#436](../../pull/436) Add Android WebView debugging, bundle validation, and developer tooling *(Est. ~4h by hand / ~10m AI)*
- [#435](../../pull/435) Realign root architecture documentation and prune completed roadmap items *(Est. ~1d by hand / ~20m AI)*
- [#434](../../pull/434) Add automated closed pull request preview pruning for GitHub Pages *(Est. ~3h by hand / ~10m AI)*
- [#433](../../pull/433) Fix active color sync and auto-pan jumps and add victory celebration export *(Est. ~1.5d by hand / ~30m AI)*
- [#432](../../pull/432) Unify Web and Android single-codebase architecture with WebViewAssetLoader *(Est. ~1w by hand / ~1h AI)*
- [#431](../../pull/431) Consolidate Web, Legacy Web1, and Android apps into unified monorepo *(Est. ~2w by hand / ~2h AI)*

### 0.9.3 - 2026-09-24

- [#430](../../pull/430) Fix runtime bootstrap scope, default artwork loading, and UI load tests *(Est. ~3h by hand / ~5m AI)*
- [#429](../../pull/429) Rename menu and relocate advanced settings toggle *(Est. ~0.5h by hand / ~3m AI)*
- [#428](../../pull/428) Fix save manager SVG export handler *(Est. ~0.5h by hand / ~3m AI)*
- [#427](../../pull/427) Reorder settings tabs around Saves and Create *(Est. ~2h by hand / ~10m AI)*
- [#425](../../pull/425) Add SVG snapshot export to save manager *(Est. ~2h by hand / ~5m AI)*
- [#424](../../pull/424) Fix autosave refresh and smoke coverage *(Est. ~3h by hand / ~5m AI)*
- [#423](../../pull/423) Rework settings header layout *(Est. ~3h by hand / ~10m AI)*
- [#421](../../pull/421) Simplify controls layout in settings menu *(Est. ~2h by hand / ~5m AI)*
- [#420](../../pull/420) Move hint intensity controls to basics tab *(Est. ~3h by hand / ~5m AI)*
- [#419](../../pull/419) Drop raster save artifacts and rebuild maps from vector scenes *(Est. ~2h by hand / ~5m AI)*

### 0.9.2 - 2025-12-05

- [#418](../../pull/418) Wrap mobile settings tabs and update settings-menu.json schema *(Est. ~6h by hand / ~15m AI)*
- [#417](../../pull/417) Reduce settings sheet minimum dimensions and safe-area gaps on mobile *(Est. ~1h by hand / ~3m AI)*
- [#416](../../pull/416) Add configurable region cleanup controls *(Est. ~3h by hand / ~10m AI)*
- [#415](../../pull/415) Lower generator defaults for simpler puzzles *(Est. ~1h by hand / ~3m AI)*
- [#414](../../pull/414) Enforce upload resizing to stay within source image limit *(Est. ~3h by hand / ~10m AI)*
- [#413](../../pull/413) Clarify branch baseline guidance *(Est. ~0.5h by hand / ~3m AI)*
- [#412](../../pull/412) Render labels with SVG *(Est. ~2h by hand / ~5m AI)*
- [#411](../../pull/411) Remove binary artifact and document policy *(Est. ~0.5h by hand / ~3m AI)*
- [#410](../../pull/410) Polish vector sample rendering and docs *(Est. ~0.5h by hand / ~3m AI)*
- [#409](../../pull/409) Add vector scene loader and refresh sample puzzle *(Est. ~1.5d by hand / ~25m AI)*

### 0.9.1 - 2025-12-04

- [#408](../../pull/408) Handle save quota failures by trimming previews *(Est. ~1h by hand / ~3m AI)*
- [#407](../../pull/407) Fix deploy workflow concurrency scope and env URL *(Est. ~0.5h by hand / ~3m AI)*
- [#406](../../pull/406) Prefer human-readable region maps *(Est. ~2h by hand / ~3m AI)*
- [#405](../../pull/405) Enhance smoke test logging report *(Est. ~4h by hand / ~10m AI)*
- [#404](../../pull/404) Add render preview support to svg renderer *(Est. ~2h by hand / ~5m AI)*
- [#403](../../pull/403) Handle renderer resize safely *(Est. ~0.5h by hand / ~3m AI)*
- [#402](../../pull/402) Auto-generate settings sheet from JSON definition *(Est. ~1d by hand / ~20m AI)*
- [#401](../../pull/401) Prune unused runtime modules *(Est. ~1h by hand / ~3m AI)*
- [#400](../../pull/400) Consolidate runtime into capy.js *(Est. ~1.5d by hand / ~20m AI)*
- [#399](../../pull/399) Summarize processed branches in cleanup workflow *(Est. ~0.5h by hand / ~3m AI)*

### 0.9.0 - 2025-11-28

- [#398](../../pull/398) Expose runtime APIs as module exports *(Est. ~0.5h by hand / ~3m AI)*
- [#397](../../pull/397) Rewrite Pages deployment workflow *(Est. ~1h by hand / ~3m AI)*
- [#396](../../pull/396) Temporarily disable service worker and offline cache *(Est. ~1h by hand / ~3m AI)*
- [#395](../../pull/395) Simplify runtime to SVG renderer *(Est. ~3h by hand / ~10m AI)*
- [#394](../../pull/394) Expose runtime API via global object *(Est. ~2h by hand / ~5m AI)*
- [#393](../../pull/393) Preserve gh-pages preview directories during main deploy *(Est. ~0.5h by hand / ~3m AI)*
- [#392](../../pull/392) Export renderer controller inline *(Est. ~0.5h by hand / ~3m AI)*
- [#391](../../pull/391) Harden renderer controller fallback *(Est. ~1h by hand / ~3m AI)*
- [#390](../../pull/390) Avoid duplicate createRendererController export *(Est. ~0.5h by hand / ~3m AI)*
- [#389](../../pull/389) Refresh start hint onboarding UI *(Est. ~1h by hand / ~3m AI)*

### 0.8.3 - 2025-11-28

- [#388](../../pull/388) Restore renderer pipeline and fixtures *(Est. ~3h by hand / ~5m AI)*
- [#387](../../pull/387) Improve renderer wiring and tests *(Est. ~2h by hand / ~5m AI)*
- [#386](../../pull/386) Delete merged branches without cutoff *(Est. ~0.5h by hand / ~3m AI)*
- [#385](../../pull/385) Refine Playwright skip handling *(Est. ~1h by hand / ~3m AI)*
- [#384](../../pull/384) Enhance branch cleanup diagnostics *(Est. ~0.5h by hand / ~3m AI)*
- [#383](../../pull/383) Add debug listing to deploy workflow *(Est. ~0.5h by hand / ~3m AI)*
- [#382](../../pull/382) Refine responsive settings navigation and input control styles *(Est. ~1h by hand / ~3m AI)*
- [#381](../../pull/381) Handle gh-pages root cleanup *(Est. ~0.5h by hand / ~3m AI)*
- [#380](../../pull/380) Fix deployment artifact path for branch previews *(Est. ~0.5h by hand / ~3m AI)*
- [#379](../../pull/379) Remove outdated menu screenshot artifact *(Est. ~0.5h by hand / ~3m AI)*

### 0.8.2 - 2025-11-27

- [#378](../../pull/378) Add responsive tab stacking and themed input controls to settings sheet *(Est. ~3h by hand / ~5m AI)*
- [#377](../../pull/377) Register renderer mode change handler *(Est. ~0.5h by hand / ~3m AI)*
- [#376](../../pull/376) Add iterative development feedback loop guide *(Est. ~0.5h by hand / ~3m AI)*
- [#375](../../pull/375) Clarify renderer controller exports *(Est. ~2h by hand / ~5m AI)*
- [#374](../../pull/374) Simplify branch preview comment output *(Est. ~1h by hand / ~3m AI)*
- [#373](../../pull/373) Simplify runtime exports *(Est. ~1h by hand / ~3m AI)*
- [#372](../../pull/372) Fix service worker cache script loading on GitHub Pages *(Est. ~1h by hand / ~5m AI)*
- [#371](../../pull/371) Add console error check to UI smoke test *(Est. ~2h by hand / ~5m AI)*
- [#370](../../pull/370) Ensure deploy previews checkout into PR-specific pull directories *(Est. ~1h by hand / ~5m AI)*
- [#369](../../pull/369) Consolidate runtime exports *(Est. ~2h by hand / ~5m AI)*

### 0.8.1 - 2025-11-26

- [#368](../../pull/368) Fix duplicate renderer controller export *(Est. ~1h by hand / ~5m AI)*
- [#367](../../pull/367) Fix Pages artifact path for main deployments *(Est. ~1h by hand / ~5m AI)*
- [#366](../../pull/366) Fix runtime controller export *(Est. ~1h by hand / ~5m AI)*
- [#365](../../pull/365) Remove Pico CSS *(Est. ~1h by hand / ~3m AI)*
- [#364](../../pull/364) Restore custom styles and remove Pico import *(Est. ~1h by hand / ~3m AI)*
- [#363](../../pull/363) Add gh-pages artifact diagnostics to deploy workflows *(Est. ~2h by hand / ~5m AI)*
- [#362](../../pull/362) Add preboot metric fallbacks for blocked storage *(Est. ~2h by hand / ~5m AI)*
- [#361](../../pull/361) Fix branch deployment setup and linkify preview comments *(Est. ~1h by hand / ~5m AI)*
- [#360](../../pull/360) Improve deploy preview logging *(Est. ~2h by hand / ~5m AI)*
- [#359](../../pull/359) Gate Pages deploys to open PRs and refresh docs *(Est. ~1h by hand / ~3m AI)*

### 0.8.0 - 2025-11-26

- [#358](../../pull/358) Add renderer follow-up tasks *(Est. ~2h by hand / ~5m AI)*
- [#357](../../pull/357) Exclude project files from Pages deploy *(Est. ~1h by hand / ~3m AI)*
- [#356](../../pull/356) Improve SVG renderer sizing and tests *(Est. ~3h by hand / ~15m AI)*
- [#355](../../pull/355) Rename changelog file and update guidance *(Est. ~0.5h by hand / ~2m AI)*
- [#354](../../pull/354) Use PR-numbered preview URLs and cleanup on close *(Est. ~1h by hand / ~3m AI)*
- [#353](../../pull/353) Simplify branch preview URLs *(Est. ~1h by hand / ~3m AI)*
- [#352](../../pull/352) Refine settings tabs and layout *(Est. ~1h by hand / ~3m AI)*
- [#351](../../pull/351) Fix deploy workflow concurrency group expression *(Est. ~1h by hand / ~5m AI)*
- [#350](../../pull/350) Fix branch preview deployment path *(Est. ~1h by hand / ~5m AI)*
- [#349](../../pull/349) Adjust deploy target directory for main Pages deployment *(Est. ~1h by hand / ~5m AI)*

### 0.7.3 - 2025-11-24

- [#348](../../pull/348) Improve responsive settings layout *(Est. ~2h by hand / ~5m AI)*
- [#347](../../pull/347) Fix duplicate createRendererController export *(Est. ~1h by hand / ~5m AI)*
- [#346](../../pull/346) Remove legacy renderer module files *(Est. ~1h by hand / ~3m AI)*
- [#345](../../pull/345) Simplify bootstrap to SVG renderer *(Est. ~3h by hand / ~15m AI)*
- [#344](../../pull/344) Improve deployment log visibility *(Est. ~2h by hand / ~5m AI)*
- [#343](../../pull/343) Remove unsupported screenshot artifact *(Est. ~2h by hand / ~5m AI)*
- [#342](../../pull/342) Add session kick-off workflow reminder *(Est. ~2h by hand / ~5m AI)*
- [#340](../../pull/340) Mirror Pages HTML and relocate repository planning docs *(Est. ~1h by hand / ~3m AI)*
- [#339](../../pull/339) Trim and document remaining CSS *(Est. ~1h by hand / ~3m AI)*
- [#338](../../pull/338) Add service worker status and debug logging *(Est. ~2h by hand / ~10m AI)*

### 0.7.2 - 2025-11-23

- [#337](../../pull/337) Reorganize repository guides and mirror Pages HTML *(Est. ~0.5h by hand / ~2m AI)*
- [#336](../../pull/336) Remove deployment gating for branch deploys *(Est. ~1h by hand / ~3m AI)*
- [#335](../../pull/335) Add gh-pages preview cleanup to branch maintenance workflow *(Est. ~2h by hand / ~5m AI)*
- [#334](../../pull/334) Handle workflow dispatch triggers in post-deploy tests *(Est. ~1h by hand / ~5m AI)*
- [#333](../../pull/333) Improve settings sheet mobile layout *(Est. ~2h by hand / ~5m AI)*
- [#332](../../pull/332) Update scheduled branch cleanup prefixes *(Est. ~1h by hand / ~3m AI)*
- [#331](../../pull/331) Fix deploy workflow eligibility for PR branches *(Est. ~1h by hand / ~5m AI)*
- [#329](../../pull/329) Remove README link from help panel *(Est. ~0.5h by hand / ~2m AI)*
- [#328](../../pull/328) Add rerun Pages deploy button to PR comments *(Est. ~2h by hand / ~5m AI)*
- [#327](../../pull/327) Improve branch cleanup logging and cutoff *(Est. ~2h by hand / ~5m AI)*

### 0.7.1 - 2025-11-21

- [#326](../../pull/326) Add manual dispatch for branch deploys and rerun button *(Est. ~2h by hand / ~5m AI)*
- [#325](../../pull/325) Fix settings tab layout wrappers *(Est. ~1h by hand / ~5m AI)*
- [#324](../../pull/324) Refactor render.js to lean SVG renderer *(Est. ~3h by hand / ~15m AI)*
- [#323](../../pull/323) Add merge conflict handling checklist *(Est. ~2h by hand / ~5m AI)*
- [#322](../../pull/322) Synchronize modular renderer refactor with updated deployment workflows *(Est. ~3h by hand / ~15m AI)*
- [#321](../../pull/321) Clarify git remote and rebase expectations *(Est. ~1h by hand / ~3m AI)*
- [#320](../../pull/320) Handle preview screenshot failures gracefully *(Est. ~1h by hand / ~5m AI)*
- [#318](../../pull/318) Fix deploy workflow environment expression *(Est. ~1h by hand / ~5m AI)*
- [#317](../../pull/317) Enhance post-deploy Playwright coverage *(Est. ~3h by hand / ~15m AI)*
- [#316](../../pull/316) Adjust deploy workflow environment per branch *(Est. ~1h by hand / ~5m AI)*

### 0.7.0 - 2025-11-21

- [#315](../../pull/315) Stabilize settings toggle and mute test network noise *(Est. ~1h by hand / ~5m AI)*
- [#314](../../pull/314) Simplify settings bootstrap with JSON export *(Est. ~1h by hand / ~3m AI)*
- [#313](../../pull/313) Update deployment documentation *(Est. ~0.5h by hand / ~2m AI)*
- [#312](../../pull/312) Add feedback form with analytics reporting *(Est. ~2h by hand / ~5m AI)*
- [#311](../../pull/311) Improve deploy reporting and always deploy *(Est. ~2h by hand / ~5m AI)*
- [#310](../../pull/310) Add global error toast for runtime failures *(Est. ~2h by hand / ~5m AI)*
- [#309](../../pull/309) Allow deploy workflow on all branches *(Est. ~1h by hand / ~5m AI)*
- [#308](../../pull/308) Adopt templating helper for save manager UI *(Est. ~1h by hand / ~3m AI)*
- [#307](../../pull/307) Simplify post-deploy preview comment *(Est. ~1h by hand / ~3m AI)*
- [#305](../../pull/305) Auto prune stale Pages previews *(Est. ~1h by hand / ~3m AI)*

### 0.6.3 - 2025-11-18

- [#303](../../pull/303) Remove legacy autosave migration *(Est. ~3h by hand / ~15m AI)*
- [#302](../../pull/302) Add settings sheet toggle test *(Est. ~2h by hand / ~5m AI)*
- [#301](../../pull/301) Add drag deadzone for settings launcher *(Est. ~2h by hand / ~5m AI)*
- [#298](../../pull/298) Move cleanup script into project scripts *(Est. ~1h by hand / ~3m AI)*
- [#296](../../pull/296) Document deploy workflow env guardrails *(Est. ~1h by hand / ~3m AI)*
- [#295](../../pull/295) Adopt rich save preview cards and flattened sticky settings layout *(Est. ~1h by hand / ~3m AI)*
- [#294](../../pull/294) Remove job-level environment context reference from deploy sync step *(Est. ~1h by hand / ~3m AI)*
- [#292](../../pull/292) Update README with offline and local dev notes *(Est. ~0.5h by hand / ~2m AI)*
- [#291](../../pull/291) Compute deploy workflow concurrency group directly without env context *(Est. ~1h by hand / ~3m AI)*
- [#290](../../pull/290) Add terminal output guidance to onboarding *(Est. ~2h by hand / ~5m AI)*

### 0.6.2 - 2025-11-16

- [#288](../../pull/288) Refactor UI wiring into components *(Est. ~3h by hand / ~15m AI)*
- [#287](../../pull/287) Make branch cleanup asynchronous *(Est. ~1h by hand / ~3m AI)*
- [#286](../../pull/286) Optimize GitHub Pages deployment speed *(Est. ~2h by hand / ~5m AI)*
- [#284](../../pull/284) Refine developer onboarding guidance *(Est. ~1h by hand / ~3m AI)*
- [#283](../../pull/283) Add organic superpixel generator *(Est. ~3d by hand / ~30m AI)*
- [#282](../../pull/282) Add project roadmap and TODO tracking *(Est. ~1h by hand / ~3m AI)*
- [#280](../../pull/280) Add offline caching and local file access *(Est. ~3h by hand / ~15m AI)*
- [#279](../../pull/279) Add simplicity guidance to workflow instructions *(Est. ~2h by hand / ~5m AI)*
- [#278](../../pull/278) Consolidate runtime bootstrap into single module *(Est. ~2h by hand / ~5m AI)*
- [#277](../../pull/277) Extract runtime styles into stylesheet *(Est. ~1h by hand / ~3m AI)*

### 0.6.1 - 2025-11-16

- [#276](../../pull/276) Fix branch cleanup ref encoding *(Est. ~1h by hand / ~5m AI)*
- [#275](../../pull/275) Combine renderer performance updates and testing stack *(Est. ~1h by hand / ~3m AI)*
- [#274](../../pull/274) Handle WebGL label cache updates for UI scale changes *(Est. ~4h by hand / ~20m AI)*
- [#273](../../pull/273) Update TECH.md for modular runtime documentation *(Est. ~0.5h by hand / ~2m AI)*
- [#272](../../pull/272) Update Playwright setup script workflow *(Est. ~3h by hand / ~15m AI)*
- [#270](../../pull/270) Organize runtime assets under dedicated directory *(Est. ~1h by hand / ~3m AI)*
- [#269](../../pull/269) Add unit tests for render controller fallbacks *(Est. ~2h by hand / ~5m AI)*
- [#264](../../pull/264) Add documentation for helper scripts *(Est. ~1h by hand / ~3m AI)*
- [#262](../../pull/262) Run branch cleanup after deployments *(Est. ~1h by hand / ~3m AI)*
- [#261](../../pull/261) Refresh TECH.md test harness and branch deployment documentation *(Est. ~0.5h by hand / ~2m AI)*

### 0.6.0 - 2025-11-15

- [#260](../../pull/260) Restructure repository around project workspace *(Est. ~1h by hand / ~3m AI)*
- [#259](../../pull/259) Reuse counters for tiny region merging *(Est. ~1h by hand / ~3m AI)*
- [#258](../../pull/258) Center active palette colour *(Est. ~1h by hand / ~3m AI)*
- [#257](../../pull/257) Unify settings, generator, saves, and help into one menu *(Est. ~3h by hand / ~15m AI)*
- [#256](../../pull/256) Add nearby difficulty that auto-selects adjacent colours *(Est. ~2h by hand / ~5m AI)*
- [#255](../../pull/255) Refactor neighbor iteration in segmentation routines *(Est. ~3h by hand / ~15m AI)*
- [#254](../../pull/254) Optimize smoothing histogram reuse *(Est. ~2h by hand / ~5m AI)*
- [#252](../../pull/252) Allow dots in post-deploy slug derivation *(Est. ~1h by hand / ~5m AI)*
- [#251](../../pull/251) Fix post-deploy artifact naming sanitization *(Est. ~1h by hand / ~5m AI)*
- [#250](../../pull/250) Ensure Playwright browsers install with docs *(Est. ~3h by hand / ~15m AI)*

### 0.5.3 - 2025-11-15

- [#249](../../pull/249) Simplify branch overview page *(Est. ~1h by hand / ~3m AI)*
- [#248](../../pull/248) Restore stable renderer pipeline with performance logging *(Est. ~1h by hand / ~3m AI)*
- [#245](../../pull/245) Persist palette sort preference *(Est. ~1h by hand / ~3m AI)*
- [#244](../../pull/244) Improve zoom smoothness with compositor-driven scaling *(Est. ~2h by hand / ~5m AI)*
- [#243](../../pull/243) Flush autosave on page lifecycle events *(Est. ~3h by hand / ~15m AI)*
- [#242](../../pull/242) Fix WebGL label rendering *(Est. ~4h by hand / ~20m AI)*
- [#241](../../pull/241) Add branch slug preparation job to post-deploy tests workflow *(Est. ~2h by hand / ~5m AI)*
- [#240](../../pull/240) Adjust zoom defaults and expose configurable max zoom *(Est. ~1h by hand / ~5m AI)*
- [#239](../../pull/239) Preserve palette numbering when colours complete *(Est. ~1h by hand / ~5m AI)*
- [#238](../../pull/238) Fix UI scale flash during boot *(Est. ~1h by hand / ~5m AI)*

### 0.5.2 - 2025-10-26

- [#237](../../pull/237) Rename palette sort label and renumber swatches *(Est. ~0.5h by hand / ~2m AI)*
- [#236](../../pull/236) Switch CI workflow to Ubuntu runners *(Est. ~1h by hand / ~3m AI)*
- [#235](../../pull/235) Limit Playwright smoke test to Chromium page load *(Est. ~3h by hand / ~15m AI)*
- [#234](../../pull/234) Simplify Pages deployment workflow *(Est. ~1h by hand / ~3m AI)*
- [#233](../../pull/233) Enhance palette sorting with spectrum and warmth modes *(Est. ~2h by hand / ~5m AI)*
- [#232](../../pull/232) Prefer autosave when restoring sessions *(Est. ~3h by hand / ~15m AI)*
- [#231](../../pull/231) Sanitize post-deploy concurrency group branch names *(Est. ~1h by hand / ~3m AI)*
- [#230](../../pull/230) Improve region label placement and sizing *(Est. ~2h by hand / ~5m AI)*
- [#229](../../pull/229) Improve region label placement with polylabel *(Est. ~1d by hand / ~15m AI)*
- [#228](../../pull/228) Fix settings persistence when no puzzle is loaded *(Est. ~1h by hand / ~5m AI)*

### 0.5.1 - 2025-10-25

- [#227](../../pull/227) Render region numbers continuously across all zoom levels *(Est. ~1h by hand / ~3m AI)*
- [#226](../../pull/226) Remove user settings from exported save files *(Est. ~1h by hand / ~3m AI)*
- [#225](../../pull/225) Fix post-deploy workflow concurrency expression *(Est. ~1h by hand / ~5m AI)*
- [#224](../../pull/224) Configure Playwright UI review artifacts *(Est. ~3h by hand / ~15m AI)*
- [#223](../../pull/223) Streamline Playwright smoke test for quick load check *(Est. ~3h by hand / ~15m AI)*
- [#222](../../pull/222) Improve remote image URL workflow *(Est. ~2h by hand / ~5m AI)*
- [#221](../../pull/221) Add support for loading puzzles from external image URLs *(Est. ~2h by hand / ~5m AI)*
- [#220](../../pull/220) Adjust region label layout to respect zoom ratio *(Est. ~1h by hand / ~5m AI)*
- [#219](../../pull/219) Support zoom-aware region label layout *(Est. ~2h by hand / ~5m AI)*
- [#217](../../pull/217) Persist user settings in browser storage *(Est. ~1h by hand / ~3m AI)*

### 0.5.0 - 2025-10-24

- [#216](../../pull/216) Fix right-click select colour when pan drag is configured *(Est. ~1h by hand / ~5m AI)*
- [#215](../../pull/215) Default to medium detail with larger regions *(Est. ~1h by hand / ~3m AI)*
- [#214](../../pull/214) Revamp Manage Saves autosave slot layout *(Est. ~3h by hand / ~15m AI)*
- [#212](../../pull/212) Render puzzles over stored base image *(Est. ~1h by hand / ~3m AI)*
- [#211](../../pull/211) Add compact puzzle export option *(Est. ~2h by hand / ~5m AI)*
- [#210](../../pull/210) Add tabbed settings layout and refine UI scale defaults *(Est. ~2h by hand / ~5m AI)*
- [#209](../../pull/209) Fix WebGL fill updates and refine zoom controls *(Est. ~4h by hand / ~20m AI)*
- [#208](../../pull/208) Add renderer selector UI and SVG backend *(Est. ~2d by hand / ~25m AI)*
- [#207](../../pull/207) Ensure branch deployments include JSON assets *(Est. ~1h by hand / ~5m AI)*
- [#206](../../pull/206) Include all root JS assets in branch deploys *(Est. ~1h by hand / ~3m AI)*

### 0.4.3 - 2025-10-21

- [#205](../../pull/205) Expand interface scale limits *(Est. ~1h by hand / ~3m AI)*
- [#204](../../pull/204) Include JS assets in branch deployments *(Est. ~1h by hand / ~3m AI)*
- [#203](../../pull/203) Add textured passes to WebGL renderer *(Est. ~4h by hand / ~20m AI)*
- [#202](../../pull/202) Ensure allow_without_pr input is evaluated correctly *(Est. ~1h by hand / ~5m AI)*
- [#201](../../pull/201) Fix deploy workflow expressions for manual inputs *(Est. ~1h by hand / ~5m AI)*
- [#200](../../pull/200) Fix branch deploy workflow env quoting *(Est. ~1h by hand / ~5m AI)*
- [#199](../../pull/199) Ensure post-deploy tests install Playwright browsers *(Est. ~3h by hand / ~15m AI)*
- [#198](../../pull/198) Restore Playwright UI smoke coverage *(Est. ~3h by hand / ~15m AI)*
- [#197](../../pull/197) Add WebGL renderer implementation *(Est. ~4d by hand / ~45m AI)*
- [#196](../../pull/196) Stabilize UI smoke tests with automation helpers *(Est. ~1h by hand / ~5m AI)*

### 0.4.2 - 2025-10-20

- [#195](../../pull/195) Document renderer controller and active Playwright smoke run *(Est. ~3h by hand / ~15m AI)*
- [#194](../../pull/194) Add hint type toggles to settings sheet *(Est. ~2h by hand / ~5m AI)*
- [#193](../../pull/193) Add Playwright tests for painting and save completion *(Est. ~3h by hand / ~15m AI)*
- [#192](../../pull/192) Allow manual deploys to target any branch *(Est. ~1h by hand / ~5m AI)*
- [#191](../../pull/191) Synchronize work branch with updated deployment workflows and scripts *(Est. ~1h by hand / ~3m AI)*
- [#188](../../pull/188) Add post-deploy branch smoke tests workflow *(Est. ~2h by hand / ~5m AI)*
- [#187](../../pull/187) Use fetch to build deployment metadata *(Est. ~3h by hand / ~15m AI)*
- [#186](../../pull/186) Add multiple puzzle generation algorithms and documentation updates *(Est. ~2d by hand / ~25m AI)*
- [#185](../../pull/185) Point deployment environment URL to branch preview *(Est. ~1h by hand / ~3m AI)*
- [#184](../../pull/184) Allow pan and zoom gestures from viewport margins *(Est. ~1h by hand / ~5m AI)*

### 0.4.1 - 2025-10-18

- [#183](../../pull/183) Use GitHub Markdown API for README builds *(Est. ~0.5h by hand / ~2m AI)*
- [#181](../../pull/181) Modularize puzzle renderer via controller abstraction *(Est. ~3h by hand / ~15m AI)*
- [#180](../../pull/180) Rewrite README for player-focused guidance *(Est. ~0.5h by hand / ~2m AI)*
- [#179](../../pull/179) Hide puzzle outlines for filled regions *(Est. ~1h by hand / ~3m AI)*
- [#178](../../pull/178) Harden branch deployment workflow data handling *(Est. ~1h by hand / ~3m AI)*
- [#177](../../pull/177) Fix deploy workflow by moving inline scripts to dedicated files *(Est. ~1h by hand / ~5m AI)*
- [#176](../../pull/176) Fix deploy workflow heredoc terminators *(Est. ~0.5h by hand / ~2m AI)*
- [#175](../../pull/175) Use actions/deploy-pages v4 *(Est. ~1h by hand / ~3m AI)*
- [#174](../../pull/174) Fix deploy workflow README conversion block indentation *(Est. ~0.5h by hand / ~2m AI)*
- [#173](../../pull/173) Fix deploy workflow manifest JSON generation *(Est. ~1h by hand / ~5m AI)*

### 0.4.0 - 2025-10-17

- [#172](../../pull/172) Prune inactive branch deployments during Pages sync *(Est. ~1h by hand / ~3m AI)*
- [#171](../../pull/171) Update GitHub Actions deploy-pages workflow action from v4 to v5 *(Est. ~1h by hand / ~3m AI)*
- [#170](../../pull/170) Revamp branch deployment index layout with compact timeline rows *(Est. ~3h by hand / ~15m AI)*
- [#169](../../pull/169) Fix README core asset reference *(Est. ~0.5h by hand / ~3m AI)*
- [#168](../../pull/168) Generate README HTML during branch deployments *(Est. ~0.5h by hand / ~2m AI)*
- [#167](../../pull/167) Limit branch previews to runtime assets *(Est. ~1h by hand / ~3m AI)*
- [#166](../../pull/166) Embed hosted README inside help panel *(Est. ~0.5h by hand / ~2m AI)*
- [#164](../../pull/164) Include weekday in branch deployment timestamps *(Est. ~1h by hand / ~3m AI)*
- [#163](../../pull/163) Add npm scaffolding and placeholder test runner *(Est. ~2h by hand / ~5m AI)*
- [#162](../../pull/162) Add image prompt helper to generator tab *(Est. ~3h by hand / ~15m AI)*

### 0.3.3 - 2025-10-17

- [#161](../../pull/161) Improve save management autosave experience *(Est. ~3h by hand / ~15m AI)*
- [#160](../../pull/160) Auto-start generation and relocate saves export *(Est. ~1h by hand / ~3m AI)*
- [#159](../../pull/159) Improve mobile gesture responsiveness *(Est. ~2h by hand / ~5m AI)*
- [#158](../../pull/158) Add reset progress button to save manager *(Est. ~2h by hand / ~5m AI)*
- [#157](../../pull/157) Simplify branch deploy index cards *(Est. ~1h by hand / ~3m AI)*
- [#156](../../pull/156) Streamline branch deploy index metadata *(Est. ~1h by hand / ~3m AI)*
- [#155](../../pull/155) Align main and preview commit metadata in branch deployment listings *(Est. ~1h by hand / ~3m AI)*
- [#154](../../pull/154) Localize branch deployment commit timestamps to 12-hour browser time *(Est. ~1h by hand / ~3m AI)*
- [#153](../../pull/153) Remove onboarding start hint and add quick start actions to Saves sheet *(Est. ~2h by hand / ~5m AI)*
- [#152](../../pull/152) Improve branch deployment summary layout *(Est. ~2h by hand / ~5m AI)*

### 0.3.2 - 2025-10-16

- [#151](../../pull/151) Document branch update workflow *(Est. ~1h by hand / ~3m AI)*
- [#150](../../pull/150) Fix deploy workflow heredoc indentation *(Est. ~0.5h by hand / ~2m AI)*
- [#149](../../pull/149) Render branch deployment dashboard metadata via jq pipeline *(Est. ~1h by hand / ~3m AI)*
- [#148](../../pull/148) Replace jq branch page generation with Node *(Est. ~1h by hand / ~3m AI)*
- [#147](../../pull/147) Restore branch index metadata generation and open-PR deploy gating *(Est. ~1h by hand / ~3m AI)*
- [#144](../../pull/144) Prevent branch deployments without open PRs *(Est. ~1h by hand / ~5m AI)*
- [#142](../../pull/142) Include PR links in branch deployment dashboard *(Est. ~1h by hand / ~3m AI)*
- [#140](../../pull/140) Require import confirmation and show progress inside generator sheet *(Est. ~3h by hand / ~15m AI)*
- [#139](../../pull/139) Remove idle Ready to paint status line *(Est. ~1h by hand / ~3m AI)*
- [#137](../../pull/137) Simplify branch deployments *(Est. ~1h by hand / ~3m AI)*

### 0.3.1 - 2025-10-15

- [#136](../../pull/136) Restrict status bar to generation progress *(Est. ~1h by hand / ~3m AI)*
- [#135](../../pull/135) Enable concurrency cancellation for GitHub Pages deployments to prevent 400 errors *(Est. ~1h by hand / ~5m AI)*
- [#130](../../pull/130) Fix GitHub Pages deployment workflow failure caused by rsync removing .git directory *(Est. ~1h by hand / ~5m AI)*
- [#129](../../pull/129) Fix gh-pages deployment failure by auto-recovering from invalid git repository state *(Est. ~1h by hand / ~5m AI)*
- [#128](../../pull/128) Prevent branch deployment cleanup job failures on missing directories *(Est. ~1h by hand / ~5m AI)*
- [#127](../../pull/127) Update git remote guidance *(Est. ~1h by hand / ~3m AI)*
- [#126](../../pull/126) Streamline command rail buttons *(Est. ~1h by hand / ~3m AI)*
- [#123](../../pull/123) Improve tooltip contrast for light palette colors *(Est. ~2h by hand / ~5m AI)*
- [#122](../../pull/122) Enhance hint highlights and add easy difficulty *(Est. ~2h by hand / ~5m AI)*
- [#121](../../pull/121) Review and update branch-deployments.md documentation for accuracy *(Est. ~0.5h by hand / ~2m AI)*

### 0.3.0 - 2025-10-14

- [#119](../../pull/119) Add clickable commit and PR links to branch deployment history *(Est. ~2h by hand / ~5m AI)*
- [#118](../../pull/118) Enhance branch deployment with commit and PR links in Recent History *(Est. ~2h by hand / ~5m AI)*
- [#117](../../pull/117) Implement shared save metadata templates *(Est. ~2h by hand / ~10m AI)*
- [#116](../../pull/116) Fix gh-pages cache validation to prevent "fatal: not in a git directory" errors *(Est. ~1h by hand / ~5m AI)*
- [#115](../../pull/115) Enhance GitHub Pages branch deployment workflow with commit history and timezone conversion *(Est. ~2h by hand / ~5m AI)*
- [#114](../../pull/114) Restore project links at the top of README.md *(Est. ~0.5h by hand / ~2m AI)*
- [#113](../../pull/113) Unify start screen and save manager *(Est. ~3h by hand / ~15m AI)*
- [#112](../../pull/112) Ensure preview render matches puzzle scale *(Est. ~1h by hand / ~5m AI)*
- [#111](../../pull/111) Add configurable hint fade, intensity, and right-click color selection *(Est. ~2h by hand / ~5m AI)*
- [#110](../../pull/110) Restore capy.json and add fallback puzzle metadata *(Est. ~2h by hand / ~5m AI)*

### 0.2.3 - 2025-10-13

- [#109](../../pull/109) Simplify preview mode to color canvas in place *(Est. ~1h by hand / ~3m AI)*
- [#105](../../pull/105) Ensure palette swatches respond to right-click *(Est. ~1h by hand / ~5m AI)*
- [#104](../../pull/104) Add region label support and palette-colored hint flashes *(Est. ~2h by hand / ~5m AI)*
- [#103](../../pull/103) Add configurable region flash durations and hover hint previews *(Est. ~2h by hand / ~5m AI)*
- [#102](../../pull/102) Allow right-click palette selection *(Est. ~1h by hand / ~5m AI)*
- [#101](../../pull/101) Improve tap hit-testing performance by caching canvas bounds *(Est. ~2h by hand / ~5m AI)*
- [#100](../../pull/100) Add toggle to control status bar visibility *(Est. ~2h by hand / ~5m AI)*
- [#99](../../pull/99) Speed up wrong-color hint flashes and highlight matching regions on tap *(Est. ~1h by hand / ~3m AI)*
- [#98](../../pull/98) Reconcile touch tap responsiveness handlers in index.html *(Est. ~1h by hand / ~3m AI)*
- [#97](../../pull/97) Optimize deployment workflow for 40-60% faster builds *(Est. ~2h by hand / ~5m AI)*

### 0.2.2 - 2025-10-13

- [#96](../../pull/96) Trigger region fills on touch pointer events to remove tap delay *(Est. ~1h by hand / ~3m AI)*
- [#95](../../pull/95) Centralize canvas fill validation for touch and click events *(Est. ~1h by hand / ~3m AI)*
- [#94](../../pull/94) Render puzzle geometry at zoom scale *(Est. ~1h by hand / ~3m AI)*
- [#93](../../pull/93) Add async generation progress feedback and modularize generator *(Est. ~3h by hand / ~15m AI)*
- [#91](../../pull/91) Fix touch pan and pinch gesture behavior *(Est. ~1h by hand / ~5m AI)*
- [#90](../../pull/90) Optimize outline rendering and allow unlimited zoom *(Est. ~2h by hand / ~5m AI)*
- [#89](../../pull/89) Fix palette dock overflow on small viewports *(Est. ~1h by hand / ~5m AI)*
- [#88](../../pull/88) Fix command rail layout wrapping *(Est. ~1h by hand / ~5m AI)*
- [#87](../../pull/87) Handle command rail wrapping metrics *(Est. ~1h by hand / ~5m AI)*
- [#86](../../pull/86) Constrain floating command rail within right safe-area inset *(Est. ~1h by hand / ~3m AI)*

### 0.2.1 - 2025-10-11

- [#85](../../pull/85) Fix command rail overflow on narrow viewports *(Est. ~1h by hand / ~5m AI)*
- [#84](../../pull/84) Simplify play surface layout *(Est. ~1h by hand / ~3m AI)*
- [#82](../../pull/82) Fix branch index to save to branch.html instead of index.html *(Est. ~1h by hand / ~5m AI)*
- [#81](../../pull/81) Prioritize main branch deployment and list PR metadata on branch index *(Est. ~1h by hand / ~3m AI)*
- [#80](../../pull/80) Hide completed colours and shrink UI scale *(Est. ~1h by hand / ~3m AI)*
- [#79](../../pull/79) Optimize deploy-branch workflow execution performance *(Est. ~2h by hand / ~5m AI)*
- [#78](../../pull/78) Enable double-click sampling of puzzle colours *(Est. ~1h by hand / ~3m AI)*
- [#77](../../pull/77) Summarize local save storage in help and drop cloud sync *(Est. ~1h by hand / ~3m AI)*
- [#76](../../pull/76) Add region number visibility toggle *(Est. ~2h by hand / ~5m AI)*
- [#75](../../pull/75) Add repository contributor instructions *(Est. ~2h by hand / ~5m AI)*

### 0.2.0 - 2025-10-09

- [#72](../../pull/72) Apply edge-to-edge flat palette swatch layout to index.html *(Est. ~1h by hand / ~3m AI)*
- [#71](../../pull/71) Show original artwork behind regions and streamline colour selection *(Est. ~1h by hand / ~3m AI)*
- [#69](../../pull/69) Adopt edge-to-edge palette swatch styling and safe-area padding *(Est. ~1h by hand / ~3m AI)*
- [#68](../../pull/68) Refine luminance-based swatch label contrast presets *(Est. ~1h by hand / ~3m AI)*
- [#67](../../pull/67) Fix deploy-branch workflow to push newly initialized gh-pages branch *(Est. ~1h by hand / ~5m AI)*
- [#66](../../pull/66) Fix git authentication in deploy-branch.yml workflow *(Est. ~1h by hand / ~5m AI)*
- [#65](../../pull/65) Configure git credentials in deploy-branch workflow *(Est. ~1h by hand / ~3m AI)*
- [#63](../../pull/63) Update deploy-branch workflow to use index.html instead of branchindex.html *(Est. ~1h by hand / ~3m AI)*
- [#62](../../pull/62) Flatten palette dock into edge-to-edge swatches with adaptive contrast *(Est. ~1h by hand / ~3m AI)*
- [#60](../../pull/60) Streamline palette dock to swatches only *(Est. ~1h by hand / ~3m AI)*

### 0.1.3 - 2025-10-08

- [#59](../../pull/59) Fix authentication for deploy-branch job using GITHUB_TOKEN *(Est. ~1h by hand / ~5m AI)*
- [#58](../../pull/58) Collapse command rail into responsive icon buttons and harden zoom guard *(Est. ~1h by hand / ~3m AI)*
- [#56](../../pull/56) Document resolved zoom guard handler structure in merge conflict report *(Est. ~1h by hand / ~5m AI)*
- [#55](../../pull/55) Simplify Playwright smoke tests for faster runs *(Est. ~3h by hand / ~15m AI)*
- [#54](../../pull/54) Fix deploy-branch workflow to handle missing gh-pages branch *(Est. ~1h by hand / ~5m AI)*
- [#53](../../pull/53) Enhance palette focus and responsive command rail *(Est. ~2h by hand / ~5m AI)*
- [#52](../../pull/52) Add horizontal wheel scrolling and status copy to palette dock *(Est. ~0.5h by hand / ~3m AI)*
- [#51](../../pull/51) Strip stray UTF-8 BOM from package.json and add ripgrep ignore rules *(Est. ~0.5h by hand / ~3m AI)*
- [#50](../../pull/50) Improve viewport sizing and zoom handling *(Est. ~2h by hand / ~5m AI)*
- [#49](../../pull/49) Refresh contributor onboarding guidance *(Est. ~1h by hand / ~3m AI)*

### 0.1.2 - 2025-10-07

- [#48](../../pull/48) Add custom cursor tooltip for puzzle regions *(Est. ~2h by hand / ~5m AI)*
- [#44](../../pull/44) Add automatic GitHub Pages deployment for all branches *(Est. ~2h by hand / ~5m AI)*
- [#42](../../pull/42) Trim unused assets and refresh documentation *(Est. ~0.5h by hand / ~2m AI)*
- [#41](../../pull/41) Improve region label readability and palette hints *(Est. ~2h by hand / ~5m AI)*
- [#39](../../pull/39) Add sample detail presets, UI scale controls, and mobile zoom guard *(Est. ~2h by hand / ~5m AI)*
- [#38](../../pull/38) Reconcile autosave and cloud-sync gameplay session documentation *(Est. ~2h by hand / ~10m AI)*
- [#37](../../pull/37) Improve DOM rendering for save list entries *(Est. ~2h by hand / ~5m AI)*
- [#34](../../pull/34) Document upstream git remote *(Est. ~1h by hand / ~3m AI)*
- [#33](../../pull/33) Derive export titles from source metadata *(Est. ~1h by hand / ~3m AI)*
- [#30](../../pull/30) Add sample detail presets and region legend *(Est. ~2h by hand / ~5m AI)*

### 0.1.1 - 2025-10-06

- [#29](../../pull/29) Add autosave restore flow and cloud backup sync *(Est. ~3h by hand / ~15m AI)*
- [#28](../../pull/28) Guard pan move updates without a loaded puzzle *(Est. ~1h by hand / ~5m AI)*
- [#27](../../pull/27) Allow touch pans without blocking taps *(Est. ~1h by hand / ~5m AI)*
- [#26](../../pull/26) Enhance capybara sample illustration *(Est. ~2h by hand / ~5m AI)*
- [#23](../../pull/23) Add generator test hooks and end-to-end Playwright review suite *(Est. ~3h by hand / ~15m AI)*
- [#20](../../pull/20) Rebuild fullscreen drop interface for puzzle generator *(Est. ~3h by hand / ~15m AI)*
- [#19](../../pull/19) Flash palette hint when tapping wrong colors *(Est. ~1h by hand / ~3m AI)*
- [#18](../../pull/18) Add terraced market starter art *(Est. ~2h by hand / ~5m AI)*
- [#17](../../pull/17) Remove redundant header buttons and stabilize drag panning *(Est. ~1h by hand / ~5m AI)*
- [#16](../../pull/16) Document starter scene regression checks in PR review notes *(Est. ~1h by hand / ~3m AI)*

### 0.1.0 - 2025-10-04

- [#15](../../pull/15) Update smoke test alias to target UI review harness *(Est. ~1h by hand / ~3m AI)*
- [#14](../../pull/14) Restore Babel runtime and unblock starter art loading *(Est. ~1h by hand / ~3m AI)*
- [#11](../../pull/11) Preserve stored starter titles when merging updates *(Est. ~1h by hand / ~5m AI)*
- [#10](../../pull/10) Bundle Lagoon starter scenes and add local art library *(Est. ~2h by hand / ~5m AI)*
- [#9](../../pull/9) Streamline canvas toolbar interactions *(Est. ~1h by hand / ~3m AI)*
- [#8](../../pull/8) Refine lagoon segmentation and unblock progress *(Est. ~1h by hand / ~3m AI)*
- [#6](../../pull/6) Enable SVG artwork imports and refresh help content *(Est. ~1h by hand / ~3m AI)*
- [#5](../../pull/5) Refine capybara art layout *(Est. ~1h by hand / ~3m AI)*
- [#3](../../pull/3) Surface README overview through an in-app options panel *(Est. ~0.5h by hand / ~2m AI)*
- [#1](../../pull/1) Build simple color-by-number web app *(Est. ~2.5d by hand / ~30m AI)*
