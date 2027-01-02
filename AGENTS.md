# Agents — kbexplorer-template

## Stack

React 19 + TypeScript + Vite 8, `@fluentui/react-components` v9, `vis-network` for graph canvas, hosted on Azure Static Web Apps. Content fetched from GitHub API at runtime.

Two TypeScript versions are installed on purpose. `@typescript/native` is TypeScript 7 and provides the `tsc` command. `typescript` is TypeScript 6, which `typescript-eslint` and `tests/workspace-boundary.test.ts` still need. Both packages include a `tsc`, and npm picks one by package name, so keep the name `@typescript/native`.

## Critical Rules

### No Pixels for Sizing

**Never use pixel values for layout dimensions.** Use viewport units (`vw`, `vh`), percentages, or Fluent tokens. Pixels don't scale across screen sizes. This applies to sidebar widths, content widths, padding, and any user-facing dimension. Borders (`1px solid`) are the only exception.

### Cache Versioning

**Bump `CACHE_VERSION` in `packages/template-atlas/src/api/github.ts` whenever you change:**
- The shape or encoding of cached data (issues, README, tree)
- localStorage key names or value formats (e.g. sidebar width units)
- Content parsing logic that changes what nodes/edges are produced
- Any setting stored in localStorage (`kbe-*` keys)

Failing to bump the version means users with old cached data get broken renders that only clear with manual "Clear site data." This is a silent, hard-to-diagnose failure.

### Verify with Playwright Before Declaring Done

Always test with `playwright-cli` before telling the user something works. Test the **actual user flow**, not a clean-state shortcut:
- If the feature involves dock switching, test switching FROM the default state
- If data is cached, test with cached data present
- If a setting is persisted, test with that setting pre-set in localStorage
- Screenshot and check pixel counts on canvas elements

### Vite HMR is Unreliable

After structural changes (new files, moved exports, changed module boundaries), HMR frequently serves stale code. When behavior doesn't match expectations:
1. Kill the Vite process
2. Delete `node_modules/.vite`
3. Restart `npx vite`

The `$RefreshReg$ is not defined` error always means stale cache.

## Architecture Notes

### Thin Template, Fat Engine

The core data-pipeline / graph-domain **implementation** — manifest generation, catalogue building, content derivation/enrichment, and graph validation/assessment — lives upstream in **`@anokye-labs/kbexplorer-engine`** and is invoked through the **`kbx`** CLI (`@anokye-labs/kbx`) — see `npm run prebuild` / `validate` / `validate:drift` / `assess` / `derive` / `compare` in `package.json`. This repo does not reimplement any of that logic; `packages/template-atlas/src/engine/*` holds only **thin adapters/shims** over the engine package — loaders (`local-loader.ts`, `remote-loader.ts`), provider wiring, and demo/type registration — not the underlying algorithms. `scripts/` holds only presentation, build, and test tooling: icon manifest generation, the Vite build wrapper, visual-regression capture/audit/verify, the runtime-graph black-box audit, and dev/test harnesses (DTU exploration, smoke tests, probes). If a task looks like it needs new graph/catalogue/manifest logic (not just wiring), it belongs upstream in the engine, not here.

### Single Canvas Principle

The HUD minimap uses one `<canvas ref={canvasRef}>` per dock orientation (vertical vs horizontal), rendered inside a shared wrapper. The `drawMinimap` function reads `canvasRef.current` — if the canvas unmounts and remounts (e.g. dock switch), the ref updates and the draw effect re-fires via `dock` in the dependency array.

### Graph Positions

`computeGraphPositions()` creates a hidden off-screen vis-network to compute force-directed layout, then calls back with a position map. Positions are stored in React state (`minimapPositions`) so that `drawMinimap` (via `useCallback` deps) re-creates when positions arrive.

### Content Modes

- **repo-aware** (default): Issues, README, directories from GitHub API. README auto-links to nodes it mentions by keyword/reference.
- **authored**: Markdown files with YAML frontmatter from a content directory.

### Themes

Three **built-in base modes** ship in code and are applied via `FluentProvider` (see `BUILTIN_MODES` / `BUILTIN_THEME_MAP` in `packages/template-atlas/src/hooks/useTheme.ts`): dark (`webDarkTheme`), light (`webLightTheme`), and sepia (custom `createLightTheme` with an amber brand ramp). The names `dark`/`light`/`sepia` are reserved.

On top of those, the self-repo's content config adds **named theme variants** (features F2 / F5) that derive from a `base` (dark/light) plus a `brand` seed and/or explicit `tokens`, and join the `t`-key cycle (`modesForMap` lists built-ins first, then named themes):
- `ocean` (plus `rose`, `midnight`) — declared inline in `content/config.yaml` under `theme.themes`. `ocean` is then field-merged by the external file below (demonstrating F5 override precedence).
- `forest` and `sandstone` — introduced only by `content/themes/extra-themes.yaml`, referenced via `theme.themesFile` (F5 / T5.1) and fetched at runtime.

Because these named themes are part of the shipped config, the review / visual-regression surfaces (`scripts/review-surfaces.json`) deliberately cycle **dark / light / sepia / ocean** — the three built-ins plus the `ocean` named theme — so the captured baselines exercise the F2/F5 named-theme path, not just the built-in modes.

## Quality Bar

The required `test` check (`.github/workflows/github-pages.yml`) gates every PR. Before pushing, all of these must pass:

- `npx kbx manifest` (generates the root `src/generated/repo-manifest.json`, copied into `packages/template-atlas/src/generated/` for builds)
- `npx tsc -b`
- `npm run lint`
- `npm run coverage` (unit tests with enforced thresholds)
- `npm run build`
- `npx playwright test --project=chromium`

Coverage floors live in `vitest.config.ts`: statements 45, branches 39, functions 39, lines 46, over `packages/*/src/`. `packages/template-atlas/src/theme/color.ts`, `packages/template-atlas/src/landing/resolveLanding.ts`, `packages/template-atlas/src/representation/registry.ts` and `packages/template-atlas/src/engine/providers/rich-markdown/shims/path.ts` are held at 100%.

- Never lower a threshold. Raise it when coverage rises.
- No coverage-ignore comments.
- Behavior changes start with a failing test that names the behavior.

## Validation Strategy
This project uses a Digital Twin Universe (DTU) for integration testing.
Before building or evolving any feature that touches an external service, read `DTU.md`.

## Content Derivation
The content in `content/` is machine-derived from the repo's systems of record.
For the full evaluation pipeline (worktree experiment, quality assessment, comparison), read [`DERIVATION.md`](DERIVATION.md).

## GitHub & Work-Item Conventions

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the full contributor workflow (issue types, branch protection). The conventions below are the subset that matters most for an agent working across this repo and its sibling repos:

**GitHub interaction (tool-agnostic).** Interact with GitHub through whatever capability your runtime provides — `gh` CLI, REST/GraphQL, or an MCP server. No specific coding agent or tool is assumed; GraphQL-level capability is needed for issue types, sub-issues, and blocked-by relationships.

**Which issues a merge may close.** Use `closes #X` only for a Task or Bug that the pull request finishes. Use `refs #X` for everything else. A Feature or Epic never closes from a merge, so never put a closing keyword in front of one.

**What closes each level.**
- **Micro-task:** a session that did not do the work accepts the result. Micro-tasks are not GitHub issues.
- **Task or Bug:** its pull requests are independently reviewed and merged, and its acceptance criteria are met. It does not wait for a release or deployment.
- **Feature:** an agent session that did not write the code checks the released or live result against the Feature's acceptance criteria, then posts the evidence on the Feature and closes it. The repository owner can overrule. A problem found in the live result becomes a new Bug under the Feature, and the Feature stays open.
- **Epic:** its Features are accepted and its stated outcome is met.

**Every new Feature needs at least one Task before work starts,** so that a merge closes the Task and not the Feature.

**Independent review.** A different agent session from the one that wrote the change reviews every pull request before it merges. The reviewer posts a comment on the pull request that names the commit reviewed, what was checked and the verdict. A new commit needs a new verdict. Agents may share one GitHub account, so an approval from that account does not show independence by itself.

**Before starting an issue,** verify its blocked-by dependencies are resolved. If it is blocked, comment and stop.

**Workback scheduling.** Model programs as Epic → Feature → Task using native sub-issues. Sequence in waves: independent items dispatch together; dependent items queue behind blocked-by edges; a parent cannot complete before its children, and a Feature also needs acceptance. See `.agents/skills/wbs-builder/` for the operational mechanics.

**Commits.** Conventional Commits (`type(scope): description`), atomic. Never commit directly to the default branch; never force-push.

**Branch protection: check, don't assume.** Claims in this file about approval counts or required checks may be stale — verify the repo's live settings before relying on them.

## Skills

Repo-local skills live under `.agents/skills/`.

- **wbs-builder** ([`.agents/skills/wbs-builder/SKILL.md`](.agents/skills/wbs-builder/SKILL.md)) — when asked to plan a program in GitHub (e.g. "create a WBS", "break this epic into issues", "scaffold the Epic → Feature → Task hierarchy"), use this skill to materialize real GitHub issues with native issue **types**, parent/child **sub-issues**, and **blocked-by** dependency edges via the GraphQL API, before any implementation begins. It ships a resumable runner (`scripts/create-wbs.mjs`) and an authoring guide (`references/wbs-authoring.md`). **Issue-type IDs are org-scoped — the runner discovers repo and type IDs at runtime by name and never assumes another org's IDs.**
