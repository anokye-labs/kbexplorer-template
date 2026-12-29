import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const appRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(appRoot, '../..');

function kbxBin(): string {
  return process.platform === 'win32'
    ? join(repoRoot, 'node_modules', '.bin', 'kbx.cmd')
    : join(repoRoot, 'node_modules', '.bin', 'kbx');
}

function manifestPlugin(): Plugin {
  return {
    name: 'kbexplorer-manifest',
    buildStart() {
      if (process.env.VITE_KB_LOCAL === 'true' && process.env.VITE_KB_SKIP_REGEN !== '1') {
        try {
          execSync(`"${kbxBin()}" manifest`, { cwd: repoRoot, stdio: 'inherit' });
        } catch (err) {
          console.warn('[kbexplorer] Manifest generation failed:', err);
        }
      }

      const manifest = join(repoRoot, 'src', 'generated', 'repo-manifest.json');
      if (existsSync(manifest)) {
        const generatedDir = join(appRoot, 'src', 'generated');
        mkdirSync(generatedDir, { recursive: true });
        copyFileSync(manifest, join(generatedDir, 'repo-manifest.json'));
      }
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/',
  root: appRoot,
  envDir: process.env.VITE_ENV_DIR ?? repoRoot,
  plugins: [manifestPlugin(), react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: join(appRoot, 'index.html'),
        canvas: join(appRoot, 'canvas.html'),
      },
    },
  },
  resolve: {
    alias: {
      'node:crypto': join(appRoot, 'src/engine/providers/rich-markdown/shims/crypto.ts'),
      'node:path': join(appRoot, 'src/engine/providers/rich-markdown/shims/path.ts'),
    },
  },
});
