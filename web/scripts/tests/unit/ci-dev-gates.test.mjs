/**
 * [Unit 07, 09, 10, 11] (Dev-Only) rebrand-persona.mjs clean-room export, open-pr.yml,
 * deploy-branch.yml / publish-capyboop.yml, ai-review Gemini fallback & dependabot.yml.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseYaml } from './yamlParser.mjs';

function resolveBashExecutable() {
  if (process.platform === 'win32') {
    const candidates = [
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'bash.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Git', 'bin', 'bash.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'bin', 'bash.exe'),
    ].filter(Boolean);
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return 'bash';
}

export async function runRebrandPersonaTests({ projectRoot, logUnitStart, logUnitPass }) {
    logUnitStart('Testing rebrand-persona.mjs clean-room export, content transforms & zero-leak checks...');
    const {
      FORBIDDEN_PERSONA_REGEX,
      stripDevOnlyBlocks,
      transformPersonaContent,
      sanitizeCommitMessage,
      assertZeroSourcePersonaLeak,
      exportCleanPersonaStage,
    } = await import('../../rebrand-persona.mjs');
    const sampleDoc =
      'Repo https://github.com/shthed/capy (`shthed`) [#482](https://github.com/shthed/capy/pull/482) [#477](https://github.com/shthed/capy/issues/477) [Sprint 1](https://github.com/shthed/capy/milestone/2) preview https://shthed.github.io/capy/pull/1/';
    const transformedOnce = transformPersonaContent(sampleDoc);
    assert.equal(
      transformedOnce,
      'Repo https://github.com/capyboop/paint (`capyboop`) #482 #477 Sprint 1 preview https://capypaint.com/'
    );
    assert.equal(transformPersonaContent(transformedOnce), transformedOnce);
    const samplePrEpicDoc =
      'Preview https://shthed.github.io/capy/alpha/492/ and https://shthed.github.io/capy/PR/42/ [EPIC-2](https://github.com/shthed/capy/issues/477)';
    const transformedPrEpic = transformPersonaContent(samplePrEpicDoc);
    assert.equal(
      transformedPrEpic,
      'Preview https://capypaint.com/ and https://capypaint.com/ EPIC-2'
    );
    assert.equal(transformPersonaContent(transformedPrEpic), transformedPrEpic);
    assert.equal(
      transformPersonaContent('Shthed SHTHED shthed'),
      'Capyboop CAPYBOOP capyboop'
    );
    const publicIssuesDoc =
      '[#2](https://github.com/capyboop/paint/issues/2) [#5](https://github.com/capyboop/paint/issues/5?q=1) [#20](https://github.com/capyboop/paint/issues/20) [#481](https://github.com/capyboop/paint/issues/481) [#2](https://github.com/shthed/capy/issues/2)';
    const transformedIssuesDoc = transformPersonaContent(publicIssuesDoc);
    assert.equal(
      transformedIssuesDoc,
      '[#2](https://github.com/capyboop/paint/issues/2) [#5](https://github.com/capyboop/paint/issues/5?q=1) #20 #481 #2'
    );
    assert.equal(transformPersonaContent(transformedIssuesDoc), transformedIssuesDoc);
    const guideBarDoc =
      '**Related Guides**: [`README.md`](./README.md) | [`CAPYBOOP.md`](./CAPYBOOP.md) | [`AGENTS.md`](./AGENTS.md) | [`DEV.md`](./DEV.md) | [`AGENTS.md` Rule 11](./AGENTS.md#1-ai-golden-invariants)';
    const strippedGuideBar = transformPersonaContent(guideBarDoc);
    assert.equal(
      strippedGuideBar,
      '**Related Guides**: [`README.md`](./README.md) | [`DEV.md`](./DEV.md) | `AGENTS.md` Rule 11'
    );
    assert.equal(transformPersonaContent(strippedGuideBar), strippedGuideBar);
    assert.equal(FORBIDDEN_PERSONA_REGEX.test('sync-beta-from-main'), true);
    assert.equal(FORBIDDEN_PERSONA_REGEX.test('.github/dependabot.yml'), true);
    assert.equal(FORBIDDEN_PERSONA_REGEX.test('CAPYBOOP_SYNC_TOKEN'), true);
    assert.equal(FORBIDDEN_PERSONA_REGEX.test('381055+capy'), true);
    assert.equal(FORBIDDEN_PERSONA_REGEX.test('hairy_dog_trumpet'), true);
    assert.equal(FORBIDDEN_PERSONA_REGEX.test('dependabot[bot]'), false);
    const devOnlyStartTag = '<!-- capy-dev-' + 'only:start -->';
    const devOnlyEndTag = '<!-- capy-dev-' + 'only:end -->';
    const docWithOpenPrBlock = [
      'Public workflow guide.',
      devOnlyStartTag,
      '- **Bot PRs ([`open-pr.yml`](./.github/workflows/open-pr.yml))**: Uses `gh workflow run open-pr.yml`.',
      devOnlyEndTag,
      'Remaining public footer.',
    ].join('\n');
    const strippedOpenPrDoc = stripDevOnlyBlocks(docWithOpenPrBlock);
    assert.equal(strippedOpenPrDoc.includes('open-pr.yml'), false);
    assert.equal(strippedOpenPrDoc.includes('Public workflow guide.'), true);
    assert.equal(strippedOpenPrDoc.includes('Remaining public footer.'), true);
    assert.equal(
      transformPersonaContent(docWithOpenPrBlock).includes('open-pr.yml'),
      false
    );
    assert.equal(
      sanitizeCommitMessage('Add Cloudflare Worker for shthed/capy (#482)\n\nCo-authored-by: shthed'),
      'Add Cloudflare Worker for capyboop/paint'
    );
    const tmpLeakCheck = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-leak-check-'));
    try {
      fs.writeFileSync(path.join(tmpLeakCheck, 'ok.yml'), 'if: actor != "dependabot[bot]"\n', 'utf8');
      assert.equal(assertZeroSourcePersonaLeak(tmpLeakCheck), 1);
      const symlinkCliPath = path.join(tmpLeakCheck, 'rebrand-link.mjs');
      let symlinkCreated = false;
      try {
        fs.symlinkSync(path.resolve(projectRoot, 'scripts/rebrand-persona.mjs'), symlinkCliPath);
        symlinkCreated = true;
      } catch (err) {
        if (!(process.platform === 'win32' && err?.code === 'EPERM')) {
          throw err;
        }
      }
      if (symlinkCreated) {
        const symlinkOut = execFileSync(process.execPath, [symlinkCliPath, '--verify-clean', tmpLeakCheck], {
          encoding: 'utf8',
        });
        assert.equal(symlinkOut.includes('Verified 1 clean files'), true);
      }
      fs.writeFileSync(path.join(tmpLeakCheck, 'leak.md'), 'See sync-beta-from-main workflow\n', 'utf8');
      assert.throws(() => assertZeroSourcePersonaLeak(tmpLeakCheck), /Forbidden persona token/);
    } finally {
      fs.rmSync(tmpLeakCheck, { recursive: true, force: true });
    }
    const tmpBinaryAssetCheck = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-bin-leak-check-'));
    try {
      const assetsDir = path.join(tmpBinaryAssetCheck, 'assets');
      fs.mkdirSync(assetsDir, { recursive: true });
      fs.writeFileSync(
        path.join(assetsDir, 'sample_saves.capy'),
        Buffer.concat([Buffer.from([0x1f, 0x8b, 0x08, 0x00]), Buffer.from('CODeX', 'latin1')])
      );
      fs.writeFileSync(path.join(assetsDir, 'ok.png'), Buffer.from('binary shthed bytes', 'latin1'));
      fs.writeFileSync(path.join(assetsDir, 'art.webp'), Buffer.from('binary copilot bytes', 'latin1'));
      assert.equal(assertZeroSourcePersonaLeak(tmpBinaryAssetCheck), 3);

      const badSvgPath = path.join(assetsDir, 'icon.svg');
      fs.writeFileSync(badSvgPath, '<svg><!-- CODeX --></svg>\n', 'utf8');
      assert.throws(
        () => assertZeroSourcePersonaLeak(tmpBinaryAssetCheck),
        /Forbidden persona token "CODeX" leaked in assets\/icon\.svg/
      );
      fs.rmSync(badSvgPath, { force: true });

      const badCapyPath = path.join(assetsDir, 'codex-bundle.capy');
      fs.writeFileSync(badCapyPath, Buffer.from([0x01, 0x02, 0x03]));
      assert.throws(
        () => assertZeroSourcePersonaLeak(tmpBinaryAssetCheck),
        /Forbidden persona token "codex" leaked in path assets\/codex-bundle\.capy/
      );
    } finally {
      fs.rmSync(tmpBinaryAssetCheck, { recursive: true, force: true });
    }
    const tmpGeneratedWwwSrc = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-www-src-'));
    const tmpGeneratedWwwStage = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-www-stage-'));
    try {
      fs.writeFileSync(path.join(tmpGeneratedWwwSrc, 'README.md'), 'Public readme\n', 'utf8');
      const androidWwwDir = path.join(tmpGeneratedWwwSrc, 'app/src/main/assets/www/assets');
      fs.mkdirSync(androidWwwDir, { recursive: true });
      fs.writeFileSync(path.join(androidWwwDir, 'bundle.js'), '// generated shthed artifact\n', 'utf8');
      const wwwSkipStats = exportCleanPersonaStage({
        repoRoot: tmpGeneratedWwwSrc,
        stageDir: tmpGeneratedWwwStage,
      });
      assert.equal(wwwSkipStats.filesCopied, 1);
      assert.equal(
        fs.existsSync(path.join(tmpGeneratedWwwStage, 'app/src/main/assets/www')),
        false
      );
    } finally {
      fs.rmSync(tmpGeneratedWwwSrc, { recursive: true, force: true });
      fs.rmSync(tmpGeneratedWwwStage, { recursive: true, force: true });
    }
    const tmpCleanStage = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-clean-stage-'));
    const stagedNodeModules = path.join(tmpCleanStage, 'web/node_modules');
    try {
      const stageStats = exportCleanPersonaStage({ stageDir: tmpCleanStage });
      assert.equal(stageStats.verifiedFiles > 50, true);
      assert.equal(fs.existsSync(path.join(tmpCleanStage, '.agents')), false);
      assert.equal(
        fs.existsSync(path.join(tmpCleanStage, '.github/workflows/publish-capyboop.yml')),
        false
      );
      assert.equal(
        fs.existsSync(path.join(tmpCleanStage, '.github/workflows/pr-review-gate.yml')),
        false
      );
      assert.equal(
        fs.existsSync(path.join(tmpCleanStage, '.github/workflows/open-pr.yml')),
        false
      );
      assert.equal(
        fs.existsSync(path.join(tmpCleanStage, '.github/workflows/sync-beta-from-main.yml')),
        false
      );
      assert.equal(fs.existsSync(path.join(tmpCleanStage, '.github/dependabot.yml')), false);
      assert.equal(
        fs.existsSync(path.join(tmpCleanStage, 'web/scripts/rebrand-persona.mjs')),
        false
      );
      const stagedReadme = fs.readFileSync(path.join(tmpCleanStage, 'README.md'), 'utf8');
      assert.equal(stagedReadme.includes('capyboop.github.io/capy/beta/'), false);
      assert.equal(stagedReadme.includes('https://github.com/capyboop/paint/releases'), true);
      assert.equal(fs.existsSync(path.join(tmpCleanStage, 'TODO.md')), false);
      const stagedRoadmap = fs.readFileSync(path.join(tmpCleanStage, 'ROADMAP.md'), 'utf8');
      assert.equal(stagedRoadmap.includes('CAPYBOOP_SYNC_TOKEN'), false);
      assert.equal(stagedRoadmap.includes('capyboop.github.io/capy/beta'), false);
      assert.equal(stagedRoadmap.includes('https://github.com/capyboop/paint/issues'), true);
      const stagedReleaseYaml = fs.readFileSync(
        path.join(tmpCleanStage, '.github/workflows/release.yml'),
        'utf8'
      );
      assert.equal(stagedReleaseYaml.includes('GITHUB_STEP_SUMMARY'), true);
      const stagedRedirects = fs.readFileSync(
        path.join(tmpCleanStage, 'web/public/_redirects'),
        'utf8'
      );
      assert.equal(
        stagedRedirects.includes('https://github.com/capyboop/paint/releases/latest/download/capy.apk'),
        true
      );
      assert.equal(fs.existsSync(path.join(tmpCleanStage, 'AGENTS.md')), false);
      assert.equal(fs.existsSync(path.join(tmpCleanStage, 'CAPYBOOP.md')), false);
      assert.equal(fs.existsSync(path.join(tmpCleanStage, 'docs/ai')), false);
      assert.equal(
        fs.existsSync(path.join(tmpCleanStage, '.github/workflows/open-issue.yml')),
        false
      );
      // Verify AI-dev leak rejection and product-AI preservation
      for (const badToken of [
        'open-issue.yml',
        'AGENTS.md',
        'CAPYBOOP.md',
        'docs/ai/pr-readiness.md',
        '.agents/environment.json',
        'Antigravity',
        'conversation://abc',
        'Gemini 4 Argon',
        'GEMINI_API_KEY',
        'MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API',
        'Claude Opus',
        'codex/',
        'ChatGPT Codex',
        'GitHub Copilot',
        'PR Readiness Score',
        'WHITEBOARD.md',
        '/grill-me',
        '/teamwork',
        '/goal',
        '/plan',
        'WHITEBOARD',
        '.agents',
        'PR_READINESS',
        'PrReadiness',
        'clean-room',
        'regenerate-puzzles',
        'automation/sprint-1',
        'AI Contributors',
        'bot-authored',
        'Owner directive',
        'review:ai-approved',
        'ai-agent',
        'capyboop/capy',
        'AI-dev',
        'AI review',
        'AI reviews',
        'AI approval',
        'AI Studio dev',
        'AI GitHub actions',
        'agent',
        'agents',
        'subagent',
        'AGENTS',
        'docs(agents)',
        'update-agents',
        'invoke_subagent',
        'ci(mirror)',
        'chore(mirror)',
        'public mirror',
        'mirror sync',
        'mirror retargeting',
        'full replay',
        'Open Bot Issue',
        'free bot',
        '1-click bot',
        'bot PR',
        'review-gate',
        'review gate',
        'gate readiness',
        'persona',
        'Issue #607',
        '.github/copilot-instructions.md',
        'capy.prompt.yml',
        'CLAUDE.md',
        'GEMINI.md',
      ]) {
        assert.equal(
          FORBIDDEN_PERSONA_REGEX.test(badToken),
          true,
          `FORBIDDEN_PERSONA_REGEX must reject "${badToken}"`
        );
      }
      for (const safeToken of [
        'AiArtworkProvider',
        'AiCreditLedger',
        'Starter free AI generation credits',
        'AI Credits',
        'EPIC-5',
        'project owner (capyboop)',
        'User-Agent: capy-paint',
        'github-actions[bot]',
        'personal',
        'personalized',
        'during replay',
        'Nano Banana',
        'gemini-nano-banana-2.1',
        'gemini-3.1-flash-lite-image',
        'gemini-3.1-flash-image',
        'Google AI Studio',
        'aistudio.google.com',
        'gemini.google.com',
        'GUIDED_GEMINI',
        'GEMINI_BYOK',
        'capy_gemini_byok_key_v1',
        'OpenRouter',
        'openrouter.ai',
        'OPENROUTER',
        'capy_openrouter_byok_key_v1',
        'ChatGPT',
        'chatgpt.com',
        'OPENAI_BYOK',
        'capy_openai_byok_key_v1',
        'gpt-image-2.6-sunburst',
        'Grok',
        'grok.com',
        'XAI_BYOK',
        'capy_xai_byok_key_v1',
        'grok-imagine-image-2.0',
      ]) {
        assert.equal(
          FORBIDDEN_PERSONA_REGEX.test(safeToken),
          false,
          `FORBIDDEN_PERSONA_REGEX must allow "${safeToken}"`
        );
      }
      assert.equal(
        transformPersonaContent('See [Guide](./docs/ai/workflow-and-models.md) | [DEV](./DEV.md)'),
        'See [DEV](./DEV.md)'
      );
      assert.equal(
        sanitizeCommitMessage('Update AGENTS.md, Gemini 4, codex/, and open-issue.yml (#607)'),
        'Update project docs, CI, feature/, and GitHub workflow'
      );
      for (const [rawMsg, expectedOut] of [
        ['Add /goal and /plan workflow support for AI Contributors', 'Add workflow and workflow workflow support for contributors'],
        ['Update WHITEBOARD and Project Owner directive for bot-authored PRs', 'Update status notes and Project project guideline for automated PRs'],
        ['Sync .agents directory and PR_READINESS check', 'Sync dev environment config directory and PR checklist check'],
        ['Fix automation/sprint-12 branch cleanup and clean-room regenerate-puzzles.yml', 'Fix feature/sprint-12 branch cleanup and public asset generation'],
        ['Scrub AI-dev & agent traces from public mirror (Issue #607) (#612)', 'Scrub internal dev & contributor traces from public repository'],
        ['docs(agents): align CAPYBOOP, AGENTS, DEV with free bot AI reviews', 'docs: align project docs, contributor, DEV with automated CI review'],
        ['ci(mirror): tag pushed commit during full replay and mirror sync', 'ci(release): tag pushed commit during release sync and release sync'],
        ['Add 1-click bot PR approval and Open Bot Issue for github-actions[bot]', 'Add one-click PR approval and issue automation for CI automation'],
        ['Compile #612 changelog and fix review-gate gate readiness persona check', 'Compile changelog and fix review workflow PR checks release check'],
        ['Add personalized theme and personal gallery with AiArtworkProvider', 'Add personalized theme and personal gallery with AiArtworkProvider'],
        ['ci: preserve valid review:ai-approved and reconcile labels after AI marker evaluation', 'ci: preserve valid CI-approved and reconcile labels after CI marker evaluation'],
        ['Speed up CI gate with async E2E/Android/Pages and strict 100% AI auto-merge', 'Speed up CI gate with async E2E/Android/Pages and strict 100% CI auto-merge'],
        ['Add Dual AI and Owner PR review gate, sub-2s sanity check, and clean-room tag sync', 'Add automated and Owner PR review workflow, sub-2s sanity check, and public tag sync'],
        ['ci(mirror): replay full clean-room commit history onto capyboop/paint', 'ci(release): sync public release history onto capyboop/paint'],
        ['Update CAPYBOOP, AGENTS and CAPYBOOP guide', 'Update project docs, contributor and project docs guide'],
        ['Allow bot PRs and AI approvals for public personas (#607)', 'Allow automated PRs and CI approvals for public releases'],
        ['Close #607 with readiness checklist in ci(gate)', 'Close cleanup with PR checklist in ci(checks)'],
        ['ci(mirror): scrub dev tokens in historical commit messages during replay', 'ci(release): normalize release commit history during sync'],
      ]) {
        const cleaned = sanitizeCommitMessage(rawMsg);
        assert.equal(cleaned, expectedOut);
        assert.equal(FORBIDDEN_PERSONA_REGEX.test(cleaned), false, `Sanitized output leaked: ${cleaned}`);
      }
      // Verify retired migrate_public_epics step is removed and fail-closed historical replay stays intact in publish-capyboop.yml
      const publishYmlText = fs.readFileSync(
        path.resolve(projectRoot, '../.github/workflows/publish-capyboop.yml'),
        'utf8'
      );
      assert.equal(
        publishYmlText.includes('migrate_public_epics'),
        false,
        'publish-capyboop.yml must not include the retired migrate_public_epics input or step'
      );
      assert.equal(
        publishYmlText.includes('timeout-minutes: 30'),
        true,
        'publish-capyboop.yml must allocate timeout-minutes: 30 for full historical replay'
      );
      assert.equal(
        publishYmlText.includes('historicalScrub: origSha !== headSha'),
        true,
        'publish-capyboop.yml must enable historicalScrub for historical commits while keeping HEAD strict'
      );
      assert.equal(
        publishYmlText.includes('} catch {'),
        false,
        'publish-capyboop.yml must not silently swallow exportCleanPersonaStage errors'
      );
      assert.equal(
        publishYmlText.includes('verify_clean_history_repo'),
        true,
        'publish-capyboop.yml must verify replayed history logs and blobs before pushing'
      );
      assert.equal(
        publishYmlText.includes('log --all -i -S'),
        true,
        'publish-capyboop.yml must scan historical blobs case-insensitively with log --all -i -S'
      );
      assert.equal(
        publishYmlText.includes("'docs/ai'") &&
          publishYmlText.includes("'web/scripts/rebrand-persona.mjs'") &&
          publishYmlText.includes("'.github/workflows/publish-capyboop.yml'"),
        true,
        'publish-capyboop.yml legacy_hits must include docs/ai, rebrand-persona.mjs, and publish-capyboop.yml'
      );
      assert.equal(
        publishYmlText.includes('REMOTE_TAGS="$(git -C "${TAG_REPO_DIR}" ls-remote --tags target)"') &&
          publishYmlText.includes('declare -A tag_sha=()') &&
          publishYmlText.includes(':refs/tags/${remote_tag}'),
        true,
        'publish-capyboop.yml must fail-closed on ls-remote and resolve peeled ^{} tags before pruning'
      );
      const scrubEpic = (text) =>
        transformPersonaContent(String(text || ''))
          .split(/\r?\n/)
          .map((line) => {
            if (!line.trim()) return '';
            const [, indent = '', rest = ''] = line.match(/^(\s*)(.*)$/) || [];
            return `${indent}${sanitizeCommitMessage(rest, { fallback: rest })}`;
          })
          .join('\n');
      const scrubbedEpic = scrubEpic(
        [
          '# EPIC-2',
          'Public line',
          '<!-- capy-dev-only:start -->',
          'Secret private roadmap note mentioning internal workflow',
          '<!-- capy-dev-only:end -->',
          '  - Indented sub-bullet',
          '    - Nested sub-bullet',
        ].join('\n')
      );
      assert.equal(scrubbedEpic.includes('Secret private roadmap note'), false);
      assert.equal(scrubbedEpic.includes('internal-only'), false);
      assert.equal(scrubbedEpic.includes('  - Indented sub-bullet'), true);
      assert.equal(scrubbedEpic.includes('    - Nested sub-bullet'), true);

      // Verify historicalScrub: true excludes legacy AI files, scrubs historical blobs, and preserves product-AI terms & UI copy
      const tmpHistFixture = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-hist-fixture-'));
      const tmpHistStage = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-hist-stage-'));
      try {
        fs.mkdirSync(path.join(tmpHistFixture, '.github'), { recursive: true });
        fs.mkdirSync(path.join(tmpHistFixture, 'web'), { recursive: true });
        fs.writeFileSync(path.join(tmpHistFixture, '.github/copilot-instructions.md'), 'Copilot rules\n', 'utf8');
        fs.writeFileSync(path.join(tmpHistFixture, 'capy.prompt.yml'), 'prompt: test\n', 'utf8');
        fs.writeFileSync(path.join(tmpHistFixture, 'CLAUDE.md'), 'Claude rules\n', 'utf8');
        fs.writeFileSync(path.join(tmpHistFixture, 'GEMINI.md'), 'Gemini rules\n', 'utf8');
        fs.writeFileSync(
          path.join(tmpHistFixture, 'web/metadata.json'),
          JSON.stringify(
            {
              name: 'Capy',
              majorCapabilities: ['MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API'],
            },
            null,
            2
          ),
          'utf8'
        );
        fs.writeFileSync(
          path.join(tmpHistFixture, 'README.md'),
          [
            '# Capy Paint',
            'Legacy Antigravity and AGENTS.md and PR Readiness and Gemini 3 and Codex and Claude and WHITEBOARD.md and conversation://abc and invoke_subagent.',
            'Keep personal and personalized settings, User-Agent, AiArtworkProvider, AiCreditLedger, AI Credits, and EPIC-5.',
            'Follow Painting During Replay and changelog entry #612 remain intact.',
          ].join('\n'),
          'utf8'
        );

        assert.throws(
          () => exportCleanPersonaStage({ repoRoot: tmpHistFixture, stageDir: tmpHistStage }),
          /Forbidden persona token/,
          'Default historicalScrub: false must fail closed on un-scrubbed tokens'
        );
        const histStats = exportCleanPersonaStage({
          repoRoot: tmpHistFixture,
          stageDir: tmpHistStage,
          historicalScrub: true,
        });
        assert.equal(histStats.verifiedFiles, 2);
        for (const excludedLegacy of [
          '.github/copilot-instructions.md',
          'capy.prompt.yml',
          'CLAUDE.md',
          'GEMINI.md',
        ]) {
          assert.equal(
            fs.existsSync(path.join(tmpHistStage, excludedLegacy)),
            false,
            `historicalScrub must exclude ${excludedLegacy}`
          );
        }
        const scrubbedMeta = JSON.parse(
          fs.readFileSync(path.join(tmpHistStage, 'web/metadata.json'), 'utf8')
        );
        assert.deepEqual(scrubbedMeta.majorCapabilities, []);
        const scrubbedHistReadme = fs.readFileSync(path.join(tmpHistStage, 'README.md'), 'utf8');
        assert.equal(FORBIDDEN_PERSONA_REGEX.test(scrubbedHistReadme), false);
        assert.equal(scrubbedHistReadme.includes('personal and personalized'), true);
        assert.equal(scrubbedHistReadme.includes('User-Agent'), true);
        assert.equal(scrubbedHistReadme.includes('AiArtworkProvider'), true);
        assert.equal(scrubbedHistReadme.includes('AiCreditLedger'), true);
        assert.equal(scrubbedHistReadme.includes('AI Credits'), true);
        assert.equal(scrubbedHistReadme.includes('EPIC-5'), true);
        assert.equal(scrubbedHistReadme.includes('Follow Painting During Replay'), true);
        assert.equal(scrubbedHistReadme.includes('#612'), true);
      } finally {
        fs.rmSync(tmpHistFixture, { recursive: true, force: true });
        fs.rmSync(tmpHistStage, { recursive: true, force: true });
      }

      // Verify assertZeroSourcePersonaLeak rejects forbidden relative file paths
      const badPathFile = path.join(tmpCleanStage, 'clean-room-leak.md');
      fs.writeFileSync(badPathFile, 'Harmless public text\n', 'utf8');
      try {
        assert.throws(
          () => assertZeroSourcePersonaLeak(tmpCleanStage),
          /Forbidden persona token "clean-room" leaked in path clean-room-leak\.md/
        );
      } finally {
        fs.rmSync(badPathFile, { force: true });
      }

      const tmpVerifyLog = path.join(tmpCleanStage, 'verify-log-clean.txt');
      const tmpVerifyLeak = path.join(tmpCleanStage, 'verify-log-leak.txt');
      const tmpVerifyBotLeak = path.join(tmpCleanStage, 'verify-log-bot-leak.txt');
      fs.writeFileSync(tmpVerifyLog, 'capyboop Update Capy Paint personalized AiArtworkProvider\x00', 'utf8');
      fs.writeFileSync(tmpVerifyLeak, 'capyboop Update AGENTS.md for Antigravity\x00', 'utf8');
      fs.writeFileSync(tmpVerifyBotLeak, 'capyboop Mandate github-actions[bot] for #612\x00', 'utf8');
      try {
        execFileSync(
          process.execPath,
          [path.resolve(projectRoot, 'scripts/rebrand-persona.mjs'), '--verify-log', tmpVerifyLog],
          { stdio: 'pipe' }
        );
        for (const leakFile of [tmpVerifyLeak, tmpVerifyBotLeak]) {
          let leakRc = 0;
          try {
            execFileSync(
              process.execPath,
              [path.resolve(projectRoot, 'scripts/rebrand-persona.mjs'), '--verify-log', leakFile],
              { stdio: 'pipe' }
            );
          } catch (err) {
            leakRc = Number(err.status || 1);
          }
          assert.equal(leakRc, 2, `--verify-log must exit 2 on forbidden token in ${path.basename(leakFile)}`);
        }
        for (const badVerifyArgs of [['--verify-log'], ['--verify-log', '--dry-run']]) {
          let missingArgRc = 0;
          try {
            execFileSync(
              process.execPath,
              [path.resolve(projectRoot, 'scripts/rebrand-persona.mjs'), ...badVerifyArgs],
              { stdio: 'pipe' }
            );
          } catch (err) {
            missingArgRc = Number(err.status || 0);
          }
          assert.equal(missingArgRc, 1, `--verify-log missing arg (${badVerifyArgs.join(' ')}) must exit 1`);
        }
      } finally {
        fs.rmSync(tmpVerifyLog, { force: true });
        fs.rmSync(tmpVerifyLeak, { force: true });
        fs.rmSync(tmpVerifyBotLeak, { force: true });
      }
      const stagedGitignore = fs.readFileSync(path.join(tmpCleanStage, '.gitignore'), 'utf8');
      assert.equal(stagedGitignore.includes('.agents/'), false);
      const stagedCleanupBranches = fs.readFileSync(
        path.join(tmpCleanStage, '.github/workflows/cleanup-branches.yml'),
        'utf8'
      );
      assert.equal(stagedCleanupBranches.includes('name: Cleanup stale branches'), true);
      assert.equal(stagedCleanupBranches.includes('codex/'), false);
      assert.equal(stagedCleanupBranches.includes('automation/'), false);
      const stagedMetadata = fs.readFileSync(path.join(tmpCleanStage, 'web/metadata.json'), 'utf8');
      assert.equal(stagedMetadata.includes('MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API'), false);
      const stagedProviders = fs.readFileSync(
        path.join(tmpCleanStage, 'web/src/services/providers/ProviderRegistry.ts'),
        'utf8'
      );
      assert.equal(stagedProviders.includes('AiArtworkProvider'), true);
      assert.equal(stagedProviders.includes('AiCreditLedger'), true);
      assert.equal(
        stagedRoadmap.includes('## Now') &&
          stagedRoadmap.includes('## Next') &&
          stagedRoadmap.includes('## Later'),
        true
      );

      // Verify cross-ref guardrail presence & regex behavior in open-pr.yml, open-issue.yml & pr-review-gate.yml
      const crossRefRe =
        /(?:https?:\/\/github\.com\/capyboop\/paint\/(?:issues|pull)\/\d+|(?<![A-Za-z0-9_.-])capyboop\/paint#\d+)/i;
      for (const wfRel of [
        '.github/workflows/open-pr.yml',
        '.github/workflows/open-issue.yml',
        '.github/workflows/pr-review-gate.yml',
      ]) {
        const wfSrc = fs.readFileSync(path.resolve(projectRoot, '..', wfRel), 'utf8');
        assert.equal(
          wfSrc.includes('FORBIDDEN_PUBLIC_CROSS_REF_RE'),
          true,
          `${wfRel} must enforce FORBIDDEN_PUBLIC_CROSS_REF_RE`
        );
      }
      const badCrossRefUrl = 'https://github.com/' + 'capyboop/paint/issues/3';
      const badCrossRefPr = 'https://github.com/' + 'capyboop/paint/pull/9';
      const badCrossRefShort = 'capyboop/' + 'paint#3';
      assert.equal(crossRefRe.test(`Fixes ${badCrossRefUrl}`), true);
      assert.equal(crossRefRe.test(`See ${badCrossRefPr}`), true);
      assert.equal(crossRefRe.test(`Refs ${badCrossRefShort}`), true);
      assert.equal(crossRefRe.test('See `capyboop/paint` public issue 3'), false);
      assert.equal(crossRefRe.test('https://github.com/capyboop/paint/issues'), false);

      for (const publicDoc of [
        'CONTRIBUTING.md',
        'SUPPORT.md',
        'SECURITY.md',
        '.github/PULL_REQUEST_TEMPLATE.md',
      ]) {
        assert.equal(
          fs.existsSync(path.join(tmpCleanStage, publicDoc)),
          true,
          `Clean export must retain ${publicDoc}`
        );
      }
      for (const tplFile of ['config.yml', 'bug_report.yml', 'feature_request.yml', 'puzzle_idea.yml']) {
        assert.equal(
          fs.existsSync(path.join(tmpCleanStage, `.github/ISSUE_TEMPLATE/${tplFile}`)),
          true,
          `Clean export must retain .github/ISSUE_TEMPLATE/${tplFile}`
        );
      }
      const stagedPrivacy = fs.readFileSync(
        path.join(tmpCleanStage, 'web/public/privacy-policy.html'),
        'utf8'
      );
      assert.equal(
        stagedPrivacy.includes('https://github.com/capyboop/paint/issues'),
        true,
        'privacy-policy.html must link to capyboop/paint/issues'
      );
      const stagedSanityMod = await import(
        pathToFileURL(path.join(tmpCleanStage, 'web/scripts/sanity.mjs')).href
      );
      const stagedSanity = stagedSanityMod.runSanityChecks({ repoRoot: tmpCleanStage });
      assert.equal(stagedSanity.elapsedMs < 2000, true);
      execFileSync(process.execPath, [path.join(tmpCleanStage, 'web/scripts/sanity.mjs')], {
        stdio: 'pipe',
      });
      execFileSync(process.execPath, ['--check', path.join(tmpCleanStage, 'web/scripts/test.mjs')], {
        stdio: 'pipe',
      });
      const collectMjsFiles = (dir) => {
        if (!fs.existsSync(dir)) return [];
        const out = [];
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) out.push(...collectMjsFiles(full));
          else if (entry.isFile() && entry.name.endsWith('.mjs')) out.push(full);
        }
        return out;
      };
      const stagedTestModules = collectMjsFiles(path.join(tmpCleanStage, 'web/scripts/tests'));
      assert.ok(stagedTestModules.length >= 10, 'Expected modular test files in clean-room stage');
      for (const modPath of stagedTestModules) {
        execFileSync(process.execPath, ['--check', modPath], { stdio: 'pipe' });
      }
      const srcNodeModules = path.join(projectRoot, 'node_modules');
      if (fs.existsSync(srcNodeModules)) {
        let linkedStagedNodeModules = false;
        try {
          fs.symlinkSync(
            fs.realpathSync(srcNodeModules),
            stagedNodeModules,
            process.platform === 'win32' ? 'junction' : 'dir'
          );
          linkedStagedNodeModules = true;
        } catch (err) {
          if (!(process.platform === 'win32' && err?.code === 'EPERM')) {
            throw err;
          }
          console.log('   (Windows host denied temp junction creation; skipping staged nested --unit run)');
        }
        if (linkedStagedNodeModules) {
          execFileSync(process.execPath, ['scripts/test.mjs', '--unit'], {
            cwd: path.join(tmpCleanStage, 'web'),
            stdio: 'pipe',
          });
        }
      }
    } finally {
      try {
        if (fs.lstatSync(stagedNodeModules).isSymbolicLink()) {
          fs.unlinkSync(stagedNodeModules);
        }
      } catch {
        // Ignore when symlink was not created
      }
      fs.rmSync(tmpCleanStage, { recursive: true, force: true });
    }
    logUnitPass('rebrand-persona.mjs clean-room export, zero-leak scan & staged sanity verified.');
}

export async function runCiDevWorkflowTests({ projectRoot, logUnitStart, logUnitPass, devShared }) {
    const {
      AsyncFunction,
      extractWorkflowScript,
      mainSyncSha,
      betaSyncSha,
      syncMergeSha,
      syncCommitsFixture,
      syncExactCompareFixture,
    } = devShared;

    logUnitStart('Testing open-pr.yml normalization, draft guard, labels & milestone lookup...');
    const runOpenPrScript = new AsyncFunction(
      'context',
      'github',
      'core',
      extractWorkflowScript('.github/workflows/open-pr.yml')
    );

    const runOpenPrCase = async (envInputs, { openPrs = [], milestones = [] } = {}) => {
      const prevEnv = {
        INPUT_HEAD: process.env.INPUT_HEAD,
        INPUT_BASE: process.env.INPUT_BASE,
        INPUT_TITLE: process.env.INPUT_TITLE,
        INPUT_BODY: process.env.INPUT_BODY,
        INPUT_DRAFT: process.env.INPUT_DRAFT,
        INPUT_STATE: process.env.INPUT_STATE,
        INPUT_LABELS: process.env.INPUT_LABELS,
        INPUT_MILESTONE: process.env.INPUT_MILESTONE,
      };
      for (const key of Object.keys(prevEnv)) {
        delete process.env[key];
      }
      Object.assign(process.env, envInputs);

      const calls = {
        listPrs: [],
        createPr: [],
        updatePr: [],
        createComment: [],
        addLabels: [],
        updateIssue: [],
      };
      const outputs = {};
      const warnings = [];
      const infos = [];
      const failed = [];
      const summaryBuffer = [];
      const coreMock = {
        setOutput: (k, v) => {
          outputs[k] = v;
        },
        warning: (m) => warnings.push(m),
        info: (m) => infos.push(m),
        setFailed: (m) => failed.push(m),
        summary: {
          addRaw: (text) => {
            summaryBuffer.push(text);
            return coreMock.summary;
          },
          write: async () => {},
        },
      };
      const githubMock = {
        paginate: async (fn, params) => (await fn(params)).data,
        rest: {
          pulls: {
            list: async (params) => {
              calls.listPrs.push(params);
              return { data: openPrs };
            },
            create: async (params) => {
              calls.createPr.push(params);
              return {
                data: {
                  number: 495,
                  html_url: 'https://github.com/shthed/capy/pull/495',
                  draft: params.draft,
                  user: { login: 'github-actions[bot]' },
                },
              };
            },
            update: async (params) => {
              calls.updatePr.push(params);
              const existing = openPrs[0];
              return {
                data: {
                  number: existing.number,
                  html_url: existing.html_url,
                  draft: existing.draft,
                  state: params.state || existing.state || 'open',
                  user: existing.user,
                },
              };
            },
          },
          issues: {
            listMilestones: async () => ({ data: milestones }),
            createComment: async (params) => {
              calls.createComment.push(params);
              return {
                data: {
                  id: 7001,
                  html_url: `https://github.com/shthed/capy/pull/${params.issue_number}#issuecomment-7001`,
                },
              };
            },
            addLabels: async (params) => {
              calls.addLabels.push(params);
              return { data: [] };
            },
            update: async (params) => {
              calls.updateIssue.push(params);
              return { data: {} };
            },
          },
        },
      };
      try {
        await runOpenPrScript(
          { repo: { owner: 'shthed', repo: 'capy' } },
          githubMock,
          coreMock
        );
        return { calls, outputs, warnings, infos, failed, summary: summaryBuffer.join('') };
      } finally {
        for (const [key, val] of Object.entries(prevEnv)) {
          if (val === undefined) delete process.env[key];
          else process.env[key] = val;
        }
      }
    };

    const milestonesFixture = [
      { number: 2, title: 'Sprint 1: EPIC-2 v3.0.1 Critical Bugfixes' },
      { number: 3, title: 'Sprint 2: EPIC-3 Features' },
    ];

    // Create new bot PR with refs/heads/ + shthed: normalization, deduped labels, case-insensitive milestone title
    const openCreateRes = await runOpenPrCase(
      {
        INPUT_HEAD: '  refs/heads/shthed:feature/one-click  ',
        INPUT_BASE: 'beta',
        INPUT_TITLE: 'Add one-click PR approval',
        INPUT_BODY: 'Overview text',
        INPUT_DRAFT: 'true',
        INPUT_LABELS: 'ci, docs, ci, , testing',
        INPUT_MILESTONE: 'sprint 1: epic-2 v3.0.1 critical bugfixes',
      },
      { milestones: milestonesFixture }
    );
    assert.equal(openCreateRes.failed.length, 0);
    assert.equal(openCreateRes.calls.listPrs[0].head, 'shthed:feature/one-click');
    assert.equal(openCreateRes.calls.createPr.length, 1);
    assert.equal(openCreateRes.calls.createPr[0].head, 'feature/one-click');
    assert.equal(openCreateRes.calls.createPr[0].draft, true);
    assert.deepEqual(openCreateRes.calls.addLabels[0].labels, ['ci', 'docs', 'testing']);
    assert.equal(openCreateRes.calls.updateIssue[0].milestone, 2);
    assert.equal(openCreateRes.outputs.pr_number, '495');
    assert.equal(openCreateRes.outputs.action, 'created');
    assert.equal(openCreateRes.summary.includes('Bot PR #495 (created)'), true);

    // Idempotent update: omits draft, preserves existing body when INPUT_BODY is empty, resolves numeric milestone, warns on draft mismatch
    const openUpdateRes = await runOpenPrCase(
      {
        INPUT_HEAD: 'feature/one-click',
        INPUT_BASE: 'beta',
        INPUT_TITLE: 'Updated PR title',
        INPUT_BODY: '',
        INPUT_DRAFT: 'false',
        INPUT_LABELS: '',
        INPUT_MILESTONE: '2',
      },
      {
        openPrs: [
          {
            number: 495,
            html_url: 'https://github.com/shthed/capy/pull/495',
            draft: true,
            user: { login: 'github-actions[bot]' },
          },
        ],
        milestones: milestonesFixture,
      }
    );
    assert.equal(openUpdateRes.failed.length, 0);
    assert.equal(openUpdateRes.calls.createPr.length, 0);
    assert.equal(openUpdateRes.calls.updatePr.length, 1);
    assert.equal('draft' in openUpdateRes.calls.updatePr[0], false);
    assert.equal('body' in openUpdateRes.calls.updatePr[0], false);
    assert.equal(openUpdateRes.calls.addLabels.length, 0);
    assert.equal(openUpdateRes.calls.updateIssue[0].milestone, 2);
    assert.equal(openUpdateRes.outputs.action, 'updated');
    assert.equal(openUpdateRes.warnings.length, 1);

    // Reversed prefix order (owner:refs/heads/) normalizes cleanly
    const openReversedPrefixRes = await runOpenPrCase(
      {
        INPUT_HEAD: 'shthed:refs/heads/feature/x',
        INPUT_BASE: 'beta',
        INPUT_TITLE: 'Reversed prefix PR',
        INPUT_DRAFT: 'true',
      },
      { milestones: milestonesFixture }
    );
    assert.equal(openReversedPrefixRes.failed.length, 0);
    assert.equal(openReversedPrefixRes.calls.listPrs[0].head, 'shthed:feature/x');
    assert.equal(openReversedPrefixRes.calls.createPr.length, 1);
    assert.equal(openReversedPrefixRes.calls.createPr[0].head, 'feature/x');

    // Enforced draft=true on PR creation even when INPUT_DRAFT='false'
    const openForcedDraftRes = await runOpenPrCase(
      {
        INPUT_HEAD: 'feature/force-draft',
        INPUT_BASE: 'beta',
        INPUT_TITLE: 'Forced draft PR',
        INPUT_DRAFT: 'false',
      },
      { milestones: milestonesFixture }
    );
    assert.equal(openForcedDraftRes.failed.length, 0);
    assert.equal(openForcedDraftRes.calls.createPr.length, 1);
    assert.equal(openForcedDraftRes.calls.createPr[0].draft, true);
    assert.equal(openForcedDraftRes.warnings.length, 1);

    // Validation rejections: head === base, invalid draft, cross-owner head, extra colon, missing milestone before PR create
    const sameBranchFail = await runOpenPrCase({
      INPUT_HEAD: 'refs/heads/beta',
      INPUT_BASE: 'beta',
      INPUT_TITLE: 'Bad same branch',
      INPUT_DRAFT: 'true',
    });
    assert.equal(sameBranchFail.failed.length, 1);
    assert.equal(sameBranchFail.calls.createPr.length, 0);

    const badDraftFail = await runOpenPrCase({
      INPUT_HEAD: 'feature/x',
      INPUT_BASE: 'beta',
      INPUT_TITLE: 'Bad draft',
      INPUT_DRAFT: 'maybe',
    });
    assert.equal(badDraftFail.failed.length, 1);
    assert.equal(badDraftFail.calls.createPr.length, 0);

    const crossOwnerFail = await runOpenPrCase({
      INPUT_HEAD: 'otheruser:feature/x',
      INPUT_BASE: 'beta',
      INPUT_TITLE: 'Cross-owner PR',
      INPUT_DRAFT: 'true',
    });
    assert.equal(crossOwnerFail.failed.length, 1);
    assert.equal(crossOwnerFail.failed[0].includes('cross-owner'), true);
    assert.equal(crossOwnerFail.calls.createPr.length, 0);

    const extraColonFail = await runOpenPrCase({
      INPUT_HEAD: 'shthed:a:b',
      INPUT_BASE: 'beta',
      INPUT_TITLE: 'Extra colon head',
      INPUT_DRAFT: 'true',
    });
    assert.equal(extraColonFail.failed.length, 1);
    assert.equal(extraColonFail.calls.createPr.length, 0);

    const missingMilestoneFail = await runOpenPrCase(
      {
        INPUT_HEAD: 'feature/x',
        INPUT_BASE: 'beta',
        INPUT_TITLE: 'Unknown milestone',
        INPUT_DRAFT: 'true',
        INPUT_MILESTONE: 'Nonexistent Sprint 99',
      },
      { milestones: milestonesFixture }
    );
    assert.equal(missingMilestoneFail.failed.length, 1);
    assert.equal(missingMilestoneFail.calls.createPr.length, 0);

    // state: 'closed' closes existing bot PR (posting optional comment), skips labels/milestone, and rejects missing/non-bot PRs or invalid state
    const openCloseBotPrRes = await runOpenPrCase(
      {
        INPUT_HEAD: 'feature/stale-bot-pr',
        INPUT_BASE: 'beta',
        INPUT_STATE: 'closed',
        INPUT_TITLE: 'Close stale automation PR',
        INPUT_BODY: 'Closing superseded automation PR.',
        INPUT_LABELS: 'ci',
        INPUT_MILESTONE: '2',
      },
      {
        openPrs: [
          {
            number: 495,
            html_url: 'https://github.com/shthed/capy/pull/495',
            draft: true,
            state: 'open',
            user: { login: 'github-actions[bot]' },
          },
        ],
        milestones: milestonesFixture,
      }
    );
    assert.equal(openCloseBotPrRes.failed.length, 0);
    assert.equal(openCloseBotPrRes.outputs.action, 'closed');
    assert.equal(openCloseBotPrRes.outputs.pr_number, '495');
    assert.equal(openCloseBotPrRes.calls.createComment.length, 1);
    assert.equal(openCloseBotPrRes.calls.createComment[0].body, 'Closing superseded automation PR.');
    assert.equal(openCloseBotPrRes.calls.updatePr.length, 1);
    assert.equal(openCloseBotPrRes.calls.updatePr[0].state, 'closed');
    assert.equal(openCloseBotPrRes.calls.updatePr[0].title, 'Close stale automation PR');
    assert.equal(openCloseBotPrRes.calls.addLabels.length, 0);
    assert.equal(openCloseBotPrRes.calls.updateIssue.length, 0);

    const openCloseMinimalBotPrRes = await runOpenPrCase(
      {
        INPUT_HEAD: 'feature/stale-bot-pr',
        INPUT_BASE: 'beta',
        INPUT_STATE: 'closed',
        INPUT_TITLE: '',
        INPUT_BODY: '   ',
      },
      {
        openPrs: [
          {
            number: 495,
            html_url: 'https://github.com/shthed/capy/pull/495',
            draft: false,
            state: 'open',
            user: { login: 'github-actions[bot]' },
          },
        ],
      }
    );
    assert.equal(openCloseMinimalBotPrRes.failed.length, 0);
    assert.equal(openCloseMinimalBotPrRes.outputs.action, 'closed');
    assert.equal(openCloseMinimalBotPrRes.calls.createComment.length, 0);
    assert.equal(openCloseMinimalBotPrRes.calls.updatePr[0].state, 'closed');
    assert.equal('title' in openCloseMinimalBotPrRes.calls.updatePr[0], false);

    const openCloseMissingPrFail = await runOpenPrCase(
      {
        INPUT_HEAD: 'feature/missing',
        INPUT_BASE: 'beta',
        INPUT_STATE: 'closed',
      },
      { openPrs: [] }
    );
    assert.equal(openCloseMissingPrFail.failed.length, 1);
    assert.equal(openCloseMissingPrFail.failed[0].includes('no open pull request found'), true);
    assert.equal(openCloseMissingPrFail.calls.updatePr.length, 0);

    const openCloseNonBotFail = await runOpenPrCase(
      {
        INPUT_HEAD: 'feature/human',
        INPUT_BASE: 'beta',
        INPUT_STATE: 'closed',
      },
      {
        openPrs: [
          {
            number: 496,
            html_url: 'https://github.com/shthed/capy/pull/496',
            draft: false,
            state: 'open',
            user: { login: 'shthed' },
          },
        ],
      }
    );
    assert.equal(openCloseNonBotFail.failed.length, 1);
    assert.equal(
      openCloseNonBotFail.failed[0].includes('only close PRs authored by "github-actions[bot]"'),
      true
    );
    assert.equal(openCloseNonBotFail.calls.updatePr.length, 0);
    assert.equal(openCloseNonBotFail.calls.createComment.length, 0);

    const openInvalidStateFail = await runOpenPrCase({
      INPUT_HEAD: 'feature/x',
      INPUT_BASE: 'beta',
      INPUT_STATE: 'merged',
      INPUT_TITLE: 'Invalid state',
    });
    assert.equal(openInvalidStateFail.failed.length, 1);
    assert.equal(openInvalidStateFail.failed[0].includes('Invalid "state"'), true);
    assert.equal(openInvalidStateFail.calls.listPrs.length, 0);

    // open-issue.yml: input schema, deduped labels, paginated milestone lookup, addLabels, and state transitions
    const openIssueWorkflowRaw = fs.readFileSync(
      path.resolve(projectRoot, '../.github/workflows/open-issue.yml'),
      'utf8'
    );
    const openIssueInputsMatch = openIssueWorkflowRaw.match(/inputs:\r?\n([\s\S]*?)\r?\npermissions:/);
    assert.ok(openIssueInputsMatch, 'open-issue.yml must declare workflow_dispatch inputs');
    const openIssueInputNames = [...openIssueInputsMatch[1].matchAll(/^ {6}([a-z_]+):$/gm)].map(
      (match) => match[1]
    );
    assert.deepEqual(openIssueInputNames, [
      'issue_number',
      'title',
      'body',
      'comment_only',
      'comment_id',
      'labels',
      'milestone',
      'state',
      'state_reason',
    ]);
    assert.ok(
      openIssueInputNames.length <= 10,
      'open-issue.yml must stay within GitHub Actions 10-input workflow_dispatch limit'
    );
    assert.match(
      openIssueInputsMatch[1],
      /body:\r?\n[\s\S]*?required:\s*false\r?\n[\s\S]*?default:\s*''/,
      'open-issue.yml body input must be optional with empty default for state-only transitions'
    );
    assert.match(
      openIssueInputsMatch[1],
      /state:\r?\n[\s\S]*?required:\s*false\r?\n[\s\S]*?default:\s*''/,
      'open-issue.yml state input must default to empty so updates preserve existing state'
    );
    assert.match(
      openIssueInputsMatch[1],
      /state_reason:\r?\n[\s\S]*?required:\s*false\r?\n[\s\S]*?default:\s*''/,
      'open-issue.yml state_reason input must default to empty'
    );

    const runOpenIssueScript = new AsyncFunction(
      'context',
      'github',
      'core',
      extractWorkflowScript('.github/workflows/open-issue.yml')
    );
    const runOpenIssueCase = async (
      envInputs,
      { milestonePages = [milestonesFixture], isPr = false } = {}
    ) => {
      const prevEnv = {
        INPUT_ISSUE_NUMBER: process.env.INPUT_ISSUE_NUMBER,
        INPUT_TITLE: process.env.INPUT_TITLE,
        INPUT_BODY: process.env.INPUT_BODY,
        INPUT_COMMENT_ONLY: process.env.INPUT_COMMENT_ONLY,
        INPUT_COMMENT_ID: process.env.INPUT_COMMENT_ID,
        INPUT_LABELS: process.env.INPUT_LABELS,
        INPUT_MILESTONE: process.env.INPUT_MILESTONE,
        INPUT_STATE: process.env.INPUT_STATE,
        INPUT_STATE_REASON: process.env.INPUT_STATE_REASON,
      };
      for (const key of Object.keys(prevEnv)) {
        delete process.env[key];
      }
      Object.assign(process.env, envInputs);

      const calls = {
        getIssue: [],
        createIssue: [],
        updateIssue: [],
        addLabels: [],
        createComment: [],
        updateComment: [],
        paginateMilestones: 0,
        order: [],
      };
      const outputs = {};
      const failed = [];
      const coreMock = {
        setOutput: (k, v) => {
          outputs[k] = v;
        },
        info: () => {},
        setFailed: (m) => failed.push(m),
      };
      const githubMock = {
        paginate: async (fn, params) => {
          calls.paginateMilestones++;
          const res = [];
          for (const page of milestonePages) {
            res.push(...page);
          }
          await fn(params);
          return res;
        },
        rest: {
          issues: {
            listMilestones: async () => ({ data: milestonePages[0] || [] }),
            get: async (params) => {
              calls.order.push('get');
              calls.getIssue.push(params);
              return { data: isPr ? { pull_request: {} } : {} };
            },
            create: async (params) => {
              calls.order.push('create');
              calls.createIssue.push(params);
              return { data: { number: 750, html_url: 'https://github.com/shthed/capy/issues/750' } };
            },
            update: async (params) => {
              calls.order.push('update');
              calls.updateIssue.push(params);
              return {
                data: {
                  number: params.issue_number,
                  html_url: `https://github.com/shthed/capy/issues/${params.issue_number}`,
                },
              };
            },
            addLabels: async (params) => {
              calls.order.push('addLabels');
              calls.addLabels.push(params);
              return { data: [] };
            },
            createComment: async (params) => {
              calls.order.push('createComment');
              calls.createComment.push(params);
              return {
                data: { html_url: `https://github.com/shthed/capy/issues/${params.issue_number}#issuecomment-1` },
              };
            },
            updateComment: async (params) => {
              calls.order.push('updateComment');
              calls.updateComment.push(params);
              return { data: { html_url: 'https://github.com/shthed/capy/issues/750#issuecomment-2' } };
            },
          },
        },
      };
      try {
        await runOpenIssueScript(
          { repo: { owner: 'shthed', repo: 'capy' } },
          githubMock,
          coreMock
        );
        return { calls, outputs, failed };
      } finally {
        for (const [key, val] of Object.entries(prevEnv)) {
          if (val === undefined) delete process.env[key];
          else process.env[key] = val;
        }
      }
    };

    const issueCreatePaginatedRes = await runOpenIssueCase(
      {
        INPUT_TITLE: 'Track CI hardening',
        INPUT_BODY: '## Summary\n\nTrack hardening work.',
        INPUT_LABELS: 'ci, bug, ci, , web',
        INPUT_MILESTONE: 'sprint 2: epic-3 features',
      },
      { milestonePages: [[milestonesFixture[0]], [milestonesFixture[1]]] }
    );
    assert.equal(issueCreatePaginatedRes.failed.length, 0);
    assert.equal(issueCreatePaginatedRes.outputs.action, 'created');
    assert.equal(issueCreatePaginatedRes.calls.paginateMilestones, 1);
    assert.deepEqual(issueCreatePaginatedRes.calls.createIssue[0].labels, ['ci', 'bug', 'web']);
    assert.equal(issueCreatePaginatedRes.calls.createIssue[0].milestone, 3);

    const issueUpdateAdditiveLabelsRes = await runOpenIssueCase({
      INPUT_ISSUE_NUMBER: '750',
      INPUT_TITLE: 'Updated CI tracking',
      INPUT_BODY: '## Summary\n\nUpdated body.',
      INPUT_LABELS: 'ci, enhancement, ci',
    });
    assert.equal(issueUpdateAdditiveLabelsRes.failed.length, 0);
    assert.equal(issueUpdateAdditiveLabelsRes.outputs.action, 'updated');
    assert.equal('labels' in issueUpdateAdditiveLabelsRes.calls.updateIssue[0], false);
    assert.deepEqual(issueUpdateAdditiveLabelsRes.calls.addLabels[0], {
      owner: 'shthed',
      repo: 'capy',
      issue_number: 750,
      labels: ['ci', 'enhancement'],
    });

    // open-issue.yml: state transitions (close/reopen, body preservation, atomic comment+state)
    const issueCloseOnlyRes = await runOpenIssueCase({
      INPUT_ISSUE_NUMBER: '746',
      INPUT_STATE: 'closed',
      INPUT_STATE_REASON: 'completed',
    });
    assert.deepEqual(issueCloseOnlyRes.failed, []);
    assert.equal(issueCloseOnlyRes.outputs.action, 'closed');
    assert.deepEqual(issueCloseOnlyRes.calls.order, ['get', 'update']);
    assert.deepEqual(issueCloseOnlyRes.calls.updateIssue[0], {
      owner: 'shthed',
      repo: 'capy',
      issue_number: 746,
      state: 'closed',
      state_reason: 'completed',
    });

    const issueBodyAndCloseRes = await runOpenIssueCase({
      INPUT_ISSUE_NUMBER: '746',
      INPUT_BODY: 'Final audit summary',
      INPUT_STATE: 'closed',
      INPUT_STATE_REASON: 'not_planned',
    });
    assert.deepEqual(issueBodyAndCloseRes.failed, []);
    assert.equal(issueBodyAndCloseRes.outputs.action, 'closed');
    assert.deepEqual(issueBodyAndCloseRes.calls.updateIssue[0], {
      owner: 'shthed',
      repo: 'capy',
      issue_number: 746,
      body: 'Final audit summary',
      state: 'closed',
      state_reason: 'not_planned',
    });

    const issueCommentAndCloseRes = await runOpenIssueCase({
      INPUT_ISSUE_NUMBER: '746',
      INPUT_COMMENT_ONLY: 'true',
      INPUT_BODY: 'All items landed and verified.',
      INPUT_STATE: 'closed',
      INPUT_STATE_REASON: 'completed',
    });
    assert.deepEqual(issueCommentAndCloseRes.failed, []);
    assert.equal(issueCommentAndCloseRes.outputs.action, 'commented-and-closed');
    assert.deepEqual(issueCommentAndCloseRes.calls.order, ['get', 'createComment', 'update']);
    assert.deepEqual(issueCommentAndCloseRes.calls.updateIssue[0], {
      owner: 'shthed',
      repo: 'capy',
      issue_number: 746,
      state: 'closed',
      state_reason: 'completed',
    });

    const issueReopenOnlyRes = await runOpenIssueCase({
      INPUT_ISSUE_NUMBER: '746',
      INPUT_STATE: 'open',
      INPUT_STATE_REASON: 'reopened',
    });
    assert.deepEqual(issueReopenOnlyRes.failed, []);
    assert.equal(issueReopenOnlyRes.outputs.action, 'reopened');
    assert.deepEqual(issueReopenOnlyRes.calls.updateIssue[0], {
      owner: 'shthed',
      repo: 'capy',
      issue_number: 746,
      state: 'open',
      state_reason: 'reopened',
    });

    const issueCommentAndReopenRes = await runOpenIssueCase({
      INPUT_ISSUE_NUMBER: '746',
      INPUT_COMMENT_ONLY: 'true',
      INPUT_BODY: 'Reopening for follow-up verification.',
      INPUT_STATE: 'open',
      INPUT_STATE_REASON: 'reopened',
    });
    assert.deepEqual(issueCommentAndReopenRes.failed, []);
    assert.equal(issueCommentAndReopenRes.outputs.action, 'commented-and-reopened');
    assert.deepEqual(issueCommentAndReopenRes.calls.order, ['get', 'createComment', 'update']);

    // open-issue.yml: PR-safety guard (body edits without state allowed; state transitions rejected)
    const mergedPrBodyEditRes = await runOpenIssueCase(
      { INPUT_ISSUE_NUMBER: '745', INPUT_BODY: 'Corrected link in PR body' },
      { isPr: true }
    );
    assert.deepEqual(mergedPrBodyEditRes.failed, []);
    assert.equal(mergedPrBodyEditRes.outputs.action, 'updated');
    assert.deepEqual(mergedPrBodyEditRes.calls.order, ['update']);

    for (const prState of ['closed', 'open']) {
      const prStateRejectRes = await runOpenIssueCase(
        { INPUT_ISSUE_NUMBER: '745', INPUT_STATE: prState },
        { isPr: true }
      );
      assert.equal(prStateRejectRes.failed.length, 1);
      assert.match(prStateRejectRes.failed[0], /pull request/i);
      assert.deepEqual(prStateRejectRes.calls.order, ['get']);
    }

    // open-issue.yml: invalid input & cross-ref validation guards fail fast with zero API calls
    const forbiddenMirrorUrl = 'https://github.com/' + 'capyboop/paint/issues/3';
    for (const [label, env, expectedRe] of [
      ['invalid state', { INPUT_ISSUE_NUMBER: '746', INPUT_STATE: 'merged' }, /Invalid state/],
      [
        'state_reason without state',
        { INPUT_ISSUE_NUMBER: '746', INPUT_BODY: 'x', INPUT_STATE_REASON: 'completed' },
        /requires "state"/,
      ],
      [
        'closed with reopened reason',
        { INPUT_ISSUE_NUMBER: '746', INPUT_STATE: 'closed', INPUT_STATE_REASON: 'reopened' },
        /Invalid state_reason/,
      ],
      [
        'open with completed reason',
        { INPUT_ISSUE_NUMBER: '746', INPUT_STATE: 'open', INPUT_STATE_REASON: 'completed' },
        /Invalid state_reason/,
      ],
      [
        'comment_id combined with state',
        { INPUT_ISSUE_NUMBER: '746', INPUT_COMMENT_ID: '123', INPUT_BODY: 'x', INPUT_STATE: 'closed' },
        /comment_id/,
      ],
      [
        'create issue with state',
        { INPUT_TITLE: 'Audit', INPUT_BODY: 'Summary', INPUT_STATE: 'closed' },
        /requires "issue_number"/,
      ],
      [
        'comment_only close missing body',
        { INPUT_ISSUE_NUMBER: '746', INPUT_COMMENT_ONLY: 'true', INPUT_STATE: 'closed' },
        /"body" is required/,
      ],
      ['update without state missing body', { INPUT_ISSUE_NUMBER: '746' }, /"body" is required/],
      [
        'forbidden mirror cross-reference',
        { INPUT_ISSUE_NUMBER: '746', INPUT_BODY: `See ${forbiddenMirrorUrl}` },
        /Forbidden public mirror cross-reference/,
      ],
    ]) {
      const invalidRes = await runOpenIssueCase(env);
      assert.equal(invalidRes.failed.length, 1, `Expected 1 failure for ${label}`);
      assert.match(invalidRes.failed[0], expectedRe, `Unexpected error for ${label}`);
      assert.deepEqual(invalidRes.calls.order, [], `Expected 0 API calls for ${label}`);
    }
    logUnitPass('open-pr.yml branch normalization, close mode, open-issue.yml & validation verified.');

    logUnitStart('Testing deploy-branch.yml routing, docs fast-path & publish-capyboop.yml clean sync...');
    const runDeployTargetScript = new AsyncFunction(
      'context',
      'github',
      'core',
      extractWorkflowScript('.github/workflows/deploy-branch.yml')
    );

    const runDeployTargetCase = async ({
      eventName = 'pull_request',
      sha = 'mergesha11111111111111111111111111111111',
      ref = 'refs/pull/499/merge',
      payload = {},
      changedFiles = [{ filename: 'web/src/App.tsx' }],
      listFilesError = null,
      prDetails = { mergeable: true },
      pullsList = [],
      commitsByRef = null,
      compareMap = null,
      compareError = null,
    } = {}) => {
      const prevBaseUrl = process.env.BASE_PREVIEW_URL;
      process.env.BASE_PREVIEW_URL = 'https://shthed.github.io/capy';
      const outputs = {};
      const warnings = [];
      const failed = [];
      let listFilesCalls = 0;
      const coreMock = {
        setOutput: (k, v) => {
          outputs[k] = v;
        },
        warning: (m) => warnings.push(m),
        setFailed: (m) => failed.push(m),
        summary: {
          addRaw: () => coreMock.summary,
          write: async () => {},
        },
      };
      const githubMock = {
        paginate: async (fn, params) => (await fn(params)).data,
        rest: {
          pulls: {
            list: async () => ({ data: pullsList }),
            listFiles: async () => {
              listFilesCalls++;
              if (listFilesError) throw listFilesError;
              return { data: changedFiles };
            },
            get: async () => ({ data: prDetails }),
          },
          ...(commitsByRef || compareMap || compareError
            ? {
                repos: {
                  getCommit: async ({ ref: commitRef }) => ({
                    data: commitsByRef?.[commitRef] || {},
                  }),
                  compareCommitsWithBasehead: async ({ basehead }) => {
                    if (compareError) throw compareError;
                    return { data: compareMap?.[basehead] || { ahead_by: 1 } };
                  },
                },
              }
            : {}),
        },
      };
      const contextMock = {
        eventName,
        sha,
        ref,
        repo: { owner: 'shthed', repo: 'capy' },
        payload,
      };
      try {
        await runDeployTargetScript(contextMock, githubMock, coreMock);
        return { outputs, warnings, failed, listFilesCalls };
      } finally {
        if (prevBaseUrl === undefined) delete process.env.BASE_PREVIEW_URL;
        else process.env.BASE_PREVIEW_URL = prevBaseUrl;
      }
    };

    const deployDocsRes = await runDeployTargetCase({
      payload: {
        pull_request: {
          number: 499,
          head: { ref: 'docs/update', sha: 'headsha22222222222222222222222222222222' },
          mergeable: true,
        },
      },
      changedFiles: [{ filename: 'CHANGELOG.md' }, { filename: 'docs/guide.md' }],
    });
    assert.equal(deployDocsRes.failed.length, 0);
    assert.equal(deployDocsRes.outputs.is_docs_only, 'true');
    assert.equal(deployDocsRes.outputs.is_main_sync, 'false');
    assert.equal(deployDocsRes.outputs.skip, 'true');
    assert.equal(deployDocsRes.outputs.checkout_ref, 'mergesha11111111111111111111111111111111');

    const deployMergeableRes = await runDeployTargetCase({
      payload: {
        pull_request: {
          number: 499,
          head: { ref: 'feature/x', sha: 'headsha22222222222222222222222222222222' },
          mergeable: true,
        },
      },
    });
    assert.equal(deployMergeableRes.outputs.is_docs_only, 'false');
    assert.equal(deployMergeableRes.outputs.is_main_sync, 'false');
    assert.equal(deployMergeableRes.outputs.skip, 'false');
    assert.equal(deployMergeableRes.outputs.target_dir, 'alpha/499');
    assert.equal(deployMergeableRes.outputs.preview_url, 'https://shthed.github.io/capy/alpha/499/');
    assert.equal(deployMergeableRes.outputs.checkout_ref, 'mergesha11111111111111111111111111111111');

    const deployConflictingRes = await runDeployTargetCase({
      payload: {
        pull_request: {
          number: 499,
          head: { ref: 'feature/x', sha: 'headsha22222222222222222222222222222222' },
          mergeable: null,
        },
      },
      prDetails: { mergeable: false },
    });
    assert.equal(deployConflictingRes.outputs.checkout_ref, 'headsha22222222222222222222222222222222');

    const deployDispatchRes = await runDeployTargetCase({
      eventName: 'workflow_dispatch',
      ref: 'refs/heads/beta',
      payload: {
        inputs: { target_branch: 'feature/ci-dispatch', allow_without_pr: true },
      },
    });
    assert.equal(deployDispatchRes.outputs.branch, 'feature/ci-dispatch');
    assert.equal(deployDispatchRes.outputs.target_dir, 'alpha/feature-ci-dispatch');
    assert.equal(deployDispatchRes.outputs.checkout_ref, 'feature/ci-dispatch');
    assert.equal(deployDispatchRes.outputs.skip, 'false');

    // Verified sync/beta-from-main -> beta sets is_main_sync='true' only for exact fast-forward or single clean 2-parent --no-ff merge matching origin/main & checkout_ref
    const deploySyncCommitsFixture = {
      ...syncCommitsFixture,
      mergesha11111111111111111111111111111111: {
        sha: 'mergesha11111111111111111111111111111111',
        commit: { tree: { sha: 'tree-main-exact' } },
      },
      [mainSyncSha]: {
        sha: mainSyncSha,
        commit: { tree: { sha: 'tree-main-exact' } },
      },
    };
    const deployMainSyncExactRes = await runDeployTargetCase({
      payload: {
        pull_request: {
          number: 528,
          base: { ref: 'beta' },
          head: {
            ref: 'sync/beta-from-main',
            sha: syncMergeSha,
            repo: { full_name: 'shthed/capy' },
          },
          mergeable: true,
        },
      },
      changedFiles: [{ filename: 'web/src/App.tsx' }],
      commitsByRef: deploySyncCommitsFixture,
      compareMap: syncExactCompareFixture,
    });
    assert.equal(deployMainSyncExactRes.outputs.is_main_sync, 'true');
    assert.equal(deployMainSyncExactRes.outputs.skip, 'false');

    const deployMainSyncFastForwardRes = await runDeployTargetCase({
      sha: mainSyncSha,
      payload: {
        pull_request: {
          number: 528,
          base: { ref: 'beta' },
          head: {
            ref: 'sync/beta-from-main',
            sha: mainSyncSha,
            repo: { full_name: 'shthed/capy' },
          },
          mergeable: true,
        },
      },
      changedFiles: [{ filename: 'web/src/App.tsx' }],
      commitsByRef: deploySyncCommitsFixture,
      compareMap: {
        [`${mainSyncSha}...${mainSyncSha}`]: { ahead_by: 0, total_commits: 0 },
        [`${mainSyncSha}...${betaSyncSha}`]: { ahead_by: 0, total_commits: 0 },
      },
    });
    assert.equal(deployMainSyncFastForwardRes.outputs.is_main_sync, 'true');

    const deployMainSyncCheckoutTreeMismatchFailRes = await runDeployTargetCase({
      payload: {
        pull_request: {
          number: 528,
          base: { ref: 'beta' },
          head: {
            ref: 'sync/beta-from-main',
            sha: syncMergeSha,
            repo: { full_name: 'shthed/capy' },
          },
          mergeable: true,
        },
      },
      changedFiles: [{ filename: 'web/src/App.tsx' }],
      commitsByRef: {
        ...deploySyncCommitsFixture,
        mergesha11111111111111111111111111111111: {
          sha: 'mergesha11111111111111111111111111111111',
          commit: { tree: { sha: 'tree-evil-merge' } },
        },
      },
      compareMap: syncExactCompareFixture,
    });
    assert.equal(deployMainSyncCheckoutTreeMismatchFailRes.outputs.is_main_sync, 'false');

    const deployMainSyncNoop1ParentFailRes = await runDeployTargetCase({
      payload: {
        pull_request: {
          number: 528,
          base: { ref: 'beta' },
          head: {
            ref: 'sync/beta-from-main',
            sha: syncMergeSha,
            repo: { full_name: 'shthed/capy' },
          },
          mergeable: true,
        },
      },
      changedFiles: [{ filename: 'web/src/App.tsx' }],
      commitsByRef: deploySyncCommitsFixture,
      compareMap: {
        [`${syncMergeSha}...${mainSyncSha}`]: { ahead_by: 0, total_commits: 0 },
        [`${mainSyncSha}...${syncMergeSha}`]: {
          ahead_by: 1,
          total_commits: 1,
          files: [],
          commits: [{ sha: syncMergeSha, parents: [{ sha: betaSyncSha }] }],
        },
        [`${syncMergeSha}...${betaSyncSha}`]: { ahead_by: 0, total_commits: 0 },
        [`${mainSyncSha}...${betaSyncSha}`]: { ahead_by: 0, total_commits: 0 },
      },
    });
    assert.equal(deployMainSyncNoop1ParentFailRes.outputs.is_main_sync, 'false');

    const deployMainSyncMultiCommitFailRes = await runDeployTargetCase({
      payload: {
        pull_request: {
          number: 528,
          base: { ref: 'beta' },
          head: {
            ref: 'sync/beta-from-main',
            sha: syncMergeSha,
            repo: { full_name: 'shthed/capy' },
          },
          mergeable: true,
        },
      },
      changedFiles: [{ filename: 'web/src/App.tsx' }],
      commitsByRef: deploySyncCommitsFixture,
      compareMap: {
        [`${syncMergeSha}...${mainSyncSha}`]: { ahead_by: 0, total_commits: 0 },
        [`${mainSyncSha}...${syncMergeSha}`]: {
          ahead_by: 2,
          total_commits: 2,
          files: [],
          commits: [
            { sha: 'extrasync000000000000000000000000000000', parents: [{ sha: mainSyncSha }] },
            { sha: syncMergeSha, parents: [{ sha: betaSyncSha }, { sha: 'extrasync000000000000000000000000000000' }] },
          ],
        },
        [`${syncMergeSha}...${betaSyncSha}`]: { ahead_by: 0, total_commits: 0 },
        [`${mainSyncSha}...${betaSyncSha}`]: { ahead_by: 0, total_commits: 0 },
      },
    });
    assert.equal(deployMainSyncMultiCommitFailRes.outputs.is_main_sync, 'false');

    const deployMainSyncDivergedRes = await runDeployTargetCase({
      payload: {
        pull_request: {
          number: 528,
          base: { ref: 'beta' },
          head: {
            ref: 'sync/beta-from-main',
            sha: syncMergeSha,
            repo: { full_name: 'shthed/capy' },
          },
          mergeable: true,
        },
      },
      changedFiles: [{ filename: 'web/src/App.tsx' }],
      commitsByRef: deploySyncCommitsFixture,
      compareMap: {
        [`${syncMergeSha}...${mainSyncSha}`]: { ahead_by: 0, total_commits: 0 },
        [`${syncMergeSha}...${betaSyncSha}`]: { ahead_by: 0, total_commits: 0 },
        [`${mainSyncSha}...${betaSyncSha}`]: { ahead_by: 1 },
      },
    });
    assert.equal(deployMainSyncDivergedRes.outputs.is_main_sync, 'false');

    // workflow_dispatch on sync/beta-from-main pins checkout_ref and head_sha to 40-char hex PR head SHA both on exact FF/clean sync and when beta is ahead
    const validHexMainSha = '0005674aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const validHexBetaSha = 'f83f594bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const validHexSyncSha = '5781e9d8ffdb18d9405a0d027533c236ea5e227b';
    const deployHexCommitsFixture = {
      [validHexSyncSha]: {
        sha: validHexSyncSha,
        commit: { tree: { sha: 'tree-main-exact' } },
      },
      'heads/main': {
        sha: validHexMainSha,
        commit: { tree: { sha: 'tree-main-exact' } },
      },
      'heads/beta': {
        sha: validHexBetaSha,
        commit: { tree: { sha: 'tree-beta-old' } },
      },
    };
    const deployHexCompareFixture = {
      [`${validHexSyncSha}...${validHexMainSha}`]: { ahead_by: 0, total_commits: 0 },
      [`${validHexMainSha}...${validHexSyncSha}`]: {
        ahead_by: 1,
        total_commits: 1,
        files: [],
        commits: [
          {
            sha: validHexSyncSha,
            parents: [{ sha: validHexBetaSha }, { sha: validHexMainSha }],
          },
        ],
      },
      [`${validHexSyncSha}...${validHexBetaSha}`]: { ahead_by: 0, total_commits: 0 },
      [`${validHexMainSha}...${validHexBetaSha}`]: { ahead_by: 0, total_commits: 0 },
    };
    const deployDispatchMainSyncCleanRes = await runDeployTargetCase({
      eventName: 'workflow_dispatch',
      ref: 'refs/heads/sync/beta-from-main',
      sha: '1111111111111111111111111111111111111111',
      payload: {
        inputs: { target_branch: 'sync/beta-from-main' },
      },
      pullsList: [{ number: 737 }],
      prDetails: {
        number: 737,
        draft: false,
        mergeable: true,
        base: { ref: 'beta' },
        head: {
          ref: 'sync/beta-from-main',
          sha: validHexSyncSha,
          repo: { full_name: 'shthed/capy' },
        },
      },
      commitsByRef: deployHexCommitsFixture,
      compareMap: deployHexCompareFixture,
    });
    assert.equal(deployDispatchMainSyncCleanRes.outputs.pr, '737');
    assert.equal(deployDispatchMainSyncCleanRes.outputs.is_main_sync, 'true');
    assert.equal(deployDispatchMainSyncCleanRes.outputs.checkout_ref, validHexSyncSha);
    assert.equal(deployDispatchMainSyncCleanRes.outputs.head_sha, validHexSyncSha);

    const deployDispatchMainSyncBetaAheadRes = await runDeployTargetCase({
      eventName: 'workflow_dispatch',
      ref: 'refs/heads/sync/beta-from-main',
      sha: '1111111111111111111111111111111111111111',
      payload: {
        inputs: { target_branch: 'sync/beta-from-main' },
      },
      pullsList: [{ number: 737 }],
      prDetails: {
        number: 737,
        draft: false,
        mergeable: true,
        base: { ref: 'beta' },
        head: {
          ref: 'sync/beta-from-main',
          sha: validHexSyncSha,
          repo: { full_name: 'shthed/capy' },
        },
      },
      commitsByRef: deployHexCommitsFixture,
      compareMap: {
        [`${validHexSyncSha}...${validHexMainSha}`]: { ahead_by: 0, total_commits: 0 },
        [`${validHexSyncSha}...${validHexBetaSha}`]: { ahead_by: 0, total_commits: 0 },
        [`${validHexMainSha}...${validHexBetaSha}`]: { ahead_by: 1 },
      },
    });
    assert.equal(deployDispatchMainSyncBetaAheadRes.outputs.is_main_sync, 'false');
    assert.equal(deployDispatchMainSyncBetaAheadRes.outputs.checkout_ref, validHexSyncSha);
    assert.equal(deployDispatchMainSyncBetaAheadRes.outputs.head_sha, validHexSyncSha);

    const deployDispatchInvalidHeadShaRes = await runDeployTargetCase({
      eventName: 'workflow_dispatch',
      ref: 'refs/heads/sync/beta-from-main',
      sha: '1111111111111111111111111111111111111111',
      payload: {
        inputs: { target_branch: 'sync/beta-from-main' },
      },
      pullsList: [{ number: 737 }],
      prDetails: {
        number: 737,
        draft: false,
        mergeable: true,
        base: { ref: 'beta' },
        head: {
          ref: 'sync/beta-from-main',
          sha: syncMergeSha,
          repo: { full_name: 'shthed/capy' },
        },
      },
    });
    assert.equal(deployDispatchInvalidHeadShaRes.outputs.head_sha, '');
    assert.equal(deployDispatchRes.outputs.head_sha, '');

    // Dispatched sync/beta-from-main with docs-only changed files calls pulls.listFiles, skips heavy build, and sets is_main_sync='false'
    const deployDispatchMainSyncDocsOnlyRes = await runDeployTargetCase({
      eventName: 'workflow_dispatch',
      ref: 'refs/heads/sync/beta-from-main',
      sha: '1111111111111111111111111111111111111111',
      payload: {
        inputs: { target_branch: 'sync/beta-from-main' },
      },
      pullsList: [{ number: 737 }],
      prDetails: {
        number: 737,
        draft: false,
        mergeable: true,
        base: { ref: 'beta' },
        head: {
          ref: 'sync/beta-from-main',
          sha: validHexSyncSha,
          repo: { full_name: 'shthed/capy' },
        },
      },
      changedFiles: [{ filename: 'docs/ai/pr-readiness.md' }],
      commitsByRef: deployHexCommitsFixture,
      compareMap: deployHexCompareFixture,
    });
    assert.equal(deployDispatchMainSyncDocsOnlyRes.listFilesCalls, 1);
    assert.equal(deployDispatchMainSyncDocsOnlyRes.outputs.is_docs_only, 'true');
    assert.equal(deployDispatchMainSyncDocsOnlyRes.outputs.skip, 'true');
    assert.equal(deployDispatchMainSyncDocsOnlyRes.outputs.is_main_sync, 'false');
    assert.equal(deployDispatchMainSyncDocsOnlyRes.outputs.head_sha, validHexSyncSha);
    assert.equal(deployDispatchMainSyncDocsOnlyRes.outputs.checkout_ref, validHexSyncSha);
    assert.equal(deployDispatchMainSyncDocsOnlyRes.outputs.pr, '737');

    // Non-web-only PR (e.g. .github/workflows or app/ only) must output has_web_changes='false', has_e2e_changes='false', e2e_mode='skip'
    const deployNonWebPrRes = await runDeployTargetCase({
      eventName: 'pull_request',
      ref: 'refs/pull/712/merge',
      sha: 'abc123',
      payload: {
        pull_request: {
          number: 712,
          draft: false,
          head: { ref: 'fix/workflow-only', sha: 'def456', repo: { full_name: 'shthed/capy' } },
          base: { ref: 'beta' },
          mergeable: true,
        },
      },
      changedFiles: [{ filename: '.github/workflows/regenerate-puzzles.yml' }, { filename: 'app/src/MainActivity.kt' }],
    });
    assert.equal(deployNonWebPrRes.outputs.is_docs_only, 'false');
    assert.equal(deployNonWebPrRes.outputs.has_web_changes, 'false');
    assert.equal(deployNonWebPrRes.outputs.has_e2e_changes, 'false');
    assert.equal(deployNonWebPrRes.outputs.e2e_mode, 'skip');

    // Runtime web-touching beta PR must output has_web_changes='true', has_e2e_changes='false', e2e_mode='smoke'
    const deployWebPrRes = await runDeployTargetCase({
      eventName: 'pull_request',
      ref: 'refs/pull/713/merge',
      sha: 'abc124',
      payload: {
        pull_request: {
          number: 713,
          draft: false,
          head: { ref: 'feature/web-fix', sha: 'def457', repo: { full_name: 'shthed/capy' } },
          base: { ref: 'beta' },
          mergeable: true,
        },
      },
      changedFiles: [{ filename: 'web/src/App.tsx' }],
    });
    assert.equal(deployWebPrRes.outputs.has_web_changes, 'true');
    assert.equal(deployWebPrRes.outputs.has_e2e_changes, 'false');
    assert.equal(deployWebPrRes.outputs.e2e_mode, 'smoke');

    // Unit-test / sanity / config-only PR to beta must skip browser E2E
    const deployUnitOnlyPrRes = await runDeployTargetCase({
      eventName: 'pull_request',
      ref: 'refs/pull/714/merge',
      sha: 'abc125',
      payload: {
        pull_request: {
          number: 714,
          draft: false,
          head: { ref: 'ci/unit-only', sha: 'def458', repo: { full_name: 'shthed/capy' } },
          base: { ref: 'beta' },
          mergeable: true,
        },
      },
      changedFiles: [
        { filename: 'web/scripts/tests/unit/ci-dev-gates.test.mjs' },
        { filename: 'web/scripts/focus-trap.test.mjs' },
        { filename: 'web/scripts/sanity.mjs' },
        { filename: 'web/.oxlintrc.json' },
      ],
    });
    assert.equal(deployUnitOnlyPrRes.outputs.is_docs_only, 'false');
    assert.equal(deployUnitOnlyPrRes.outputs.has_web_changes, 'false');
    assert.equal(deployUnitOnlyPrRes.outputs.has_e2e_changes, 'false');
    assert.equal(deployUnitOnlyPrRes.outputs.e2e_mode, 'skip');

    // Every allowlisted runtime web path must trigger smoke E2E on a ready beta PR
    for (const runtimePath of [
      'web/src/App.tsx',
      'web/public/sw.js',
      'web/index.html',
      'web/package.json',
      'web/package-lock.json',
      'web/vite.config.ts',
      'web/tsconfig.json',
    ]) {
      const runtimePrRes = await runDeployTargetCase({
        eventName: 'pull_request',
        ref: 'refs/pull/715/merge',
        sha: 'abc126',
        payload: {
          pull_request: {
            number: 715,
            draft: false,
            head: { ref: 'feature/runtime-path', sha: 'def459', repo: { full_name: 'shthed/capy' } },
            base: { ref: 'beta' },
            mergeable: true,
          },
        },
        changedFiles: [{ filename: runtimePath }],
      });
      assert.equal(runtimePrRes.outputs.has_web_changes, 'true', `${runtimePath} must set has_web_changes='true'`);
      assert.equal(runtimePrRes.outputs.has_e2e_changes, 'false', `${runtimePath} must keep has_e2e_changes='false'`);
      assert.equal(runtimePrRes.outputs.e2e_mode, 'smoke', `${runtimePath} on beta PR must set e2e_mode='smoke'`);
    }

    // E2E harness / orchestrator changes on beta PR must escalate to full E2E
    for (const e2ePath of ['web/scripts/tests/e2e/runner.mjs', 'web/scripts/test.mjs']) {
      const e2eOnlyPrRes = await runDeployTargetCase({
        eventName: 'pull_request',
        ref: 'refs/pull/716/merge',
        sha: 'abc127',
        payload: {
          pull_request: {
            number: 716,
            draft: false,
            head: { ref: 'test/e2e-harness', sha: 'def460', repo: { full_name: 'shthed/capy' } },
            base: { ref: 'beta' },
            mergeable: true,
          },
        },
        changedFiles: [{ filename: e2ePath }],
      });
      assert.equal(e2eOnlyPrRes.outputs.has_web_changes, 'false', `${e2ePath} must keep has_web_changes='false'`);
      assert.equal(e2eOnlyPrRes.outputs.has_e2e_changes, 'true', `${e2ePath} must set has_e2e_changes='true'`);
      assert.equal(e2eOnlyPrRes.outputs.e2e_mode, 'full', `${e2ePath} on beta PR must set e2e_mode='full'`);
    }

    // Mixed runtime web + E2E PR to beta must escalate to full E2E
    const deployMixedWebE2ePrRes = await runDeployTargetCase({
      eventName: 'pull_request',
      ref: 'refs/pull/717/merge',
      sha: 'abc128',
      payload: {
        pull_request: {
          number: 717,
          draft: false,
          head: { ref: 'feature/web-and-e2e', sha: 'def461', repo: { full_name: 'shthed/capy' } },
          base: { ref: 'beta' },
          mergeable: true,
        },
      },
      changedFiles: [
        { filename: 'web/src/App.tsx' },
        { filename: 'web/scripts/tests/e2e/helpers.mjs' },
      ],
    });
    assert.equal(deployMixedWebE2ePrRes.outputs.has_web_changes, 'true');
    assert.equal(deployMixedWebE2ePrRes.outputs.has_e2e_changes, 'true');
    assert.equal(deployMixedWebE2ePrRes.outputs.e2e_mode, 'full');

    // Draft PRs (both beta and main) must always skip E2E
    for (const draftBase of ['beta', 'main']) {
      const draftPrRes = await runDeployTargetCase({
        eventName: 'pull_request',
        ref: 'refs/pull/718/merge',
        sha: 'abc129',
        payload: {
          pull_request: {
            number: 718,
            draft: true,
            head: { ref: 'wip/draft-pr', sha: 'def462', repo: { full_name: 'shthed/capy' } },
            base: { ref: draftBase },
            mergeable: true,
          },
        },
        prDetails: { mergeable: true, draft: true },
        changedFiles: [
          { filename: 'web/src/App.tsx' },
          { filename: 'web/scripts/tests/e2e/runner.mjs' },
        ],
      });
      assert.equal(draftPrRes.outputs.is_draft, 'true');
      assert.equal(draftPrRes.outputs.e2e_mode, 'skip', `Draft PR targeting ${draftBase} must skip E2E`);
    }

    // Ready non-docs Release Promotion PR targeting main must always run full E2E (even with unit-test or workflow files only)
    const deployMainPromotionPrRes = await runDeployTargetCase({
      eventName: 'pull_request',
      ref: 'refs/pull/719/merge',
      sha: 'abc130',
      payload: {
        pull_request: {
          number: 719,
          draft: false,
          head: { ref: 'beta', sha: 'def463', repo: { full_name: 'shthed/capy' } },
          base: { ref: 'main' },
          mergeable: true,
        },
      },
      changedFiles: [
        { filename: '.github/workflows/deploy-branch.yml' },
        { filename: 'web/scripts/tests/unit/ci-dev-gates.test.mjs' },
      ],
    });
    assert.equal(deployMainPromotionPrRes.outputs.has_web_changes, 'false');
    assert.equal(deployMainPromotionPrRes.outputs.has_e2e_changes, 'false');
    assert.equal(deployMainPromotionPrRes.outputs.e2e_mode, 'full');

    // Docs-only PR targeting main must skip E2E
    const deployDocsMainPrRes = await runDeployTargetCase({
      eventName: 'pull_request',
      ref: 'refs/pull/720/merge',
      sha: 'abc131',
      payload: {
        pull_request: {
          number: 720,
          draft: false,
          head: { ref: 'docs/main-only', sha: 'def464', repo: { full_name: 'shthed/capy' } },
          base: { ref: 'main' },
          mergeable: true,
        },
      },
      changedFiles: [{ filename: 'TESTING.md' }, { filename: 'DEV.md' }],
    });
    assert.equal(deployDocsMainPrRes.outputs.skip, 'true');
    assert.equal(deployDocsMainPrRes.outputs.is_docs_only, 'true');
    assert.equal(deployDocsMainPrRes.outputs.e2e_mode, 'skip');

    // Verified sync/beta-from-main -> beta PR must skip E2E even when runtime web files appear in diff
    assert.equal(deployMainSyncExactRes.outputs.e2e_mode, 'skip');

    // Fail-closed: PR pulls.listFiles error or empty file list must fail closed to full E2E
    const deployPrListErrorRes = await runDeployTargetCase({
      eventName: 'pull_request',
      ref: 'refs/pull/721/merge',
      sha: 'abc132',
      payload: {
        pull_request: {
          number: 721,
          draft: false,
          head: { ref: 'feature/api-err', sha: 'def465', repo: { full_name: 'shthed/capy' } },
          base: { ref: 'beta' },
          mergeable: true,
        },
      },
      listFilesError: new Error('GitHub API 503'),
    });
    assert.equal(deployPrListErrorRes.outputs.has_web_changes, 'true');
    assert.equal(deployPrListErrorRes.outputs.has_e2e_changes, 'true');
    assert.equal(deployPrListErrorRes.outputs.e2e_mode, 'full');
    assert.ok(deployPrListErrorRes.warnings.some((w) => w.includes('GitHub API 503')));

    const deployPrEmptyFilesRes = await runDeployTargetCase({
      eventName: 'pull_request',
      ref: 'refs/pull/722/merge',
      sha: 'abc133',
      payload: {
        pull_request: {
          number: 722,
          draft: false,
          head: { ref: 'feature/empty-files', sha: 'def466', repo: { full_name: 'shthed/capy' } },
          base: { ref: 'beta' },
          mergeable: true,
        },
      },
      changedFiles: [],
    });
    assert.equal(deployPrEmptyFilesRes.outputs.has_web_changes, 'true');
    assert.equal(deployPrEmptyFilesRes.outputs.has_e2e_changes, 'true');
    assert.equal(deployPrEmptyFilesRes.outputs.e2e_mode, 'full');

    // Non-web push to main (workflow-only) must output has_web_changes='false', has_e2e_changes='false', e2e_mode='skip'
    const deployNonWebMainPushRes = await runDeployTargetCase({
      eventName: 'push',
      ref: 'refs/heads/main',
      sha: '2222222222222222222222222222222222222222',
      payload: {
        before: '1111111111111111111111111111111111111111',
      },
      compareMap: {
        '1111111111111111111111111111111111111111...2222222222222222222222222222222222222222': {
          files: [{ filename: '.github/workflows/deploy-branch.yml' }],
        },
      },
    });
    assert.equal(deployNonWebMainPushRes.outputs.has_web_changes, 'false');
    assert.equal(deployNonWebMainPushRes.outputs.has_e2e_changes, 'false');
    assert.equal(deployNonWebMainPushRes.outputs.e2e_mode, 'skip');

    // Push to main with unit tests only must skip E2E
    const deployUnitOnlyMainPushRes = await runDeployTargetCase({
      eventName: 'push',
      ref: 'refs/heads/main',
      sha: '2222222222222222222222222222222222222222',
      payload: {
        before: '1111111111111111111111111111111111111111',
      },
      compareMap: {
        '1111111111111111111111111111111111111111...2222222222222222222222222222222222222222': {
          files: [{ filename: 'web/scripts/tests/unit/ci-dev-gates.test.mjs' }, { filename: 'web/scripts/sanity.mjs' }],
        },
      },
    });
    assert.equal(deployUnitOnlyMainPushRes.outputs.has_web_changes, 'false');
    assert.equal(deployUnitOnlyMainPushRes.outputs.has_e2e_changes, 'false');
    assert.equal(deployUnitOnlyMainPushRes.outputs.e2e_mode, 'skip');

    // Push to main with runtime web changes must run full E2E
    const deployWebMainPushRes = await runDeployTargetCase({
      eventName: 'push',
      ref: 'refs/heads/main',
      sha: '2222222222222222222222222222222222222222',
      payload: {
        before: '1111111111111111111111111111111111111111',
      },
      compareMap: {
        '1111111111111111111111111111111111111111...2222222222222222222222222222222222222222': {
          files: [{ filename: 'web/src/App.tsx' }],
        },
      },
    });
    assert.equal(deployWebMainPushRes.outputs.has_web_changes, 'true');
    assert.equal(deployWebMainPushRes.outputs.has_e2e_changes, 'false');
    assert.equal(deployWebMainPushRes.outputs.e2e_mode, 'full');

    // Push to main with E2E harness changes only must run full E2E
    const deployE2eMainPushRes = await runDeployTargetCase({
      eventName: 'push',
      ref: 'refs/heads/main',
      sha: '2222222222222222222222222222222222222222',
      payload: {
        before: '1111111111111111111111111111111111111111',
      },
      compareMap: {
        '1111111111111111111111111111111111111111...2222222222222222222222222222222222222222': {
          files: [{ filename: 'web/scripts/tests/e2e/runner.mjs' }],
        },
      },
    });
    assert.equal(deployE2eMainPushRes.outputs.has_web_changes, 'false');
    assert.equal(deployE2eMainPushRes.outputs.has_e2e_changes, 'true');
    assert.equal(deployE2eMainPushRes.outputs.e2e_mode, 'full');

    // Push to main fail-closed cases: >= 300 files, zero beforeSha, and compare API error
    const deployTruncatedMainPushRes = await runDeployTargetCase({
      eventName: 'push',
      ref: 'refs/heads/main',
      sha: '2222222222222222222222222222222222222222',
      payload: {
        before: '1111111111111111111111111111111111111111',
      },
      compareMap: {
        '1111111111111111111111111111111111111111...2222222222222222222222222222222222222222': {
          files: Array.from({ length: 300 }, (_, i) => ({ filename: `docs/file-${i}.md` })),
        },
      },
    });
    assert.equal(deployTruncatedMainPushRes.outputs.has_web_changes, 'true');
    assert.equal(deployTruncatedMainPushRes.outputs.e2e_mode, 'full');

    const deployZeroBeforeMainPushRes = await runDeployTargetCase({
      eventName: 'push',
      ref: 'refs/heads/main',
      sha: '2222222222222222222222222222222222222222',
      payload: {
        before: '0000000000000000000000000000000000000000',
      },
    });
    assert.equal(deployZeroBeforeMainPushRes.outputs.has_web_changes, 'true');
    assert.equal(deployZeroBeforeMainPushRes.outputs.e2e_mode, 'full');

    const deployCompareErrorMainPushRes = await runDeployTargetCase({
      eventName: 'push',
      ref: 'refs/heads/main',
      sha: '2222222222222222222222222222222222222222',
      payload: {
        before: '1111111111111111111111111111111111111111',
      },
      compareError: new Error('Compare timeout'),
    });
    assert.equal(deployCompareErrorMainPushRes.outputs.has_web_changes, 'true');
    assert.equal(deployCompareErrorMainPushRes.outputs.e2e_mode, 'full');

    // Push to beta with runtime web changes must skip E2E (post-merge beta deploy)
    const deployWebBetaPushRes = await runDeployTargetCase({
      eventName: 'push',
      ref: 'refs/heads/beta',
      sha: '2222222222222222222222222222222222222222',
      payload: {
        before: '1111111111111111111111111111111111111111',
      },
      compareMap: {
        '1111111111111111111111111111111111111111...2222222222222222222222222222222222222222': {
          files: [{ filename: 'web/src/App.tsx' }],
        },
      },
    });
    assert.equal(deployWebBetaPushRes.outputs.has_web_changes, 'true');
    assert.equal(deployWebBetaPushRes.outputs.e2e_mode, 'skip');

    // workflow_dispatch matrix: main -> full, beta + run_e2e=false -> skip, beta + run_e2e=true -> full, unlinked skipped branch + run_e2e=true -> skip
    const deployDispatchMainRes = await runDeployTargetCase({
      eventName: 'workflow_dispatch',
      ref: 'refs/heads/main',
      payload: { inputs: { target_branch: 'main', run_e2e: false } },
    });
    assert.equal(deployDispatchMainRes.outputs.target_dir, '.');
    assert.equal(deployDispatchMainRes.outputs.e2e_mode, 'full');

    const deployDispatchBetaNoE2eRes = await runDeployTargetCase({
      eventName: 'workflow_dispatch',
      ref: 'refs/heads/main',
      payload: { inputs: { target_branch: 'beta', run_e2e: false } },
    });
    assert.equal(deployDispatchBetaNoE2eRes.outputs.target_dir, 'beta');
    assert.equal(deployDispatchBetaNoE2eRes.outputs.e2e_mode, 'skip');

    const deployDispatchBetaForceE2eRes = await runDeployTargetCase({
      eventName: 'workflow_dispatch',
      ref: 'refs/heads/main',
      payload: { inputs: { target_branch: 'beta', run_e2e: true } },
    });
    assert.equal(deployDispatchBetaForceE2eRes.outputs.target_dir, 'beta');
    assert.equal(deployDispatchBetaForceE2eRes.outputs.e2e_mode, 'full');

    const deployDispatchUnlinkedSkippedRes = await runDeployTargetCase({
      eventName: 'workflow_dispatch',
      ref: 'refs/heads/main',
      payload: { inputs: { target_branch: 'feature/no-open-pr', allow_without_pr: false, run_e2e: true } },
      pullsList: [],
    });
    assert.equal(deployDispatchUnlinkedSkippedRes.outputs.skip, 'true');
    assert.equal(deployDispatchUnlinkedSkippedRes.outputs.e2e_mode, 'skip');

    const deployYaml = fs.readFileSync(
      path.resolve(projectRoot, '../.github/workflows/deploy-branch.yml'),
      'utf8'
    );
    assert.equal(deployYaml.includes('github.event.inputs.target_branch'), true);
    assert.equal(
      /uses:\s+actions\/cache@[0-9a-f]{40}\s+#\s*v6\b/.test(deployYaml),
      true,
      'deploy-branch.yml must pin actions/cache to a 40-char commit SHA with # v6 comment'
    );
    const pinnedWorkflowDir = path.resolve(projectRoot, '../.github/workflows');
    const pinnedWorkflowFiles = fs
      .readdirSync(pinnedWorkflowDir)
      .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'));
    assert.ok(pinnedWorkflowFiles.length > 0, 'Expected GitHub Actions workflow files');
    let pinnedUsesCount = 0;
    for (const wfFile of pinnedWorkflowFiles) {
      const wfText = fs.readFileSync(path.join(pinnedWorkflowDir, wfFile), 'utf8');
      for (const line of wfText.split(/\r?\n/)) {
        const match = /^\s*(?:-\s+)?uses:\s+(.+)$/.exec(line);
        if (!match) continue;
        const ref = match[1].trim();
        assert.match(
          ref,
          /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+@[0-9a-f]{40}\s+#\s*v\d+$/,
          `Workflow ${wfFile} must pin third-party action "${ref}" to a 40-char commit SHA with # vN comment`
        );
        pinnedUsesCount += 1;
      }
    }
    assert.ok(pinnedUsesCount >= 69, `Expected >= 69 SHA-pinned uses refs across workflows, got ${pinnedUsesCount}`);
    assert.equal(
      deployYaml.includes("needs.prepare.outputs.e2e_mode == 'smoke' || needs.prepare.outputs.e2e_mode == 'full'"),
      true
    );
    assert.equal(deployYaml.includes("github.event.pull_request.user.login != 'dependabot[bot]'"), true);
    assert.equal(deployYaml.includes('steps.target.outputs.is_docs_only'), true);
    assert.equal(deployYaml.includes('steps.target.outputs.has_web_changes'), true);
    assert.equal(deployYaml.includes('steps.target.outputs.has_e2e_changes'), true);
    assert.equal(deployYaml.includes('steps.target.outputs.e2e_mode'), true);
    assert.equal(deployYaml.includes('needs.prepare.outputs.is_main_sync'), true);
    assert.equal(deployYaml.includes('node-modules-cache'), true);
    assert.equal(deployYaml.includes('android_build:'), true);
    assert.equal(deployYaml.includes('e2e_release_gate:'), true);
    assert.equal(deployYaml.includes('deploy_preview:'), true);
    assert.equal(deployYaml.includes('web-dist-'), true);
    assert.equal(deployYaml.includes('node scripts/test.mjs --unit'), true);
    assert.equal(deployYaml.includes('npm run test:e2e:smoke'), true);
    assert.equal(deployYaml.includes('npm run test:e2e -- --workers=4'), true);
    assert.equal(deployYaml.includes('include-hidden-files: true'), true);
    assert.equal(deployYaml.includes('cp -a web/dist/. staging/web/'), true);
    assert.equal(deployYaml.includes('needs: [prepare, build, android_build]'), true);
    assert.equal(deployYaml.includes('needs: [prepare, build, android_build, e2e_release_gate]'), true);
    assert.equal(deployYaml.includes("needs.e2e_release_gate.result == 'success'"), true);
    assert.equal(
      deployYaml.includes("needs.prepare.outputs.e2e_mode == 'skip' && needs.e2e_release_gate.result == 'skipped'"),
      true
    );
    assert.equal(
      /e2e_release_gate:[\s\S]*?VITE_GOOGLE_CLIENT_ID:\s*\$\{\{\s*vars\.VITE_GOOGLE_CLIENT_ID\s*\}\}/.test(
        deployYaml
      ),
      true
    );
    assert.equal(deployYaml.includes("--exclude 'alpha/'"), true);

    // Programmatically parse deploy-branch.yml and evaluate e2e_release_gate.if, deploy.if, and E2E shell step syntax
    const parsedDeployWorkflow = parseYaml(deployYaml, 'deploy-branch.yml');
    const e2eGateIfExpr = parsedDeployWorkflow?.jobs?.e2e_release_gate?.if;
    const deployPagesIfExpr = parsedDeployWorkflow?.jobs?.deploy?.if;
    assert.equal(typeof e2eGateIfExpr, 'string');
    assert.equal(typeof deployPagesIfExpr, 'string');
    const compileDeployIf = (expr) => {
      const jsExpr = expr.replace(
        /(?<![\w'"])(?:github|needs)(?:\.[a-zA-Z0-9_]+)+/g,
        (match) => match.replaceAll('.', '?.')
      );
      const fn = new Function('github', 'needs', 'always', 'success', `return Boolean(${jsExpr});`);
      return (githubCtx, needsCtx, successFn = () => true) =>
        fn(githubCtx, needsCtx, () => true, successFn);
    };
    const evalE2eGateIf = compileDeployIf(e2eGateIfExpr);
    const evalDeployPagesIf = compileDeployIf(deployPagesIfExpr);

    const makeNeeds = ({
      skip = 'false',
      is_main_sync = 'false',
      target_dir = '.',
      e2e_mode = 'full',
      build_result = 'success',
      android_result = 'success',
      e2e_result = 'success',
    } = {}) => ({
      prepare: { result: 'success', outputs: { skip, is_main_sync, target_dir, e2e_mode } },
      build: { result: build_result },
      android_build: { result: android_result },
      e2e_release_gate: { result: e2e_result },
    });
    const mainPushGithubCtx = {
      event_name: 'push',
      repository: 'shthed/capy',
      event: { repository: { has_pages: true } },
    };

    assert.equal(evalE2eGateIf(mainPushGithubCtx, makeNeeds({ e2e_mode: 'skip' })), false);
    assert.equal(evalE2eGateIf(mainPushGithubCtx, makeNeeds({ e2e_mode: 'smoke' })), true);
    assert.equal(evalE2eGateIf(mainPushGithubCtx, makeNeeds({ e2e_mode: 'full' })), true);
    assert.equal(evalE2eGateIf(mainPushGithubCtx, makeNeeds({ e2e_mode: '' })), false);
    assert.equal(evalE2eGateIf(mainPushGithubCtx, makeNeeds({ e2e_mode: 'full', skip: 'true' })), false);
    assert.equal(evalE2eGateIf(mainPushGithubCtx, makeNeeds({ e2e_mode: 'full', is_main_sync: 'true' })), false);
    assert.equal(evalE2eGateIf(mainPushGithubCtx, makeNeeds({ e2e_mode: 'smoke', build_result: 'failure' })), false);

    assert.equal(evalDeployPagesIf(mainPushGithubCtx, makeNeeds({ e2e_mode: 'full', e2e_result: 'success' })), true);
    assert.equal(evalDeployPagesIf(mainPushGithubCtx, makeNeeds({ e2e_mode: 'full', e2e_result: 'failure' })), false);
    assert.equal(evalDeployPagesIf(mainPushGithubCtx, makeNeeds({ e2e_mode: 'full', e2e_result: 'skipped' })), false);
    assert.equal(evalDeployPagesIf(mainPushGithubCtx, makeNeeds({ e2e_mode: 'skip', e2e_result: 'skipped' })), true);
    assert.equal(evalDeployPagesIf(mainPushGithubCtx, makeNeeds({ e2e_mode: 'skip', e2e_result: 'failure' })), false);

    // regenerate-puzzles.yml opens/updates prefix-free PR with ## Human Testing and labels ['web'], or dispatches beta deploy after direct push
    const runRegenPuzzlesScript = new AsyncFunction(
      'context',
      'github',
      'core',
      extractWorkflowScript('.github/workflows/regenerate-puzzles.yml')
    );
    const runRegenPuzzlesCase = async ({ directPushed = 'false', existingPrs = [] } = {}) => {
      const prevDirectPushed = process.env.DIRECT_PUSHED;
      process.env.DIRECT_PUSHED = directPushed;
      const calls = { dispatches: [], createPr: [], updatePr: [], addLabels: [] };
      const githubMock = {
        rest: {
          actions: {
            createWorkflowDispatch: async (params) => {
              calls.dispatches.push(params);
              return { data: {} };
            },
          },
          pulls: {
            list: async () => ({ data: existingPrs }),
            create: async (params) => {
              calls.createPr.push(params);
              return { data: { number: 744 } };
            },
            update: async (params) => {
              calls.updatePr.push(params);
              return { data: { number: params.pull_number } };
            },
          },
          issues: {
            addLabels: async (params) => {
              calls.addLabels.push(params);
              return { data: [] };
            },
          },
        },
      };
      try {
        await runRegenPuzzlesScript({ repo: { owner: 'shthed', repo: 'capy' } }, githubMock, {});
        return calls;
      } finally {
        if (prevDirectPushed === undefined) delete process.env.DIRECT_PUSHED;
        else process.env.DIRECT_PUSHED = prevDirectPushed;
      }
    };

    const regenDirectPushCalls = await runRegenPuzzlesCase({ directPushed: 'true' });
    assert.deepEqual(regenDirectPushCalls.dispatches, [
      {
        owner: 'shthed',
        repo: 'capy',
        workflow_id: 'deploy-branch.yml',
        ref: 'main',
        inputs: { target_branch: 'beta' },
      },
    ]);
    assert.equal(regenDirectPushCalls.createPr.length, 0);

    const regenCreatePrCalls = await runRegenPuzzlesCase({ directPushed: 'false', existingPrs: [] });
    assert.equal(regenCreatePrCalls.createPr.length, 1);
    assert.equal(regenCreatePrCalls.createPr[0].title, 'Regenerate built-in sample and daily puzzles');
    assert.equal(regenCreatePrCalls.createPr[0].body.includes('## Summary'), true);
    assert.equal(regenCreatePrCalls.createPr[0].body.includes('## Human Testing'), true);
    assert.equal(regenCreatePrCalls.createPr[0].body.includes('### PR Readiness Score: 100%'), true);
    assert.deepEqual(regenCreatePrCalls.addLabels, [
      { owner: 'shthed', repo: 'capy', issue_number: 744, labels: ['web'] },
    ]);

    const regenUpdatePrCalls = await runRegenPuzzlesCase({
      directPushed: 'false',
      existingPrs: [{ number: 745 }],
    });
    assert.equal(regenUpdatePrCalls.updatePr.length, 1);
    assert.equal(regenUpdatePrCalls.updatePr[0].pull_number, 745);
    assert.equal(regenUpdatePrCalls.updatePr[0].title, 'Regenerate built-in sample and daily puzzles');
    assert.deepEqual(regenUpdatePrCalls.addLabels, [
      { owner: 'shthed', repo: 'capy', issue_number: 745, labels: ['web'] },
    ]);

    // deploy-branch.yml & release.yml Gradle retry loops and deploy-cloudflare.yml WAF health probe diagnostics
    const androidBuildStep = (parsedDeployWorkflow?.jobs?.android_build?.steps || []).find((s) =>
      String(s?.name || '').includes('Run unit tests, release lint, and build Debug APK')
    );
    assert.ok(androidBuildStep && typeof androidBuildStep.run === 'string');

    const releaseYaml = fs.readFileSync(
      path.resolve(projectRoot, '../.github/workflows/release.yml'),
      'utf8'
    );
    const parsedReleaseWorkflow = parseYaml(releaseYaml, 'release.yml');
    const releaseBuildStep = (parsedReleaseWorkflow?.jobs?.release?.steps || []).find((s) =>
      String(s?.name || '').includes('Build Android APK & Play Store App Bundle')
    );
    assert.ok(releaseBuildStep && typeof releaseBuildStep.run === 'string');

    for (const [label, script] of [
      ['deploy-branch.yml android_build', androidBuildStep.run],
      ['release.yml build', releaseBuildStep.run],
    ]) {
      assert.equal(script.includes('for attempt in 1 2 3; do'), true, `${label} missing 3-attempt retry loop`);
      assert.equal(script.includes('GRADLE_STATUS=${PIPESTATUS[0]}'), true, `${label} missing PIPESTATUS[0] check`);
      assert.equal(
        script.includes('status code 429|Too Many Requests|status code 50[234]|Could not get resource .*maven'),
        true,
        `${label} missing transient Maven HTTP grep pattern`
      );
      assert.equal(script.includes('BACKOFF=$((attempt * 15))'), true, `${label} missing 15s/30s backoff`);
      assert.equal(script.includes('exit "${GRADLE_STATUS}"'), true, `${label} missing real status propagation`);
    }

    const cloudflareYaml = fs.readFileSync(
      path.resolve(projectRoot, '../.github/workflows/deploy-cloudflare.yml'),
      'utf8'
    );
    const parsedCloudflareWorkflow = parseYaml(cloudflareYaml, 'deploy-cloudflare.yml');
    const cfHealthStep = (parsedCloudflareWorkflow?.jobs?.['deploy-worker']?.steps || []).find((s) =>
      String(s?.name || '').includes('Verify capypaint.com & paint.capyboop.com /api/health')
    );
    assert.ok(cfHealthStep && typeof cfHealthStep.run === 'string');
    assert.equal(cfHealthStep.run.includes("-H 'Accept: application/json'"), true);
    assert.equal(
      cfHealthStep.run.includes("-A 'CapyPaint-CI-HealthCheck/1.0 (+https://capypaint.com)'"),
      true
    );
    assert.equal(cfHealthStep.run.includes('cf_mitigated='), true);
    assert.equal(cfHealthStep.run.includes('cf_ray='), true);

    const e2eRunStep = (parsedDeployWorkflow?.jobs?.e2e_release_gate?.steps || []).find((s) =>
      String(s?.name || '').includes('Headless Chromium E2E Suite')
    );
    assert.ok(e2eRunStep && typeof e2eRunStep.run === 'string', 'Expected E2E execution step in e2e_release_gate');
    assert.equal(e2eRunStep?.env?.E2E_MODE, '${{ needs.prepare.outputs.e2e_mode }}');
    const bashExec = resolveBashExecutable();
    for (const bashSnippet of [e2eRunStep.run, androidBuildStep.run, releaseBuildStep.run, cfHealthStep.run]) {
      execFileSync(
        bashExec,
        ['--norc', '--noprofile', '-n'],
        {
          input: bashSnippet,
          encoding: 'utf8',
          env: { ...process.env, BASH_ENV: '', PS1: '' },
        }
      );
    }

    assert.equal(
      parsedDeployWorkflow?.jobs?.prepare?.outputs?.head_sha,
      '${{ steps.target.outputs.head_sha }}'
    );
    assert.equal(parsedDeployWorkflow?.jobs?.build?.permissions?.contents, 'read');
    assert.equal(parsedDeployWorkflow?.jobs?.build?.permissions?.statuses, 'write');
    const publishBuildStatusStep = (parsedDeployWorkflow?.jobs?.build?.steps || []).find((s) =>
      String(s?.name || '').includes('Publish Build & Test commit status')
    );
    assert.ok(publishBuildStatusStep, 'Expected Publish Build & Test commit status step in build job');
    assert.equal(
      publishBuildStatusStep.uses,
      'actions/github-script@3a2844b7e9c422d3c10d287c895573f7108da1b3'
    );
    assert.equal(publishBuildStatusStep?.env?.HEAD_SHA, '${{ needs.prepare.outputs.head_sha }}');
    assert.equal(typeof publishBuildStatusStep.if, 'string');
    const evalPublishBuildStatusIf = compileDeployIf(publishBuildStatusStep.if);
    const makeSyncStatusNeeds = ({
      branch = 'sync/beta-from-main',
      pr = '737',
      head_sha = validHexSyncSha,
      checkout_ref = validHexSyncSha,
    } = {}) => ({
      prepare: { result: 'success', outputs: { branch, pr, head_sha, checkout_ref } },
    });
    assert.equal(
      evalPublishBuildStatusIf({ event_name: 'workflow_dispatch' }, makeSyncStatusNeeds()),
      true
    );
    assert.equal(
      evalPublishBuildStatusIf({ event_name: 'pull_request' }, makeSyncStatusNeeds()),
      false
    );
    assert.equal(
      evalPublishBuildStatusIf(
        { event_name: 'workflow_dispatch' },
        makeSyncStatusNeeds({ branch: 'beta' })
      ),
      false
    );
    assert.equal(
      evalPublishBuildStatusIf(
        { event_name: 'workflow_dispatch' },
        makeSyncStatusNeeds({ pr: '' })
      ),
      false
    );
    assert.equal(
      evalPublishBuildStatusIf(
        { event_name: 'workflow_dispatch' },
        makeSyncStatusNeeds({ head_sha: '' })
      ),
      false
    );
    assert.equal(
      evalPublishBuildStatusIf(
        { event_name: 'workflow_dispatch' },
        makeSyncStatusNeeds({ checkout_ref: 'other11111111111111111111111111111111111' })
      ),
      false
    );
    assert.equal(
      evalPublishBuildStatusIf({ event_name: 'workflow_dispatch' }, makeSyncStatusNeeds(), () => false),
      false
    );

    const publishBuildStatusScript = publishBuildStatusStep?.with?.script;
    assert.equal(typeof publishBuildStatusScript, 'string');
    const runPublishBuildStatusScript = new AsyncFunction(
      'context',
      'github',
      'core',
      publishBuildStatusScript
    );
    const prevBuildStatusShaEnv = process.env.HEAD_SHA;
    try {
      const postedStatuses = [];
      const failedMsgs = [];
      process.env.HEAD_SHA = validHexSyncSha;
      await runPublishBuildStatusScript(
        { serverUrl: 'https://github.com', repo: { owner: 'shthed', repo: 'capy' }, runId: 901 },
        {
          rest: {
            repos: {
              createCommitStatus: async (payload) => {
                postedStatuses.push(payload);
                return { data: payload };
              },
            },
          },
        },
        { setFailed: (msg) => failedMsgs.push(msg) }
      );
      assert.equal(failedMsgs.length, 0);
      assert.equal(postedStatuses.length, 1);
      assert.deepEqual(postedStatuses[0], {
        owner: 'shthed',
        repo: 'capy',
        sha: validHexSyncSha,
        context: 'Build & Test',
        state: 'success',
        description: 'Build & Test passed for sync/beta-from-main PR',
        target_url: 'https://github.com/shthed/capy/actions/runs/901',
      });

      const invalidFailedMsgs = [];
      const invalidPostedStatuses = [];
      process.env.HEAD_SHA = 'bad-sha';
      await runPublishBuildStatusScript(
        { serverUrl: 'https://github.com', repo: { owner: 'shthed', repo: 'capy' }, runId: 902 },
        {
          rest: {
            repos: {
              createCommitStatus: async (payload) => {
                invalidPostedStatuses.push(payload);
                return { data: payload };
              },
            },
          },
        },
        { setFailed: (msg) => invalidFailedMsgs.push(msg) }
      );
      assert.equal(invalidFailedMsgs.length, 1);
      assert.equal(invalidPostedStatuses.length, 0);
    } finally {
      if (prevBuildStatusShaEnv === undefined) delete process.env.HEAD_SHA;
      else process.env.HEAD_SHA = prevBuildStatusShaEnv;
    }

    // Verify modular parallel E2E suite registry, smoke selection & lossless sharding
    const e2eRunnerMod = await import('../e2e/runner.mjs');
    assert.equal(e2eRunnerMod.E2E_SUITES.length, 11);
    assert.equal(
      e2eRunnerMod.E2E_SUITES.reduce((sum, s) => sum + s.stages, 0),
      29
    );
    const smokeSuites = e2eRunnerMod.selectE2eSuites({ smoke: true });
    assert.deepEqual(
      smokeSuites.map((s) => s.name),
      ['boot', 'gameplay']
    );
    const shard1 = e2eRunnerMod.selectE2eSuites({ shard: { index: 1, total: 2 } }).map((s) => s.name);
    const shard2 = e2eRunnerMod.selectE2eSuites({ shard: { index: 2, total: 2 } }).map((s) => s.name);
    assert.equal(shard1.length + shard2.length, e2eRunnerMod.E2E_SUITES.length);
    assert.equal(new Set([...shard1, ...shard2]).size, e2eRunnerMod.E2E_SUITES.length);
    assert.throws(() => e2eRunnerMod.selectE2eSuites({ suites: ['nonexistent-suite'] }), /Unknown E2E suite/);

    const publishCapyboopYaml = fs.readFileSync(
      path.resolve(projectRoot, '../.github/workflows/publish-capyboop.yml'),
      'utf8'
    );
    assert.equal(publishCapyboopYaml.includes('migrate_issues'), false);

    const cleanupClosedPrYaml = fs.readFileSync(
      path.resolve(projectRoot, '../.github/workflows/cleanup-closed-pr.yml'),
      'utf8'
    );
    assert.equal(cleanupClosedPrYaml.includes("github.actor != 'dependabot[bot]'"), true);
    assert.equal(cleanupClosedPrYaml.includes('timeout-minutes: 10'), true);
    assert.equal(cleanupClosedPrYaml.includes('workflow_dispatch:'), true);

    const cleanupBranchesYaml = fs.readFileSync(
      path.resolve(projectRoot, '../.github/workflows/cleanup-branches.yml'),
      'utf8'
    );
    assert.equal(cleanupBranchesYaml.includes('dependabot/,sync/'), true);
    assert.equal(cleanupBranchesYaml.includes('BRANCH_CLEANUP_UNMERGED_MIN_AGE_DAYS'), true);
    assert.equal(cleanupBranchesYaml.includes('timeout-minutes: 10'), true);

    // Owner guardrail: no GitHub Actions workflow may use a personal shthed PAT (CAPY_BOT_TOKEN);
    // all automated PR, review, merge, and sync actions must run strictly as github-actions[bot].
    const workflowDir = path.resolve(projectRoot, '../.github/workflows');
    for (const wfFile of fs.readdirSync(workflowDir).filter((f) => f.endsWith('.yml'))) {
      const wfText = fs.readFileSync(path.join(workflowDir, wfFile), 'utf8');
      assert.equal(
        wfText.includes('CAPY_BOT_TOKEN'),
        false,
        `${wfFile} must not reference personal PAT CAPY_BOT_TOKEN (use GITHUB_TOKEN / github-actions[bot])`
      );
    }

    const syncBetaYaml = fs.readFileSync(
      path.resolve(projectRoot, '../.github/workflows/sync-beta-from-main.yml'),
      'utf8'
    );
    assert.equal(syncBetaYaml.includes('git merge-base --is-ancestor origin/main origin/beta'), true);
    assert.equal(syncBetaYaml.includes('git merge --no-ff origin/main'), true);
    assert.equal(syncBetaYaml.includes('github-token: ${{ secrets.GITHUB_TOKEN }}'), true);
    assert.equal(syncBetaYaml.includes('pr-review-gate.yml'), true);
    assert.equal(syncBetaYaml.includes('WORKFLOW_DIFFS'), true);
    assert.equal(syncBetaYaml.includes('git push origin HEAD:refs/heads/beta'), true);
    assert.equal(syncBetaYaml.includes('beta ruleset 27162684'), true);
    assert.equal(syncBetaYaml.includes('deploy-branch.yml'), true);
    assert.equal(syncBetaYaml.includes('Sync beta with main conflict'), true);
    assert.equal(syncBetaYaml.includes('enablePullRequestAutoMerge'), true);
    assert.equal(syncBetaYaml.includes('actions: write'), true);
    assert.equal(syncBetaYaml.includes('name: Sync beta with main'), true);
    assert.equal(
      /workflow_id:\s*'pr-review-gate\.yml'[\s\S]*?ref:\s*headBranch\b/.test(syncBetaYaml),
      true,
      'sync-beta-from-main.yml must dispatch pr-review-gate.yml on ref: headBranch'
    );

    const prReviewGateYaml = fs.readFileSync(
      path.resolve(projectRoot, '../.github/workflows/pr-review-gate.yml'),
      'utf8'
    );
    assert.equal(
      /pull_request:\s*\r?\n\s*types:[\s\S]*?\n\s*-\s*edited\b[\s\S]*?pull_request_review:/.test(
        prReviewGateYaml
      ),
      true
    );
    assert.equal(prReviewGateYaml.includes('github.event.changes.base != null'), true);
    assert.equal(prReviewGateYaml.includes('github.event.changes.body != null'), true);
    assert.equal(prReviewGateYaml.includes('needs: [ai-review]'), true);
    assert.equal(prReviewGateYaml.includes('always()'), true);
    assert.equal(prReviewGateYaml.includes('GEMINI_API_KEY'), true);
    assert.equal(prReviewGateYaml.includes('gemini-3.8-flash'), true);
    assert.equal(prReviewGateYaml.includes('gemini-4-argon'), true);
    assert.equal(prReviewGateYaml.includes('ACTIONS_GITHUB_TOKEN'), true);
    assert.equal(prReviewGateYaml.includes('actions: write'), true);
    assert.equal(prReviewGateYaml.includes('dispatchPostMergeWorkflows'), true);
    assert.equal(prReviewGateYaml.includes('safeAddLabel'), true);
    assert.equal(prReviewGateYaml.includes('isVerifiedMainSync'), true);
    assert.equal(prReviewGateYaml.includes('strictAiReady'), true);
    assert.equal(prReviewGateYaml.includes('enablePullRequestAutoMerge'), true);
    assert.equal(prReviewGateYaml.includes('disablePullRequestAutoMerge'), true);
    assert.equal(prReviewGateYaml.includes('isStrictPrBodyValid'), true);
    assert.equal(prReviewGateYaml.includes('hasChecklistSub100OrUnchecked'), true);
    assert.equal(prReviewGateYaml.includes('<!-- capy-gate-status -->'), true);
    assert.equal(
      prReviewGateYaml.includes('["opened","synchronize","reopened","ready_for_review","converted_to_draft"]'),
      true
    );

    const parsedPrReviewGate = parseYaml(
      fs.readFileSync(path.resolve(projectRoot, '../.github/workflows/pr-review-gate.yml'), 'utf8'),
      'pr-review-gate.yml'
    );
    assert.equal(
      parsedPrReviewGate?.jobs?.['review-gate']?.steps?.[0]?.env?.ACTIONS_GITHUB_TOKEN,
      '${{ secrets.GITHUB_TOKEN }}'
    );
    const reviewGateIfExpr = parsedPrReviewGate?.jobs?.['review-gate']?.if;
    assert.equal(typeof reviewGateIfExpr, 'string');
    const reviewGateIfJs = reviewGateIfExpr.replace(
      /(?<![\w'"])github(?:\.[a-zA-Z0-9_]+)+/g,
      (match) => match.replaceAll('.', '?.')
    );
    const rawEvalReviewGateIf = new Function('github', 'contains', 'fromJSON', 'always', `return Boolean(${reviewGateIfJs});`);
    const evalReviewGateIf = (githubCtx, containsFn, fromJsonFn) =>
      rawEvalReviewGateIf(githubCtx, containsFn, fromJsonFn, () => true);
    const ghFromJson = (raw) => JSON.parse(raw);
    const ghContains = (haystack, needle) =>
      Array.isArray(haystack) ? haystack.includes(needle) : String(haystack).includes(String(needle));

    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'pull_request',
          actor: 'shthed',
          event: { action: 'edited', changes: { body: { from: 'old' } } },
        },
        ghContains,
        ghFromJson
      ),
      true,
      'Human PR body edit must trigger review-gate'
    );
    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'pull_request',
          actor: 'github-actions[bot]',
          event: { action: 'edited', changes: { body: { from: 'old' } } },
        },
        ghContains,
        ghFromJson
      ),
      false,
      'Bot PR body edit must remain excluded from review-gate'
    );
    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'pull_request',
          actor: 'shthed',
          event: { action: 'edited', changes: { title: { from: 'old' } } },
        },
        ghContains,
        ghFromJson
      ),
      true,
      'Human PR title edit must trigger review-gate for cross-ref guardrail'
    );
    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'pull_request',
          actor: 'shthed',
          event: { action: 'edited', changes: {} },
        },
        ghContains,
        ghFromJson
      ),
      false,
      'Human PR edit without base/body/title changes must not trigger review-gate'
    );
    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'pull_request',
          actor: 'shthed',
          event: { action: 'edited', changes: { base: { ref: { from: 'beta' } } } },
        },
        ghContains,
        ghFromJson
      ),
      true,
      'Human PR base retarget edit must trigger review-gate'
    );
    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'pull_request',
          actor: 'github-actions[bot]',
          event: { action: 'synchronize' },
        },
        ghContains,
        ghFromJson
      ),
      true,
      'Bot PR synchronize must still trigger review-gate'
    );
    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'pull_request',
          actor: 'dependabot[bot]',
          event: { action: 'edited', changes: { body: { from: 'old' } } },
        },
        ghContains,
        ghFromJson
      ),
      false,
      'Dependabot PR body edit must remain excluded from review-gate'
    );
    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'workflow_dispatch',
          actor: 'github-actions[bot]',
          event: {},
        },
        ghContains,
        ghFromJson
      ),
      true,
      'workflow_dispatch must trigger review-gate even when actor is github-actions[bot]'
    );
    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'workflow_run',
          actor: 'github-actions[bot]',
          event: {
            workflow_run: {
              conclusion: 'success',
              event: 'pull_request',
              head_branch: 'feature/x',
            },
          },
        },
        ghContains,
        ghFromJson
      ),
      true,
      'Successful pull_request workflow_run must trigger review-gate'
    );
    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'workflow_run',
          actor: 'github-actions[bot]',
          event: {
            workflow_run: {
              conclusion: 'success',
              event: 'workflow_dispatch',
              head_branch: 'sync/beta-from-main',
            },
          },
        },
        ghContains,
        ghFromJson
      ),
      true,
      'Successful workflow_dispatch workflow_run on sync/beta-from-main must trigger review-gate'
    );
    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'workflow_run',
          actor: 'github-actions[bot]',
          event: {
            workflow_run: {
              conclusion: 'success',
              event: 'workflow_dispatch',
              head_branch: 'feature/non-sync',
            },
          },
        },
        ghContains,
        ghFromJson
      ),
      false,
      'workflow_dispatch workflow_run on non-sync branches must stay excluded from review-gate'
    );
    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'workflow_run',
          actor: 'github-actions[bot]',
          event: {
            workflow_run: {
              conclusion: 'failure',
              event: 'workflow_dispatch',
              head_branch: 'sync/beta-from-main',
            },
          },
        },
        ghContains,
        ghFromJson
      ),
      false,
      'Failed workflow_dispatch workflow_run on sync/beta-from-main must not pass review-gate if'
    );
    assert.equal(
      evalReviewGateIf(
        {
          repository: 'shthed/capy',
          event_name: 'workflow_run',
          actor: 'github-actions[bot]',
          event: {
            workflow_run: {
              conclusion: 'failure',
              event: 'pull_request',
              head_branch: 'sync/beta-from-main',
            },
          },
        },
        ghContains,
        ghFromJson
      ),
      false,
      'Failed pull_request workflow_run must not pass review-gate if'
    );

    const parsedPublishCapyboop = parseYaml(
      fs.readFileSync(path.resolve(projectRoot, '../.github/workflows/publish-capyboop.yml'), 'utf8'),
      'publish-capyboop.yml'
    );
    const publishStep = (parsedPublishCapyboop?.jobs?.publish?.steps || []).find((s) =>
      String(s?.name || '').includes('Commit as capyboop')
    );
    assert.ok(publishStep && typeof publishStep.run === 'string');
    const publishScript = publishStep.run;
    const bashBin = resolveBashExecutable();
    execFileSync(
      bashBin,
      ['--norc', '--noprofile', '-n'],
      {
        input: publishScript.replace(/\$\{(?:version|commit_msg)\}/g, 'x'),
        encoding: 'utf8',
        env: { ...process.env, BASH_ENV: '', PS1: '' },
      }
    );
    assert.equal(
      /git\s+log[^\n]*\|\s*grep/i.test(publishScript),
      false,
      'publish-capyboop.yml must never pipe git log into grep under set -euo pipefail'
    );
    assert.equal(
      publishScript.includes('git log FETCH_HEAD --format="%an %ae %cn %ce %B%x00" > "${LOG_FILE}"'),
      true
    );
    assert.equal(publishScript.includes('--verify-log'), true);
    assert.equal(publishScript.includes('NEEDS_CLEAN_RESET'), true);
    assert.equal(publishScript.includes('GIT_ASKPASS'), true);
    assert.equal(publishScript.includes('chmod 700 "${ASKPASS_SCRIPT}"'), true);
    assert.equal(publishScript.includes('trap cleanup EXIT'), true);
    assert.equal(publishScript.includes('git config credential.helper ""'), true);
    assert.equal(
      /https:\/\/[^\s]*CAPYBOOP_SYNC_TOKEN[^\s]*@/.test(publishScript),
      false,
      'publish-capyboop.yml must not embed CAPYBOOP_SYNC_TOKEN inside git remote URL'
    );
    assert.equal(publishScript.includes('>/dev/null 2>&1'), false);
    assert.equal(publishScript.includes('MAIN_LS_RC'), true);
    assert.equal(publishScript.includes('TAG_LS_RC'), true);
    const publishOn = parsedPublishCapyboop?.on || parsedPublishCapyboop?.true;
    assert.equal(
      Array.isArray(publishOn?.push?.tags) && publishOn.push.tags.includes('v*.*.*'),
      true,
      'publish-capyboop.yml must trigger on v*.*.* tag pushes'
    );
    assert.equal(publishScript.includes('TAG_COMMIT'), true);
    assert.equal(publishScript.includes('HEAD_COMMIT'), true);
    const checkRefStep = (parsedPublishCapyboop?.jobs?.publish?.steps || []).find((s) => s?.id === 'check_ref');
    assert.ok(checkRefStep && String(checkRefStep.run || '').includes('refs/remotes/origin/main'));

    // Behavioral verification: temp-file grep -iaqzE detects leaked early commit across 80+ commits without SIGPIPE, and ls-remote differentiates 0 / 2 / fatal errors
    const tmpPublishRepoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-publish-check-'));
    try {
      const bareRemoteDir = path.join(tmpPublishRepoDir, 'remote.git');
      const workRepoDir = path.join(tmpPublishRepoDir, 'work');
      fs.mkdirSync(workRepoDir, { recursive: true });
      execFileSync('git', ['init', '--bare', bareRemoteDir], { stdio: 'pipe' });
      execFileSync('git', ['init', '-b', 'main'], { cwd: workRepoDir, stdio: 'pipe' });
      execFileSync('git', ['config', 'user.name', 'capyboop'], { cwd: workRepoDir, stdio: 'pipe' });
      execFileSync('git', ['config', 'user.email', 'capyboop@example.com'], {
        cwd: workRepoDir,
        stdio: 'pipe',
      });
      execFileSync('git', ['commit', '--allow-empty', '-m', 'Early commit with 381055+leak'], {
        cwd: workRepoDir,
        stdio: 'pipe',
      });
      for (let i = 0; i < 60; i++) {
        execFileSync('git', ['commit', '--allow-empty', '-m', `Clean commit ${i}`], {
          cwd: workRepoDir,
          stdio: 'pipe',
        });
      }
      execFileSync('git', ['remote', 'add', 'target', '../remote.git'], { cwd: workRepoDir, stdio: 'pipe' });
      execFileSync('git', ['push', 'target', 'main'], { cwd: workRepoDir, stdio: 'pipe' });
      const scanRc = execFileSync(
        bashBin,
        [
          '--norc',
          '--noprofile',
          '-euo',
          'pipefail',
          '-c',
          [
            'git -C "./work" log HEAD --format="%an %ae %cn %ce %B%x00" > "./fetch_head.log"',
            'GREP_RC=0',
            'grep -iaqzE "shthed|hairy[[:space:]_-]*dog[[:space:]_-]*trumpet|381055\\+|CAPYBOOP_SYNC_TOKEN" "./fetch_head.log" || GREP_RC=$?',
            'printf "%s" "$GREP_RC"',
          ].join('\n'),
        ],
        { cwd: tmpPublishRepoDir, encoding: 'utf8', env: { ...process.env, BASH_ENV: '', PS1: '' } }
      ).trim();
      assert.equal(scanRc, '0');

      const lsRemoteCodes = execFileSync(
        bashBin,
        [
          '--norc',
          '--noprofile',
          '-euo',
          'pipefail',
          '-c',
          [
            'rc_hit=0',
            'git -C "./work" ls-remote --exit-code --heads target main >/dev/null || rc_hit=$?',
            'rc_miss=0',
            'git -C "./work" ls-remote --exit-code --heads target missing-branch >/dev/null || rc_miss=$?',
            'rc_err=0',
            'git -C "./work" ls-remote --exit-code --heads "./does-not-exist.git" main >/dev/null 2>/dev/null || rc_err=$?',
            'printf "%s:%s:%s" "$rc_hit" "$rc_miss" "$rc_err"',
          ].join('\n'),
        ],
        { cwd: tmpPublishRepoDir, encoding: 'utf8', env: { ...process.env, BASH_ENV: '', PS1: '' } }
      ).trim();
      const [rcHit, rcMiss, rcErr] = lsRemoteCodes.split(':').map(Number);
      assert.equal(rcHit, 0);
      assert.equal(rcMiss, 2);
      assert.equal(rcErr > 2, true, `Expected fatal ls-remote exit > 2, got ${rcErr}`);
    } finally {
      fs.rmSync(tmpPublishRepoDir, { recursive: true, force: true });
    }
    logUnitPass('deploy-branch.yml routing & publish-capyboop.yml clean-history guards verified.');

    logUnitStart('Testing ai-review Gemini fallback & dependabot.yml...');
    const aiReviewYamlLines = prReviewGateYaml.split(/\r?\n/);
    const aiJobIdx = aiReviewYamlLines.findIndex((line) => /^\s{2}ai-review:\s*$/.test(line));
    assert.notEqual(aiJobIdx, -1, 'Expected ai-review job in pr-review-gate.yml');
    const aiScriptIdx = aiReviewYamlLines.findIndex(
      (line, idx) => idx > aiJobIdx && /^\s*script:\s*\|\s*$/.test(line)
    );
    assert.notEqual(aiScriptIdx, -1, 'Expected script: | block in ai-review job');
    const aiHeaderIndent = aiReviewYamlLines[aiScriptIdx].match(/^(\s*)/)[1].length;
    let aiBodyIndent = null;
    const aiBodyLines = [];
    for (let i = aiScriptIdx + 1; i < aiReviewYamlLines.length; i++) {
      const line = aiReviewYamlLines[i];
      if (line.trim() === '') {
        aiBodyLines.push('');
        continue;
      }
      const indent = line.match(/^(\s*)/)[1].length;
      if (aiBodyIndent === null) {
        assert.equal(indent > aiHeaderIndent, true);
        aiBodyIndent = indent;
      } else if (indent < aiBodyIndent) {
        break;
      }
      aiBodyLines.push(line.slice(aiBodyIndent));
    }
    const runAiReviewScript = new AsyncFunction('context', 'github', 'core', aiBodyLines.join('\n'));
    const runAiReviewCase = async ({
      geminiApiKey = '',
      baseRef = 'beta',
      headRef = 'feature/test',
      isDraft = false,
      headRepo = 'shthed/capy',
      labels = [],
      issueEvents = [],
      existingComments = [],
      fetchResponse = null,
      fetchImpl = null,
    } = {}) => {
      const warnings = [];
      const infos = [];
      const createdReviews = [];
      const addedLabels = [];
      const removedLabels = [];
      const fetchCalls = [];
      const prevKey = process.env.GEMINI_API_KEY;
      const prevFetch = globalThis.fetch;
      if (geminiApiKey) process.env.GEMINI_API_KEY = geminiApiKey;
      else delete process.env.GEMINI_API_KEY;
      if (fetchImpl) {
        globalThis.fetch = async (url, init) => {
          fetchCalls.push({ url, init });
          return fetchImpl(url, init);
        };
      } else if (fetchResponse) {
        globalThis.fetch = async (url, init) => {
          fetchCalls.push({ url, init });
          return {
            ok: true,
            status: 200,
            json: async () => fetchResponse,
            text: async () => JSON.stringify(fetchResponse),
          };
        };
      }
      try {
        const mockGithub = {
          paginate: async (fn) => fn(),
          rest: {
            pulls: {
              get: async ({ mediaType } = {}) =>
                mediaType?.format === 'diff'
                  ? { data: 'diff --git a/a.ts b/a.ts\n+const x = 1;' }
                  : {
                      data: {
                        number: 999,
                        state: 'open',
                        draft: isDraft,
                        title: 'Test PR',
                        body: '## Summary\n\nTest\n\n### PR Readiness Score: 100%',
                        labels: labels.map((name) => (typeof name === 'string' ? { name } : name)),
                        base: { ref: baseRef },
                        head: { ref: headRef, sha: '1111222233334444555566667777888899990000', repo: { full_name: headRepo } },
                      },
                    },
              listReviews: async () => [],
              createReview: async (arg) => {
                createdReviews.push(arg);
                return { data: { id: 1 } };
              },
            },
            issues: {
              listComments: async () => existingComments,
              listEvents: async () => issueEvents,
              addLabels: async (arg) => {
                addedLabels.push(...(arg.labels || []));
              },
              removeLabel: async (arg) => {
                removedLabels.push(arg.name);
              },
            },
          },
        };
        const mockCore = {
          info: (m) => infos.push(String(m)),
          warning: (m) => warnings.push(String(m)),
        };
        const mockContext = {
          repo: { owner: 'shthed', repo: 'capy' },
          payload: { pull_request: { number: 999 } },
        };
        await runAiReviewScript(mockContext, mockGithub, mockCore);
        return { warnings, infos, createdReviews, addedLabels, removedLabels, fetchCalls };
      } finally {
        if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = prevKey;
        globalThis.fetch = prevFetch;
      }
    };

    const missingKeyRes = await runAiReviewCase({ geminiApiKey: '' });
    assert.equal(missingKeyRes.warnings.some((w) => w.includes('GEMINI_API_KEY')), true);
    assert.equal(missingKeyRes.createdReviews.length, 0);
    assert.equal(missingKeyRes.addedLabels.length, 0);

    const skipDraftRes = await runAiReviewCase({ geminiApiKey: 'test-key', isDraft: true });
    assert.equal(skipDraftRes.createdReviews.length, 0);

    const skipOtherBaseRes = await runAiReviewCase({ geminiApiKey: 'test-key', baseRef: 'feature/other' });
    assert.equal(skipOtherBaseRes.createdReviews.length, 0);

    const skipSyncRes = await runAiReviewCase({ geminiApiKey: 'test-key', headRef: 'sync/beta-from-main' });
    assert.equal(skipSyncRes.createdReviews.length, 0);

    const skipForkRes = await runAiReviewCase({ geminiApiKey: 'test-key', headRepo: 'attacker/capy' });
    assert.equal(skipForkRes.createdReviews.length, 0);

    const approveRes = await runAiReviewCase({
      geminiApiKey: 'test-key',
      fetchResponse: {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    verdict: 'APPROVED',
                    score: 100,
                    summary: 'All checks and invariants verified.',
                  }),
                },
              ],
            },
          },
        ],
      },
    });
    assert.equal(approveRes.fetchCalls.length, 1);
    assert.equal(
      approveRes.fetchCalls[0].url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent'
    );
    assert.equal(approveRes.fetchCalls[0].init.method, 'POST');
    assert.equal(approveRes.fetchCalls[0].init.headers['x-goog-api-key'], 'test-key');
    assert.equal(
      JSON.parse(approveRes.fetchCalls[0].init.body).generationConfig.responseMimeType,
      'application/json'
    );
    assert.equal(approveRes.createdReviews.length, 1);
    assert.equal(approveRes.createdReviews[0].event, 'COMMENT');
    assert.equal(
      approveRes.createdReviews[0].body.includes(
        '<!-- capy-review: actor=ai-agent verdict=APPROVED sha=1111222233334444555566667777888899990000 score=100% -->'
      ),
      true
    );
    assert.deepEqual(approveRes.addedLabels, ['review:ai-approved']);

    const rejectRes = await runAiReviewCase({
      geminiApiKey: 'test-key',
      fetchResponse: {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    verdict: 'CHANGES_REQUESTED',
                    score: 70,
                    summary: 'Missing tests.',
                  }),
                },
              ],
            },
          },
        ],
      },
    });
    assert.equal(rejectRes.createdReviews.length, 1);
    assert.equal(
      rejectRes.createdReviews[0].body.includes(
        '<!-- capy-review: actor=ai-agent verdict=CHANGES_REQUESTED sha=1111222233334444555566667777888899990000 score=70% -->'
      ),
      true
    );
    assert.deepEqual(rejectRes.addedLabels, ['review:changes-requested']);
    assert.equal(rejectRes.addedLabels.includes('review:ai-approved'), false);

    // 404 fallback from gemini-3.8-flash to gemini-4-argon returns APPROVED 100%
    const gemini404FallbackRes = await runAiReviewCase({
      geminiApiKey: 'test-key',
      fetchImpl: async (url) => {
        if (url.includes('/gemini-3.8-flash:generateContent')) {
          return {
            ok: false,
            status: 404,
            text: async () => 'models/gemini-3.8-flash is not found',
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        verdict: 'APPROVED',
                        score: 100,
                        summary: 'Fallback argon ok.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        };
      },
    });
    assert.equal(gemini404FallbackRes.fetchCalls.length, 2);
    assert.equal(
      gemini404FallbackRes.fetchCalls[0].url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent'
    );
    assert.equal(
      gemini404FallbackRes.fetchCalls[1].url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-argon:generateContent'
    );
    assert.equal(
      gemini404FallbackRes.warnings.some((w) => w.includes('gemini-3.8-flash') && w.includes('404')),
      true
    );
    assert.equal(gemini404FallbackRes.createdReviews.length, 1);
    assert.deepEqual(gemini404FallbackRes.addedLabels, ['review:ai-approved']);

    // Non-404 errors (401/500) fail fast without trying fallback models
    for (const errStatus of [401, 500]) {
      const fastFailUrls = [];
      await assert.rejects(
        () =>
          runAiReviewCase({
            geminiApiKey: 'test-key',
            fetchImpl: async (url) => {
              fastFailUrls.push(url);
              return { ok: false, status: errStatus, text: async () => `HTTP ${errStatus} error` };
            },
          }),
        new RegExp(`Gemini API HTTP ${errStatus} \\(gemini-3\\.8-flash\\)`)
      );
      assert.equal(fastFailUrls.length, 1);
    }

    // ai-review removes bot-applied review:changes-requested on APPROVED 100% while preserving human-applied review:changes-requested
    const approved100Response = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  verdict: 'APPROVED',
                  score: 100,
                  summary: 'All checks passed cleanly.',
                }),
              },
            ],
          },
        },
      ],
    };
    const aiReviewClearsBotChangesReqRes = await runAiReviewCase({
      geminiApiKey: 'test-key',
      labels: ['review:changes-requested'],
      issueEvents: [
        { event: 'labeled', label: { name: 'review:changes-requested' }, actor: { login: 'shthed' } },
        {
          event: 'labeled',
          label: { name: 'review:changes-requested' },
          actor: { login: 'github-actions[bot]' },
        },
      ],
      fetchResponse: approved100Response,
    });
    assert.deepEqual(aiReviewClearsBotChangesReqRes.addedLabels, ['review:ai-approved']);
    assert.deepEqual(aiReviewClearsBotChangesReqRes.removedLabels, ['review:changes-requested']);

    const aiReviewPreservesHumanChangesReqRes = await runAiReviewCase({
      geminiApiKey: 'test-key',
      labels: ['review:changes-requested'],
      issueEvents: [
        {
          event: 'labeled',
          label: { name: 'review:changes-requested' },
          actor: { login: 'github-actions[bot]' },
        },
        { event: 'labeled', label: { name: 'review:changes-requested' }, actor: { login: 'shthed' } },
      ],
      fetchResponse: approved100Response,
    });
    assert.deepEqual(aiReviewPreservesHumanChangesReqRes.addedLabels, ['review:ai-approved']);
    assert.deepEqual(aiReviewPreservesHumanChangesReqRes.removedLabels, []);

    const dependabotYaml = fs.readFileSync(
      path.resolve(projectRoot, '../.github/dependabot.yml'),
      'utf8'
    );
    assert.equal(dependabotYaml.includes('package-ecosystem: "npm"'), true);
    assert.equal(dependabotYaml.includes('package-ecosystem: "gradle"'), true);
    assert.equal(dependabotYaml.includes('package-ecosystem: "github-actions"'), true);
    assert.equal(dependabotYaml.includes('target-branch: "beta"'), true);
    logUnitPass('ai-review fallback models & dependabot.yml verified.');
}
