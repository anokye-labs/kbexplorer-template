# Changelog

All notable changes to **kbexplorer-template** are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Releases are cut as immutable git tags (`vX.Y.Z`) plus a matching GitHub Release.
Host repositories that vendor this template should **pin to a tag**, never track a
moving branch — see [`docs/compatibility.md`](docs/compatibility.md) for the
template ↔ kbexplorer CLI compatibility matrix and the pinning contract.

## [Unreleased]

### Security
- Raised the minimum versions of `vite` (8.4.6) and `sanitize-html` (2.19.0) so
  that an install without the lockfile can no longer resolve to releases with
  published advisories. The lockfile already installed unaffected versions.

### Changed
- Raised the minimum versions of `vitest` (5.1.2) and `@github/copilot-sdk`
  (1.0.34).

## [0.4.3] - 2026-12-29

### Security
- Updated the dev-only `semver` lockfile entries to 6.3.2 and 7.8.6 for
  [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6).
  On 2026-12-29, both the full and production-only npm audits reported zero
  vulnerabilities for this lockfile.
- Updated the v0.4.2 lockfile's React Router 7.18.0
  ([GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87))
  and Zod 4.6.5 ([GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5))
  to 7.18.5 and 4.6.7 respectively. Exploitability in the showcase has not
  been verified; hosts must update their pins to receive these fixes.

### Changed
- Updated Mermaid to 12 while preserving the previous classic/dagre rendering
  defaults, and refreshed other application and development dependencies.
- Aligned CI with the existing minimum Node.js version of 22.12.0.

## [0.4.2] - 2026-09-20

### Changed
- Published the registry-only KBX dependency set required for reproducible
  downstream template pins: `@anokye-labs/kbexplorer-core` `^0.6.0`,
  `@anokye-labs/kbexplorer-engine` `^0.1.1`,
  `@anokye-labs/kbexplorer-provider-rich-markdown` `^0.1.3`, and
  `@anokye-labs/kbx` `^0.2.1`. This supersedes the `v0.4.1` tag, which retained
  GitHub-hosted package dependencies and has no matching GitHub Release.

## 0.4.0

### Added
- **Bespoke Copilot canvas Representation** — the first release carrying the
  Copilot canvas surface, served over loopback by the kbexplorer CLI's
  canvas-server from the built template `dist/`.
  - **Embeddable headless canvas mount + inherit-host visual mode** (#441): a
    dedicated `canvas.html` entry that mounts the constellation as an embeddable
    surface (distinct from the full-page `index.html`), plus an `inherit-host`
    visual mode so the embed adopts the hosting surface's look.
  - **Copilot Representation target** (#442): registers the `copilot`
    Representation target so the CLI knows how to render the canvas.
  - **Anchor-first bespoke Copilot home view** (#443): an anchor-first home view
    tailored to the Copilot canvas.
  - **Host CSS-var → Fluent theme adapter + inherit-host mode** (#439): adapts
    host CSS variables into Fluent theme tokens so the embedded canvas inherits
    the host theme.
  - **Theme-driven constellation colors + nodeRenderer host bridge** (#437) and
    **constellation rendering polish** (#438): overlap, labels, edges, and
    legend refinements driven by the active theme.

## 0.3.0

### Added
- **Rich-Markdown rendering** (#427): a rich-Markdown document view that composes
  frontmatter facts (in the structured view), prose, and inline embedded blocks.
  - An open **block-renderer registry** (`src/views/rich-markdown/`), modeled on the
    viewer registry, that maps a block `kind` to a renderer. The inline-Mermaid path
    is reused as the one live renderer; `dot` / `ics` / `canvas` render from a
    **pre-built SVG**.
  - A **pre-built-SVG fallback contract**: any block that ships an `svg` renders it
    instead of a raw code dump, so a block never degrades to raw code when an SVG
    exists. This replaces the prior raw-code display in the prose diagram walk.
    The provider-supplied SVG is **untrusted**, so it is rendered as an inert
    `<img>` from a `data:image/svg+xml` URL (loaded in the browser's secure static
    mode — no scripts, event handlers, external fetches, or `<foreignObject>` HTML
    can execute), never parsed into the live DOM.
  - Consumes the provider shape `node.data.richMarkdown.blocks` (kbexplorer-cli#133).
  - A `?demo=richmd` seam injects a sample document so the view is viewable without
    a provider.
- **Authored rich-Markdown integration** (#431): authored docs now flow through
  ingestion into rich-Markdown nodes, so the #427 renderer fires on real content
  (not just the `?demo=richmd` sample).
  - New **`AuthoredRichMarkdownProvider`** runs the published package's **pure,
    browser-safe `./lib`** (`@anokye-labs/kbexplorer-provider-rich-markdown`
    `ingestRichMarkdown`) over the inline `authoredContent` the manifest carries —
    no filesystem. It adapts the package's block/node shape to the template's
    rendering contract (`{lang,content,contentHash,span}` → `{kind,source,hash,range}`,
    `data.richMarkdown` → `{frontmatter,blocks}`, body → parsed `content` HTML) and
    keeps the core `buildAddress` identity.
  - **Opt-in** via `display: rich-markdown` frontmatter (`isRichAuthoredMarkdown`).
    A shared predicate lets `AuthoredProvider` **skip** these docs, so each doc is
    owned by exactly one provider (no double-emit) and plain authored docs — incl.
    those that merely embed a Mermaid fence — are completely unchanged.
  - Browser shims for the package's `node:crypto` (sync SHA-256, byte-identical to
    Node) and `node:path` imports, aliased in `vite.config.ts` only (vitest keeps
    the real builtins). The package's filesystem `.` export is never bundled, so no
    `node:fs` enters the SPA.

### Changed
- Bumped `@anokye-labs/kbexplorer-core` to **`#v0.1.0`**.
- Added `@anokye-labs/kbexplorer-provider-rich-markdown` (`#v0.1.0`) as a dependency
  and registered `AuthoredRichMarkdownProvider` in the engine loader.
- `ProseContent` now upgrades non-Mermaid fenced blocks to their pre-built SVG when
  the node carries rich-Markdown blocks; ordinary code fences and the live-Mermaid
  path are unchanged.
- `validateSourceContent` accepts the full `NodeSourceFile['format']` union
  (incl. `'markdown'`) introduced by core v0.1.0.

## [0.2.0] - 2026-06-16

First versioned release since the initial `v0.1.0` tag (143 commits). This release
establishes reproducible **release pinning** for the template.

### Added
- `CHANGELOG.md` (this file) and a CLI ↔ template **compatibility matrix** at
  [`docs/compatibility.md`](docs/compatibility.md).
- Documented **pinning contract**: a host that vendors the template at an immutable
  tag (`vX.Y.Z`) is the supported, reproducible install. `kbexplorer doctor` treats a
  tag-pinned checkout as satisfied and does **not** emit the branch-tracking warning.
- Digital Twin Universe (DTU) exploratory-agent harness and visual-regression review
  gate (carried in since `v0.1.0`).

### Changed
- `package.json` / `package-lock.json` `version` bumped from the placeholder `0.0.0`
  to `0.2.0` so vendored installs report a real, resolvable release.
- Graph "sensemaking" passes: work nodes anchor to `repo-meta`, the work cluster folds,
  and visual density is tuned (see `src/api/github.ts` `CACHE_VERSION` history).

### Notes
- `v0.1.0` remains the initial template release tag; it is immutable and is **not**
  re-pointed. `0.2.0` supersedes it for new installs.

## [0.1.0] - 2026-04-09

### Added
- Initial template release: repo-aware and authored content modes, constellation
  graph, reading view, HUD/minimap, theme switching, and the agent-driven setup skill.

[Unreleased]: https://github.com/anokye-labs/kbexplorer-template/compare/v0.4.3...HEAD
[0.4.3]: https://github.com/anokye-labs/kbexplorer-template/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/anokye-labs/kbexplorer-template/compare/v0.4.1...v0.4.2
[0.2.0]: https://github.com/anokye-labs/kbexplorer-template/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/anokye-labs/kbexplorer-template/releases/tag/v0.1.0
