---
id: "wiki-configuration"
title: "Configuration Guide"
emoji: "Options"
cluster: guide
derived: true
connections: []
---

All configurable aspects of kbexplorer.

## Theme Configuration

The [theme system](theme-system) offers dark (default), light, and sepia. Users switch via `t` [keyboard shortcut](keyboard-nav) or UI toggle. Persists in localStorage under `kbe-theme`.

## Cluster Configuration

Defined in `content/config.yaml`, clusters determine grouping in the [overview view](overview-view) and coloring in the [graph network](graph-network):

```yaml
clusters:
  engine:
    name: "Engine"
    color: "#4A9CC8"
    description: "Core graph computation"
```

The [parser](parser)'s `extractClusters()` uses these. Auto-generated clusters receive computed hues.

## Content Source Configuration

The [content pipeline](content-pipeline) supports two modes: **Authored** (markdown with frontmatter) and **Repo-aware** (live data from [GitHub API](github-api)). The [KB loader](kb-loader) routes between modes. See [Content Modes](wiki-content-modes).

Structured descriptors are configured separately from authored markdown:

```yaml
structuredContent:
  path: content-model
```

The path is repo-relative and defaults to top-level `content-model/`. Local manifest generation and remote/runtime loading both use this value.

Atlas can opt into Engine path mappings when files have moved but their graph
identities must remain stable. Each mapping translates a physical repository
path prefix (`from`) to its logical prefix (`to`); source links continue to use
physical paths. Both local and remote loading use the same mappings, and
conflicting logical paths are rejected. The one exception is a mapping onto
`public`: when the repository has its own `public/` overlay, that mapping is
skipped and the mapped assets keep their physical identities. Repositories
without this setting are not remapped.

```yaml
pathMappings:
  - from: packages/template-atlas/src
    to: src
```

## HUD Configuration

The [HUD](hud) dock position and layer toggle states persist in localStorage. Minimap adapts to dock orientation.

## Cache Configuration

The [cache system](cache-system) uses 5-minute TTL and version-stamped keys. Bump `CACHE_VERSION` when changing data shapes. The [design decisions](design-decisions) node covers rationale.
