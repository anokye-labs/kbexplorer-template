# Template authoring, compatibility, release, and rollback

This guide is for creating a standalone fourth presentation or reviewing an
existing one against the public KBX boundary. The minimal clean-room scaffold
uses published Core and Engine packages only. A distinct fourth registered
template is not yet supported by this repository's private template contracts;
repository integration is a separate follow-up.

## Ownership boundary

The template is a presentation layer. It consumes graph data and presentation
contracts; it does not own graph-domain algorithms.

| Area | Contract |
|---|---|
| Graph/config types | `@anokye-labs/kbexplorer-core` |
| Engine loading | `@anokye-labs/kbexplorer-engine/browser` |
| Presentation primitives | React/DOM plus repository-owned UI code for workspace prototypes; no view-kit package is required |
| Template metadata | A local descriptor type in the scaffold; the repository's private contracts package is not required |
| Graph generation and validation | `@anokye-labs/kbx` and `@anokye-labs/kbexplorer-engine` |

Allowed presentation dependencies:

- Import graph/config types from `@anokye-labs/kbexplorer-core`.
- Import the Engine browser entry point from
  `@anokye-labs/kbexplorer-engine/browser`.
- Do not require view primitives or template contracts for the clean-room
  scaffold. Repository workspace integration may use
  `@anokye-labs/kbexplorer-view-kit` and private template contracts separately.
- Use a local descriptor shape for a standalone scaffold. Repository workspace
  integration must separately add any shared descriptor contract from
  `@anokye-labs/kbexplorer-template-contracts` if the private integration
  package is intentionally used.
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
  and policy; it is private and must not be assumed by standalone scaffolds.
- `packages/view-kit` for React/Fluent repository presentation primitives; it is
  not currently published to npm and must not be assumed by a clean-room package.
- `@anokye-labs/kbexplorer-core` for pure graph/config contracts.

Presentation code may be copied as an implementation example only if it remains
self-contained and uses public packages. Data acquisition and graph semantics
must continue to come from Engine.

## Workspace prototype walkthrough

This walkthrough assumes a checkout of this repository, Node.js 22.12 or newer,
and npm. It is also reproducible outside this repository: use only the two
published packages shown below and the package versions verified in this guide.
Use the existing workspaces as references for repository integration.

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
       "@anokye-labs/kbexplorer-core": "0.6.0",
       "@anokye-labs/kbexplorer-engine": "0.2.5",
       "react": "19.2.5",
       "react-dom": "19.2.5"
     },
     "devDependencies": {
       "@types/react": "19.2.17",
       "@types/react-dom": "19.2.3",
       "@vitejs/plugin-react": "6.0.3",
       "typescript": "6.0.2",
       "vite": "8.4.6",
       "vitest": "5.1.2"
     }
   }
   ```

   Run `npm install` in this standalone folder and commit the resulting
   `package-lock.json`. The pinned versions above are the published package
   versions verified for this walkthrough. Do not add the private repository
   workspace package or an unpublished view-kit package to a clean-room scaffold.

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

2. Add a local descriptor and entry files.

   ```ts
   // src/template.ts
   export interface TemplateDescriptor {
     key: string;
     route: `/${string}`;
     title: string;
     summary: string;
   }

   export const templateDescriptor: TemplateDescriptor = {
     key: 'fourth',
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
   import { StrictMode, useEffect, useState } from 'react';
   import { createRoot } from 'react-dom/client';
   import type { KBGraph } from '@anokye-labs/kbexplorer-core';
   import { App } from './App';
   import { loadGraph } from './load-graph';

   function Root() {
     const [graph, setGraph] = useState<KBGraph | null>(null);
     const [error, setError] = useState<string | null>(null);

     useEffect(() => {
       loadGraph()
         .then(setGraph)
         .catch(reason => setError(
           reason instanceof Error ? reason.message : String(reason),
         ));
     }, []);

     if (error) return <main role="alert">{error}</main>;
     if (!graph) return <main>Loading…</main>;
     return <App graph={graph} />;
   }

   createRoot(document.getElementById('root')!).render(
     <StrictMode>
       <Root />
     </StrictMode>,
   );
   ```

3. Build the presentation from public graph data.

   For browser loading, use the published Engine browser entry point and keep
   data acquisition in the application entry point. Do not add imports from
   `src/engine` or Engine package internals.

   ```ts
   // src/load-graph.ts
   import {
     DEFAULT_CONFIG,
     GitHubApiSource,
     loadKnowledgeBase,
   } from '@anokye-labs/kbexplorer-engine/browser';

   export async function loadGraph() {
     const config = {
       ...DEFAULT_CONFIG,
       title: 'Example Presentation',
       source: {
         owner: 'anokye-labs',
         repo: 'kbexplorer-template',
         branch: 'main',
       },
     };
     const source = new GitHubApiSource(config.source, 'summary');
     return loadKnowledgeBase(config, { source });
   }
   ```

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

5. From the standalone scaffold folder, validate the prototype.

   ```sh
   npm install
   npm test
   npm run build
   ```

   Commit `package-lock.json` so the same published packages are reproduced.
   Repository integration is separate: a workspace added under `packages/*`
   must use this repo's private contracts package only if intentionally
   integrated, and must be added to the root build/test and CI template matrix.

   Verified clean-room result: in 2026-12-30 validation, a standalone folder
   with only the exact package versions in this walkthrough passed
   `npm test` (1 test) and `npm run build`. It imported only
   `@anokye-labs/kbexplorer-core`,
   `@anokye-labs/kbexplorer-engine/browser`, React, and React DOM.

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

For an existing submodule install, follow the
[pinning procedure](compatibility.md#how-kbx-doctor-treats-a-pinned-install)
using a previously verified tag such as `v0.4.2`. It checks out the tag commit
and stages both the gitlink and the matching `.kbx.json` source record, preserving
other settings. Review and commit both along with any matching lockfile changes.
Do not use `git checkout` on the host repo itself. Before running the gates,
restore the template dependencies from the checked-out tag's lockfile:

```sh
npm ci --prefix .kbx
```

For a first-time CLI bootstrap only, select the verified tag during initialization:

```sh
npx kbx init --ref v0.4.2
```

Init skips an existing `.kbx` installation; re-running it does not roll back
the checkout. For an existing install, use the pinning procedure above or restore
the verified state below. Then run `npx kbx doctor --offline` in the host
repository and require the template pin check to pass.

To restore a known-good host state for an existing submodule install, including
its package files and template pin:

```sh
# Restore a known-good host-repository state, including package.json,
# package-lock.json, a vendored .kbx gitlink, and its .kbx.json record.
git restore --source=<known-good-commit> --staged --worktree --recurse-submodules -- package.json package-lock.json .kbx .kbx.json
git -C .kbx rev-parse HEAD
cat .kbx.json
```

This overwrites changes in those paths and the active submodule checkout; save
any work there first. The restore commit must contain a matching `.kbx.json`
and initialized submodule gitlink verified with the target tag and package
lock, plus a template lockfile under `.kbx`. Replace `<known-good-commit>` with
the SHA of that verified state, not `main`. Verify the submodule HEAD and record
match that state, then run the installs separately; stop if either fails:

```sh
npm ci
npm ci --prefix .kbx
```

For a workspace-local template package in this repository, restore the actual
workspace and the corresponding root package files from a known-good commit.
For example, for Atlas:

```sh
git restore --source=<known-good-commit> --staged --worktree -- package.json package-lock.json packages/template-atlas
```

Save changes in those paths first: this overwrites the tracked workspace files
as well as the root files. Choose a commit verified with the desired workspace
and dependency lock; also restore any other changed shared packages or configuration
needed for that verified state. Review the restored files, then reinstall from
the root lockfile:

```sh
npm ci
```

This workspace path does not require `.kbx` or a template tag. If both a
workspace and a submodule install are in use, restore each applicable state and
install both dependency trees. Stop if an install fails.

Run the relevant existing gates after restoring dependencies. For the example
workspace, include its build and tests as well as the root gates:

```sh
npm run build:template:atlas
npm run test:template:atlas
npm run validate
npm run build
npm run lint
npm run coverage
```

For other workspaces or a host submodule install, run the corresponding
workspace or host gates instead.

After rollback, verify:

- the deployed route opens without stale cached graph data;
- for a submodule install, `kbx doctor --offline` reports the template as tag-pinned
  and the record matches the checkout;
- graph validation and build gates pass;
- the cache `CACHE_VERSION` is compatible with the rolled-back data shape.

The independent rollback procedure is documented, but **final rollback
acceptance is pending #560 and any other implementation gates that have not
yet been run**. Do not describe this procedure as fully gate-verified until the
dependent evidence exists.
