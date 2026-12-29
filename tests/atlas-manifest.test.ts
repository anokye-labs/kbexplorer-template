import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, createServer, type ViteDevServer } from 'vite';
import { hostContentAssetsPlugin, manifestPlugin } from '../packages/template-atlas/vite.config';

const directories: string[] = [];
const servers: ViteDevServer[] = [];
const local = process.env.VITE_KB_LOCAL;
const skipRegen = process.env.VITE_KB_SKIP_REGEN;

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  if (local === undefined) delete process.env.VITE_KB_LOCAL;
  else process.env.VITE_KB_LOCAL = local;
  if (skipRegen === undefined) delete process.env.VITE_KB_SKIP_REGEN;
  else process.env.VITE_KB_SKIP_REGEN = skipRegen;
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
      const response = await fetch(new URL(`content/themes/${file}`, server.resolvedUrls!.local[0]));
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('javascript');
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

  it('rejects content symlinks that escape the host content directory', async () => {
    const { root, contentRoot } = contentFixture();
    const external = mkdtempSync(join(tmpdir(), 'atlas-external-'));
    directories.push(external);
    writeFileSync(join(external, 'secret.txt'), 'secret');
    symlinkSync(external, join(contentRoot, 'outside'), 'junction');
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
    })).rejects.toThrow(/outside.*content/i);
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
    expect(readFileSync(join(outputDir, 'assets', 'theme.mjs'), 'utf8')).toBe('export default {};');
    expect(readFileSync(join(outputDir, 'assets', 'override.css'), 'utf8')).toBe('body {}');
  });
});
