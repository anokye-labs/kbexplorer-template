import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { build as viteBuild, defineConfig, isFileLoadingAllowed, normalizePath, parseAst, searchForWorkspaceRoot, type Plugin, type ResolvedConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { parse as parseYaml } from 'yaml';
import { isAccessWithheld, parseMarkdownFile } from '@anokye-labs/kbexplorer-engine';
import { FileSystemSource } from '@anokye-labs/kbexplorer-engine/sources';
import { transform as analyzeCss } from 'lightningcss';
import sanitizeHtml from 'sanitize-html';
import { parseSrcset } from 'srcset';

const appRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(appRoot, '../..');
const buildOutDir = resolve(process.cwd()) === appRoot ? join(appRoot, 'dist') : join(repoRoot, 'dist');

export function templateManifestPath(templateRoot = repoRoot): string {
  return join(templateRoot, 'src', 'generated', 'repo-manifest.json');
}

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
  manifest = templateManifestPath(),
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
          execSync(`"${kbxBin()}" manifest`, { cwd: process.env.VITE_KB_HOST_ROOT ?? repoRoot, stdio: 'inherit' });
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

export function hostPublicAssetsPlugin(host = resolve(process.env.VITE_KB_HOST_ROOT ?? repoRoot)): Plugin {
  class PublicAssetError extends Error {}
  const hostPublic = join(host, 'public');
  let appPublic: string;
  let config: ResolvedConfig;
  let staging: string | undefined;

  function inside(root: string, file: string): boolean {
    const path = relative(root, file);
    return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
  }

  function validate(file: string, root: string): string {
    const realRoot = realpathSync(root);
    const realFile = realpathSync(file);
    const hidden = (path: string) => path.split(sep).some(part => part.startsWith('.'));
    const publicParent = resolve(root) === resolve(hostPublic) ? host : config.root;
    if (relative(join(realpathSync(publicParent), 'public'), realRoot) !== '' ||
        !inside(root, file) || !inside(realRoot, realFile) ||
        hidden(relative(root, file)) || hidden(relative(realRoot, realFile))) {
      throw new PublicAssetError(`[kbexplorer] Public asset is outside the permitted public directory: ${file}`);
    }
    return realFile;
  }

  function walk(root: string, visit: (file: string, url: string) => void): void {
    if (!existsSync(root)) return;
    const visitDirectory = (dir: string, parents: Set<string>) => {
      const realDir = realpathSync(dir);
      if (parents.has(realDir)) throw new Error(`[kbexplorer] Public directory contains a symlink cycle: ${dir}`);
      const nextParents = new Set(parents).add(realDir);
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        const real = validate(path, root);
        if (statSync(real).isDirectory()) visitDirectory(path, nextParents);
        else if (statSync(real).isFile()) visit(path, relative(root, path));
        else throw new Error(`[kbexplorer] Public asset is not a regular file: ${path}`);
      }
    };
    visitDirectory(root, new Set());
  }

  return {
    name: 'kbexplorer-host-public-assets',
    config(_userConfig, env) {
      if (env.command === 'build') staging = mkdtempSync(join(tmpdir(), 'atlas-public-'));
      return { publicDir: staging ?? hostPublic };
    },
    configResolved(resolved) {
      config = resolved;
      appPublic = join(resolved.root, 'public');
    },
    buildStart() {
      if (config.command !== 'build') return;
      const environmentConfig = { ...config.environments.client, ...config };
      const files = new Map<string, string>();
      const collect = (path: string, url: string) => {
        if (!isFileLoadingAllowed(environmentConfig, normalizePath(realpathSync(path)))) {
          throw new Error(`[kbexplorer] Public asset denied by Vite filesystem policy: ${path}`);
        }
        files.set(url, path);
      };
      walk(appPublic, collect);
      if (resolve(appPublic) !== resolve(hostPublic)) walk(hostPublic, collect);
      for (const url of files.keys()) {
        const parts = url.split(sep);
        for (let i = 1; i < parts.length; i++) {
          if (files.has(parts.slice(0, i).join(sep))) {
            throw new Error(`[kbexplorer] Public file and directory collide: ${url}`);
          }
        }
      }
      if (!staging) throw new Error('[kbexplorer] Public staging directory is unavailable');
      rmSync(staging, { recursive: true, force: true });
      mkdirSync(staging, { recursive: true });
      for (const [url, path] of files) {
        const destination = resolve(staging, url);
        if (!inside(staging, destination)) throw new Error(`[kbexplorer] Public asset is outside the staging directory: ${url}`);
        mkdirSync(dirname(destination), { recursive: true });
        copyFileSync(path, destination);
      }
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        walk(hostPublic, (_path, url) => {
          if (bundle[url.split(sep).join('/')]) {
            throw new Error(`[kbexplorer] Host public asset collides with generated build output: ${url}`);
          }
        });
      },
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') return next();
        const [requestPath, ...queryParts] = (request.url ?? '/').split('?');
        let encodedPath = requestPath;
        if (config.base !== '/' && encodedPath.startsWith(config.base)) {
          encodedPath = `/${encodedPath.slice(config.base.length)}`;
        }
        let url: string;
        try {
          url = decodeURIComponent(encodedPath);
        } catch {
          response.statusCode = 400;
          response.end('Invalid public path');
          return;
        }
        if (url.startsWith('/@fs/')) {
          const fsPath = url.slice('/@fs'.length);
          const file = resolve(process.platform === 'win32' && /^\/[a-z]:/i.test(fsPath) ? fsPath.slice(1) : fsPath);
          if (existsSync(file)) {
            try {
              const realFile = realpathSync(file);
              for (const root of [hostPublic, appPublic]) {
                if (!existsSync(root)) continue;
                const realRoot = realpathSync(root);
                if (inside(root, file)) validate(file, root);
                else if (inside(realRoot, realFile)) validate(join(root, relative(realRoot, realFile)), root);
              }
            } catch (error) {
              if (!(error instanceof PublicAssetError)) return next(error);
              response.statusCode = 403;
              response.end('Public asset is outside the permitted directory');
              return;
            }
          }
          return next();
        }
        const requested = resolve(hostPublic, `.${url}`);
        if (!inside(hostPublic, requested)) {
          response.statusCode = 403;
          response.end('Invalid public path');
          return;
        }
        if (existsSync(requested)) {
          try {
            const real = validate(requested, hostPublic);
            if (!isFileLoadingAllowed(server.environments.client.config, normalizePath(real))) {
              throw new PublicAssetError('Public asset denied by Vite filesystem policy');
            }
          } catch (error) {
            if (!(error instanceof PublicAssetError)) return next(error);
            response.statusCode = 403;
            response.end('Public asset is outside the permitted directory');
            return;
          }
          return next();
        }
        const directAppPath = resolve(config.root, `.${url}`);
        if (inside(appPublic, directAppPath)) {
          response.statusCode = 403;
          response.end('Direct Atlas public paths are not served');
          return;
        }
        let parent = dirname(requested);
        while (parent !== hostPublic && inside(hostPublic, parent)) {
          if (existsSync(parent) && !statSync(parent).isDirectory()) {
            response.statusCode = 404;
            response.end('Public asset not found');
            return;
          }
          parent = dirname(parent);
        }
        const fallback = resolve(appPublic, `.${url}`);
        if (inside(appPublic, fallback) && existsSync(fallback) && statSync(fallback).isFile()) {
          try {
            validate(fallback, appPublic);
          } catch (error) {
            if (!(error instanceof PublicAssetError)) return next(error);
            response.statusCode = 403;
            response.end('Atlas public asset is outside the permitted directory');
            return;
          }
          const query = queryParts.length ? `?${queryParts.join('?')}` : '';
          request.url = `${config.base}public${encodedPath}${query}`;
        }
        next();
      });
    },
    closeBundle: {
      order: 'post',
      handler() {
        if (staging) rmSync(staging, { recursive: true, force: true });
      },
    },
  };
}

export function hostContentAssetsPlugin(
  contentRoot?: string,
  manifestPath?: string,
  dependencyRoot = resolve(repoRoot, 'node_modules'),
): Plugin {
  let command: 'build' | 'serve';
  const hostRoot = contentRoot
    ? dirname(resolve(contentRoot))
    : resolve(process.env.VITE_KB_HOST_ROOT ?? repoRoot);
  let resolvedContentRoot = contentRoot ? resolve(contentRoot) : join(hostRoot, 'content');
  let config: ResolvedConfig;
  let outputDir: string;
  let cachedConfigRaw: string | undefined;
  let cachedAssets = new Set<string>();
  let cachedThemeModule: string | undefined;
  let manifestRevision = '';
  type ContentAssetSnapshot = { authoredContent: Record<string, string[]>; readme: string[] | null };
  let manifestContent: ContentAssetSnapshot = {
    authoredContent: {}, readme: null,
  };
  let localContent: Promise<ContentAssetSnapshot> | undefined;
  let rootWatcher: FSWatcher | undefined;
  let rootWatcherFailed = false;
  let previousRootScan: boolean | undefined;
  const warnedMissingAssets = new Set<string>();
  const removedLocalPaths = new Set<string>();
  const observedLocalPaths = new Set<string>();
  // Never cleared, so media that content withholds or removes stays revoked.
  const namedByContent = new Set<string>();
  const linkedWorkspaceRoots: string[] = [];
  const mediaExtensions = new Set([
    '.apng', '.avif', '.bmp', '.gif', '.ico', '.jpeg', '.jpg', '.png', '.svg', '.webp',
    '.mp4', '.webm', '.ogv', '.mp3', '.ogg', '.wav', '.m4a',
  ]);
  const attachmentExtensions = new Set(['.pdf', '.zip', '.csv', '.docx', '.xlsx', '.pptx']);
  let manifestConfigRaw: string | null | undefined;
  let explicitFsAllow: string[] = [];
  let lastDiscoveryError = '';

  function isInside(root: string, path: string): boolean {
    const rel = relative(root, path);
    return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  }

  function configuredAssets(): Set<string> {
    // Without regeneration, a local-mode runtime reads the manifest's config snapshot, not the disk.
    const snapshot = process.env.VITE_KB_LOCAL === 'true' && process.env.VITE_KB_SKIP_REGEN === '1'
      ? manifestConfigRaw : undefined;
    const configPath = snapshot === undefined ? [
      join(resolvedContentRoot, 'config.yaml'),
      join(resolvedContentRoot, 'config.yml'),
      join(hostRoot, 'config.yaml'),
    ].find(existsSync) : 'the manifest configRaw';
    if (!configPath || snapshot === null) {
      cachedConfigRaw = undefined;
      cachedAssets = new Set();
      cachedThemeModule = undefined;
      return cachedAssets;
    }
    const raw = snapshot ?? readFileSync(configPath, 'utf8');
    if (raw === cachedConfigRaw) return cachedAssets;
    let parsed: {
      branding?: { logo?: unknown; favicon?: unknown; css?: unknown };
      theme?: { themesFile?: unknown; moduleUrl?: unknown };
    } | null;
    try {
      parsed = parseYaml(raw) as typeof parsed;
    } catch (error) {
      const message = `[kbexplorer] Invalid asset configuration in ${configPath}: ${String(error)}`;
      if (command === 'build') throw new Error(message, { cause: error });
      config.logger.warn(message);
      cachedConfigRaw = raw;
      cachedAssets = new Set();
      cachedThemeModule = undefined;
      return cachedAssets;
    }
    const paths = [
      parsed?.branding?.logo, parsed?.branding?.favicon, parsed?.branding?.css,
      parsed?.theme?.themesFile, parsed?.theme?.moduleUrl,
    ];
    function normalize(path: unknown): string[] {
      if (typeof path !== 'string' || /^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(path) || path.includes('\\')) return [];
      const clean = decodeURIComponent(path.split(/[?#]/, 1)[0]);
      if (clean.includes('\\')) throw new Error(`[kbexplorer] Invalid asset path: ${path}`);
      const resolved = resolve(hostRoot, clean);
      if (!isInside(hostRoot, resolved)) {
        throw new Error(`[kbexplorer] Asset path escapes host repository: ${path}`);
      }
      return clean ? [relative(hostRoot, resolved).split(sep).join('/')] : [];
    }
    cachedAssets = new Set(paths.flatMap(normalize).map(path => path.split('/').map(encodeURIComponent).join('/')));
    cachedThemeModule = normalize(parsed?.theme?.moduleUrl)[0];
    cachedConfigRaw = raw;
    return cachedAssets;
  }

  async function bundleTheme(path: string, mayLoad?: (file: string) => boolean): Promise<string> {
    const hostRealRoot = realpathSync(hostRoot);
    const dependencyRealRoot = existsSync(dependencyRoot) ? realpathSync(dependencyRoot) : dependencyRoot;
    function verifyFile(file: string): string {
      if (!existsSync(file)) throw new Error(`[kbexplorer] Theme dependency does not exist: ${file}`);
      const realFile = realpathSync(file);
      const publicRoot = join(hostRoot, 'public');
      if (isInside(publicRoot, file)) {
        const realPublic = realpathSync(publicRoot);
        if (relative(join(hostRealRoot, 'public'), realPublic) !== '' || !isInside(realPublic, realFile)) {
          throw new Error(`[kbexplorer] Theme dependency escapes the host public directory: ${file}`);
        }
      }
      const inHost = isInside(hostRealRoot, realFile);
      const inDependencies = isInside(dependencyRealRoot, realFile);
      const hidden = (root: string, target: string) =>
        isInside(root, target) && relative(root, target).split(sep).some(part => part.startsWith('.'));
      const hiddenFile = inDependencies
        ? hidden(dependencyRoot, file) || hidden(dependencyRealRoot, realFile)
        : hidden(hostRoot, file) || hidden(hostRealRoot, realFile);
      if ((!inHost && !inDependencies) || hiddenFile ||
          (mayLoad && !mayLoad(realFile)) || !statSync(realFile).isFile()) {
        throw new Error(`[kbexplorer] Theme dependency is outside the permitted host files: ${file}`);
      }
      return realFile;
    }

    function verifyReference(reference: string, importer: string): string | undefined {
      if (/^(?:data:|https?:|\/\/|#)/i.test(reference)) return undefined;
      const clean = reference.split(/[?#]/, 1)[0];
      if (!clean || clean.includes('\\') || /^[a-z][a-z\d+.-]*:/i.test(clean)) {
        throw new Error(`[kbexplorer] Unsupported theme asset reference: ${reference}`);
      }
      const decoded = decodeURIComponent(clean);
      if (decoded.startsWith('/') && !decoded.startsWith('//')) {
        const path = resolve(hostRoot, `.${decoded}`);
        const publicPath = resolve(hostRoot, 'public', `.${decoded}`);
        if (!isInside(hostRoot, path) || !isInside(join(hostRoot, 'public'), publicPath)) {
          throw new Error(`[kbexplorer] Theme asset reference escapes the host: ${reference}`);
        }
        if (existsSync(publicPath)) {
          const realPublic = realpathSync(join(hostRoot, 'public'));
          if (relative(join(hostRealRoot, 'public'), realPublic) !== '' ||
              !isInside(realPublic, realpathSync(publicPath))) {
            throw new Error(`[kbexplorer] Theme asset escapes the host public directory: ${reference}`);
          }
          return verifyFile(publicPath);
        }
        return verifyFile(path);
      }
      if (decoded.includes('\\') || isAbsolute(decoded)) {
        throw new Error(`[kbexplorer] Unsupported theme asset reference: ${reference}`);
      }
      return verifyFile(resolve(dirname(importer), decoded));
    }

    const checkedCss = new Set<string>();
    function verifyCss(file: string): void {
      const realFile = verifyFile(file);
      if (checkedCss.has(realFile)) return;
      checkedCss.add(realFile);
      const result = analyzeCss({
        filename: realFile,
        code: readFileSync(realFile),
        analyzeDependencies: true,
      });
      for (const dependency of result.dependencies ?? []) {
        if (dependency.type !== 'url' && dependency.type !== 'import') continue;
        const resolved = verifyReference(dependency.url, realFile);
        if (resolved && dependency.type === 'import') verifyCss(resolved);
      }
    }
    const bundled = await viteBuild({
      configFile: false,
      root: hostRoot,
      base: config.base,
      logLevel: 'silent',
      resolve: { preserveSymlinks: true },
      plugins: [{
        name: 'kbexplorer-theme-containment',
        enforce: 'pre',
        async resolveId(source, importer) {
          if (importer && source.startsWith('.')) {
            const candidate = resolve(dirname(importer.split('?', 1)[0]), source.split('?', 1)[0]);
            if (existsSync(candidate) && statSync(candidate).isFile()) verifyFile(candidate);
          }
          if (!importer || source.startsWith('.') || source.startsWith('/') ||
              source.startsWith('\0') || /^[a-z][a-z\d+.-]*:/i.test(source)) return null;
          const resolved = await this.resolve(source, importer, { skipSelf: true });
          return resolved ?? this.resolve(source, join(dirname(dependencyRoot), '__theme_resolver__.js'), { skipSelf: true });
        },
        load(id) {
          const file = id.split('?', 1)[0];
          if (!isAbsolute(file) || !existsSync(file)) return null;
          verifyFile(file);
          const extension = extname(file).toLowerCase();
          if (extension === '.css') {
            verifyCss(file);
          } else if (['.scss', '.sass', '.less', '.styl', '.stylus', '.pcss', '.postcss'].includes(extension)) {
            this.error(`Theme stylesheet format is not supported: ${id}`);
          }
          return null;
        },
      }, {
        name: 'kbexplorer-theme-asset-url-guard',
        transform(code, id) {
          if (!isAbsolute(id.split('?', 1)[0])) return null;
          function validateAssetUrls(value: unknown): void {
            if (!value || typeof value !== 'object') return;
            if (Array.isArray(value)) {
              value.forEach(validateAssetUrls);
              return;
            }
            const node = value as Record<string, unknown>;
            if (node.type === 'NewExpression' &&
                typeof node.callee === 'object' && node.callee !== null &&
                'name' in node.callee && node.callee.name === 'URL' &&
                Array.isArray(node.arguments) &&
                node.arguments.some(arg => {
                  if (!arg || typeof arg !== 'object') return false;
                  const member = arg as Record<string, unknown>;
                  return member.type === 'MemberExpression' &&
                    typeof member.object === 'object' && member.object !== null &&
                    'type' in member.object && member.object.type === 'MetaProperty';
                })) {
              const reference = node.arguments[0];
              if (!reference || typeof reference !== 'object' || !('type' in reference) ||
                  reference.type !== 'Literal' || !('value' in reference) ||
                  typeof reference.value !== 'string') {
                throw new Error(`[kbexplorer] Dynamic theme asset URLs are not supported: ${id}`);
              }
              verifyReference(reference.value, id.split('?', 1)[0]);
            }
            Object.values(node).forEach(validateAssetUrls);
          }
          if (code.includes('import.meta')) validateAssetUrls(parseAst(code));
          return null;
        },
      }],
      build: {
        write: false,
        minify: true,
        assetsInlineLimit: () => true,
        rollupOptions: { input: path, preserveEntrySignatures: 'strict', output: { format: 'es', codeSplitting: false } },
      },
    });
    const builds = Array.isArray(bundled) ? bundled : [bundled];
    if (builds.some(result => !('output' in result))) {
      throw new Error(`[kbexplorer] Theme module unexpectedly started a watcher: ${path}`);
    }
    const outputs = builds.flatMap(result => 'output' in result ? result.output : []);
    const chunks = outputs.filter(output => output.type === 'chunk');
    const assets = outputs.filter(output => output.type === 'asset');
    if (chunks.length !== 1 || assets.some(output => extname(output.fileName).toLowerCase() !== '.css')) {
      throw new Error(`[kbexplorer] Theme module could not be emitted as a single JavaScript module: ${path}`);
    }
    const css = assets.map(output => typeof output.source === 'string'
      ? output.source : Buffer.from(output.source).toString('utf8')).join('\n');
    return (css ? `const style=document.createElement("style");style.textContent=${JSON.stringify(css)};document.head.appendChild(style);\n` : '') +
      chunks[0].code;
  }

  function collectNodeAssets(content: Record<string, string>): string[] {
    const references: string[] = [];
    for (const [path, raw] of Object.entries(content)) {
      const node = parseMarkdownFile(path, raw);
      const named: string[] = [];
      if (node.image) named.push(node.image);
      if (node.sprite) named.push(node.sprite);
      if (node.content) {
        const collectMedia = (tagName: string, attribs: Record<string, string>) => {
          if (attribs.src) named.push(attribs.src);
          if (attribs.srcset) named.push(...parseSrcset(attribs.srcset).map(candidate => candidate.url));
          return { tagName, attribs };
        };
        // Dev serves the Atlas root, so linked repository attachments need explicit discovery.
        const collectAttachment = (tagName: string, attribs: Record<string, string>) => {
          const path = attribs.href?.split(/[?#]/, 1)[0] ?? '';
          if (command === 'serve' && attachmentExtensions.has(extname(path).toLowerCase())) {
            named.push(attribs.href);
          }
          return { tagName, attribs };
        };
        sanitizeHtml(node.content, {
          allowedTags: ['img', 'source', 'a'],
          allowedAttributes: false,
          transformTags: { img: collectMedia, source: collectMedia, a: collectAttachment },
        });
      }
      for (const reference of named) namedByContent.add(reference);
      if (!isAccessWithheld(node)) references.push(...named);
    }
    return references;
  }

  function isNamedByContent(url: string): boolean {
    const locate = (path: string) => [resolve(hostRoot, path), resolve(resolvedContentRoot, path)].find(existsSync);
    const requested = locate(url);
    const realRequested = requested && realpathSync(requested);
    return [...namedByContent].some(reference => {
      let clean: string;
      try {
        clean = decodeURIComponent(reference.split(/[?#]/, 1)[0]);
      } catch {
        return false;
      }
      const path = relative(hostRoot, resolve(hostRoot, clean.replace(/^\/+/, ''))).split(sep).join('/');
      if (path === url) return true;
      const target = locate(path);
      return target !== undefined && realpathSync(target) === realRequested;
    });
  }

  function collectContentAssets(authoredContent: Record<string, string>, readme: string | null): ContentAssetSnapshot {
    return {
      authoredContent: Object.fromEntries(
        Object.entries(authoredContent).map(([path, raw]) => [path, collectNodeAssets({ [path]: raw })]),
      ),
      readme: readme === null ? null : collectNodeAssets({ 'README.md': readme }),
    };
  }

  async function publicAssets(isAllowed?: (path: string) => boolean, requested?: string): Promise<Map<string, string>> {
    const assets = new Map<string, string>();
    const references: string[] = [];
    const source = manifestPath ?? (contentRoot
      ? join(hostRoot, 'src', 'generated', 'repo-manifest.json')
      : templateManifestPath());
    if (existsSync(source)) {
      const info = statSync(source);
      const revision = `${info.mtimeMs}:${info.size}`;
      if (manifestRevision !== revision) {
        const manifest = JSON.parse(readFileSync(source, 'utf8')) as {
          authoredContent?: Record<string, string>;
          readme?: string | null;
          configRaw?: string | null;
        };
        manifestConfigRaw = manifest.configRaw ?? null;
        manifestContent = collectContentAssets(manifest.authoredContent ?? {}, manifest.readme ?? null);
        manifestRevision = revision;
      }
    } else {
      manifestRevision = '';
      manifestConfigRaw = undefined;
      manifestContent = { authoredContent: {}, readme: null };
    }
    let content = manifestContent;
    if (command === 'serve') {
      const rootScan = resolvedContentRoot === hostRoot || !existsSync(resolvedContentRoot);
      if (rootScan !== previousRootScan || rootWatcherFailed) localContent = undefined;
      previousRootScan = rootScan;
      const pending = localContent ??= new FileSystemSource(hostRoot, {
        contentPath: rootScan ? '' : relative(hostRoot, resolvedContentRoot).split(sep).join('/'),
        includeFileTree: false,
      }).getRepoData().then(data => collectContentAssets(data.authoredContent, data.readme));
      try {
        const live = await pending;
        for (const path of Object.keys(live.authoredContent)) observedLocalPaths.add(path);
        if (live.readme !== null) observedLocalPaths.add('README.md');
        content = {
          authoredContent: {
            ...Object.fromEntries(Object.entries(manifestContent.authoredContent).filter(([path]) =>
              !observedLocalPaths.has(path) &&
              ![...removedLocalPaths].some(removed => path === removed || path.startsWith(`${removed}/`)))),
            ...live.authoredContent,
          },
          readme: live.readme ?? (
            observedLocalPaths.has('README.md') || removedLocalPaths.has('README.md') ? null : manifestContent.readme
          ),
        };
      } catch (error) {
        if (localContent === pending) localContent = undefined;
        throw error;
      }
    }
    references.push(...Object.values(content.authoredContent).flat());
    if (content.readme) references.push(...content.readme);

    class InvalidAssetReference extends Error {}
    const checkedPublicCss = new Set<string>();
    const isContentExtension = (extension: string) => mediaExtensions.has(extension) ||
      (command === 'serve' && attachmentExtensions.has(extension));

    function add(reference: string, fromUrl = '', fromFile?: string, contentReference = false): void {
      if (!reference || /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(reference)) return;
      let clean: string;
      try {
        clean = decodeURIComponent(reference.split(/[?#]/, 1)[0]);
      } catch (error) {
        if (!(error instanceof URIError)) throw error;
        throw new InvalidAssetReference(`[kbexplorer] Invalid asset path: ${reference}`);
      }
      if (!clean || clean.includes('\\')) throw new InvalidAssetReference(`[kbexplorer] Invalid asset path: ${reference}`);
      const destination = clean.startsWith('/')
        ? resolve(hostRoot, `.${clean}`)
        : resolve(hostRoot, dirname(fromUrl), clean);
      if (!isInside(hostRoot, destination)) throw new InvalidAssetReference(`[kbexplorer] Asset path escapes host repository: ${reference}`);
      const url = relative(hostRoot, destination).split(sep).join('/');
      if (contentReference && !isContentExtension(extname(url).toLowerCase())) {
        throw new InvalidAssetReference(`[kbexplorer] Content asset is not supported media: ${reference}`);
      }
      if (url.split('/').some(part => part.startsWith('.'))) {
        throw new InvalidAssetReference(`[kbexplorer] Hidden asset paths are not published: ${reference}`);
      }
      const publicPath = resolve(hostRoot, 'public', url);
      const publicTheme = url === cachedThemeModule && ['.js', '.mjs'].includes(extname(url).toLowerCase());
      if (existsSync(publicPath)) {
        if (!statSync(publicPath).isFile()) {
          throw new Error(`[kbexplorer] Public asset is not a file: ${reference}`);
        }
        const publicCss = !contentReference && extname(url).toLowerCase() === '.css';
        if (!publicTheme && !publicCss) return;
        const publicRoot = join(hostRoot, 'public');
        const realPublicRoot = realpathSync(publicRoot);
        const realPublicPath = realpathSync(publicPath);
        if (relative(join(realpathSync(hostRoot), 'public'), realPublicRoot) !== '' ||
            !isInside(realPublicRoot, realPublicPath) ||
            relative(realPublicRoot, realPublicPath).split(sep).some(part => part.startsWith('.'))) {
          throw new Error(`[kbexplorer] ${publicCss ? 'Stylesheet' : 'Theme module'} escapes the host public directory: ${reference}`);
        }
        if (publicCss) {
          // Vite publishes the stylesheet itself; its dependencies still need checking and publishing.
          if (checkedPublicCss.has(url)) return;
          checkedPublicCss.add(url);
          addCssDependencies(realPublicPath, url, resolve(hostRoot, url));
          return;
        }
      }
      const hostPath = publicTheme && existsSync(publicPath) ? publicPath : fromFile && !clean.startsWith('/')
        ? resolve(dirname(fromFile), clean)
        : resolve(hostRoot, url);
      const fallback = resolve(resolvedContentRoot, url);
      const path = existsSync(hostPath) ? hostPath : fallback;
      if (!existsSync(path)) {
        if ((config.publicDir && existsSync(resolve(config.publicDir, url))) ||
            existsSync(resolve(config.root, 'public', url))) return;
        const message = `[kbexplorer] Referenced local asset not found: ${reference}`;
        if (command === 'build' && fromFile) throw new InvalidAssetReference(message);
        if (!warnedMissingAssets.has(reference)) {
          warnedMissingAssets.add(reference);
          config.logger.warn(message);
        }
        return;
      }
      warnedMissingAssets.delete(reference);
      const realHost = realpathSync(hostRoot);
      const realPath = realpathSync(path);
      for (const publicRoot of [join(hostRoot, 'public'), join(config.root, 'public')]) {
        if (!isInside(publicRoot, path)) continue;
        const realPublicRoot = realpathSync(publicRoot);
        if (realPublicRoot !== join(realpathSync(dirname(publicRoot)), 'public') ||
            !isInside(realPublicRoot, realPath)) {
          throw new InvalidAssetReference(`[kbexplorer] Asset escapes its public directory: ${reference}`);
        }
      }
      if (contentReference && !isContentExtension(extname(realPath).toLowerCase())) {
        throw new InvalidAssetReference(`[kbexplorer] Content asset is not supported media: ${reference}`);
      }
      if (
        !isInside(realHost, realPath) ||
        relative(realHost, realPath).split(sep).some(part => part.startsWith('.')) ||
        !statSync(realPath).isFile()
      ) {
        throw new InvalidAssetReference(`[kbexplorer] Asset is not a file within the host repository: ${reference}`);
      }
      if (isAllowed && !isAllowed(realPath)) {
        throw new InvalidAssetReference(`[kbexplorer] Asset denied by Vite filesystem policy: ${reference}`);
      }
      const previous = assets.get(url);
      if (previous && previous !== realPath) {
        throw new Error(`[kbexplorer] Asset URL collision for ${url}: ${previous} and ${realPath}`);
      }
      if (previous) return;
      assets.set(url, realPath);
      if (!contentReference && extname(realPath).toLowerCase() === '.css') {
        addCssDependencies(realPath, url, realPath);
      }
    }

    function addCssDependencies(file: string, url: string, fromFile: string): void {
      const result = analyzeCss({ filename: file, code: readFileSync(file), analyzeDependencies: true });
      for (const dependency of result.dependencies ?? []) {
        if (dependency.type === 'url' || dependency.type === 'import') {
          add(dependency.url, url, fromFile);
        }
      }
    }
    for (const reference of configuredAssets()) add(reference);
    for (const reference of references) {
      try {
        add(reference, '', undefined, true);
      } catch (error) {
        if (!(error instanceof InvalidAssetReference)) throw error;
        config.logger.warn(error.message);
      }
    }
    // Main's dev server served repository media that no authored content names, such as other providers' assets.
    if (requested && !assets.has(requested) && isContentExtension(extname(requested).toLowerCase()) &&
        !requested.split('/').includes('node_modules') &&
        ![config.root, join(config.root, 'public'), join(hostRoot, 'public')]
          .some(root => existsSync(resolve(root, requested))) &&
        [hostRoot, resolvedContentRoot].some(root => existsSync(resolve(root, requested))) &&
        !isNamedByContent(requested)) {
      try {
        add(`/${requested.split('/').map(encodeURIComponent).join('/')}`, '', undefined, true);
      } catch (error) {
        if (!(error instanceof InvalidAssetReference)) throw error;
      }
    }
    return assets;
  }

  return {
    name: 'kbexplorer-host-content-assets',
    config(userConfig) {
      if (userConfig.server?.fs?.allow) {
        explicitFsAllow = userConfig.server.fs.allow.map(path => resolve(userConfig.root ?? appRoot, path));
        return;
      }
      return {
        server: {
          fs: { allow: [searchForWorkspaceRoot(userConfig.root ?? appRoot), hostRoot] },
        },
      };
    },
    configResolved(resolved) {
      config = resolved;
      command = resolved.command;
      outputDir = resolve(resolved.root, resolved.build.outDir);
      const appPackage = join(resolved.root, 'package.json');
      if (existsSync(appPackage) && existsSync(dependencyRoot)) {
        const info = JSON.parse(readFileSync(appPackage, 'utf8')) as {
          dependencies?: Record<string, string>;
          optionalDependencies?: Record<string, string>;
        };
        const workspaceRoot = realpathSync(dirname(dependencyRoot));
        const installedRoot = realpathSync(dependencyRoot);
        for (const name of Object.keys({ ...info.dependencies, ...info.optionalDependencies })) {
          if (!/^(?:@[a-z\d._-]+\/)?[a-z\d._-]+$/i.test(name)) continue;
          const entry = resolve(dependencyRoot, ...name.split('/'));
          if (!existsSync(entry)) continue;
          const realEntry = realpathSync(entry);
          if (realEntry === workspaceRoot || !isInside(workspaceRoot, realEntry) || isInside(installedRoot, realEntry)) continue;
          const manifest = join(realEntry, 'package.json');
          if (!existsSync(manifest) || !isInside(realEntry, realpathSync(manifest))) continue;
          const linkedPackage = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string };
          if (linkedPackage.name === name) linkedWorkspaceRoots.push(realEntry);
        }
      }
      if (!contentRoot) {
        const envFile = join(hostRoot, '.env.kbx');
        const env = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
        resolvedContentRoot = resolve(hostRoot, process.env.VITE_KB_PATH || env.VITE_KB_PATH || resolved.env.VITE_KB_PATH || 'content');
        if (!isInside(hostRoot, resolvedContentRoot)) {
          throw new Error(`[kbexplorer] Content directory must be within the host repository: ${resolvedContentRoot}`);
        }
      }
    },
    configureServer(server) {
      server.watcher.add([resolvedContentRoot, join(hostRoot, 'README.md')]);
      rootWatcher = watch(hostRoot, (_event, filename) => {
        if (!filename) {
          localContent = undefined;
          return;
        }
        const path = resolve(hostRoot, filename.toString());
        const isRootMarkdown = dirname(path) === hostRoot && extname(path) === '.md';
        const affectsContentRoot = isInside(path, resolvedContentRoot);
        if (!isRootMarkdown && !affectsContentRoot) return;
        localContent = undefined;
        if (isRootMarkdown) {
          const localPath = relative(hostRoot, path).split(sep).join('/');
          if (existsSync(path)) removedLocalPaths.delete(localPath);
          else removedLocalPaths.add(localPath);
        } else if (existsSync(resolvedContentRoot)) {
          server.watcher.add(resolvedContentRoot);
        }
      });
      rootWatcher.on('error', error => {
        rootWatcherFailed = true;
        localContent = undefined;
        config.logger.error(`[kbexplorer] Root content watcher failed: ${String(error)}`);
      });
      server.httpServer?.once('close', () => rootWatcher?.close());
      server.watcher.on('all', (event, path) => {
        if (isInside(resolvedContentRoot, resolve(path)) || resolve(path) === join(hostRoot, 'README.md')) {
          const localPath = relative(hostRoot, resolve(path)).split(sep).join('/');
          if (event === 'unlink' || event === 'unlinkDir') removedLocalPaths.add(localPath);
          else if (event === 'add' || event === 'addDir') removedLocalPaths.delete(localPath);
          localContent = undefined;
        }
      });
      server.middlewares.use((request, response, next) => {
        void (async () => {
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
          if (config.base !== '/' && requestPath.startsWith(config.base)) {
            requestPath = `/${requestPath.slice(config.base.length)}`;
          }

          let assets: Map<string, string>;
          let discoveryFailed = false;
          try {
            assets = await publicAssets(undefined, requestPath.startsWith('/@') ? undefined : requestPath.slice(1));
            lastDiscoveryError = '';
          } catch (error) {
            const message = `[kbexplorer] Asset discovery failed: ${String(error)}`;
            if (message !== lastDiscoveryError) config.logger.warn(message);
            lastDiscoveryError = message;
            assets = new Map();
            discoveryFailed = true;
          }

          if (requestPath.startsWith('/@fs/')) {
            const fsPath = requestPath.slice('/@fs'.length);
            const requestedPath = resolve(process.platform === 'win32' && /^\/[a-z]:/i.test(fsPath) ? fsPath.slice(1) : fsPath);
            if (existsSync(requestedPath)) {
              const realPath = realpathSync(requestedPath);
              const realHost = realpathSync(hostRoot);
              const realApp = realpathSync(config.root);
              const explicit = explicitFsAllow.some(path => isInside(path, requestedPath) && isInside(path, realPath));
              const appFile = isInside(realApp, realPath);
              const knownModule = server.environments.client.moduleGraph.getModulesByFile(normalizePath(realPath))?.size;
              const dependencyFile = existsSync(dependencyRoot) && isInside(realpathSync(dependencyRoot), realPath);
              const linkedModule = knownModule && /\.(?:[cm]?[jt]sx?|css)$/i.test(realPath) &&
                linkedWorkspaceRoots.some(root => isInside(root, realPath) &&
                  !relative(root, realPath).split(sep).some(part => part.startsWith('.')));
              const hostPath = isInside(hostRoot, requestedPath) || isInside(realHost, realPath);
              if (hostPath && (
                !isFileLoadingAllowed(server.environments.client.config, normalizePath(requestedPath)) ||
                !isFileLoadingAllowed(server.environments.client.config, normalizePath(realPath))
              )) {
                response.statusCode = 403;
                response.end('Host file denied by Vite filesystem policy');
                return;
              }
              const permittedHostFile = isInside(realHost, realPath) &&
                (appFile || (knownModule && dependencyFile) || linkedModule || [...assets.values()].includes(realPath));
              if (hostPath && !explicit && !permittedHostFile) {
                response.statusCode = 403;
                response.end('Host file is not a published asset');
                return;
              }
            }
            next();
            return;
          }

          if (discoveryFailed) {
            const appPath = resolve(config.root, `.${requestPath}`);
            const publicFile = config.plugins.some(plugin => plugin.name === 'kbexplorer-host-public-assets') &&
              [join(hostRoot, 'public'), join(config.root, 'public')].some(root => {
                const candidate = resolve(root, `.${requestPath}`);
                return isInside(root, candidate) && existsSync(candidate);
              });
            if (requestPath === '/' || requestPath.startsWith('/@vite/') ||
                requestPath.startsWith('/@id/') || requestPath === '/@react-refresh' ||
                publicFile ||
                (isInside(config.root, appPath) && existsSync(appPath) &&
                 isInside(realpathSync(config.root), realpathSync(appPath)))) {
              next();
            } else {
              response.statusCode = 403;
              response.end('Asset discovery failed');
            }
            return;
          }

          const filePath = resolve(hostRoot, `.${requestPath}`);
          if (!isInside(hostRoot, filePath)) {
            response.statusCode = 403;
            response.end('Content path is outside the configured directory');
            return;
          }
          const asset = assets.get(relative(hostRoot, filePath).split(sep).join('/'));
          if (!asset) {
            next();
            return;
          }

          void (async () => {
            try {
              const [realContentRoot, realFilePath] = await Promise.all([
                realpath(hostRoot),
                realpath(asset),
              ]);
              if (!isInside(realContentRoot, realFilePath) ||
                  !isFileLoadingAllowed(server.environments.client.config, normalizePath(filePath)) ||
                  !isFileLoadingAllowed(server.environments.client.config, normalizePath(realFilePath))) {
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
              if (cachedThemeModule === relative(hostRoot, filePath).split(sep).join('/') &&
                  ['.js', '.mjs'].includes(extname(realFilePath).toLowerCase())) {
                const bundled = await bundleTheme(realFilePath, file =>
                  isFileLoadingAllowed(server.environments.client.config, normalizePath(file)));
                response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
                response.end(request.method === 'HEAD' ? undefined : bundled);
                return;
              }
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
        })().catch(next);
      });
    },
    async closeBundle() {
      rootWatcher?.close();
      rootWatcher = undefined;
      if (command !== 'build' || config.env.VITE_KB_LOCAL !== 'true') return;
      const environmentConfig = { ...config.environments.client, ...config };
      const isAllowed = (path: string) =>
        isFileLoadingAllowed(environmentConfig, normalizePath(path));
      const assets = await publicAssets(isAllowed);
      const realHostRoot = realpathSync(hostRoot);
      for (const [asset, path] of assets) {
        const realPath = realpathSync(path);
        if (!isInside(realHostRoot, realPath) || !statSync(realPath).isFile()) {
          this.error(`Configured asset is not a file within the host repository: ${asset}`);
        }
        const destination = resolve(outputDir, asset);
        if (!isInside(outputDir, destination)) this.error(`Configured asset is outside the output directory: ${asset}`);
        const publicTheme = cachedThemeModule === asset &&
          ['.js', '.mjs'].includes(extname(realPath).toLowerCase()) &&
          config.plugins.some(plugin => plugin.name === 'kbexplorer-host-public-assets') &&
          existsSync(resolve(hostRoot, 'public', asset)) &&
          realpathSync(resolve(hostRoot, 'public', asset)) === realPath;
        if (existsSync(destination) && !publicTheme) this.error(`Configured asset collides with existing build output: ${asset}`);
        mkdirSync(dirname(destination), { recursive: true });
        if (cachedThemeModule === asset && ['.js', '.mjs'].includes(extname(realPath).toLowerCase())) {
          writeFileSync(destination, await bundleTheme(realPath, file => {
            if (isInside(realHostRoot, file)) return isAllowed(file);
            const server = environmentConfig.server;
            return isFileLoadingAllowed({
              ...environmentConfig,
              server: { ...server, fs: { ...server.fs, allow: [...server.fs.allow, normalizePath(file)] } },
            }, normalizePath(file));
          }));
        } else {
          copyFileSync(realPath, destination);
        }
      }
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/',
  root: appRoot,
  envDir: process.env.VITE_ENV_DIR ?? repoRoot,
  plugins: [manifestPlugin(), hostContentAssetsPlugin(), hostPublicAssetsPlugin(), react()],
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
