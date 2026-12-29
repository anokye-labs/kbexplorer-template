# KBX Canvas Foundation

This extension is the self-contained Stage 1 reference implementation for Template 4. It is intentionally generic and is not coupled to the repo's current Issue DAG or the engine internals.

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

The shell uses native buttons and links for keyboard operation, visible focus indicators, live status announcements, and a narrow-viewport layout. When extending or forking this implementation, keep renderer variants aligned with its generic state/bridge invariants rather than coupling foundation state to Issue DAG or engine modules. This is a design constraint, not a public API for independently loaded extensions.

The Copilot host injects `@microsoft/copilot-sdk/extension` into extension processes.
Its `joinSession({ canvases: { definitions: [...] } })` contract was verified with
Copilot app build `1.0.126-4`, including canvas discovery and action invocation.
The separately installed `@github/copilot-sdk` dependency is not the host-injected
extension SDK and its `1.0.14` package does not export `@github/copilot-sdk/canvas`.
This extension requires a host that provides the canvas extension API; running its
entry point with plain Node and the repository's npm dependencies is not supported.

## Authoring status and current contract

This directory is a self-contained host extension and reference implementation,
not a published or workspace library. `extension.mjs` imports its implementation
through private relative paths and registers one fixed provider. There is no
public module entry point or variant-registration API. The file map below
describes the implementation to adapt in a local fork; it is **not** an API that
another extension can import.

Today, a separate extension can use this implementation as a reference and
maintain its own copy, but that is a fork: it does not receive foundation fixes
automatically. Do not import `.github/extensions/kbx-canvas-foundation/src/*`
from another extension and do not claim independent variants share this code.
If the future DAG must be a separately installed extension, establishing a
versioned, supported module boundary is a prerequisite implementation decision,
not a capability provided by this documentation.

The current state contract is deliberately small:

- Artifact identity and panel routing are separate: `artifactId` is durable;
  `instanceId` is panel-scoped and transient.
- State contains `items` (`id`, `title`, `description`, `status`, `url`),
  `links` (`id`, `label`, `href`), and top-level `metadata`.
- `normalizeItem()` emits only the listed item fields.
  `createFoundationState()` and `mergeState()` also rebuild a fixed top-level
  shape. Unknown item fields and unknown top-level fields are therefore not a
  supported way to persist variant data.
- `metadata` is an open object at the foundation boundary; the foundation does
  not define or validate domain-specific keys inside it. A variant must own and
  validate its metadata schema.
- The provider currently offers only `set_state`, `append_item`, `set_theme`,
  and `append_link`. It has no generic action-registration hook and the
  foundation defines no edge or issue semantics.

### Internal implementation map

| File | Responsibility when adapting this local implementation |
|---|---|
| `extension.mjs` | Host registration and wiring the single provider, bridge, and store. |
| `src/contracts.mjs` | Fixed foundation state shape, normalization, and the four generic action schemas. |
| `src/provider.mjs` | Fixed provider lifecycle and action dispatch. |
| `src/store.mjs` | Session-scoped persistence, core-state validation, and rehydration. |
| `src/http-server.mjs` | Loopback bridge, state reads, and SSE publication. |
| `src/renderer.mjs` | Accessible generic shell, theme/status handling, and item/link presentation. |
| `fixtures/` and tests | Durable examples and contract, reload, action, and rendering coverage. |

The current generic state has `items` (`id`, `title`, `description`, `status`,
`url`), `links` (`id`, `label`, `href`), and an open `metadata` object. It does
**not** define DAG edges or issue semantics. A graph variant must define and
validate its own versioned relationship data, persisted under the same durable
artifact identity; it must not make the foundation's item or action contract
issue-aware. The current generic normalization and mutation path rebuilds this
fixed top-level shape and drops unknown top-level fields. If a local fork uses
the generic `set_state` contract, keep variant data in a namespaced object under
`metadata` and validate/version it in the variant. A separately implemented
variant must own a persistence path that preserves its domain state.

For a new variant:

1. Choose whether it is a local fork or an independently implemented extension.
   The latter must own its provider, domain validation, persistence, bridge, and
   renderer unless a separately scoped foundation change first exposes a
   documented public adapter seam.
2. Define stable domain IDs, relationship direction, status meanings, metadata,
   and URL behavior. Version variant-specific persisted relationship data.
3. Validate variant actions and state before writing. Retain the same
   `artifactId`; never use a panel `instanceId` as a record key.
4. Publish successful changes through the bridge used by that variant so open
   panels receive live updates, and verify state rehydrates after reload.
5. Add focused contract and browser coverage for multiple panel instances,
   invalid input, persistence, links, keyboard access, and responsive layout.

Do not import the foundation's private `src/` modules or assume unknown item or
top-level fields survive its generic mutation path.

## Future DAG variant work item

**Title:** `Template 4 DAG variant: replace the coordinator issue DAG canvas`

This is a future implementation and migration task. The current foundation is
not the DAG replacement, and this documentation does not claim that migration
has happened. The repository contains no legacy Issue DAG source schema or
export, so extra legacy metadata keys cannot be named from this codebase. The
migration implementation must inventory them from its actual source before
cutover.

Acceptance criteria:

- Choose and document the ownership boundary before implementation: use a
  documented public foundation adapter if one exists, or keep the DAG provider,
  persistence, bridge, and renderer in the variant. Do not depend on private
  foundation imports. The chosen persistence path must preserve versioned
  relationship data across mutations and reloads.
- Identify the canonical legacy DAG source and capture its migration-input
  shape in a versioned fixture/schema before implementation. Record every
  source field's name, location, type, target field, conversion, or approved
  disposition. Include item IDs, titles, descriptions, statuses, URLs, edge
  endpoints, and every metadata key found in that source. Map generic fields
  to `items[].id`, `items[].title`, `items[].description`, `items[].status`, and
  `items[].url` as applicable; map relationships and other metadata to
  variant-owned, versioned data. Enumerate every source status value and its
  target. No field may be silently dropped.
- The new variant uses stable item IDs and a versioned, durable relationship
  model keyed to the existing `artifactId`; it persists prerequisite-to-dependent
  edges without changing the generic foundation contract. Validate the edge
  direction in variant-owned code.
- The foundation normalizes items to `id`, `title`, `description`, `status`,
  and `url`; do not rely on arbitrary per-item fields being preserved. Store
  other item metadata in the variant's versioned representation (or in a
  namespaced `metadata` object when using the generic state contract), keyed by
  stable item ID and validated by variant-owned code.
- Each edge has an unambiguous `prerequisite -> dependent` direction, is rendered
  clearly, and appears in open panels after SSE or equivalent live refresh.
- Items preserve the `blocked`, `active`, and `done` states, explicit safe URLs,
  and the complete metadata inventory from the legacy workflow.
- On reload, the same artifact rehydrates with every item, edge, status, URL,
  and metadata value intact; opening another panel does not create a duplicate
  artifact.
- Migration-parity checks compare the legacy and new DAG by stable item IDs,
  directed edge pairs, statuses, URLs, and every field in the source inventory.
  The checks report missing, extra, or changed records; they pass on the
  versioned fixture/schema and the documented live migration input.
- Keep the historical Issue DAG available as a comparison/reference until
  parity is verified; do not disable or remove it as part of the migration
  implementation.
- The variant supports keyboard focus and operation, safe explicit links, and
  responsive layout without pixel-based sizing.
- Domain behavior remains variant-owned; foundation contracts stay generic and
  decoupled from the coordinator's session/DAG shell and engine internals. If
  the variant is to share foundation code rather than fork it, the work item
  must first deliver and test a supported public module boundary; do not import
  the current private source files directly.

## Validation path

- Focused provider contract tests: `npm test -- --run tests/kbx-canvas-provider-contract.test.mjs`
- Unit tests: `npm test -- --run tests/kbx-canvas-foundation.test.mjs`
- Browser validation: `npx playwright test e2e/kbx-canvas-foundation.spec.ts --project=chromium --reporter=line`
- If Playwright cannot run in the environment, document the exact limitation and keep the test in the repo for CI.
