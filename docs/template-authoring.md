# Template authoring, compatibility, release, and rollback

This guide is for prototyping another presentation in this repository or
reviewing an existing one against the public KBX boundary. A distinct fourth
registered template is not yet supported by the current template contracts.
The scaffold below is a workspace-local prototype, not a standalone published
package or a completed fourth-template integration.

## Ownership boundary

The template is a presentation layer. It consumes graph data and presentation
contracts; it does not own graph-domain algorithms.

| Area | Contract |
|---|---|
| Graph/config types | `@anokye-labs/kbexplorer-core` |
| Engine loading | `@anokye-labs/kbexplorer-engine/browser` |
| Presentation primitives | `@anokye-labs/kbexplorer-view-kit` |
| Template metadata | `@anokye-labs/kbexplorer-template-contracts` (private workspace package, not a published API) |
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

A prototype workspace should follow the same shape:

```text
packages/template-example/
├── package.json
├── tsconfig.json
├── vite.config.ts
├── vitest.config.ts
├── index.html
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

## Workspace prototype walkthrough

This walkthrough assumes a checkout of this repository, Node.js 22.12 or newer,
and npm. It sketches a workspace-local prototype; use the existing template
workspaces as references for the remaining entry points, configuration, and
tests. It is not a standalone installation recipe: template-contracts is
private and npm resolves it through the root workspace, not a registry.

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

   The root `workspaces: ["packages/*"]` convention discovers a new
   `packages/*` workspace. Run `npm install` from the repository root to link
   the private contracts workspace and update the root lockfile. The dependency
   ranges above mirror current workspace conventions; they are not a verified
   compatibility matrix or reproducible without the resulting lockfile.

   Add `tsconfig.json`:

   ```json
   {
     "compilerOptions": {
       "target": "ES2023",
       "module": "ESNext",
       "moduleResolution": "bundler",
       "jsx": "react-jsx",
       "strict": true,
       "skipLibCheck": true,
       "paths": {
         "@anokye-labs/kbexplorer-template-contracts":
           ["../template-contracts/src/index.ts"]
       },
       "noEmit": true
     },
     "include": ["src/**/*.ts", "src/**/*.tsx", "test/**/*.ts"]
   }
   ```

   Add `vite.config.ts` and `index.html`:

   ```ts
   import { defineConfig } from 'vite';
   import react from '@vitejs/plugin-react';

   export default defineConfig({
     plugins: [react()],
     build: { outDir: 'dist', emptyOutDir: true },
   });
   ```

   ```html
   <!doctype html>
   <html lang="en">
     <head>
       <meta charset="UTF-8" />
       <meta name="viewport" content="width=device-width, initial-scale=1.0" />
       <title>Template example</title>
     </head>
     <body>
       <div id="root"></div>
       <script type="module" src="/src/main.tsx"></script>
     </body>
   </html>
   ```

2. Add a descriptor using the private workspace contracts package.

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
   `field-guide`. This example reuses `atlas` only as a local fixture; it is not
   a distinct identity and must not be registered alongside Atlas. Supporting
   a fourth registered template requires extending the workspace contract and
   its consumers and tests before registration. Do not edit core types solely
   to work around this boundary.

   As in `packages/template-brief/tsconfig.json`, map the contracts package to
   `../template-contracts/src/index.ts` in the workspace's TypeScript `paths`
   so its types resolve without relying on a prebuilt `dist`.

   Add `src/template.ts`, `src/App.tsx`, and `src/main.tsx`:

   ```ts
   // src/template.ts
   import type { TemplateDescriptor } from
     '@anokye-labs/kbexplorer-template-contracts';

   export const templateDescriptor: TemplateDescriptor = {
     key: 'atlas',
     route: '/example',
     title: 'Example Presentation',
     summary: 'A clean-room presentation scaffold.',
   };
   ```

   ```tsx
   // src/App.tsx
   import type { KBGraph } from '@anokye-labs/kbexplorer-core';
   import { templateDescriptor } from './template';

   export function App({ graph }: { graph: KBGraph }) {
     return (
       <main>
         <h1>{templateDescriptor.title}</h1>
         {graph.nodes.map(node => <p key={node.id}>{node.title}</p>)}
       </main>
     );
   }
   ```

   ```tsx
   // src/main.tsx
   import { StrictMode } from 'react';
   import { createRoot } from 'react-dom/client';
   import type { KBGraph } from '@anokye-labs/kbexplorer-core';
   import { App } from './App';

   const graph: KBGraph = {
     nodes: [],
     edges: [],
     clusters: [],
     related: {},
   };

   createRoot(document.getElementById('root')!).render(
     <StrictMode>
       <App graph={graph} />
     </StrictMode>,
   );
   ```

3. Build the presentation from public graph data.

   For browser loading, use the published Engine browser entry point and keep
   data acquisition in the application entry point. Do not add imports from
   `src/engine` or Engine package internals.

4. Add `vitest.config.ts` for the test command above:

   ```ts
   import { defineConfig } from 'vitest/config';

   export default defineConfig({
     test: {
       environment: 'node',
       include: ['test/**/*.test.ts'],
     },
   });
   ```

   Add a presentation-boundary test that rejects internal imports and sibling
   template sources. The current contract test in
   `packages/template-brief/test/presentation-boundary.test.ts` is the reference
   shape.

   ```ts
   // test/template.test.ts
   import { describe, expect, it } from 'vitest';
   import { templateDescriptor } from '../src/template';

   describe('example template', () => {
     it('has a local descriptor', () => {
       expect(templateDescriptor.route).toBe('/example');
     });
   });
   ```

5. From the repository root, validate the prototype workspace.

   ```sh
   npm install
   npm run test --workspace @anokye-labs/kbexplorer-template-example
   npm run build --workspace @anokye-labs/kbexplorer-template-example
   ```

   A new workspace is not automatically included in the aggregate gates.
   When integrating a supported template, add its build and test commands to
   the root `build:templates` and `test:templates` scripts and add its workspace
   name to the `template-matrix` in `.github/workflows/github-pages.yml`.
   Include any applicable acceptance tests in the relevant gates as well.

   Before accepting the scaffold, also run the repository-level manifest, graph,
   build, lint, and visual gates listed in `AGENTS.md`. Playwright acceptance
   must use the actual route and persisted state, not a clean-state shortcut.

## Compatibility and pinning

Compatibility is versioned at the package and template-tag level:

- Pin the template vendoring checkout to an immutable `vX.Y.Z` tag, not `main`.
- The matrix covers template tags and CLI versions, not verified KBX, Engine,
  Core, or view-kit versions. Verify those dependencies and the intended gates
  for the selected template separately; do not infer package compatibility from
  the matrix or the illustrative scaffold ranges.
- Rebuild and test after changing either package pins or template tags.
- Commit the root package lockfile after resolving dependencies, and use `npm ci`
  to reproduce that resolution. Changing a range or regenerating the lockfile
  requires verification again.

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
git -C .kbexplorer checkout --detach v0.4.2
test "$(git -C .kbexplorer describe --tags --exact-match)" = "v0.4.2"
git add .kbexplorer
git commit -m "chore: roll back kbexplorer-template to v0.4.2"
```

That example restores the gitlink and verifies that the submodule is at the
exact tag commit. Replace `v0.4.2` with the previously verified matrix and
lockfile state; do not use `git checkout` on the host repo itself.

For CLI bootstrap, re-run initialization or update the vendored ref to a matrix
row that was already verified:

```sh
npx @anokye-labs/kbexplorer init --ref v0.4.2
```

Then run `npx @anokye-labs/kbexplorer doctor` in the host repository and require
the template pin check to pass.

For a workspace-local template package, roll back by restoring the lockfile,
package range, and template-tag pin together, then run:

```sh
# Restore a known-good host-repository state, including package.json,
# package-lock.json, and a vendored .kbexplorer gitlink.
git restore --source=<known-good-commit> -- package.json package-lock.json .kbexplorer
npm ci
npm run validate
npm run build
npm run lint
npm run coverage
```

The restore commit must be a commit that was verified with the target template
tag and package lock. `<known-good-commit>` is not a placeholder for `main`;
replace it with the SHA of that verified state. For an upgrade that is
partially installed, remove generated dependencies only with normal package
manager commands: `npm ci` is the reproducible restore step.

After rollback, verify:

- the deployed route opens without stale cached graph data;
- `kbexplorer doctor` reports the template as tag-pinned;
- graph validation and build gates pass;
- the cache `CACHE_VERSION` is compatible with the rolled-back data shape.

The independent rollback procedure is documented, but **final rollback
acceptance is pending #560 and any other implementation gates that have not
yet been run**. Do not describe this procedure as fully gate-verified until the
dependent evidence exists.
