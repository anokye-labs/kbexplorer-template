import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, createServer, type ViteDevServer } from 'vite';
import { manifestPlugin } from '../packages/template-atlas/vite.config';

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
