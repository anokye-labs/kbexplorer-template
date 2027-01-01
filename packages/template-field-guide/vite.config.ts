import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join, resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { loadSnapshot, snapshotPlugin } from './snapshot';

const packageFile = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export function defaultHostRoot(templateRoot: string): string {
  const root = resolve(templateRoot);
  return basename(root) === '.kbx' ? dirname(root) : root;
}

export default defineConfig(async ({ command, mode, isPreview }) => {
  // `test` exercises live loading against the GitHub Twin; `bundled` builds from a fixture manifest.
  const bundledFixture = mode === 'bundled';
  const env = loadEnv(mode, process.cwd());
  const hostRoot = env.VITE_KB_HOST_ROOT
    ? resolve(env.VITE_KB_HOST_ROOT)
    : defaultHostRoot(packageFile('../../'));
  const required = bundledFixture || (mode !== 'test' && env.VITE_KB_LOCAL === 'true');
  // `kbx manifest` run from a host writes into the installed template under `.kbx/`.
  const hostManifest = [
    join(hostRoot, 'src/generated/repo-manifest.json'),
    join(hostRoot, '.kbx/src/generated/repo-manifest.json'),
  ].find(path => existsSync(path)) ?? join(hostRoot, 'src/generated/repo-manifest.json');
  // Preview serves already-built assets, so it must not depend on build-time inputs.
  const snapshot = !isPreview && (required || (mode !== 'test' && command === 'build'))
    ? await loadSnapshot(
      bundledFixture
        ? packageFile('./test/fixtures/repo-manifest.json')
        : hostManifest,
      {
        required,
        providerRoot: hostRoot,
        repository: { owner: env.VITE_KB_OWNER, repo: env.VITE_KB_REPO },
      },
    )
    : null;

  return {
    define: {
      'import.meta.env.VITE_FIELD_GUIDE_SNAPSHOT': JSON.stringify(snapshot?.fileName ?? ''),
      ...(mode === 'test' ? {
        'import.meta.env.VITE_GH_API_BASE': JSON.stringify('http://127.0.0.1:3456'),
        'import.meta.env.VITE_KB_OWNER': JSON.stringify('anokye-labs'),
        'import.meta.env.VITE_KB_REPO': JSON.stringify('kbexplorer-template'),
        'import.meta.env.VITE_KB_PATH': JSON.stringify(''),
        'import.meta.env.VITE_KB_BRANCH': JSON.stringify('main'),
      } : {}),
    },
    plugins: [react(), ...(snapshot ? [snapshotPlugin(snapshot)] : [])],
    build: {
      outDir: bundledFixture ? 'dist-bundled' : 'dist',
      emptyOutDir: true,
      ...(mode === 'test' ? { rolldownOptions: { input: ['index.html', 'test/fixture.html'] } } : {}),
    },
  };
});
