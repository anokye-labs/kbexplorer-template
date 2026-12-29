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

## Authoring a derived variant

1. Reuse the existing `artifactId`-based contract and keep durable data separate from panel `instanceId`.
2. Create a new variant provider that extends the generic action schema rather than importing engine internals.
3. Swap the renderer or presenter shell for the variant-specific graph, but keep the shared state model and SSE bridge.
4. Ensure every action is validated against JSON schema before mutating durable state.
5. Keep the variant generic enough to survive reloads, remounts, and multiple panel instances without data loss.

## Future DAG variant work item

Title: `Template 4 DAG variant: replace the coordinator issue DAG canvas`

Acceptance criteria:
- The variant reads and writes a durable artifact state keyed by stable item identifiers.
- `prerequisite -> dependent` edges are rendered clearly and update in real time via SSE or equivalent live refresh.
- Items expose `blocked`, `active`, and `done` states, with explicit URLs and metadata.
- The variant rehydrates the same durable state after reload without creating a second artifact or losing edges.
- The historical Issue DAG remains available as a reference while the new variant matches its migration semantics.
- The variant surfaces explicit safe links, keyboard focusability, and responsive layout without pixel sizing.
- The provider contract remains generic and decoupled from the current session DAC / issue DAG shell.

## Validation path

- Focused provider contract tests: `npm test -- --run tests/kbx-canvas-provider-contract.test.mjs`
- Unit tests: `npm test -- --run tests/kbx-canvas-foundation.test.mjs`
- Browser validation: `npx playwright test e2e/kbx-canvas-foundation.spec.ts --project=chromium --reporter=line`
- If Playwright cannot run in the environment, document the exact limitation and keep the test in the repo for CI.
