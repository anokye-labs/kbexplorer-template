# KBX Canvas Foundation

This extension is the reusable Stage 1 foundation for Template 4. It is intentionally generic and is not coupled to the repo's current Issue DAG or the engine internals.

## Architecture

- `extension.mjs` — entry point that registers the canvas using the host-provided `@microsoft/copilot-sdk/extension` `createCanvas` / `joinSession` API.
- `src/contracts.mjs` — durable artifact contract and state normalization helpers. The `artifactId` is the durable identity; `instanceId` stays panel-scoped and transient.
- `src/provider.mjs` — action metadata and canvas-provider behavior, including schema validation and rehydration rules.
- `src/store.mjs` — per-session artifact persistence using the host's session workspace, with atomic replacement before publishing updates.
- `src/http-server.mjs` — local bridge bound to `127.0.0.1` on an ephemeral port. It exposes the HTML renderer and SSE state feed.
- `src/renderer.mjs` — HTML/CSS/JS shell for generic canvas rendering, theme support, empty/loading/error states, and safe link handling.
- `fixtures/example-kbx-state.mjs` — sample seed state for tests and future variant authoring.

## State and rendering

The versioned state contract is keyed by `artifactId`; panel `instanceId` values are only used to route actions and never create a second copy of an artifact. State is stored under the host-provided session workspace's `files/kbx-canvas-foundation` directory and rehydrates after an extension restart in the same session. Different sessions have separate stores. The SDK's `session.workspacePath` is preferred; when absent, the extension asks `session.rpc.workspaces.getWorkspace()` for its documented local path. A host without an accessible local session workspace reports an error instead of silently falling back to volatile state. Corrupt or unsupported persisted state is also reported rather than overwritten.

`status` selects the loading, ready, empty, or error presentation, and the optional `message` supplies accessible status text. Each mutation advances a durable per-artifact revision; the renderer rejects older snapshots from the bridge and its SSE stream, even when responses arrive out of order. Existing version-2 artifacts without a revision start at zero. Corrupt artifacts are reported when requested and never overwritten; other artifacts remain available.

The loopback bridge issues a new random capability on each extension start. The host-provided canvas URL carries it, and the renderer uses it for state requests and the event stream. Treat that URL as a secret; responses disable caching and referrers. Mutations also require the exact loopback Host and Origin plus `application/json`, so browser-simple cross-origin requests cannot update state. SDK actions remain in-process and do not use the HTTP endpoint. Direct HTTP clients must supply the capability in `x-kbx-canvas-token` and send the bridge's exact origin on POST.

The canvas authoring contract documents host CSS theme variables including `--background-color-default`, `--text-color-default`, `--text-color-muted`, `--border-color-default`, `--color-focus-outline`, and `--font-sans`, as well as mirrored root/body theme attributes. The renderer reads the effective body variables, including those inherited from the root, and responds to theme updates without reloading. When both host foreground and background are present, host colors apply and the theme button is disabled. Otherwise the persisted dark, light, sepia, and ocean palettes remain available as complete fallbacks.

Synthetic browser tests do not establish whether a real host injects these variables. Validate embedded injection, visual appearance, and keyboard operation in the target host; the absence of an SDK theme callback does not establish whether CSS injection occurs. Agent-run checks did not directly observe the embedded canvas.

The shell uses native buttons and links for keyboard operation, visible focus indicators, live status announcements, and a narrow-viewport layout. Keep future renderer variants on this shared state/bridge contract rather than coupling them to Issue DAG or engine modules.

The Copilot host injects `@microsoft/copilot-sdk/extension` into extension processes.
Its `joinSession({ canvases: { definitions: [...] } })` contract was verified with
Copilot app build `1.0.126-4`, including canvas discovery and action invocation.
The separately installed `@github/copilot-sdk` dependency is not the host-injected
extension SDK and its `1.0.14` package does not export `@github/copilot-sdk/canvas`.
This extension requires a host that provides the canvas extension API; running its
entry point with plain Node and the repository's npm dependencies is not supported.

## Reusable authoring contract

The foundation owns artifact lifecycle and the generic canvas shell; a derived
variant owns its domain model and presentation. Keep these boundaries when
adding a variant:

| Foundation contract (reuse) | Variant contract (define separately) |
|---|---|
| `artifactId` is the durable identity; panel `instanceId` is transient routing state. | Domain entities, relationships, and their meaning. |
| Per-session persistence, schema/version checks, revisions, and rehydration. | Variant-specific fields, migration rules, and validation. |
| Schema-validated provider actions and state publication to the bridge. | Actions and controls that operate on the variant's domain model. |
| Loopback bridge, SSE updates, theme/status handling, and accessible shell. | The graph layout, edge rendering, filters, and other domain presentation. |

The current generic state has `items` (`id`, `title`, `description`, `status`,
`url`), `links` (`id`, `label`, `href`), and an open `metadata` object. It does
**not** define DAG edges or issue semantics. A graph variant must define and
validate its own versioned relationship data, persisted under the same durable
artifact identity; it must not make the foundation's item or action contract
issue-aware.

### Extension map and authoring sequence

| File | Reuse or extend |
|---|---|
| `extension.mjs` | Entry point and host canvas registration. |
| `src/contracts.mjs` | Shared normalization, state version/revision, and generic action schemas. Put domain validation in the variant contract, not here. |
| `src/provider.mjs` | Provider lifecycle and action dispatch. Add variant actions in the variant provider and validate before mutation. |
| `src/store.mjs` | Session-scoped durable storage and rehydration. Keep artifact identity and corruption/error behavior intact. |
| `src/http-server.mjs` | Loopback bridge, state reads, and SSE publication. Reuse rather than create a parallel refresh channel. |
| `src/renderer.mjs` | Shared accessible shell and generic item/link presentation. A variant may supply its own domain view without changing persistence semantics. |
| `fixtures/` and tests | Seed durable examples and prove contract, reload, action, and rendering behavior. |

For a new variant:

1. Keep the foundation independent; put domain-specific provider, schema, and
   renderer behavior in the variant.
2. Define stable domain IDs, relationship direction, status meanings, metadata,
   and URL behavior. Version any variant-specific persisted relationship data.
3. Validate variant actions and state before writing. Retain the same
   `artifactId`; never use a panel `instanceId` as a record key.
4. Publish successful changes through the shared bridge so open panels receive
   live updates, and verify state rehydrates after reload.
5. Add focused contract and browser coverage for multiple panel instances,
   invalid input, persistence, links, keyboard access, and responsive layout.

Do not reach into the foundation's private `src/` files through relative imports
from another extension. If a separate extension cannot consume a shared seam
through its supported module boundary, establish that boundary explicitly
instead of coupling the variant to implementation details.

## Future DAG variant work item

**Title:** `Template 4 DAG variant: replace the coordinator issue DAG canvas`

This is a future implementation and migration task. The current foundation is
not the DAG replacement, and this documentation does not claim that migration
has happened.

Acceptance criteria:

- The new variant uses stable item IDs and a versioned, durable relationship
  model keyed to the existing `artifactId`; it persists prerequisite-to-dependent
  edges without changing the generic foundation contract.
- Each edge has an unambiguous `prerequisite -> dependent` direction, is rendered
  clearly, and appears in open panels after SSE or equivalent live refresh.
- Items preserve the `blocked`, `active`, and `done` states, explicit safe URLs,
  and the metadata needed by the current Issue DAG workflow.
- On reload, the same artifact rehydrates with every item, edge, status, URL,
  and metadata value intact; opening another panel does not create a duplicate
  artifact.
- Before cutover, migration-parity checks compare the legacy and new DAG by
  stable item IDs, directed edge pairs, statuses, URLs, and required metadata.
  The checks report missing, extra, or changed records; they must pass on a
  representative fixture and the live migration input.
- Keep the historical Issue DAG available as a comparison/reference until
  parity is verified; do not disable or remove it as part of the migration
  implementation.
- The variant supports keyboard focus and operation, safe explicit links, and
  responsive layout without pixel-based sizing.
- Domain behavior remains in the variant; the foundation stays reusable and
  decoupled from the coordinator's session/DAG shell and engine internals.

## Validation path

- Focused provider contract tests: `npm test -- --run tests/kbx-canvas-provider-contract.test.mjs`
- Unit tests: `npm test -- --run tests/kbx-canvas-foundation.test.mjs`
- Browser validation: `npx playwright test e2e/kbx-canvas-foundation.spec.ts --project=chromium --reporter=line`
- If Playwright cannot run in the environment, document the exact limitation and keep the test in the repo for CI.
