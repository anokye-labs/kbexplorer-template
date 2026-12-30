# Repository Atlas

Repository Atlas is the baseline KBX experience, moved into its own workspace without changing the existing repo-aware, graph, or reading behavior.

## Public KBX dependencies

| Package | Responsibility |
| --- | --- |
| `@anokye-labs/kbexplorer-core` | Shared graph, node, provider, and presentation contracts |
| `@anokye-labs/kbexplorer-engine` | Graph construction, source adapters, and domain behavior |
| `@anokye-labs/kbexplorer-provider-rich-markdown` | Rich Markdown provider integration |
| `@anokye-labs/kbexplorer-view-kit` | Published viewer and provider-view contracts |
| `@anokye-labs/kbx` (repository dev dependency) | Manifest generation and graph validation commands |

The monorepo-local `@anokye-labs/kbexplorer-template-contracts` dependency supplies only the Atlas descriptor metadata; it does not implement runtime graph behavior.

The app keeps its browser-facing wiring under `src/engine/`; those files are thin adapters or shims over the published Engine package. It does not copy graph or catalogue implementation logic. Host content and `content-model/` remain at the repository root so the current repo-aware/runtime paths and local manifest inputs do not change.

## Supported journeys

- **Repo overview:** arrive at the hub and identify the dominant issue clusters.
- **Graph traversal:** move from an issue to a related pull request, doc, or implementation file.
- **Reading continuity:** read a Markdown or issue node and continue to related nodes from the reader.

These build on the existing search, filters, keyboard navigation, graph, minimap, and reading views. The shared acceptance journey contract is documented in [`../../docs/web-template-experience-briefs.md`](../../docs/web-template-experience-briefs.md).

## Workspace commands

From the repository root:

```bash
npm run test --workspace @anokye-labs/kbexplorer-template-atlas
npm run build --workspace @anokye-labs/kbexplorer-template-atlas
```

Build output is written to this workspace's `dist/`.
