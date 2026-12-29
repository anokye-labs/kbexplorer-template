import { copyFileSync, cpSync, createReadStream, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { parse as parseYaml } from 'yaml';

const appRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(appRoot, '../..');
const buildOutDir = resolve(process.cwd()) === appRoot ? join(appRoot, 'dist') : join(repoRoot, 'dist');

const CONTENT_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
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
): Plugin {
  let command: 'build' | 'serve';
  const resolvedContentRoot = resolve(contentRoot);
  const hostRoot = dirname(resolvedContentRoot);
  let outputDir: string;
  let cachedConfigRaw: string | undefined;
  let cachedAssets = new Set<string>();

  function isInside(root: string, path: string): boolean {
    const rel = relative(root, path);
    return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  }

  function configuredAssets(): Set<string> {
    const configPath = [
      join(resolvedContentRoot, 'config.yaml'),
      join(resolvedContentRoot, 'config.yml'),
      join(hostRoot, 'config.yaml'),
    ].find(existsSync);
    if (!configPath) {
      cachedConfigRaw = undefined;
      cachedAssets = new Set();
      return cachedAssets;
    }
    const raw = readFileSync(configPath, 'utf8');
    if (raw === cachedConfigRaw) return cachedAssets;
    const config = parseYaml(raw) as {
      branding?: { logo?: unknown; favicon?: unknown; css?: unknown };
      theme?: { themesFile?: unknown; moduleUrl?: unknown };
    } | null;
    const paths = [
      config?.branding?.logo, config?.branding?.favicon, config?.branding?.css,
      config?.theme?.themesFile, config?.theme?.moduleUrl,
    ];
    cachedAssets = new Set(paths.flatMap(path => {
      if (typeof path !== 'string' || /^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(path) || path.includes('\\')) return [];
      const clean = path.split(/[?#]/, 1)[0];
      const resolved = resolve(hostRoot, clean);
      return clean && isInside(hostRoot, resolved) ? [relative(hostRoot, resolved).split(sep).join('/')] : [];
    }));
    cachedConfigRaw = raw;
    return cachedAssets;
  }

  return {
    name: 'kbexplorer-host-content-assets',
    configResolved(config) {
      command = config.command;
      outputDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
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

        const isContent = requestPath === '/content' || requestPath.startsWith('/content/');
        const root = isContent ? resolvedContentRoot : hostRoot;
        const filePath = resolve(root, `.${isContent ? requestPath.slice('/content'.length) : requestPath}`);
        if (!isInside(root, filePath)) {
          response.statusCode = 403;
          response.end('Content path is outside the configured directory');
          return;
        }
        if (!isContent && !configuredAssets().has(relative(hostRoot, filePath).split(sep).join('/'))) {
          next();
          return;
        }

        void (async () => {
          try {
            const [realContentRoot, realFilePath] = await Promise.all([
              realpath(root),
              realpath(filePath),
            ]);
            if (!isInside(realContentRoot, realFilePath)) {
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
        const realContentRoot = realpathSync(resolvedContentRoot);
        cpSync(resolvedContentRoot, join(outputDir, 'content'), {
          recursive: true,
          dereference: true,
          filter: source => {
            if (!isInside(realContentRoot, realpathSync(source))) {
              this.error(`Asset is outside the host content directory: ${source}`);
            }
            return true;
          },
        });
      }
      if (command !== 'build') return;
      const realHostRoot = realpathSync(hostRoot);
      for (const asset of configuredAssets()) {
        if (asset.startsWith('content/')) continue;
        const path = resolve(hostRoot, asset);
        if (!existsSync(path)) continue;
        const realPath = realpathSync(path);
        if (!isInside(realHostRoot, realPath) || !statSync(realPath).isFile()) {
          this.error(`Configured asset is not a file within the host repository: ${asset}`);
        }
        const destination = resolve(outputDir, asset);
        if (!isInside(outputDir, destination)) this.error(`Configured asset is outside the output directory: ${asset}`);
        mkdirSync(dirname(destination), { recursive: true });
        copyFileSync(realPath, destination);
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
