import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { loadSnapshot, snapshotPlugin } from './snapshot.ts';

const packageFile = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(async ({ command, mode }) => {
  // `test` exercises live loading against the GitHub Twin; `bundled` builds from a fixture manifest.
  const bundledFixture = mode === 'bundled';
  const required = bundledFixture || (mode !== 'test' && process.env.VITE_KB_LOCAL === 'true');
  const snapshot = required || (mode !== 'test' && command === 'build')
    ? await loadSnapshot(
      packageFile(bundledFixture ? './test/fixtures/repo-manifest.json' : '../../src/generated/repo-manifest.json'),
      { required, baseUrl: process.env.VITE_BASE_PATH },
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
