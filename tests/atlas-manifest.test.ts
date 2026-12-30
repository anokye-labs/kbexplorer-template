import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, createLogger, createServer, type ViteDevServer } from 'vite';
import { hostContentAssetsPlugin, hostPublicAssetsPlugin, manifestPlugin, templateManifestPath } from '../packages/template-atlas/vite.config';

const directories: string[] = [];
const servers: ViteDevServer[] = [];
const local = process.env.VITE_KB_LOCAL;
const skipRegen = process.env.VITE_KB_SKIP_REGEN;
const hostRoot = process.env.VITE_KB_HOST_ROOT;
const contentPath = process.env.VITE_KB_PATH;

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  if (local === undefined) delete process.env.VITE_KB_LOCAL;
  else process.env.VITE_KB_LOCAL = local;
  if (skipRegen === undefined) delete process.env.VITE_KB_SKIP_REGEN;
  else process.env.VITE_KB_SKIP_REGEN = skipRegen;
  if (hostRoot === undefined) delete process.env.VITE_KB_HOST_ROOT;
  else process.env.VITE_KB_HOST_ROOT = hostRoot;
  if (contentPath === undefined) delete process.env.VITE_KB_PATH;
  else process.env.VITE_KB_PATH = contentPath;
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'atlas-manifest-'));
  directories.push(root);
  const source = join(root, 'host', 'repo-manifest.json');
  const destination = join(root, 'app', 'src', 'generated', 'repo-manifest.json');
  mkdirSync(join(root, 'app'), { recursive: true });
  return { root, source, destination };
}

describe('Atlas manifest synchronization', () => {
  it('uses the template manifest when the host is external', async () => {
    const { root, destination } = fixture();
    const host = join(root, 'host');
    const template = join(host, '.kbx');
    const source = templateManifestPath(template);
    mkdirSync(template, { recursive: true });
    writeFileSync(join(template, 'package.json'), '{}');
    writeFileSync(join(host, 'README.md'), '# External host');
    const cli = fileURLToPath(new URL('../node_modules/@anokye-labs/kbx/bin/kbx.js', import.meta.url));
    execFileSync(process.execPath, [cli, 'manifest'], { cwd: host });
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    process.env.VITE_KB_HOST_ROOT = host;
    process.env.VITE_KB_LOCAL = 'true';
    process.env.VITE_KB_SKIP_REGEN = '1';
    await build({
      configFile: false, root: join(root, 'app'),
      plugins: [manifestPlugin(source, destination)],
      build: { outDir: join(root, 'build') }, logLevel: 'silent',
    });
    expect(readFileSync(destination, 'utf8')).toBe(readFileSync(source, 'utf8'));
    expect(JSON.parse(readFileSync(destination, 'utf8')).readme).toContain('External host');
    expect(templateManifestPath()).not.toBe(join(host, 'src', 'generated', 'repo-manifest.json'));
  });

  it('reflects host manifest creation, changes and removal while dev is running', async () => {
    const { root, source, destination } = fixture();
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [manifestPlugin(source, destination)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    mkdirSync(join(root, 'host'), { recursive: true });
    writeFileSync(source, '{"version":1}');
    await expect.poll(() => readFileSync(destination, 'utf8')).toBe('{"version":1}');
    writeFileSync(source, '{"version":2}');
    await expect.poll(() => readFileSync(destination, 'utf8')).toBe('{"version":2}');
    rmSync(source);
    await expect.poll(() => {
      try { readFileSync(destination); return true; } catch { return false; }
    }).toBe(false);
  });

  it('rejects a local build when only a stale workspace manifest exists', async () => {
    const { root, source, destination } = fixture();
    mkdirSync(join(root, 'app', 'src', 'generated'), { recursive: true });
    writeFileSync(destination, '{"stale":true}');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    process.env.VITE_KB_LOCAL = 'true';
    process.env.VITE_KB_SKIP_REGEN = '1';
    await expect(build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [manifestPlugin(source, destination)],
      logLevel: 'silent',
    })).rejects.toThrow(/manifest/i);
  });
});

describe('Atlas host content assets', () => {
  beforeEach(() => {
    process.env.VITE_KB_LOCAL = 'true';
  });

  function contentFixture() {
    const { root } = fixture();
    const contentRoot = join(root, 'content');
    mkdirSync(join(contentRoot, 'themes'), { recursive: true });
    writeFileSync(join(contentRoot, 'themes', 'extra.yaml'), 'themes: []');
    writeFileSync(join(contentRoot, 'themes', 'custom.js'), 'export default {};');
    writeFileSync(join(contentRoot, 'themes', 'custom.mjs'), 'export default {};');
    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(join(root, 'assets', 'logo.svg'), '<svg></svg>');
    writeFileSync(join(root, 'assets', 'theme.mjs'), 'export default {};');
    writeFileSync(join(root, 'assets', 'override.css'), 'body {}');
    writeFileSync(join(root, 'assets', 'private.txt'), 'private');
    writeFileSync(join(contentRoot, 'config.yaml'), [
      'branding:',
      '  logo: assets/logo.svg',
      '  favicon: assets/logo.svg',
      '  css: assets/override.css',
      'theme:',
      '  moduleUrl: assets/theme.mjs',
      '  themesFile: content/themes/extra.yaml',
    ].join('\n'));
    return { root, contentRoot };
  }

  it('serves and builds host public files over Atlas defaults under a nested base', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'public', 'assets'), { recursive: true });
    mkdirSync(join(root, 'app', 'public', 'assets'), { recursive: true });
    writeFileSync(join(root, 'public', 'assets', 'dynamic.svg'), 'host-public');
    writeFileSync(join(root, 'public', 'assets', 'host 1.svg'), 'host-encoded');
    writeFileSync(join(root, 'public', 'provider.mjs'), 'export default 1');
    writeFileSync(join(root, 'app', 'public', 'assets', 'dynamic.svg'), 'atlas-default');
    writeFileSync(join(root, 'app', 'public', 'assets', 'name 1.svg'), 'atlas-encoded');
    writeFileSync(join(root, 'app', 'public', 'favicon.svg'), 'atlas-favicon');
    writeFileSync(join(root, 'assets', 'dynamic.svg'), 'host-root');
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: assets/dynamic.svg\n  favicon: favicon.svg\n');
    writeFileSync(join(root, 'app', 'index.html'), '<html><head><link rel="icon" href="/favicon.svg"></head></html>');
    const options = {
      configFile: false as const,
      root: join(root, 'app'),
      base: '/kb/',
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0 } });
    servers.push(server);
    await server.listen();
    const base = server.resolvedUrls!.local[0];
    expect(await (await fetch(new URL('assets/dynamic.svg', base))).text()).toBe('host-public');
    expect(await (await fetch(new URL('assets/host%201.svg', base))).text()).toBe('host-encoded');
    expect(await (await fetch(new URL('provider.mjs', base))).text()).toBe('export default 1');
    expect(await (await fetch(new URL('favicon.svg', base))).text()).toBe('atlas-favicon');
    expect(await (await fetch(new URL('assets/name%201.svg', base))).text()).toBe('atlas-encoded');
    await build({ ...options, build: { outDir: join(root, 'build'), emptyOutDir: true } });
    expect(readFileSync(join(root, 'build', 'assets', 'dynamic.svg'), 'utf8')).toBe('host-public');
    expect(readFileSync(join(root, 'build', 'provider.mjs'), 'utf8')).toBe('export default 1');
    expect(readFileSync(join(root, 'build', 'favicon.svg'), 'utf8')).toBe('atlas-favicon');
    expect(readFileSync(join(root, 'build', 'index.html'), 'utf8')).toContain('href="/kb/favicon.svg"');
  });

  it('retains the configured host asset collision error against an Atlas default', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'app', 'public', 'assets'), { recursive: true });
    writeFileSync(join(root, 'app', 'public', 'assets', 'logo.svg'), 'atlas-default');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: assets/logo.svg\n');
    const options = {
      configFile: false as const,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0 } });
    servers.push(server);
    await server.listen();
    expect(await (await fetch(new URL('assets/logo.svg', server.resolvedUrls!.local[0]))).text()).toBe('<svg></svg>');
    await expect(build({ ...options, build: { outDir: join(root, 'build') } })).rejects.toThrow(/collides/);
  });

  it('rejects host public files that collide with generated output', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'public'));
    writeFileSync(join(root, 'public', 'index.html'), 'host-public');
    writeFileSync(join(root, 'app', 'index.html'), '<html>generated</html>');
    writeFileSync(join(contentRoot, 'config.yaml'), 'title: Fixture');
    await expect(build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      build: { outDir: join(root, 'build') },
      logLevel: 'silent',
    })).rejects.toThrow(/collid/i);
  });

  it('rejects a configured asset that names a public directory', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'public', 'assets', 'logo.svg'), { recursive: true });
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: assets/logo.svg\n');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await expect(build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      build: { outDir: join(root, 'build') },
      logLevel: 'silent',
    })).rejects.toThrow(/asset.*file/i);
  });

  it('does not expose Atlas fallback children beneath a host public file', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'public'));
    mkdirSync(join(root, 'app', 'public', 'taken'), { recursive: true });
    writeFileSync(join(root, 'public', 'taken'), 'host-file');
    writeFileSync(join(root, 'app', 'public', 'taken', 'asset.svg'), 'atlas-default');
    writeFileSync(join(contentRoot, 'config.yaml'), 'title: Fixture');
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('taken/asset.svg', server.resolvedUrls!.local[0]));
    expect(await response.text()).not.toBe('atlas-default');
  });

  it('does not expose public-directory symlinks outside the host public directory', async () => {
    const { root } = contentFixture();
    const outside = join(root, 'outside');
    mkdirSync(outside);
    mkdirSync(join(root, 'public'));
    writeFileSync(join(outside, 'secret.svg'), 'secret');
    symlinkSync(outside, join(root, 'public', 'linked'), 'junction');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const options = {
      configFile: false as const,
      root: join(root, 'app'),
      plugins: [hostPublicAssetsPlugin(root)],
      logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0 } });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('linked/secret.svg', server.resolvedUrls!.local[0]));
    expect(response.status).toBe(403);
    await expect(build({ ...options, build: { outDir: join(root, 'build') } })).rejects.toThrow(/public/i);
  });

  it('blocks direct Atlas public paths that bypass public symlink validation', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'app', 'public'), { recursive: true });
    mkdirSync(join(root, 'private'));
    writeFileSync(join(root, 'private', 'secret.svg'), 'secret');
    symlinkSync(join(root, 'private'), join(root, 'app', 'public', 'linked'), 'junction');
    writeFileSync(join(contentRoot, 'config.yaml'), 'title: Fixture');
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      base: '/kb/',
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const base = server.resolvedUrls!.local[0];
    expect((await fetch(new URL('linked/secret.svg', base))).status).toBe(403);
    expect((await fetch(new URL('public/linked/secret.svg', base))).status).toBe(403);
    expect((await fetch(new URL('public%2Flinked%2Fsecret.svg', base))).status).toBe(403);
  });

  it.each([
    ['host', 'public/linked/secret.svg'],
    ['Atlas', 'app/public/linked/secret.svg'],
  ])('does not publish authored media through an escaping %s public symlink', async (_label, path) => {
    const { root, contentRoot } = contentFixture();
    const publicRoot = path.startsWith('app/') ? join(root, 'app', 'public') : join(root, 'public');
    mkdirSync(publicRoot, { recursive: true });
    mkdirSync(join(root, 'private'));
    writeFileSync(join(root, 'private', 'secret.svg'), 'secret');
    symlinkSync(join(root, 'private'), join(publicRoot, 'linked'), 'junction');
    writeFileSync(join(contentRoot, 'guide.md'), `---\nid: guide\nimage: ${path}\n---\nPublic`);
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const base = server.resolvedUrls!.local[0];
    const response = await fetch(new URL(path, base));
    expect([403, 404]).toContain(response.status);
    const linkedPath = join(publicRoot, 'linked', 'secret.svg').replaceAll('\\', '/').replace(/^\/+/, '');
    const privatePath = join(root, 'private', 'secret.svg').replaceAll('\\', '/').replace(/^\/+/, '');
    expect((await fetch(new URL(`/@fs/${linkedPath}`, base))).status).toBe(403);
    expect((await fetch(new URL(`/@fs/${privatePath}`, base))).status).toBe(403);
  });

  it('serves authored media through a symlink contained within public', async () => {
    const { root, contentRoot } = contentFixture();
    const publicRoot = join(root, 'public');
    mkdirSync(join(publicRoot, 'images'), { recursive: true });
    writeFileSync(join(publicRoot, 'images', 'image.svg'), '<svg></svg>');
    symlinkSync(join(publicRoot, 'images'), join(publicRoot, 'linked'), 'junction');
    writeFileSync(join(contentRoot, 'guide.md'), '---\nid: guide\nimage: public/linked/image.svg\n---\nPublic');
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('public/linked/image.svg', server.resolvedUrls!.local[0]));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('<svg></svg>');
  });

  it('serves validated public assets when content discovery fails', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'public'));
    mkdirSync(join(root, 'app', 'public'));
    writeFileSync(join(root, 'public', 'host.svg'), 'host-public');
    writeFileSync(join(root, 'app', 'public', 'atlas.svg'), 'atlas-public');
    symlinkSync(join(root, 'assets'), join(root, 'public', 'linked'), 'junction');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const manifest = join(root, 'broken-manifest.json');
    writeFileSync(manifest, '{');
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot, manifest), hostPublicAssetsPlugin(root)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const base = server.resolvedUrls!.local[0];
    expect(await (await fetch(new URL('host.svg', base))).text()).toBe('host-public');
    expect(await (await fetch(new URL('atlas.svg', base))).text()).toBe('atlas-public');
    expect((await fetch(new URL('linked/private.txt', base))).status).toBe(403);
    expect((await fetch(new URL('assets/private.txt', base))).status).toBe(403);
  });

  it('serves in-public symlinks and rejects hidden public paths', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'public', 'assets'), { recursive: true });
    writeFileSync(join(root, 'public', 'assets', 'image.svg'), 'public-image');
    symlinkSync(join(root, 'public', 'assets'), join(root, 'public', 'linked'), 'junction');
    writeFileSync(join(contentRoot, 'config.yaml'), 'title: Fixture');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const options = {
      configFile: false as const,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0 } });
    servers.push(server);
    await server.listen();
    expect(await (await fetch(new URL('linked/image.svg', server.resolvedUrls!.local[0]))).text()).toBe('public-image');
    await build({ ...options, build: { outDir: join(root, 'build'), emptyOutDir: true } });
    expect(readFileSync(join(root, 'build', 'linked', 'image.svg'), 'utf8')).toBe('public-image');
    mkdirSync(join(root, 'public', '.hidden'));
    writeFileSync(join(root, 'public', '.hidden', 'secret.svg'), 'private');
    expect((await fetch(new URL('.hidden/secret.svg', server.resolvedUrls!.local[0]))).status).toBe(403);
    await expect(build({ ...options, build: { outDir: join(root, 'build') } })).rejects.toThrow(/public/i);
  });

  it.each([true, false])('enforces public path restrictions for filesystem URLs (public plugin first=%s)', async (publicFirst) => {
    const { root, contentRoot } = contentFixture();
    const appPublic = join(root, 'app', 'public');
    const hostPublic = join(root, 'public');
    for (const publicRoot of [appPublic, hostPublic]) {
      mkdirSync(join(publicRoot, '.hidden'), { recursive: true });
      writeFileSync(join(publicRoot, '.hidden', 'secret.txt'), 'secret');
      writeFileSync(join(publicRoot, 'visible.svg'), '<svg></svg>');
      symlinkSync(join(root, 'assets'), join(publicRoot, 'outside'), 'junction');
    }
    symlinkSync(join(appPublic, '.hidden'), join(root, 'app', 'hidden-alias'), 'junction');
    const publicPlugin = hostPublicAssetsPlugin(root);
    const contentPlugin = hostContentAssetsPlugin(contentRoot);
    const server = await createServer({
      configFile: false, root: join(root, 'app'),
      plugins: publicFirst ? [publicPlugin, contentPlugin] : [contentPlugin, publicPlugin],
      server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const status = async (path: string) => {
      const fsPath = path.replaceAll('\\', '/').replace(/^\/+/, '');
      return (await fetch(new URL(`/@fs/${fsPath}?raw`, server.resolvedUrls!.local[0]))).status;
    };
    for (const publicRoot of [appPublic, hostPublic]) {
      expect(await status(join(publicRoot, '.hidden', 'secret.txt'))).toBe(403);
      expect(await status(join(publicRoot, 'outside', 'private.txt'))).toBe(403);
    }
    expect(await status(join(root, 'app', 'hidden-alias', 'secret.txt'))).toBe(403);
    expect(await status(join(appPublic, 'visible.svg'))).toBe(200);
  });

  it('rejects a host public directory redirected outside the host root', async () => {
    const { root } = contentFixture();
    const outside = mkdtempSync(join(tmpdir(), 'atlas-public-outside-'));
    directories.push(outside);
    writeFileSync(join(outside, 'secret.svg'), 'secret');
    symlinkSync(outside, join(root, 'public'), 'junction');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    writeFileSync(join(root, 'content', 'config.yaml'), 'title: Fixture');
    const options = {
      configFile: false as const,
      root: join(root, 'app'),
      plugins: [hostPublicAssetsPlugin(root), hostContentAssetsPlugin(join(root, 'content'))],
      logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0 } });
    servers.push(server);
    await server.listen();
    expect((await fetch(new URL('secret.svg', server.resolvedUrls!.local[0]))).status).toBe(403);
    await expect(build({ ...options, build: { outDir: join(root, 'build') } })).rejects.toThrow(/public/i);
  });

  it('rejects an Atlas public directory redirected into other host files', async () => {
    const { root, contentRoot } = contentFixture();
    const privateDir = join(root, 'private');
    mkdirSync(privateDir);
    writeFileSync(join(privateDir, 'secret.svg'), 'secret');
    symlinkSync(privateDir, join(root, 'app', 'public'), 'junction');
    writeFileSync(join(contentRoot, 'config.yaml'), 'title: Fixture');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const options = {
      configFile: false as const,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0 } });
    servers.push(server);
    await server.listen();
    expect((await fetch(new URL('secret.svg', server.resolvedUrls!.local[0]))).status).toBe(403);
    await expect(build({ ...options, build: { outDir: join(root, 'build') } })).rejects.toThrow(/public/i);
  });

  it('enforces Vite deny rules for host public files in dev and production', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'public'));
    writeFileSync(join(root, 'public', 'private.svg'), 'private');
    mkdirSync(join(root, 'app', 'public'));
    writeFileSync(join(root, 'app', 'public', 'private.svg'), 'atlas-private');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    writeFileSync(join(contentRoot, 'config.yaml'), 'title: Fixture');
    const options = {
      configFile: false as const,
      root: join(root, 'app'),
      plugins: [hostPublicAssetsPlugin(root), hostContentAssetsPlugin(contentRoot)],
      server: { fs: { deny: ['**/private.svg'] } },
      logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { ...options.server, port: 0 } });
    servers.push(server);
    await server.listen();
    expect((await fetch(new URL('private.svg', server.resolvedUrls!.local[0]))).status).toBe(403);
    await expect(build({ ...options, build: { outDir: join(root, 'build') } })).rejects.toThrow(/denied/i);
  });

  it('enforces Vite deny rules for Atlas public fallback files', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'app', 'public'));
    writeFileSync(join(root, 'app', 'public', 'private.svg'), 'private');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    writeFileSync(join(contentRoot, 'config.yaml'), 'title: Fixture');
    const options = {
      configFile: false as const,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      server: { fs: { deny: ['**/private.svg'] } },
      logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { ...options.server, port: 0 } });
    servers.push(server);
    await server.listen();
    expect((await fetch(new URL('private.svg', server.resolvedUrls!.local[0]))).status).toBe(403);
    await expect(build({ ...options, build: { outDir: join(root, 'build') } })).rejects.toThrow(/denied/i);
  });

  it('serves retained repository content from the existing /content URL', async () => {
    const { root, contentRoot } = contentFixture();

    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();

    const baseUrl = server.resolvedUrls?.local?.[0];
    expect(baseUrl).toBeDefined();
    const response = await fetch(new URL('content/themes/extra.yaml', baseUrl));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/yaml');
    await expect(response.text()).resolves.toBe('themes: []');
  });

  it('uses the host root and authored content path for configured assets', async () => {
    const { root } = contentFixture();
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(join(root, 'docs', 'config.yaml'), 'branding:\n  logo: assets/docs-logo.svg\ntheme:\n  themesFile: docs/theme.yaml\n');
    writeFileSync(join(root, 'docs', 'theme.yaml'), 'themes: []');
    writeFileSync(join(root, 'assets', 'docs-logo.svg'), '<svg>docs</svg>');
    process.env.VITE_KB_HOST_ROOT = root;
    process.env.VITE_KB_PATH = 'docs';
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin()],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('assets/docs-logo.svg', server.resolvedUrls!.local[0]));
    expect(await response.text()).toBe('<svg>docs</svg>');
    const theme = await fetch(new URL('docs/theme.yaml', server.resolvedUrls!.local[0]));
    expect(await theme.text()).toBe('themes: []');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const outputDir = join(root, 'build');
    await build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin()],
      build: { outDir: outputDir, emptyOutDir: true },
      logLevel: 'silent',
    });
    expect(readFileSync(join(outputDir, 'docs', 'theme.yaml'), 'utf8')).toBe('themes: []');
    expect(readFileSync(join(outputDir, 'assets', 'docs-logo.svg'), 'utf8')).toBe('<svg>docs</svg>');
  });

  it('accepts the host root as the authored content path', async () => {
    const { root } = contentFixture();
    writeFileSync(join(root, 'config.yaml'), 'branding:\n  logo: assets/logo.svg\n');
    process.env.VITE_KB_HOST_ROOT = root;
    process.env.VITE_KB_PATH = '.';
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin()],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('assets/logo.svg', server.resolvedUrls!.local[0]));
    expect(await response.text()).toBe('<svg></svg>');
  });

  it('uses .env.kbx rather than unrelated Vite env files for the content path', async () => {
    const { root } = contentFixture();
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(join(root, 'docs', 'config.yaml'), 'branding:\n  logo: assets/docs-logo.svg\n');
    writeFileSync(join(root, 'assets', 'docs-logo.svg'), '<svg>docs</svg>');
    writeFileSync(join(root, '.env'), 'VITE_KB_PATH=wrong\n');
    writeFileSync(join(root, '.env.kbx'), 'VITE_KB_PATH=docs\n');
    process.env.VITE_KB_HOST_ROOT = root;
    delete process.env.VITE_KB_PATH;
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin()],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('assets/docs-logo.svg', server.resolvedUrls!.local[0]));
    expect(await response.text()).toBe('<svg>docs</svg>');
  });

  it('uses the Vite environment content path when no host override is set', async () => {
    const { root } = contentFixture();
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(join(root, 'docs', 'config.yaml'), 'branding:\n  logo: assets/docs-logo.svg\n');
    writeFileSync(join(root, 'assets', 'docs-logo.svg'), '<svg>docs</svg>');
    writeFileSync(join(root, '.env.local'), 'VITE_KB_PATH=docs\n');
    process.env.VITE_KB_HOST_ROOT = root;
    delete process.env.VITE_KB_PATH;
    const server = await createServer({
      configFile: false, root: join(root, 'app'), envDir: root,
      plugins: [hostContentAssetsPlugin()], server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    expect(await (await fetch(new URL('assets/docs-logo.svg', server.resolvedUrls!.local[0]))).text()).toBe('<svg>docs</svg>');
  });

  it('serves and builds assets with percent-encoded filenames', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: assets/team%20photo.svg\n  css: assets/override.css\n');
    writeFileSync(join(root, 'assets', 'team photo.svg'), '<svg>photo</svg>');
    writeFileSync(join(root, 'assets', 'override.css'), 'body { background: url("./team%20photo.svg"); }');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const server = await createServer({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    expect(await (await fetch(new URL('assets/team%20photo.svg', server.resolvedUrls!.local[0]))).text()).toBe('<svg>photo</svg>');
    await build({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: join(root, 'build'), emptyOutDir: true }, logLevel: 'silent',
    });
    expect(readFileSync(join(root, 'build', 'assets', 'team photo.svg'), 'utf8')).toBe('<svg>photo</svg>');
  });

  it('rejects encoded traversal in asset references', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  css: assets/override.css\n');
    writeFileSync(join(root, 'assets', 'override.css'), 'body { background: url("../../%2e%2e/secret.png"); }');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await expect(build({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: join(root, 'build'), emptyOutDir: true }, logLevel: 'silent',
    })).rejects.toThrow(/escapes host repository/);
  });

  it('keeps the dev app available when an asset fails containment', async () => {
    const { root, contentRoot } = contentFixture();
    const external = mkdtempSync(join(tmpdir(), 'atlas-invalid-asset-'));
    directories.push(external);
    writeFileSync(join(external, 'secret.txt'), 'secret');
    symlinkSync(external, join(contentRoot, 'outside'), 'junction');
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: content/outside/secret.txt\n');
    writeFileSync(join(root, 'app', 'index.html'), '<html><body>app</body></html>');
    const server = await createServer({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const base = server.resolvedUrls!.local[0];
    expect((await fetch(new URL('/', base))).status).toBe(200);
    expect((await fetch(new URL('content/outside/secret.txt', base))).status).not.toBe(200);
  });

  it('serves configured content assets under a non-root Vite base', async () => {
    const { root, contentRoot } = contentFixture();
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      base: '/nested/',
      plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('/nested/content/themes/extra.yaml', server.resolvedUrls!.local[0]));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('themes: []');
  });

  it('continues serving the app when configuration is temporarily invalid', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding: [');
    writeFileSync(join(root, 'app', 'index.html'), '<html><body>app</body></html>');
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('/', server.resolvedUrls!.local[0]));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('app');
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: assets/logo.svg\n');
    const asset = await fetch(new URL('assets/logo.svg', server.resolvedUrls!.local[0]));
    expect(await asset.text()).toBe('<svg></svg>');
  });

  it('fails production builds when the asset configuration is invalid', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding: [');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await expect(build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: join(root, 'build'), emptyOutDir: true },
      logLevel: 'silent',
    })).rejects.toThrow(/Invalid asset configuration/);
  });

  it('preserves referenced CSS dependencies without copying unrelated files', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(root, 'assets', 'override.css'), '@font-face { src: url("./font.woff2"); }');
    writeFileSync(join(root, 'assets', 'font.woff2'), 'font');
    writeFileSync(join(contentRoot, '.env.local'), 'secret');
    writeFileSync(join(contentRoot, 'draft.md'), 'unpublished draft');
    writeFileSync(join(contentRoot, 'unreferenced.png'), 'unreferenced');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const outputDir = join(root, 'build');
    await build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: outputDir, emptyOutDir: true },
      logLevel: 'silent',
    });

    expect(readFileSync(join(outputDir, 'assets', 'font.woff2'), 'utf8')).toBe('font');
    expect(() => readFileSync(join(outputDir, 'content', '.env.local'))).toThrow();
    expect(() => readFileSync(join(outputDir, 'content', 'draft.md'))).toThrow();
    expect(() => readFileSync(join(outputDir, 'content', 'unreferenced.png'))).toThrow();
    expect(() => readFileSync(join(outputDir, 'assets', 'private.txt'))).toThrow();
  });

  it('serves other providers\' repository media in development without publishing it', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(root, 'assets', 'provider.png'), 'provider');
    writeFileSync(join(root, 'assets', 'withheld.png'), 'withheld');
    writeFileSync(join(root, 'assets', '.hidden.png'), 'hidden');
    writeFileSync(join(contentRoot, 'private.md'),
      '---\nid: private\naccess:\n  visibility: private\nimage: assets/withheld.png\n---\nPrivate');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const options = {
      configFile: false as const, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)], logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0, fs: { deny: ['**/denied.png'] } } });
    writeFileSync(join(root, 'assets', 'denied.png'), 'denied');
    servers.push(server);
    await server.listen();
    const read = async (path: string) => {
      const response = await fetch(new URL(path, server.resolvedUrls!.local[0]), { headers: { accept: 'image/png' } });
      return response.ok ? response.text() : response.status;
    };
    expect(await read('assets/provider.png')).toBe('provider');
    expect(await read('assets/withheld.png')).toBe(404);
    expect(await read('assets/.hidden.png')).not.toBe('hidden');
    expect(await read('assets/denied.png')).not.toBe('denied');
    expect(await read('assets/private.txt')).not.toBe('private');
    await build({ ...options, build: { outDir: join(root, 'build'), emptyOutDir: true } });
    expect(existsSync(join(root, 'build', 'assets', 'provider.png'))).toBe(false);
  });

  it('publishes authored node images named by the Engine manifest', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'assets', 'hero.png'), 'hero');
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify({
      authoredContent: {
        'content/guide.md': '---\nid: guide\ntitle: Guide\nimage: assets/hero.png\n---\nGuide',
      },
    }));
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const outputDir = join(root, 'build');
    await build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: outputDir, emptyOutDir: true },
      logLevel: 'silent',
    });
    expect(readFileSync(join(outputDir, 'assets', 'hero.png'), 'utf8')).toBe('hero');
  });

  it('serves and publishes local README images from the manifest', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'assets', 'readme.png'), 'readme-image');
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify({
      authoredContent: {}, readme: '![Diagram](assets/readme.png)',
    }));
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const options = {
      configFile: false as const, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)], logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0 } });
    servers.push(server);
    await server.listen();
    expect(await (await fetch(new URL('assets/readme.png', server.resolvedUrls!.local[0]))).text()).toBe('readme-image');
    await build({ ...options, build: { outDir: join(root, 'build'), emptyOutDir: true } });
    expect(readFileSync(join(root, 'build', 'assets', 'readme.png'), 'utf8')).toBe('readme-image');
  });

  it.each(['true', 'false'])('discovers current authored media with a stale manifest in development (local=%s)', async (localMode) => {
    process.env.VITE_KB_LOCAL = localMode;
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify({ authoredContent: {} }));
    writeFileSync(join(contentRoot, 'guide.md'), '---\nid: guide\ntitle: Guide\nimage: assets/current.png\n---\nGuide');
    writeFileSync(join(root, 'assets', 'current.png'), 'current-image');
    writeFileSync(join(root, 'README.md'), '![Diagram](assets/readme-live.png)');
    writeFileSync(join(root, 'assets', 'readme-live.png'), 'readme-live');
    const server = await createServer({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 }, logLevel: 'silent',
    });

    servers.push(server);
    await server.listen();
    expect(await (await fetch(new URL('assets/current.png', server.resolvedUrls!.local[0]))).text()).toBe('current-image');
    expect(await (await fetch(new URL('assets/readme-live.png', server.resolvedUrls!.local[0]))).text()).toBe('readme-live');
    writeFileSync(join(root, 'assets', 'readme-new.png'), 'readme-new');
    writeFileSync(join(root, 'README.md'), '![Diagram](assets/readme-new.png)');
    await expect.poll(async () => {
      const response = await fetch(new URL('assets/readme-new.png', server.resolvedUrls!.local[0]));
      return response.status === 200 ? response.text() : '';
    }).toBe('readme-new');
  });

  it('revokes stale manifest media when current authored content is withheld', async () => {
    const { root, contentRoot } = contentFixture();
    const manifest = join(root, 'manifest.json');
    const doc = join(contentRoot, 'guide.md');
    writeFileSync(join(root, 'assets', 'formerly-public.png'), 'formerly-public');
    writeFileSync(manifest, JSON.stringify({
      authoredContent: { 'content/guide.md': '---\nid: guide\nimage: assets/formerly-public.png\n---\nPublic' },
    }));
    writeFileSync(doc, '---\nid: guide\nimage: assets/formerly-public.png\n---\nPublic');
    const server = await createServer({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot, manifest)],
      server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const url = new URL('assets/formerly-public.png', server.resolvedUrls!.local[0]);
    const fetchImage = () => fetch(url, { headers: { accept: 'image/png' } });
    expect((await fetchImage()).status).toBe(200);
    writeFileSync(doc, '---\nid: guide\naccess:\n  visibility: private\nimage: assets/formerly-public.png\n---\nPrivate');
    await expect.poll(async () => (await fetchImage()).status).toBe(404);
    writeFileSync(join(contentRoot, 'shared.md'), '---\nid: shared\nimage: assets/formerly-public.png\n---\nPublic');
    await expect.poll(async () => (await fetchImage()).status).toBe(200);
  });

  it('revokes manifest media after a live document or README is removed', async () => {
    const { root, contentRoot } = contentFixture();
    const manifest = join(root, 'manifest.json');
    const document = join(contentRoot, 'guide.md');
    const readme = join(root, 'README.md');
    const guide = '---\nid: guide\nimage: assets/guide.png\n---\nGuide';
    const intro = '![Intro](assets/intro.png)';
    writeFileSync(join(root, 'assets', 'guide.png'), 'guide');
    writeFileSync(join(root, 'assets', 'intro.png'), 'intro');
    writeFileSync(manifest, JSON.stringify({ authoredContent: { 'content/guide.md': guide }, readme: intro }));
    writeFileSync(document, guide);
    writeFileSync(readme, intro);
    const server = await createServer({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot, manifest)],
      server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const status = async (path: string) =>
      (await fetch(new URL(path, server.resolvedUrls!.local[0]), { headers: { accept: 'image/png' } })).status;
    expect(await status('assets/guide.png')).toBe(200);
    expect(await status('assets/intro.png')).toBe(200);
    rmSync(document);
    rmSync(readme);
    await expect.poll(() => status('assets/guide.png')).toBe(404);
    await expect.poll(() => status('assets/intro.png')).toBe(404);
    writeFileSync(document, guide);
    writeFileSync(readme, intro);
    await expect.poll(() => status('assets/guide.png')).toBe(200);
    await expect.poll(() => status('assets/intro.png')).toBe(200);
  });

  it('tracks root-level authored media when the content directory is absent', async () => {
    const { root, contentRoot } = contentFixture();
    rmSync(contentRoot, { recursive: true });
    const manifest = join(root, 'manifest.json');
    const document = join(root, 'guide.md');
    const publicGuide = '---\nid: guide\nimage: assets/guide.png\n---\nPublic';
    writeFileSync(document, publicGuide);
    writeFileSync(manifest, JSON.stringify({ authoredContent: { 'guide.md': publicGuide } }));
    writeFileSync(join(root, 'first.md'), '---\nid: first\nimage: assets/first.png\n---\nFirst');
    writeFileSync(join(root, 'assets', 'guide.png'), 'guide');
    writeFileSync(join(root, 'assets', 'first.png'), 'first');
    writeFileSync(join(root, 'assets', 'added.png'), 'added');
    const server = await createServer({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot, manifest)],
      server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const status = async (path: string) =>
      (await fetch(new URL(path, server.resolvedUrls!.local[0]), { headers: { accept: 'image/png' } })).status;
    expect(await status('assets/guide.png')).toBe(200);
    expect(await status('assets/first.png')).toBe(200);
    writeFileSync(document, '---\nid: guide\naccess:\n  visibility: private\nimage: assets/guide.png\n---\nPrivate');
    await expect.poll(() => status('assets/guide.png')).toBe(404);
    writeFileSync(join(root, 'added.md'), '---\nid: added\nimage: assets/added.png\n---\nAdded');
    await expect.poll(() => status('assets/added.png')).toBe(200);
    writeFileSync(document, publicGuide);
    await expect.poll(() => status('assets/guide.png')).toBe(200);
    rmSync(document);
    await expect.poll(() => status('assets/guide.png')).toBe(404);
    writeFileSync(document, publicGuide);
    await expect.poll(() => status('assets/guide.png')).toBe(200);
  });

  it('switches to root-level content when the content directory is removed during development', async () => {
    const { root, contentRoot } = contentFixture();
    const guide = '---\nid: guide\nimage: assets/guide.png\n---\nGuide';
    const manifest = join(root, 'manifest.json');
    writeFileSync(join(contentRoot, 'guide.md'), guide);
    writeFileSync(manifest, JSON.stringify({ authoredContent: { 'content/guide.md': guide } }));
    writeFileSync(join(root, 'assets', 'guide.png'), 'guide');
    writeFileSync(join(root, 'assets', 'root.png'), 'root');
    writeFileSync(join(root, 'assets', 'replacement.png'), 'replacement');
    const server = await createServer({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot, manifest)],
      server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const status = async (path: string) =>
      (await fetch(new URL(path, server.resolvedUrls!.local[0]), { headers: { accept: 'image/png' } })).status;
    expect(await status('assets/guide.png')).toBe(200);
    rmSync(contentRoot, { recursive: true });
    await expect.poll(() => status('assets/guide.png')).toBe(404);
    writeFileSync(join(root, 'root.md'), '---\nid: root\nimage: assets/root.png\n---\nRoot');
    await expect.poll(() => status('assets/root.png')).toBe(200);
    mkdirSync(contentRoot);
    writeFileSync(join(contentRoot, 'replacement.md'), '---\nid: replacement\nimage: assets/replacement.png\n---\nReplacement');
    await expect.poll(() => status('assets/replacement.png')).toBe(200);
    await expect.poll(() => status('assets/root.png')).toBe(404);
    writeFileSync(join(contentRoot, 'replacement.md'), '---\nid: replacement\naccess:\n  visibility: private\nimage: assets/replacement.png\n---\nPrivate');
    await expect.poll(() => status('assets/replacement.png')).toBe(404);
  });

  it('does not expose stale manifest media from observed root documents after switching content directories', async () => {
    const { root, contentRoot } = contentFixture();
    rmSync(contentRoot, { recursive: true });
    const manifest = join(root, 'manifest.json');
    const document = join(root, 'guide.md');
    const guide = '---\nid: guide\nimage: assets/guide.png\n---\nPublic';
    const remote = '---\nid: remote\nimage: assets/remote.png\n---\nRemote';
    writeFileSync(document, guide);
    writeFileSync(manifest, JSON.stringify({ authoredContent: { 'guide.md': guide, 'remote.md': remote } }));
    writeFileSync(join(root, 'assets', 'guide.png'), 'guide');
    writeFileSync(join(root, 'assets', 'remote.png'), 'remote');
    const server = await createServer({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot, manifest)],
      server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const status = async (path: string) =>
      (await fetch(new URL(path, server.resolvedUrls!.local[0]), { headers: { accept: 'image/png' } })).status;
    expect(await status('assets/guide.png')).toBe(200);
    expect(await status('assets/remote.png')).toBe(200);
    mkdirSync(contentRoot);
    writeFileSync(document, '---\nid: guide\naccess:\n  visibility: private\nimage: assets/guide.png\n---\nPrivate');
    await expect.poll(() => status('assets/guide.png')).toBe(404);
    expect(await status('assets/remote.png')).toBe(200);
    writeFileSync(join(contentRoot, 'shared.md'), '---\nid: shared\nimage: assets/guide.png\n---\nPublic');
    await expect.poll(() => status('assets/guide.png')).toBe(200);
    rmSync(join(contentRoot, 'shared.md'));
    await expect.poll(() => status('assets/guide.png')).toBe(404);
    rmSync(contentRoot, { recursive: true });
    await expect.poll(() => status('assets/guide.png')).toBe(404);
    writeFileSync(document, guide);
    await expect.poll(() => status('assets/guide.png')).toBe(200);
  });

  it('revokes filesystem module access when authored media becomes private', async () => {
    const { root, contentRoot } = contentFixture();
    const document = join(contentRoot, 'guide.md');
    const image = join(root, 'assets', 'guide.png');
    writeFileSync(image, 'guide');
    writeFileSync(document, '---\nid: guide\nimage: assets/guide.png\n---\nPublic');
    const server = await createServer({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const fsUrl = `/@fs/${image.replaceAll('\\', '/').replace(/^\/+/, '')}?raw`;
    expect((await fetch(new URL(fsUrl, server.resolvedUrls!.local[0]))).status).toBe(200);
    await server.transformRequest(fsUrl);
    expect(server.environments.client.moduleGraph.getModulesByFile(image.replaceAll('\\', '/'))?.size).toBeGreaterThan(0);
    writeFileSync(document, '---\nid: guide\naccess:\n  visibility: private\nimage: assets/guide.png\n---\nPrivate');
    await expect.poll(async () => (await fetch(new URL(fsUrl, server.resolvedUrls!.local[0]))).status).toBe(403);
  });

  it('does not publish authored documents named as images', async () => {
    const { root, contentRoot } = contentFixture();
    const manifest = join(root, 'manifest.json');
    writeFileSync(join(contentRoot, 'private.md'), '---\nid: private\naccess:\n  visibility: private\n---\nsecret');
    writeFileSync(manifest, JSON.stringify({
      authoredContent: { 'content/guide.md': '---\nid: guide\n---\n![secret](content/private.md)' },
    }));
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await build({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot, manifest)],
      build: { outDir: join(root, 'build') }, logLevel: 'silent',
    });
    expect(() => readFileSync(join(root, 'build', 'content', 'private.md'))).toThrow();
  });

  it.each(['true', 'false'])('serves authored media in development without a generated manifest (local=%s)', async (localMode) => {
    process.env.VITE_KB_LOCAL = localMode;
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(contentRoot, 'guide.md'), '---\nid: guide\ntitle: Guide\nimage: assets/hero.png\n---\nGuide');
    writeFileSync(join(root, 'assets', 'hero.png'), 'hero');
    const server = await createServer({
      configFile: false, root: join(root, 'app'), plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('assets/hero.png', server.resolvedUrls!.local[0]));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('hero');
    writeFileSync(join(root, 'assets', 'updated.png'), 'updated');
    writeFileSync(join(contentRoot, 'guide.md'), '---\nid: guide\ntitle: Guide\nimage: assets/updated.png\n---\nGuide');
    await expect.poll(async () => {
      const updated = await fetch(new URL('assets/updated.png', server.resolvedUrls!.local[0]));
      return updated.status === 200 ? updated.text() : '';
    }).toBe('updated');
  });

  it('publishes inline images rendered from authored Markdown', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'assets', 'inline.png'), 'inline-image');
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify({
      authoredContent: {
        'content/guide.md': '---\nid: guide\ntitle: Guide\n---\n![Diagram](assets/inline.png)',
      },
    }));
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const outputDir = join(root, 'build');
    await build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: outputDir, emptyOutDir: true },
      logLevel: 'silent',
    });
    expect(readFileSync(join(outputDir, 'assets', 'inline.png'), 'utf8')).toBe('inline-image');
  });

  it('publishes local picture source candidates rendered from authored Markdown', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'assets', 'large.png'), 'large-image');
    writeFileSync(join(root, 'assets', 'small.png'), 'small-image');
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify({
      authoredContent: {
        'content/guide.md': '---\nid: guide\ntitle: Guide\n---\n<picture><source srcset="assets/large.png 2x"><img src="assets/small.png"></picture>',
      },
    }));
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const outputDir = join(root, 'build');
    await build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: outputDir, emptyOutDir: true },
      logLevel: 'silent',
    });
    expect(readFileSync(join(outputDir, 'assets', 'large.png'), 'utf8')).toBe('large-image');
    expect(readFileSync(join(outputDir, 'assets', 'small.png'), 'utf8')).toBe('small-image');
  });

  it('uses an explicitly supplied manifest when no content root is passed', async () => {
    const { root } = contentFixture();
    process.env.VITE_KB_HOST_ROOT = root;
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'assets', 'host.png'), 'host-image');
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify({
      authoredContent: {
        'content/guide.md': '---\nid: guide\ntitle: Guide\nimage: assets/host.png\n---\nGuide',
      },
    }));
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const outputDir = join(root, 'build');
    await build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(undefined, join(root, 'src', 'generated', 'repo-manifest.json'))],
      build: { outDir: outputDir, emptyOutDir: true },
      logLevel: 'silent',
    });
    expect(readFileSync(join(outputDir, 'assets', 'host.png'), 'utf8')).toBe('host-image');
  });

  it('uses the template manifest source for vendored authored media', async () => {
    const { root, contentRoot } = contentFixture();
    const manifest = join(root, '.kbx', 'src', 'generated', 'repo-manifest.json');
    mkdirSync(join(root, '.kbx', 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'assets', 'vendored.png'), 'vendored-image');
    writeFileSync(manifest, JSON.stringify({
      authoredContent: {
        'content/guide.md': '---\nid: guide\ntitle: Guide\nimage: assets/vendored.png\n---\nGuide',
      },
    }));
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await build({
      configFile: false, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot, manifest)],
      build: { outDir: join(root, 'build'), emptyOutDir: true }, logLevel: 'silent',
    });
    expect(readFileSync(join(root, 'build', 'assets', 'vendored.png'), 'utf8')).toBe('vendored-image');
  });

  it('warns without failing a local build when configured assets are missing', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(contentRoot, 'config.yaml'), `branding:
  logo: assets/missing-logo.svg
  favicon: assets/missing-favicon.svg
  css: assets/missing.css
theme:
  themesFile: assets/missing-themes.yaml
  moduleUrl: assets/missing-theme.js
`);
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const logger = createLogger('silent');
    const warn = vi.spyOn(logger, 'warn');
    await build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: join(root, 'build'), emptyOutDir: true },
      customLogger: logger,
    });
    for (const asset of ['missing-logo.svg', 'missing-favicon.svg', 'missing.css', 'missing-themes.yaml', 'missing-theme.js']) {
      expect(warn.mock.calls.some(([message]) => message.includes(asset))).toBe(true);
    }
    expect(readFileSync(join(root, 'build', 'index.html'), 'utf8')).toContain('<html>');
  });

  it('builds remote mode without requiring host copies of remote assets', async () => {
    const { root, contentRoot } = contentFixture();
    process.env.VITE_KB_LOCAL = 'false';
    mkdirSync(join(root, 'public'));
    writeFileSync(join(root, 'public', 'published.svg'), 'public');
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: assets/remote.svg\n');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      build: { outDir: join(root, 'build'), emptyOutDir: true },
      logLevel: 'silent',
    });
    expect(readFileSync(join(root, 'build', 'published.svg'), 'utf8')).toBe('public');
  });

  it('rejects a host asset that would overwrite a generated build file', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: index.html\n');
    writeFileSync(join(root, 'index.html'), 'host asset');
    writeFileSync(join(root, 'app', 'index.html'), '<html><body>application</body></html>');
    await expect(build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: join(root, 'build'), emptyOutDir: true },
      logLevel: 'silent',
    })).rejects.toThrow(/colli|overwrite|already exists/i);
  });

  it('rejects different host files mapped to the same asset URL', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(contentRoot, 'assets'), { recursive: true });
    writeFileSync(join(contentRoot, 'assets', 'style.css'), 'body{background:url("./logo.svg")}');
    writeFileSync(join(contentRoot, 'assets', 'logo.svg'), '<svg>other</svg>');
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: assets/logo.svg\n  css: assets/style.css\n');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await expect(build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: join(root, 'build'), emptyOutDir: true },
      logLevel: 'silent',
    })).rejects.toThrow(/colli|conflict/i);
  });

  it('does not publish an asset denied by the Vite filesystem policy', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: assets/logo.svg\n');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await expect(build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { fs: { deny: ['**/logo.svg'] } },
      build: { outDir: join(root, 'build'), emptyOutDir: true },
      logLevel: 'silent',
    })).rejects.toThrow(/denied|not allowed|filesystem/i);
  });

  it('serves JavaScript theme modules with a JavaScript MIME type', async () => {
    const { root, contentRoot } = contentFixture();
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 },
      logLevel: 'silent',
    });

    servers.push(server);
    await server.listen();
    for (const file of ['custom.js', 'custom.mjs']) {
      writeFileSync(join(contentRoot, 'config.yaml'), `theme:\n  moduleUrl: content/themes/${file}\n`);
      const response = await fetch(new URL(`content/themes/${file}`, server.resolvedUrls!.local[0]));
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('javascript');
    }
  });

  it('bundles theme modules with local and bare imports in dev and production', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'node_modules', 'theme-dependency'), { recursive: true });
    writeFileSync(join(root, 'node_modules', 'theme-dependency', 'package.json'),
      '{"name":"theme-dependency","type":"module","exports":"./index.js"}');
    writeFileSync(join(root, 'node_modules', 'theme-dependency', 'index.js'), 'export const brand = "ocean";');
    writeFileSync(join(root, 'assets', 'colors.mjs'), 'export const shade = "blue";');
    writeFileSync(join(root, 'assets', 'theme.mjs'),
      'import { brand } from "theme-dependency"; import { shade } from "./colors.mjs"; export default { brand, shade };');
    writeFileSync(join(root, 'app', 'index.html'), '<html><body>app</body></html>');
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('assets/theme.mjs', server.resolvedUrls!.local[0]));
    const code = await response.text();
    expect(response.status).toBe(200);
    expect(code).toContain('ocean');
    expect(code).toContain('blue');
    expect(code).not.toContain('from "theme-dependency"');
    const outputDir = join(root, 'build');
    await build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: outputDir, emptyOutDir: true },
      logLevel: 'silent',
    });
    const output = readFileSync(join(outputDir, 'assets', 'theme.mjs'), 'utf8');
    expect(output).toContain('ocean');
    expect(output).toContain('blue');
    expect(output).not.toContain('from "theme-dependency"');
  });

  it('bundles a theme importing the installed Fluent UI package', async () => {
    const { root, contentRoot } = contentFixture();
    symlinkSync(join(process.cwd(), 'node_modules'), join(root, 'node_modules'), 'junction');
    writeFileSync(join(root, 'assets', 'theme.mjs'),
      'import { webDarkTheme } from "@fluentui/react-components"; export default webDarkTheme;');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const outputDir = join(root, 'build');
    await build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: outputDir, emptyOutDir: true },
      logLevel: 'silent',
    });
    const output = readFileSync(join(outputDir, 'assets', 'theme.mjs'), 'utf8');
    expect(output).not.toContain('from "@fluentui/react-components"');
    expect(output).toContain('colorNeutralBackground1');
  });

  it('bundles dependencies installed under a hidden vendored template directory', async () => {
    const { root, contentRoot } = contentFixture();
    const dependencies = join(root, '.kbx', 'node_modules');
    mkdirSync(join(dependencies, 'theme-dependency'), { recursive: true });
    writeFileSync(join(dependencies, 'theme-dependency', 'index.mjs'), 'export default "vendored-theme";');
    writeFileSync(join(root, 'assets', 'theme.mjs'),
      'import value from "../.kbx/node_modules/theme-dependency/index.mjs"; export default value;');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await build({
      configFile: false, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot, undefined, dependencies)],
      build: { outDir: join(root, 'build'), emptyOutDir: true }, logLevel: 'silent',
    });
    expect(readFileSync(join(root, 'build', 'assets', 'theme.mjs'), 'utf8')).toContain('vendored-theme');
    writeFileSync(join(dependencies, 'theme-dependency', '.private.mjs'), 'export default "private";');
    writeFileSync(join(root, 'assets', 'theme.mjs'),
      'import value from "../.kbx/node_modules/theme-dependency/.private.mjs"; export default value;');
    await expect(build({
      configFile: false, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot, undefined, dependencies)],
      build: { outDir: join(root, 'build'), emptyOutDir: true }, logLevel: 'silent',
    })).rejects.toThrow(/outside the permitted host files/);
  });

  it('resolves bare theme dependencies from the vendored template when the host lacks them', async () => {
    const { root, contentRoot } = contentFixture();
    const dependencies = join(root, '.kbx', 'node_modules');
    mkdirSync(join(dependencies, 'theme-dependency'), { recursive: true });
    writeFileSync(join(dependencies, 'theme-dependency', 'package.json'),
      '{"name":"theme-dependency","type":"module","exports":"./index.mjs"}');
    writeFileSync(join(dependencies, 'theme-dependency', 'index.mjs'), 'export default "vendored-bare";');
    writeFileSync(join(root, 'assets', 'theme.mjs'),
      'import value from "theme-dependency"; export default value;');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const options = {
      configFile: false as const, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot, undefined, dependencies)], logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0 } });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('assets/theme.mjs', server.resolvedUrls!.local[0]));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('vendored-bare');
    await build({ ...options, build: { outDir: join(root, 'build'), emptyOutDir: true } });
    expect(readFileSync(join(root, 'build', 'assets', 'theme.mjs'), 'utf8')).toContain('vendored-bare');
    mkdirSync(join(root, 'node_modules', 'theme-dependency'), { recursive: true });
    writeFileSync(join(root, 'node_modules', 'theme-dependency', 'package.json'),
      '{"name":"theme-dependency","type":"module","exports":"./index.mjs"}');
    writeFileSync(join(root, 'node_modules', 'theme-dependency', 'index.mjs'), 'export default "host-preferred";');
    const preferred = await fetch(new URL('assets/theme.mjs', server.resolvedUrls!.local[0]));
    expect(await preferred.text()).toContain('host-preferred');
  });

  it('bundles a configured theme module from host public in development and production', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'public', 'themes'), { recursive: true });
    mkdirSync(join(root, 'themes'));
    writeFileSync(join(root, 'themes', 'custom.mjs'), 'export default "host-root";');
    writeFileSync(join(root, 'public', 'themes', 'custom.mjs'), 'import "./theme.css"; export default { brand: "public-theme" };');
    writeFileSync(join(root, 'public', 'themes', 'theme.css'), 'body { color: red }');
    writeFileSync(join(contentRoot, 'config.yaml'), 'theme:\n  moduleUrl: themes/custom.mjs\n');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const options = {
      configFile: false as const, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)], logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0 } });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('themes/custom.mjs', server.resolvedUrls!.local[0]));
    expect(await response.text()).toContain('document.createElement("style")');
    await build({ ...options, build: { outDir: join(root, 'build'), emptyOutDir: true } });
    expect(readFileSync(join(root, 'build', 'themes', 'custom.mjs'), 'utf8')).toContain('document.createElement("style")');
  });

  it('uses the deployment base for root-relative public assets in theme CSS', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'public', 'assets'), { recursive: true });
    writeFileSync(join(root, 'public', 'assets', 'theme-bg.svg'), '<svg></svg>');
    writeFileSync(join(root, 'assets', 'theme.mjs'), 'import "./theme.css"; export default {};');
    writeFileSync(join(root, 'assets', 'theme.css'), 'body { background: url("/assets/theme-bg.svg") }');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await build({
      configFile: false, root: join(root, 'app'), base: '/kb/',
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      build: { outDir: join(root, 'build'), emptyOutDir: true }, logLevel: 'silent',
    });
    expect(readFileSync(join(root, 'build', 'assets', 'theme.mjs'), 'utf8')).toContain('/kb/assets/theme-bg.svg');
  });

  it('keeps valid content media available when another reference is rejected or missing', async () => {
    const { root, contentRoot } = contentFixture();
    const manifest = join(root, 'manifest.json');
    writeFileSync(join(root, 'assets', 'good.png'), 'good-image');
    writeFileSync(manifest, JSON.stringify({
      authoredContent: {},
      readme: '![bad](../private.png) ![missing](assets/missing.png) ![good](assets/good.png)',
    }));
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const options = {
      configFile: false as const, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot, manifest)], logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0 } });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('assets/good.png', server.resolvedUrls!.local[0]));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('good-image');
    await build({ ...options, build: { outDir: join(root, 'build'), emptyOutDir: true } });
    expect(readFileSync(join(root, 'build', 'assets', 'good.png'), 'utf8')).toBe('good-image');
  });

  it('does not publish media referenced only by access-withheld authored content', async () => {
    const { root, contentRoot } = contentFixture();
    const manifest = join(root, 'manifest.json');
    writeFileSync(join(contentRoot, 'config.yaml'), 'title: Fixture');
    for (const name of ['private.png', 'sprite.png', 'embedded.png', 'shared.png']) {
      writeFileSync(join(root, 'assets', name), name);
    }
    writeFileSync(manifest, JSON.stringify({
      authoredContent: {
        'private.md': '---\nid: private\naccess:\n  visibility: private\nimage: assets/private.png\nsprite: assets/sprite.png\n---\n![hidden](assets/embedded.png)\n![shared](assets/shared.png)',
        'public.md': '---\nid: public\n---\n![shared](assets/shared.png)',
      },
    }));
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const options = {
      configFile: false as const, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot, manifest)], logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0 } });
    servers.push(server);
    await server.listen();
    const base = server.resolvedUrls!.local[0];
    const privateResponse = await fetch(new URL('assets/private.png', base), { headers: { accept: 'image/png' } });
    expect(privateResponse.status).toBe(404);
    expect(await (await fetch(new URL('assets/shared.png', base))).text()).toBe('shared.png');
    await build({ ...options, build: { outDir: join(root, 'build'), emptyOutDir: true } });
    for (const name of ['private.png', 'sprite.png', 'embedded.png']) {
      expect(() => readFileSync(join(root, 'build', 'assets', name))).toThrow();
    }
    expect(readFileSync(join(root, 'build', 'assets', 'shared.png'), 'utf8')).toBe('shared.png');
  });

  it('rejects public theme modules and dependencies redirected outside public', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'public', 'themes'), { recursive: true });
    mkdirSync(join(root, 'private'));
    writeFileSync(join(root, 'private', 'secret.mjs'), 'export default "secret";');
    symlinkSync(join(root, 'private'), join(root, 'public', 'themes', 'linked'), 'junction');
    writeFileSync(join(contentRoot, 'config.yaml'), 'theme:\n  moduleUrl: themes/linked/secret.mjs\n');
    const server = await createServer({
      configFile: false, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const base = server.resolvedUrls!.local[0];
    expect((await fetch(new URL('themes/linked/secret.mjs', base))).status).toBe(403);
    writeFileSync(join(contentRoot, 'config.yaml'), 'theme:\n  moduleUrl: themes/custom.mjs\n');
    writeFileSync(join(root, 'public', 'themes', 'custom.mjs'), 'import value from "./linked/secret"; export default value;');
    const response = await fetch(new URL('themes/custom.mjs', base));
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('export default "secret"');
  });

  it('bundles theme CSS using a web-root-relative image', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(root, 'assets', 'background.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    writeFileSync(join(root, 'assets', 'theme.css'), 'body{background:url("/assets/background.svg")}');
    writeFileSync(join(root, 'assets', 'theme.mjs'), 'import "./theme.css"; export default {};');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const options = {
      configFile: false as const, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)], logLevel: 'silent' as const,
    };
    const server = await createServer({ ...options, server: { port: 0 } });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('assets/theme.mjs', server.resolvedUrls!.local[0]));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('data:image/svg+xml');
    await build({ ...options, build: { outDir: join(root, 'build'), emptyOutDir: true } });
    expect(readFileSync(join(root, 'build', 'assets', 'theme.mjs'), 'utf8')).toContain('data:image/svg+xml');
  });

  it('rejects theme CSS that escapes the host public directory through a symlink', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'public'));
    mkdirSync(join(root, 'private'));
    writeFileSync(join(root, 'private', 'background.svg'), '<svg></svg>');
    symlinkSync(join(root, 'private'), join(root, 'public', 'assets'), 'junction');
    writeFileSync(join(root, 'assets', 'theme.css'), 'body{background:url("/assets/background.svg")}');
    writeFileSync(join(root, 'assets', 'theme.mjs'), 'import "./theme.css"; export default {};');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await expect(build({
      configFile: false, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: join(root, 'build'), emptyOutDir: true }, logLevel: 'silent',
    })).rejects.toThrow(/public/i);
  });

  it('uses the host public asset for a web-root-relative theme CSS URL', async () => {
    const { root, contentRoot } = contentFixture();
    mkdirSync(join(root, 'public', 'assets'), { recursive: true });
    writeFileSync(join(root, 'public', 'assets', 'background.svg'), 'public-background');
    writeFileSync(join(root, 'assets', 'background.svg'), 'host-background');
    writeFileSync(join(root, 'assets', 'theme.css'), 'body{background:url("/assets/background.svg")}');
    writeFileSync(join(root, 'assets', 'theme.mjs'), 'import "./theme.css"; export default {};');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await build({
      configFile: false, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot), hostPublicAssetsPlugin(root)],
      build: { outDir: join(root, 'build'), emptyOutDir: true }, logLevel: 'silent',
    });
    expect(readFileSync(join(root, 'build', 'assets', 'background.svg'), 'utf8')).toBe('public-background');
    expect(readFileSync(join(root, 'build', 'assets', 'theme.mjs'), 'utf8')).toContain('/assets/background.svg');
  });

  it('rejects denied theme dependencies during production bundling', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(root, 'assets', 'colors.mjs'), 'export default "private";');
    writeFileSync(join(root, 'assets', 'theme.mjs'),
      'import colors from "./colors.mjs"; export default colors;');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await expect(build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { fs: { deny: ['**/colors.mjs'] } },
      build: { outDir: join(root, 'build'), emptyOutDir: true },
      logLevel: 'silent',
    })).rejects.toThrow(/outside the permitted host files/);
  });

  it('rejects theme imports of hidden or external host files', async () => {
    const { root, contentRoot } = contentFixture();
    const external = mkdtempSync(join(tmpdir(), 'atlas-theme-external-'));
    directories.push(external);
    writeFileSync(join(external, 'secret.mjs'), 'export default "secret";');
    symlinkSync(external, join(root, 'assets', 'outside'), 'junction');
    writeFileSync(join(root, 'assets', '.secret.mjs'), 'export default "secret";');
    writeFileSync(join(root, 'assets', '.secret.png'), 'secret');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    for (const dependency of ['./.secret.mjs', './.secret.mjs?raw', './outside/secret.mjs']) {
      writeFileSync(join(root, 'assets', 'theme.mjs'),
        `import value from "${dependency}"; export default value;`);
      await expect(build({
        configFile: false,
        root: join(root, 'app'),
        plugins: [hostContentAssetsPlugin(contentRoot)],
        build: { outDir: join(root, 'build'), emptyOutDir: true },
        logLevel: 'silent',
      })).rejects.toThrow(/outside the permitted host files/);
    }
    for (const source of [
      'import value from "./.secret.png?inline"; export default value;',
      'export default import.meta.glob("./outside/*.mjs", { eager: true, query: "?raw", import: "default" });',
    ]) {
      writeFileSync(join(root, 'assets', 'theme.mjs'), source);
      await expect(build({
        configFile: false,
        root: join(root, 'app'),
        plugins: [hostContentAssetsPlugin(contentRoot)],
        build: { outDir: join(root, 'build'), emptyOutDir: true },
        logLevel: 'silent',
      })).rejects.toThrow(/outside the permitted host files/);
    }
  });

  it('rejects explicit hidden files through theme glob imports', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(root, 'assets', '.secret.mjs'), 'export default "private-sentinel-value";');
    writeFileSync(join(root, 'assets', 'theme.mjs'),
      'export default import.meta.glob("./.secret.*", { eager: true, query: "?raw", import: "default" });');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await expect(build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: join(root, 'build'), emptyOutDir: true },
      logLevel: 'silent',
    })).rejects.toThrow(/outside the permitted host files/);
  });

  it('rejects hidden or external files referenced by theme asset URLs', async () => {
    const { root, contentRoot } = contentFixture();
    const external = mkdtempSync(join(tmpdir(), 'atlas-theme-url-external-'));
    directories.push(external);
    writeFileSync(join(external, 'secret.png'), 'secret');
    symlinkSync(external, join(root, 'assets', 'outside'), 'junction');
    writeFileSync(join(root, 'assets', '.secret.png'), 'secret');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    for (const reference of ['./.secret.png', './.secret.png?inline', './outside/secret.png']) {
      writeFileSync(join(root, 'assets', 'theme.mjs'),
        `export default new URL("${reference}", import.meta.url).href;`);
      await expect(build({
        configFile: false,
        root: join(root, 'app'),
        plugins: [hostContentAssetsPlugin(contentRoot)],
        build: { outDir: join(root, 'build'), emptyOutDir: true },
        logLevel: 'silent',
      })).rejects.toThrow(/outside the permitted host files/);
    }
  });

  it('bundles CSS imports and their relative assets with a theme module', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(root, 'assets', 'font.woff2'), 'font-data');
    writeFileSync(join(root, 'assets', 'font.css'), '@font-face{font-family:theme;src:url("./font.woff2")}');
    writeFileSync(join(root, 'assets', 'theme.css'), '@import "./font.css";');
    writeFileSync(join(root, 'assets', 'theme.mjs'),
      'import "./theme.css"; export default { brand: "ocean" };');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    const outputDir = join(root, 'build');
    await build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: outputDir, emptyOutDir: true },
      logLevel: 'silent',
    });
    const output = readFileSync(join(outputDir, 'assets', 'theme.mjs'), 'utf8');
    expect(output).toContain('@font-face');
    expect(output).toContain('Zm9udC1kYXRh');
  });

  it('rejects private assets referenced through imported theme CSS', async () => {
    const { root, contentRoot } = contentFixture();
    const external = mkdtempSync(join(tmpdir(), 'atlas-theme-css-external-'));
    directories.push(external);
    writeFileSync(join(external, 'secret.png'), 'secret');
    symlinkSync(external, join(root, 'assets', 'outside'), 'junction');
    writeFileSync(join(root, 'assets', '.secret.png'), 'secret');
    writeFileSync(join(root, 'assets', 'theme.mjs'), 'import "./theme.css"; export default {};');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    for (const reference of ['./.secret.png', './outside/secret.png']) {
      writeFileSync(join(root, 'assets', 'theme.css'), `body{background:url("${reference}")}`);
      await expect(build({
        configFile: false,
        root: join(root, 'app'),
        plugins: [hostContentAssetsPlugin(contentRoot)],
        build: { outDir: join(root, 'build'), emptyOutDir: true },
        logLevel: 'silent',
      })).rejects.toThrow(/outside the permitted host files/);
    }
  });

  it('serves configured repository assets without exposing unrelated host files', async () => {
    const { root, contentRoot } = contentFixture();
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const base = server.resolvedUrls!.local[0];
    const logo = await fetch(new URL('assets/logo.svg', base));
    expect(logo.status).toBe(200);
    expect(await logo.text()).toBe('<svg></svg>');
    const theme = await fetch(new URL('assets/theme.mjs', base));
    expect(theme.status).toBe(200);
    expect(theme.headers.get('content-type')).toContain('javascript');
    const privateFile = await fetch(new URL('assets/private.txt', base), { headers: { accept: 'application/json' } });
    expect(privateFile.status).toBe(404);
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: assets/private.txt\n');
    const updated = await fetch(new URL('assets/private.txt', base));
    expect(await updated.text()).toBe('private');
  });

  it('does not expose unconfigured host files through Vite filesystem URLs', async () => {
    const { root, contentRoot } = contentFixture();
    const external = mkdtempSync(join(tmpdir(), 'atlas-fs-external-'));
    directories.push(external);
    writeFileSync(join(external, 'secret.txt'), 'external-secret');
    symlinkSync(external, join(root, 'assets', 'outside'), 'junction');
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const path = join(root, 'assets', 'private.txt').replaceAll('\\', '/');
    for (const suffix of ['', '?raw', '?import']) {
      const response = await fetch(new URL(`/@fs/${path.replace(/^\/+/, '')}${suffix}`, server.resolvedUrls!.local[0]));
      expect(response.status).toBe(403);
    }
    const escape = join(root, 'assets', 'outside', 'secret.txt').replaceAll('\\', '/');
    const escapedResponse = await fetch(new URL(`/@fs/${escape.replace(/^\/+/, '')}`, server.resolvedUrls!.local[0]));
    expect(escapedResponse.status).toBe(403);
  });

  it('serves declared linked-workspace modules without exposing workspace media', async () => {
    const { root, contentRoot } = contentFixture();
    const dependencyRoot = join(root, 'node_modules');
    const workspace = join(root, 'packages', 'view-kit');
    mkdirSync(join(workspace, 'dist'), { recursive: true });
    mkdirSync(join(dependencyRoot, '@fixture'), { recursive: true });
    writeFileSync(join(workspace, 'package.json'), JSON.stringify({
      name: '@fixture/view-kit', type: 'module', exports: './dist/index.js',
    }));
    writeFileSync(join(workspace, 'dist', 'index.js'), 'export const value = "linked";');
    writeFileSync(join(workspace, 'dist', 'private.png'), 'private');
    writeFileSync(join(workspace, 'dist', '.private.js'), 'export const secret = true;');
    const unlisted = join(root, 'packages', 'unlisted', 'index.js');
    mkdirSync(join(root, 'packages', 'unlisted'), { recursive: true });
    writeFileSync(unlisted, 'export const secret = true;');
    writeFileSync(join(root, 'packages', 'unlisted', 'package.json'), '{"name":"@fixture/other"}');
    writeFileSync(join(root, 'app', 'package.json'), JSON.stringify({
      type: 'module', dependencies: { '@fixture/view-kit': '*', '@fixture/impostor': '*' },
    }));
    writeFileSync(join(root, 'app', 'main.js'), 'import { value } from "@fixture/view-kit"; console.log(value);');
    symlinkSync(workspace, join(dependencyRoot, '@fixture', 'view-kit'), 'junction');
    symlinkSync(join(root, 'packages', 'unlisted'), join(dependencyRoot, '@fixture', 'impostor'), 'junction');
    const server = await createServer({
      configFile: false, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot, undefined, dependencyRoot)],
      server: { port: 0 }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    await server.transformRequest('/main.js');
    expect(server.environments.client.moduleGraph.getModulesByFile(join(workspace, 'dist', 'index.js').replaceAll('\\', '/'))?.size).toBeGreaterThan(0);
    const fsUrl = (file: string) => `/@fs/${file.replaceAll('\\', '/').replace(/^\/+/, '')}`;
    const base = server.resolvedUrls!.local[0];
    expect((await fetch(new URL(fsUrl(join(workspace, 'dist', 'index.js')), base))).status).toBe(200);
    await server.transformRequest(`${fsUrl(join(workspace, 'dist', 'private.png'))}?raw`);
    expect((await fetch(new URL(`${fsUrl(join(workspace, 'dist', 'private.png'))}?raw`, base))).status).toBe(403);
    await server.transformRequest(fsUrl(join(workspace, 'dist', '.private.js')));
    await server.transformRequest(fsUrl(unlisted));
    expect((await fetch(new URL(fsUrl(join(workspace, 'dist', '.private.js')), base))).status).toBe(403);
    expect((await fetch(new URL(fsUrl(unlisted), base))).status).toBe(403);
  });

  it('respects Vite deny rules for linked-workspace modules', async () => {
    const { root, contentRoot } = contentFixture();
    const dependencyRoot = join(root, 'node_modules');
    const workspace = join(root, 'packages', 'view-kit');
    mkdirSync(join(workspace, 'dist'), { recursive: true });
    mkdirSync(join(dependencyRoot, '@fixture'), { recursive: true });
    writeFileSync(join(workspace, 'package.json'), '{"name":"@fixture/view-kit","type":"module","exports":"./dist/index.js"}');
    writeFileSync(join(workspace, 'dist', 'index.js'), 'export const value = "linked";');
    writeFileSync(join(root, 'app', 'package.json'), '{"dependencies":{"@fixture/view-kit":"*"}}');
    writeFileSync(join(root, 'app', 'main.js'), 'import { value } from "@fixture/view-kit"; console.log(value);');
    symlinkSync(workspace, join(dependencyRoot, '@fixture', 'view-kit'), 'junction');
    const server = await createServer({
      configFile: false, root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot, undefined, dependencyRoot)],
      server: { port: 0, fs: { deny: ['**/dist/index.js'] } }, logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    await server.transformRequest('/main.js');
    const path = join(workspace, 'dist', 'index.js').replaceAll('\\', '/').replace(/^\/+/, '');
    expect((await fetch(new URL(`/@fs/${path}`, server.resolvedUrls!.local[0]))).status).toBe(403);
  });

  it('respects explicit filesystem allow and deny settings for filesystem URLs', async () => {
    const { root, contentRoot } = contentFixture();
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0, fs: { allow: [root], deny: ['**/private.txt'] } },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const base = server.resolvedUrls!.local[0];
    for (const [file, status] of [['logo.svg', 200], ['private.txt', 403]] as const) {
      const path = join(root, 'assets', file).replaceAll('\\', '/');
      expect((await fetch(new URL(`/@fs/${path.replace(/^\/+/, '')}`, base))).status).toBe(status);
    }
  });

  it('respects Vite host validation and filesystem deny rules', async () => {
    const { root, contentRoot } = contentFixture();
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0, fs: { deny: ['**/override.css'] } },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const base = server.resolvedUrls!.local[0];
    const url = new URL('assets/logo.svg', base);
    // fetch() does not send a custom Host header, so use node:http.
    const statusFor = (host: string) => new Promise<number | undefined>((done, fail) => {
      get(url, { headers: { host } }, response => {
        response.resume();
        done(response.statusCode);
      }).on('error', fail);
    });
    expect(await statusFor(url.host)).toBe(200);
    expect(await statusFor('attacker.example')).toBe(403);
    expect((await fetch(new URL('assets/override.css', base))).status).toBe(403);
  });

  it('rejects configured asset paths that escape the host', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: "%2e%2e/logo.svg"\n');
    await expect(build({
      configFile: false, root: join(root, 'app'), logLevel: 'silent',
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: join(root, 'build'), emptyOutDir: true },
    })).rejects.toThrow(/escapes host repository/);
  });

  it('publishes dependencies of configured public stylesheets and rejects missing imports', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    mkdirSync(join(root, 'public', 'styles'), { recursive: true });
    mkdirSync(join(root, 'styles'), { recursive: true });
    writeFileSync(join(root, 'public', 'styles', 'site.css'), 'body { background: url(./bg.svg) }');
    writeFileSync(join(root, 'styles', 'bg.svg'), '<svg/>');
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  css: styles/site.css\n');
    const options = {
      configFile: false as const, root: join(root, 'app'), logLevel: 'silent' as const,
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: join(root, 'build'), emptyOutDir: true },
    };
    await build(options);
    expect(existsSync(join(root, 'build', 'styles', 'bg.svg'))).toBe(true);
    writeFileSync(join(root, 'public', 'styles', 'site.css'), '@import "./missing.css";');
    await expect(build({ ...options, plugins: [hostContentAssetsPlugin(contentRoot)] }))
      .rejects.toThrow(/missing\.css/);
  });

  it('publishes the manifest config assets when regeneration is skipped', async () => {
    const { root, contentRoot } = contentFixture();
    process.env.VITE_KB_SKIP_REGEN = '1';
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    writeFileSync(join(root, 'assets', 'snapshot.svg'), '<svg/>');
    const manifest = join(root, 'repo-manifest.json');
    writeFileSync(manifest, JSON.stringify({ configRaw: 'branding:\n  logo: assets/snapshot.svg\n' }));
    await build({
      configFile: false, root: join(root, 'app'), logLevel: 'silent',
      plugins: [hostContentAssetsPlugin(contentRoot, manifest)],
      build: { outDir: join(root, 'build'), emptyOutDir: true },
    });
    expect(existsSync(join(root, 'build', 'assets', 'snapshot.svg'))).toBe(true);
    expect(existsSync(join(root, 'build', 'assets', 'logo.svg'))).toBe(false);
  });

  it('serves linked repository attachments in development', async () => {
    const { root, contentRoot } = contentFixture();
    writeFileSync(join(root, 'assets', 'guide.pdf'), 'guide');
    writeFileSync(join(contentRoot, 'guide.md'), '---\nid: guide\ntitle: Guide\n---\n[Download](assets/guide.pdf)\n');
    const server = await createServer({
      configFile: false, root: join(root, 'app'), logLevel: 'silent',
      plugins: [hostContentAssetsPlugin(contentRoot)], server: { port: 0 },
    });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('assets/guide.pdf', server.resolvedUrls!.local[0]));
    expect(await response.text()).toBe('guide');
  });

  it('rejects content symlinks that escape the host content directory', async () => {
    const { root, contentRoot } = contentFixture();
    const external = mkdtempSync(join(tmpdir(), 'atlas-external-'));
    directories.push(external);
    writeFileSync(join(external, 'secret.txt'), 'secret');
    symlinkSync(external, join(contentRoot, 'outside'), 'junction');
    writeFileSync(join(contentRoot, 'config.yaml'), 'branding:\n  logo: content/outside/secret.txt\n');
    const server = await createServer({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      server: { port: 0 },
      logLevel: 'silent',
    });
    servers.push(server);
    await server.listen();
    const response = await fetch(new URL('content/outside/secret.txt', server.resolvedUrls!.local[0]));
    expect(response.status).toBe(403);

    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');
    await expect(build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: join(root, 'build'), emptyOutDir: true },
      logLevel: 'silent',
    })).rejects.toThrow(/within the host repository/i);
  });

  it('includes retained repository content in the production output', async () => {
    const { root, contentRoot } = contentFixture();
    const outputDir = join(root, 'build');
    writeFileSync(join(root, 'app', 'index.html'), '<html></html>');

    await build({
      configFile: false,
      root: join(root, 'app'),
      plugins: [hostContentAssetsPlugin(contentRoot)],
      build: { outDir: outputDir, emptyOutDir: true },
      logLevel: 'silent',
    });

    expect(readFileSync(join(outputDir, 'content', 'themes', 'extra.yaml'), 'utf8')).toBe('themes: []');
    expect(readFileSync(join(outputDir, 'assets', 'logo.svg'), 'utf8')).toBe('<svg></svg>');
    expect(readFileSync(join(outputDir, 'assets', 'theme.mjs'), 'utf8')).toContain('export');
    expect(readFileSync(join(outputDir, 'assets', 'override.css'), 'utf8')).toBe('body {}');
  });
});
