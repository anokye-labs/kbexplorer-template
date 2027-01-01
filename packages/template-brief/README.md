# Execution Briefing

The `/brief` workspace is the decision-focused presentation for the shared `KBGraph` contract. It prioritizes explicit blocking relationships, groups source status, and keeps each signal one selection away from its connected evidence. The visual and interaction direction is defined in [`docs/web-template-experience-briefs.md`](../../docs/web-template-experience-briefs.md).

## Local checks

```sh
npm run build --workspace @anokye-labs/kbexplorer-template-brief
npm run test --workspace @anokye-labs/kbexplorer-template-brief
npm run test:e2e --workspace @anokye-labs/kbexplorer-template-brief
```

`App` accepts the public `KBGraph` type along with `loading`, `ready`, or `error` state, so the presentation can be tested independently from data acquisition. The unit suite uses a deterministic contract fixture.

## Engine loading integration

Brief builds a graph from `src/generated/repo-manifest.json` using the public Engine `ManifestSource` and `loadKnowledgeBase` APIs. Generate an augmented manifest before a production build to include GitHub work items, as with Atlas. When no manifest exists, the build generates a local filesystem snapshot instead. Set `VITE_KB_HOST_ROOT` to use a host repository's manifest and content. The graph is bundled as a lazy-loaded asset; visitors make no GitHub API requests and the snapshot changes only on rebuild. Test-mode builds use the checked-in GitHub twin fixture for work items.

For installed hosts, Brief also checks `.kbx/src/generated/repo-manifest.json`, where `kbx manifest` writes its output. If both manifests exist, the host-root manifest takes precedence.

For filesystem snapshots, configuration is read from the selected content directory (default `content`, configurable with `VITE_KB_PATH`) or the repository root. A configured `source.path` selects the authored content directory.

Configured path mappings apply during filesystem acquisition as well as graph loading. Relative provider modules resolve from the host repository root.

The header displays the configured source identity, falling back to manifest metadata for omitted fields. If neither provides a complete identity, it shows no repository name. Test-mode builds use a distinct fixture identity to exercise this path.
