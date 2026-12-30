# Template authoring, compatibility, release, and rollback

This guide is for creating a fourth presentation or reviewing an existing one
against the public KBX boundary. It describes published contracts and immutable
version pins; it does not expose repository-internal implementation details.

## Ownership boundary

The template is a presentation layer. It consumes graph data and presentation
contracts; it does not own graph-domain algorithms.

| Area | Public contract |
|---|---|
| Graph/config types | `@anokye-labs/kbexplorer-core` |
| Engine loading | `@anokye-labs/kbexplorer-engine/browser` |
| Presentation primitives | `@anokye-labs/kbexplorer-view-kit` |
| Template metadata | `@anokye-labs/kbexplorer-template-contracts` (workspace package) |
| Graph generation and validation | `@anokye-labs/kbx` and `@anokye-labs/kbexplorer-engine` |

Allowed presentation dependencies:

- Import graph/config types from `@anokye-labs/kbexplorer-core`.
- Import the Engine browser entry point from
  `@anokye-labs/kbexplorer-engine/browser`.
- Import view primitives and the provider render contract from
  `@anokye-labs/kbexplorer-view-kit`.
- Import shared template descriptors and boundary policy from the repository
  workspace package `@anokye-labs/kbexplorer-template-contracts`.
- Load graph data through the public Engine browser entry point or receive a
  public `KBGraph` fixture for component tests.

Forbidden dependencies:

- Template implementations must not import another template's `src/`.
- A template must not import `src/engine/*`, `src/representation/targets/*`, or
  other repository-internal modules.
- A template must not import DOM globals or `import.meta.env` into shared
  contracts. Browser environment wiring belongs in the template's application
  entry point.
- A template must not copy or reimplement Engine transforms, providers,
  manifest generation, graph assembly, or graph validation.

## Workspace conventions

Each template is an npm workspace with its own package metadata, TypeScript
project, Vite entry, unit tests, and optional Playwright entry. Existing
examples are:

- `packages/template-atlas`
- `packages/template-brief`
- `packages/template-field-guide`

A fourth workspace should follow the same shape:

```text
packages/template-example/
├── package.json
├── tsconfig.json
├── vite.config.ts
├── src/
│   ├── App.tsx
│   ├── main.tsx
│   └── template.ts
└── test/
    ├── template.test.ts
    └── presentation-boundary.test.ts
```

Keep root scripts for build and test discoverable, and keep workspace names
scoped to `@anokye-labs/kbexplorer-template-*`. Do not put graph-domain logic in
the workspace.

## Allowed sharing

Shared code may be published or placed in:

- `packages/template-contracts` for repository-workspace template descriptors
  and policy.
- `packages/view-kit` for React/Fluent presentation primitives.
- `@anokye-labs/kbexplorer-core` for pure graph/config contracts.

Presentation code may be copied as an implementation example only if it remains
self-contained and uses public packages. Data acquisition and graph semantics
must continue to come from Engine.

## Minimal fourth-scaffold walkthrough

This walkthrough assumes Node.js 22.12 or newer and npm dependencies already
installed.

1. Create the workspace and add a package descriptor.

   ```json
   {
     "name": "@anokye-labs/kbexplorer-template-example",
     "private": true,
     "type": "module",
     "scripts": {
       "build": "tsc --project tsconfig.json --noEmit && vite build --config vite.config.ts",
       "dev": "vite --config vite.config.ts",
       "test": "vitest run --config vitest.config.ts"
     },
     "dependencies": {
       "@anokye-labs/kbexplorer-core": "^0.6.0",
       "@anokye-labs/kbexplorer-engine": "^0.2.0",
       "@anokye-labs/kbexplorer-template-contracts": "*",
       "@anokye-labs/kbexplorer-view-kit": "*",
       "react": "^19.2.5",
       "react-dom": "^19.2.5"
     },
     "devDependencies": {
       "@types/react": "^19.2.17",
       "@types/react-dom": "^19.2.3",
       "@vitejs/plugin-react": "^6.0.3",
       "typescript": "~6.0.2",
       "vite": "^8.4.6",
       "vitest": "^5.1.2"
     }
   }
   ```

   Add the workspace through the root `workspaces: ["packages/*"]` convention;
   no root package change is required for npm to discover a new `packages/*`
   workspace.

2. Add a descriptor using the public contracts package.

   ```ts
   import type { TemplateDescriptor } from
     '@anokye-labs/kbexplorer-template-contracts';

   export const templateDescriptor: TemplateDescriptor = {
     key: 'atlas',
     route: '/example',
     title: 'Example Presentation',
     summary: 'A clean-room presentation scaffold.',
   };
   ```

   `TemplateDescriptor.key` is currently limited to `atlas`, `brief`, and
   `field-guide`; the example should therefore use an existing key for routing
   fixtures until the published contracts gain a fourth key. Do not edit core
   types solely to work around a contract boundary.

3. Build the presentation from public graph data.

   ```ts
   import type { KBGraph } from '@anokye-labs/kbexplorer-core';

   export function App({ graph }: { graph: KBGraph }) {
     return <main>{graph.nodes.map(node => <p key={node.id}>{node.title}</p>)}</main>;
   }
   ```

   For browser loading, use the published Engine browser entry point and keep
   data acquisition in the application entry point. Do not add imports from
   `src/engine` or Engine package internals.

4. Add a presentation-boundary test that rejects internal imports and sibling
   template sources. The current contract test in
   `packages/template-brief/test/presentation-boundary.test.ts` is the reference
   shape.

5. Validate the scaffold independently.

   ```sh
   npm install
   npm run test --workspace @anokye-labs/kbexplorer-template-example
   npm run build --workspace @anokye-labs/kbexplorer-template-example
   ```

   Before accepting the scaffold, also run the repository-level manifest, graph,
   build, lint, and visual gates listed in `AGENTS.md`. Playwright acceptance
   must use the actual route and persisted state, not a clean-state shortcut.

## Compatibility and pinning

Compatibility is versioned at the package and template-tag level:

- Pin the template vendoring checkout to an immutable `vX.Y.Z` tag, not `main`.
- Use a released KBX/Engine/Core package range that has been verified by the
  compatibility matrix.
- Rebuild and test after changing either package pins or template tags.
- Keep package lockfiles committed for reproducible installs.

The authoritative template-to-CLI matrix is
[`docs/compatibility.md`](compatibility.md). The matrix is descriptive of verified
facts only. Browser, accessibility, visual, responsive, and performance gates
for all template presentations remain tracked under issue #560.

## Releasing a template

Releases are maintainer actions. Do not publish packages or create a release
administratively as part of template authoring.

Before a release:

1. Update `package.json` and relevant matrix/CHANGELOG entries together.
2. Run manifest, typecheck, lint, coverage, build, and Playwright checks.
3. Record which template gates are actually verified and which are pending.
4. Merge the version-bump documentation to `main`.
5. After merge, create and push an immutable tag and matching GitHub Release.

An npm package publication is separate from a GitHub template tag. This guide
does not authorize package publishing.

## Independent rollback

Rollback must be possible without reverting unrelated commits and must not
depend on the latest `main` state.

For a host repo that vendors the template as a submodule:

```sh
git -C .kbexplorer fetch --tags
git -C .kbexplorer checkout v0.4.2
git add .kbexplorer
git commit -m "chore: roll back kbexplorer-template to v0.4.2"
```

For CLI bootstrap, re-run initialization or update the vendored ref to a matrix
row that was already verified:

```sh
npx @anokye-labs/kbexplorer init --ref v0.4.2
```

For a workspace-local template package, roll back by restoring the lockfile,
package range, and template-tag pin together, then run:

```sh
npm install
npm run validate
npm run build
npm run lint
npm run coverage
```

After rollback, verify:

- the deployed route opens without stale cached graph data;
- `kbexplorer doctor` reports the template as tag-pinned;
- graph validation and build gates pass;
- the cache `CACHE_VERSION` is compatible with the rolled-back data shape.

The independent rollback procedure is documented, but **final rollback
acceptance is pending #560 and any other implementation gates that have not
yet been run**. Do not describe this procedure as fully gate-verified until the
dependent evidence exists.
