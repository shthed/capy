---
name: capy-studio-ops
description: >-
  Studio coordination, Windows host tooling, and multi-agent recovery runbooks
  for the Capy monorepo. Use when coordinating across concurrent chats,
  updating the shared whiteboard, creating isolated git worktrees on Windows,
  recovering after Antigravity server restarts, or resolving 429/503 cloud stalls.
---

# Capy Studio Operations & Windows Host Runbook

Supplemental operational procedures for active multi-agent sessions working in `c:\Spunk\code\capy`. Refer to `CAPYBOOP.md`, `AGENTS.md`, and `docs/ai/workflow-and-models.md` for baseline studio rules and PR gates.

---

## 1. Shared Whiteboard & Multi-Agent De-Confliction

1. **Check Whiteboard Before Acting**: Read `C:\Users\natal\.gemini\WHITEBOARD.md` (and live GitHub PRs via `gh pr list --state open`) at task start. Skip cleanly in isolated cloud VMs where no local whiteboard exists.
2. **Section-Isolated Edits**: Never overwrite the full whiteboard file. Use targeted `edit_file` edits strictly inside your own role section and `Open Notes / Handoff Queue`, always with a fresh UTC timestamp (`YYYY-MM-DDTHH:MM:SSZ`).
3. **Prevent Worktree & Branch Collisions**: Run `git worktree list` and `git branch -vv` before modifying code so you do not edit a branch or file owned by an active peer session.
4. **Link Format**: Use clickable `` `[<Role>](conversation://<id>)` `` in local chat and whiteboard notes; omit unverified links rather than guessing IDs. Never commit ephemeral session UUIDs into repository docs.

---

## 2. Windows Host Sandbox & Tooling Patterns

1. **Pure Node.js Instead of `python.exe`**: On Windows hosts without a configured Python runtime, `WindowsApps\python.exe` is a 0-byte Store alias that fails with Win32 Error 1920 (`ResourceUnavailable`). Use `node -e` for JSON inspection, file stats, text transforms, and hashing.
2. **Worktree Placement**: Prefer `~/.gemini/antigravity/worktrees/capy/<worktree-name>` over `%TEMP%` for active feature worktrees so Windows reboots or temp cleanup do not purge working-tree files.
3. **Minimal `BypassSandbox: true` Usage**: Run read, lint, build, sanity, and normal file operations inside the standard sandbox first. Split out and elevate (`BypassSandbox: true`) only the specific command that requires network or host lock access:
   - `gh` CLI commands (if sandbox denies `AppData\Roaming\GitHub CLI\config.yml` or `api.github.com`)
   - `git fetch`, `git push`, `git commit`, `git reset`, and `git worktree` (when `.git/index.lock` or `.git/refs/` lock creation is denied)
   - `npm ci` / `npm --prefix web ci` (when registry fetches are needed)
4. **Known Windows Local Test Caveats**:
   - `core.autocrlf = true` checks out LF repo files as CRLF (`w/crlf`); if local `Unit 02/17` in `sanity-changelog.test.mjs` flags `CHANGELOG.md` headings on `\r\n`, verify `npm --prefix web run test:sanity`, `lint`, `build`, and `persona:capyboop -- --dry-run` (plus Linux CI).
   - File `fs.symlinkSync` in `ci-dev-gates.test.mjs` requires Windows Developer Mode or elevation; run `npm --prefix web run persona:capyboop -- --dry-run` to validate clean-room export and zero-leak checks locally.

---

## 3. Post-Restart & 429/503 Cloud Recovery

1. **Stop-Loop on `429` / `503`**: When remote cloud chats hit `RESOURCE_EXHAUSTED (code 429)`, `remote:cancelCascade`, or `UNAVAILABLE (code 503)`, inspect Antigravity `language_server.log`, stop retrying remote containers, and continue in a local session or local worktree seeded from live GitHub + whiteboard state (`CAPYBOOP.md` Section 3.5).
2. **Post-Restart Re-Sync**: An Antigravity server restart stops all running background subagents and cancels open `ask_question` prompts. On resume, re-read `WHITEBOARD.md`, run `git fetch`, check `gh pr list --state open`, and re-send any interrupted prompts or subagent messages before delegating new work.

---

## 4. Verification Checklist

Run from the active worktree before pushing any skill or `.gitignore` PR:

1. `npm --prefix web run test:sanity` — Confirm `[sanity] OK` across all repository Markdown files.
2. `npm --prefix web run persona:capyboop -- --dry-run` — Confirm `.agents/` and `.gitignore` allowlists strip cleanly with zero leaks.
3. `npm --prefix web run lint && npm --prefix web run build` — Confirm TypeScript, oxlint, and Vite production build succeed.
4. `git status -sb` — Confirm only intended files (no `.agents/teamwork/` scratch artifacts) are tracked.
