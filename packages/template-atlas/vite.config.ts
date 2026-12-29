import { copyFileSync, cpSync, createReadStream, existsSync, mkdirSync, rmSync } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const appRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(appRoot, '../..');
const buildOutDir = resolve(process.cwd()) === appRoot ? join(appRoot, 'dist') : join(repoRoot, 'dist');

const CONTENT_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.yaml': 'application/yaml; charset=utf-8',
  '.yml': 'application/yaml; charset=utf-8',
};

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

export function hostContentAssetsPlugin(
  contentRoot = join(repoRoot, 'content'),
  outputDir = buildOutDir,
): Plugin {
  let command: 'build' | 'serve';
  const resolvedContentRoot = resolve(contentRoot);

  return {
    name: 'kbexplorer-host-content-assets',
    configResolved(config) {
      command = config.command;
    },
    configureServer(server) {
      server.middlewares.use('/content', (request, response, next) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          next();
          return;
        }

        let requestPath: string;
        try {
          requestPath = decodeURIComponent((request.url ?? '/').split('?')[0] ?? '/');
        } catch {
          response.statusCode = 400;
          response.end('Invalid content path');
          return;
        }

        const filePath = resolve(resolvedContentRoot, `.${requestPath}`);
        const relativePath = relative(resolvedContentRoot, filePath);
        if (
          relativePath === '..' ||
          relativePath.startsWith(`..${sep}`) ||
          isAbsolute(relativePath)
        ) {
          response.statusCode = 403;
          response.end('Content path is outside the configured directory');
          return;
        }

        void (async () => {
          try {
            const [realContentRoot, realFilePath] = await Promise.all([
              realpath(resolvedContentRoot),
              realpath(filePath),
            ]);
            const realRelativePath = relative(realContentRoot, realFilePath);
            if (
              realRelativePath === '..' ||
              realRelativePath.startsWith(`..${sep}`) ||
              isAbsolute(realRelativePath)
            ) {
              response.statusCode = 403;
              response.end('Content path is outside the configured directory');
              return;
            }

            const file = await stat(realFilePath);
            if (!file.isFile()) {
              next();
              return;
            }

            response.statusCode = 200;
            response.setHeader(
              'Content-Type',
              CONTENT_TYPES[extname(realFilePath).toLowerCase()] ?? 'application/octet-stream',
            );
            response.setHeader('Content-Length', file.size);
            if (request.method === 'HEAD') {
              response.end();
              return;
            }

            createReadStream(realFilePath)
              .on('error', error => {
                if (response.headersSent) response.destroy(error);
                else next(error);
              })
              .pipe(response);
          } catch (error) {
            if (
              error &&
              typeof error === 'object' &&
              'code' in error &&
              (error.code === 'ENOENT' || error.code === 'ENOTDIR')
            ) {
              next();
              return;
            }
            next(error);
          }
        })();
      });
    },
    closeBundle() {
      if (command === 'build' && existsSync(resolvedContentRoot)) {
        cpSync(resolvedContentRoot, join(outputDir, 'content'), { recursive: true });
      }
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/',
  root: appRoot,
  envDir: process.env.VITE_ENV_DIR ?? repoRoot,
  plugins: [manifestPlugin(), hostContentAssetsPlugin(), react()],
  build: {
    outDir: buildOutDir,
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
