---
id: "handbook"
title: "Template Handbook"
emoji: "BookOpen"
cluster: guide
connections: []
---

The long version of the README: every feature, setting and design rule of the template, linked to the pages that explain it. New here? Begin with [Getting Started](wiki-getting-started).

The project draws inspiration from three systems: **Claws**, a structured knowledge-base browser designed for fast retrieval; **Mukaase**, a narrative-first reader that treats content as linked prose; and **Okoto walkthrough**, an interactive tutorial engine that guides learners through a topic graph step by step. kbexplorer synthesizes these ideas into a single tool — exploration, narrative reading, and guided walkthrough in one interface.

Everything runs client-side. Content is fetched at runtime from the [GitHub API](github-api) with no build step required for content changes. Deploy once, and the knowledge graph stays current with the repository it explores. For offline or CI workflows, [local mode](local-loader) uses a pre-built [manifest](manifest-generator) instead.

## Features

- **[Card grid overview](overview-view)** — topics grouped by cluster with [visual identity](visual-system) cards
- **[Constellation graph](graph-network)** — force-directed network visualization with [custom node rendering](node-renderer) and typed edges
- **[Reading view](reading-view)** — full markdown prose with inline links that navigate the graph
- **Persistent [HUD](hud)** — minimap, related-nodes panel, layer toggles, and reading tools visible across views
- **[Theme switching](theme-system)** — dark, light, and sepia modes with customizable fonts
- **[Keyboard navigation](keyboard-nav)** — full keyboard support for view switching and node traversal
- **Responsive design** — adapts from desktop to mobile via the [CSS style system](style-system)
- **Runtime content** — fetches from the [GitHub API client](github-api) with [localStorage caching](cache-system) (no rebuild needed)

## Content Modes

kbexplorer supports [two content modes](wiki-content-modes), configured by the presence of a `source.path` in `config.yaml`.

### Repo-aware (default)

When no content path is set, kbexplorer treats the target GitHub repository itself as the knowledge base. The [content pipeline](content-pipeline) fetches issues, pull requests, the README, and source files, then maps them into a graph. Issue labels become clusters; cross-references become [typed edges](typed-edges).

For a live example, explore this project's own [issues](https://github.com/anokye-labs/kbexplorer/issues) — each one becomes a navigable node in the graph.

### Authored

When `source.path` points to a directory of markdown files (e.g., `content/`), kbexplorer parses each file's YAML frontmatter to build a hand-curated knowledge base. The [content pipeline](content-pipeline) extracts [inline links](inline-link-extraction) from the markdown body to create graph edges automatically — frontmatter connections are supplementary.

## Visual Identity System

kbexplorer's [visual system](visual-system) provides four modes for presenting nodes. Each mode determines what asset type the [node renderer](node-renderer) draws across seven surfaces in the UI.

### Modes

| Mode | Assets | Best For |
|------|--------|----------|
| `sprites` | Character illustrations | Technical walkthroughs, branded docs |
| `heroes` | Full-bleed photography | Essays, narratives, editorial |
| `emoji` | Unicode emoji | Lightweight, text-focused |
| `none` | Text only | Minimal deployments |

### Surfaces

Visuals appear on these surfaces throughout the application:

| Surface | Description |
|---------|-------------|
| [Overview cards](overview-view) | Card thumbnails in the [card grid](overview-view) |
| [Graph nodes](graph-network) | Node icons in the [constellation](graph-network) view |
| [Reading header](reading-view) | Hero image or sprite at the top of a [reading view](reading-view) |
| [HUD](hud) minimap | Miniature node representations in the [HUD](hud) minimap |
| [HUD](hud) related | Thumbnails in the [related-nodes panel](hud) |
| [Loading screen](loading-error-screens) | Visual shown during initial content fetch |
| Page favicon | Dynamic favicon reflecting the active node |

A `fallback` mode activates when the primary mode's asset is missing for a given node (e.g., a node without a `sprite` field falls back to `emoji`).

## Configuration

kbexplorer loads a `config.yaml` from the target repository at runtime. See the [configuration reference](wiki-configuration) for full details. Place it at the root of the content path (or repo root for repo-aware mode).

```yaml
title: "My Knowledge Base"
subtitle: "An explorable guide"
author: "Your Name"
date: "2025"

source:
  owner: your-org
  repo: your-repo
  path: content          # omit for repo-aware mode
  branch: main

structuredContent:
  path: content-model    # optional; defaults to top-level content-model/

clusters:
  concept:
    name: Concepts
    color: "#4A9CC8"
  tutorial:
    name: Tutorials
    color: "#8CB050"
  reference:
    name: Reference
    color: "#E8A838"

visuals:
  mode: emoji            # sprites | heroes | emoji | none
  fallback: emoji
  hero:
    overlay: dark-gradient
    height: "300px"
    animation: reveal
  graph:
    nodeImages: true
    nodeSizeByConnections: true

theme:
  default: dark          # dark | light | sepia
  font:
    heading: "Instrument Serif"
    body: "General Sans"
    mono: "JetBrains Mono"

graph:
  physics: true
  layout: force-atlas-2  # force-atlas-2 | manual

features:
  hud: true
  minimap: true
  readingTools: true
  keyboardNav: true
  sparkAnimation: false
  search: true           # optional — unset means enabled; false hides the Ctrl-K palette

bluf:
  quote: "Knowledge is the path."
  duration: "5s"
```

## Content Authoring

In authored mode, each markdown file in the content directory becomes a node. The [content pipeline](content-pipeline) parses YAML frontmatter and extracts [inline links](inline-link-extraction) from the body to create graph edges automatically. Use frontmatter to define metadata:

```markdown
---
id: intro-to-graphs
title: Introduction to Graphs
emoji: "🕸️"
cluster: concept
image: assets/graphs-hero.jpg    # heroes mode
sprite: assets/graphs-sprite.png # sprites mode
parent: fundamentals
connections:
  - to: graph-traversal
    description: "prerequisite for"
  - to: adjacency-matrix
    description: "introduces"
---

# Introduction to Graphs

A graph is a set of **nodes** connected by **edges**...
```

### Frontmatter fields

| Field | Required | Description |
|-------|----------|-------------|
| `id` | Yes | Unique node identifier used in [inline links](inline-link-extraction) |
| `title` | Yes | Display title shown in the [reading view](reading-view) and [HUD](hud) |
| `emoji` | No | Fluent icon name or Unicode emoji for the [visual system](visual-system) |
| `cluster` | No | Cluster ID (must match a key in `config.yaml` [clusters](wiki-configuration)) |
| `image` | No | Hero image path for the [visual system](visual-system) heroes mode |
| `sprite` | No | Sprite illustration path for sprites mode |
| `parent` | No | Parent node ID for hierarchical grouping |
| `connections` | No | Supplementary `{ to, description }` edges (prefer [inline links](inline-link-extraction)) |
| `access` | No | Label-only access descriptor (`classification`, `visibility`, `labels`) — see [Access labels](#access-labels-minimal-render-gate) |

### Access labels (minimal render-gate)

Authored docs may declare a core-v0.3.0 `KBAccessLabel` in frontmatter:

```yaml
access:
  classification: restricted   # public | internal | confidential | restricted | unknown
  visibility: private          # public | internal | private
```

A node whose label marks it `restricted`, `confidential`, explicitly
`unknown`, or `visibility: private` is **withheld**: it is excluded from the
assembled graph (never rendered) and from client-side search. An absent label
means public — unlabeled nodes behave exactly as before.

**Honesty note — what is NOT enforced yet:** this is the minimal render-gate
only. Core's full access contract is not implemented: `AccessConfig.redactionBoundary`
is not read (the gate always withholds; `label-only` and `redact` modes are
unsupported), no redaction stubs are emitted (`commitRedactionStubs` is
ignored), edge-level `access` labels are not evaluated, and core's stricter
default-safe stance (withhold *unlabeled/unknown-classified* resources by
default) is deliberately relaxed to "absent label = public" for this template.
Labels also do not protect the underlying sources — anyone with repo read
access can read the files; the gate only keeps labeled nodes out of the
rendered graph and search index.

### Clusters

Clusters group nodes by topic. Define them in `config.yaml` with a display name and color. Nodes reference clusters by key in their `cluster` frontmatter field.

### Connections

Connections create edges between nodes. In repo-aware mode, the [content pipeline](content-pipeline) infers connections from issue cross-references and PR links as [typed edges](typed-edges). In authored mode, [inline links](inline-link-extraction) in the markdown body (`[text](target-id)`) are the primary way to create edges — the parser extracts them automatically. Frontmatter `connections:` are supplementary for relationships that can't be expressed inline.

## Using in another repo

Run init in the repository you want to explore:

```bash
npx @anokye-labs/kbx init
```

This adds the template to `.kbx/` as a submodule, installs agents and skills to `.github/agents/` and `.github/skills/`, runs an interactive config wizard, and sets up npm scripts.

### CLI commands

```bash
npx @anokye-labs/kbx init        # Setup: submodule + agents + skills + config
npx @anokye-labs/kbx generate    # Generate content from code analysis
npx @anokye-labs/kbx dev         # Start dev server (local mode)
npx @anokye-labs/kbx build       # Production build
npx @anokye-labs/kbx manifest    # Regenerate repo manifest
npx @anokye-labs/kbx update      # Pull latest template + refresh agents/skills
```

The `manifest` command runs the [manifest generator](manifest-generator) to pre-build a snapshot of the repo's content, issues, and file tree for [local mode](local-loader). The `generate` command uses the [catalogue transformer](catalogue-transformer) to convert AI-generated analysis into authored content nodes.

Or install it locally: `npm install -D @anokye-labs/kbx`. For more, see the [CLI documentation](https://github.com/anokye-labs/kbexplorer-cli).

## Deployment

The `github-pages.yml` workflow deploys this repository to **GitHub Pages**. Pull requests run its checks; a push to `main` also deploys.

The build is a static site, so any static host works. For Azure Static Web Apps, `staticwebapp.config.json` in the repo root rewrites all paths to `index.html`.

## Architecture

**The core data-pipeline / graph-domain implementation lives upstream, not in this repo.** Manifest generation, catalogue building, content derivation/enrichment, and graph validation/assessment are implemented in [`@anokye-labs/kbexplorer-engine`](https://github.com/anokye-labs/kbexplorer-engine) and invoked through the [`kbx`](https://github.com/anokye-labs/kbexplorer-cli) CLI (package `@anokye-labs/kbx`) — see the `prebuild`, `validate`, `validate:drift`, `assess`, `derive`, and `compare` scripts in `package.json`. The baseline UI lives in `packages/template-atlas/`; its `src/engine/*` files remain only **thin adapters/shims** over the Engine package (loaders, provider wiring, demo/type registration). `scripts/` holds presentation, build, and test tooling — never graph/catalogue logic.

The [application shell](app-shell) boots the UI and sets up routing. The [KB loader](kb-loader) hook fetches content — either from the [GitHub API client](github-api) at runtime or from a pre-built [manifest](manifest-generator) in [local mode](local-loader).

```
packages/template-atlas/src/
├── api/          GitHub API client with localStorage caching
├── engine/       Thin adapters/loaders over @anokye-labs/kbexplorer-engine
├── components/   HUD, NodeVisual, LoadingScreen, ErrorScreen
├── views/        OverviewView, GraphView, ReadingView
├── hooks/        useKnowledgeBase, useTheme, useKeyboardNav
├── styles/       CSS style system
└── types/        Core type definitions: KBNode, KBGraph, KBConfig

packages/
├── view-kit/             Published presentation primitives
├── template-contracts/   Shared template descriptor + boundary policy contract
├── template-atlas/       Repository Atlas baseline app, assets, and tests
├── template-brief/       Execution Briefing template workspace (`/brief`)
└── template-field-guide/ Guided Field Guide template workspace (`/field-guide`)
```

The three workspaces are independently buildable/testable and must stay presentation-only: no imports from another template's source, no copied Engine domain logic, and no DOM assumptions inside shared contracts. Atlas consumes the published KBX contracts documented in [`packages/template-atlas/README.md`](https://github.com/anokye-labs/kbexplorer-template/blob/main/packages/template-atlas/README.md); its host content and content model remain at the repository root to preserve current runtime paths.

**Data flow:** The [KB loader](kb-loader) fetches content via the [GitHub API client](github-api) with [localStorage caching](cache-system) → the [content pipeline](content-pipeline) normalizes it into `KBNode[]` using the [type system](type-system) → the [graph engine](graph-engine) computes [typed edges](typed-edges), clusters, and related nodes → the [overview grid](overview-view), [constellation graph](graph-network), and [reading view](reading-view) render the `KBGraph`.

**Graph intelligence:** The [graph engine](graph-engine) ranks connections by [edge weight](typed-edges) — structural edges like `contains` rank higher than inferred `mentions`. The [HUD](hud) uses this to show the most relevant [related nodes](hud) for whatever you're reading. [Inline links](inline-link-extraction) in authored content become first-class graph edges automatically.

**Rendering:** The [custom node renderer](node-renderer) draws 2,600+ Fluent UI icons on the HTML canvas. Each node's shape and color is determined by its cluster and the [visual system](visual-system). The [graph network factory](graph-network) handles physics simulation, neighborhood emphasis, and pan/zoom.

**Routing:** Hash-based routing via `react-router-dom` (`#/`, `#/graph`, `#/node/:id`). No server-side routing required.

**Key dependencies:**

| Package | Purpose |
|---------|---------|
| `react` / `react-dom` | UI framework (v19) |
| `react-router-dom` | Client-side routing |
| `vis-network` / `vis-data` | Graph visualization |
| `@octokit/rest` | GitHub API client |
| `gray-matter` | YAML frontmatter parsing |
| `marked` | Markdown → HTML rendering |
| `yaml` | Configuration file parsing |

## Roadmap

The [graph provider architecture](spec-providers-overview) is the next major evolution — replacing the current monolithic pipeline with pluggable providers for files, git, GitHub, and external services. Key specs:

- **[Node mapping](spec-node-mapping)** — how files become nodes, with configurable `nodemap.yaml`
- **[Graph store](spec-graph-store)** — SQLite-backed graph persistence with provider interface
- **[Views and projections](spec-views)** — filtered views, on-demand expansion, and external providers
- **[Multi-layer identity](multi-layer-identity)** — same entity recognized across providers

For supplying organizational data from an external pipeline, see the [Work-Graph Vocabulary](https://github.com/anokye-labs/kbexplorer-template/blob/main/docs/work-graph-vocabulary.md) and the [BYO People Feed contract](https://github.com/anokye-labs/kbexplorer-template/blob/main/docs/byo-people-feed.md) — the supported way to feed `person` descriptors (e.g. from a Microsoft Graph org snapshot) that pass validation and render in the bespoke person view.

The [link assessment](spec-link-assessment) tool already provides graph health analysis — orphan detection, broken references, coverage gaps.
