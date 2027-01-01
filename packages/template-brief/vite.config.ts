import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBriefSnapshot } from '../../scripts/brief-snapshot.mjs';

export default defineConfig(({ mode }) => {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const viteEnv = loadEnv(mode, process.cwd(), 'VITE_');
  const hostRoot = resolve(process.env.VITE_KB_HOST_ROOT ?? viteEnv.VITE_KB_HOST_ROOT ?? repoRoot);
  const contentPath = process.env.VITE_KB_PATH ?? viteEnv.VITE_KB_PATH;
  const virtualId = 'virtual:brief-snapshot';
  const resolvedId = `\0${virtualId}`;

  return {
    plugins: [
      {
        name: 'brief-snapshot',
        resolveId(id) {
          if (id === virtualId) return resolvedId;
        },
        async load(id) {
          if (id !== resolvedId) return;
          const snapshot = await buildBriefSnapshot(hostRoot, mode === 'test' ? repoRoot : undefined, contentPath);
          return `export default ${JSON.stringify(snapshot)};`;
        },
      },
      react(),
    ],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
    },
  };
});
