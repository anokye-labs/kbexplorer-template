import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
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

export function manifestPlugin(
  manifest = join(repoRoot, 'src', 'generated', 'repo-manifest.json'),
  destination = join(appRoot, 'src', 'generated', 'repo-manifest.json'),
): Plugin {
  let command: 'build' | 'serve';
  function syncManifest(): boolean {
    if (!existsSync(manifest)) {
      rmSync(destination, { force: true });
      return false;
    }
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(manifest, destination);
    return true;
  }

  return {
    name: 'kbexplorer-manifest',
    configResolved(config) {
      command = config.command;
    },
    configureServer(server) {
      server.watcher.add(dirname(manifest));
      const update = (path: string) => {
        if (resolve(path) !== resolve(manifest)) return;
        syncManifest();
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', update).on('change', update).on('unlink', update);
    },
    buildStart() {
      if (process.env.VITE_KB_LOCAL === 'true' && process.env.VITE_KB_SKIP_REGEN !== '1') {
        try {
          execSync(`"${kbxBin()}" manifest`, { cwd: repoRoot, stdio: 'inherit' });
        } catch (err) {
          if (command === 'build') this.error(`[kbexplorer] Manifest generation failed: ${String(err)}`);
          console.warn('[kbexplorer] Manifest generation failed:', err);
        }
      }

      if (!syncManifest() && command === 'build' && process.env.VITE_KB_LOCAL === 'true') {
        this.error(`[kbexplorer] Local manifest not found: ${manifest}`);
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
