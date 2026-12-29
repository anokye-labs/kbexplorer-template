import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const exec = promisify(execFile);
const root = resolve(import.meta.dirname, '..');
let dir;
let server;

async function listen(handler = (_req, res) => res.end('OK')) {
  const instance = createServer(handler);
  await new Promise((resolve) => instance.listen(0, resolve));
  return instance;
}

async function run(env = {}, args = []) {
  const available = server ?? await listen();
  const port = available.address().port;
  if (!server) await new Promise((resolve) => available.close(resolve));
  return exec(process.execPath, [join(dir, 'scripts/vr-manifest.mjs'), ...args], {
    env: { ...process.env, VR_TWIN_PORT: String(port), ...env },
    timeout: 15000,
  });
}

async function manifest() {
  return JSON.parse(await readFile(join(dir, 'src/generated/repo-manifest.json'), 'utf8'));
}

async function fixture(files = {}) {
  const tree = Object.keys(files).sort().map((path) => ({ path, type: 'blob' }));
  await writeFile(join(dir, 'twins/github/fixtures/vr-repo.json'), JSON.stringify({ tree, files, dirs: {} }));
}

describe('visual regression manifest fixture isolation', () => {
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vr-manifest-'));
    await mkdir(join(dir, 'scripts'), { recursive: true });
    await mkdir(join(dir, 'content/guides'), { recursive: true });
    await mkdir(join(dir, 'twins/github'), { recursive: true });
    await cp(join(root, 'scripts/vr-manifest.mjs'), join(dir, 'scripts/vr-manifest.mjs'));
    await cp(join(root, 'twins/github/server.js'), join(dir, 'twins/github/server.js'));
    await cp(join(root, 'twins/github/fixtures'), join(dir, 'twins/github/fixtures'), { recursive: true });
    await cp(join(root, 'twins/github/scenarios'), join(dir, 'twins/github/scenarios'), { recursive: true });
    await writeFile(join(dir, 'package.json'), '{"type":"module"}');
    await symlink(join(root, 'node_modules'), join(dir, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    await writeFile(join(dir, 'content/config.yaml'), '{}');
    await fixture();
  });

  afterEach(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    server = undefined;
    await rm(dir, { recursive: true, force: true });
  });

  it('uses the pinned theme outside content and live themes inside content', async () => {
    await fixture({ 'theme.yaml': 'pinned theme' });
    await writeFile(join(dir, 'theme.yaml'), 'disk theme');
    await writeFile(join(dir, 'content/config.yaml'), 'theme:\n  themesFile: theme.yaml\n');
    await run();
    expect((await manifest()).themeFileRaw).toBe('pinned theme');
    await writeFile(join(dir, 'content/config.yaml'), 'theme:\n  themesFile: content/theme.yaml\n');
    await writeFile(join(dir, 'content/theme.yaml'), 'live theme');
    await run();
    expect((await manifest()).themeFileRaw).toBe('live theme');
  });

  it('detects an engine bypass of the pinned theme reader', async () => {
    await fixture({ 'theme.yaml': 'pinned theme' });
    await writeFile(join(dir, 'theme.yaml'), 'disk theme');
    await writeFile(join(dir, 'content/config.yaml'), 'theme:\n  themesFile: theme.yaml\n');
    const script = join(dir, 'scripts/vr-manifest.mjs');
    const source = await readFile(script, 'utf8');
    await writeFile(script, source.replace('async resolveThemeFileRaw() {', 'async renamedThemeReader() {'));
    await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining('file reads differ') });
  });

  it('lists live content nodemap directories', async () => {
    await fixture({ 'nodemap.yaml': 'nodes:\n  - id: guides\n    directory: content/guides\n' });
    await run();
    expect((await manifest()).nodemapDirs['content/guides']).toEqual([]);
    await writeFile(join(dir, 'content/guides/new.md'), 'new guide');
    await run();
    expect((await manifest()).nodemapDirs['content/guides']).toEqual([
      { path: 'content/guides/new.md', type: 'blob', size: 9 },
    ]);
    await rm(join(dir, 'content/guides/new.md'));
    await run();
    expect((await manifest()).nodemapDirs['content/guides']).toEqual([]);
  });

  it('normalizes explicit and directory nodemap paths', async () => {
    await writeFile(join(dir, 'nodemap.yaml'), 'nodes:\n  - id: ignored\n    file: ./.gitignore\n  - id: guides\n    directory: ./content/guides\n');
    await fixture({
      'nodemap.yaml': 'nodes:\n  - id: ignored\n    file: ./.gitignore\n  - id: guides\n    directory: ./content/guides\n',
      '.gitignore': '*.ignored\n',
    });
    await run();
    const result = await manifest();
    expect(result.nodemapFiles['./.gitignore']).toBe('*.ignored\n');
    expect(result.nodemapDirs['./content/guides']).toEqual([]);
  });

  it('uses content/config.yml with the same fallback order', async () => {
    await fixture();
    await rm(join(dir, 'content/config.yaml'));
    await writeFile(join(dir, 'content/config.yml'), 'theme:\n  themesFile: content/theme.yml\n');
    await writeFile(join(dir, 'content/theme.yml'), 'live yml theme');
    await run();
    expect((await manifest()).themeFileRaw).toBe('live yml theme');
  });

  it('fails when an expected non-content nodemap file is bypassed', async () => {
    await writeFile(join(dir, 'twins/github/fixtures/vr-repo.json'), JSON.stringify({
      tree: [
        { path: 'nodemap.yaml', type: 'blob' },
      ],
      files: {
        'nodemap.yaml': 'nodes:\n  - id: ignored\n    file: .gitignore\n',
      },
      dirs: {},
      nodemapKeys: ['.gitignore'],
      nodemapDirs: [],
    }));
    await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining('file reads differ') });
  });

  it('fails when a tracked theme is missing from the fixture', async () => {
    await writeFile(join(dir, 'content/config.yaml'), 'theme:\n  themesFile: ./theme.yaml\n');
    await writeFile(join(dir, 'twins/github/fixtures/vr-repo.json'), JSON.stringify({
      commit: 'test',
      tree: [{ path: 'theme.yaml', type: 'blob' }],
      files: {},
      dirs: {},
    }));
    await expect(run()).rejects.toMatchObject({
      stderr: expect.stringContaining('missing from'),
    });
  });

  it.each(['missing', 'yml'])('accepts %s optional maps', async (kind) => {
    await fixture(kind === 'missing' ? {} : {
      'nodemap.yml': 'nodes: []',
      'structured-node-map.yml': 'nodes: []',
    });

    await run();
    const result = await manifest();
    expect(result.nodemapRaw ?? null).toBe(kind === 'missing' ? null : 'nodes: []');
    expect(result.structuredNodeMapRaw ?? null).toBe(kind === 'missing' ? null : 'nodes: []');
  });

  it('prefers yaml over yml for both optional maps', async () => {
    await fixture({
      'nodemap.yaml': 'nodes: []\n# yaml',
      'nodemap.yml': 'nodes: []\n# yml',
      'structured-node-map.yaml': 'nodes: []\n# yaml',
      'structured-node-map.yml': 'nodes: []\n# yml',
    });
    await run();
    expect((await manifest()).nodemapRaw).toContain('# yaml');
    expect((await manifest()).structuredNodeMapRaw).toContain('# yaml');
  });

  it.each(['missing', 'yml'])('refreshes the fixture with %s maps from git', async (kind) => {
    await exec('git', ['init', '-q'], { cwd: dir });
    if (kind === 'yml') {
      await writeFile(join(dir, 'nodemap.yml'), 'nodes: []');
      await writeFile(join(dir, 'structured-node-map.yml'), 'nodes: []');
      await exec('git', ['add', 'nodemap.yml', 'structured-node-map.yml'], { cwd: dir });
    }
    await mkdir(join(dir, '.git-hooks'), { recursive: true });
    await exec('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, '.git-hooks')}`,
      'commit', '-q', '--allow-empty', '-m', 'fixture'], { cwd: dir });
    await run({}, ['--refresh-repo-fixture']);
    const result = await manifest();
    expect(result.nodemapRaw ?? null).toBe(kind === 'missing' ? null : 'nodes: []');
    expect(result.structuredNodeMapRaw ?? null).toBe(kind === 'missing' ? null : 'nodes: []');
  });

  it('indexes explicit dotfiles while refreshing a git fixture', async () => {
    await exec('git', ['init', '-q'], { cwd: dir });
    await writeFile(join(dir, '.gitignore'), '*.ignored\n');
    await writeFile(join(dir, 'nodemap.yaml'), 'nodes:\n  - id: ignored\n    file: .gitignore\n');
    await exec('git', ['add', '.gitignore', 'nodemap.yaml'], { cwd: dir });
    await mkdir(join(dir, '.git-hooks'), { recursive: true });
    await exec('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, '.git-hooks')}`,
      'commit', '-q', '-m', 'fixture'], { cwd: dir });
    await run({}, ['--refresh-repo-fixture']);
    const fx = JSON.parse(await readFile(join(dir, 'twins/github/fixtures/vr-repo.json'), 'utf8'));
    expect(fx.files['.gitignore']).toBe('*.ignored\n');
    expect(fx.nodemapKeys).toContain('.gitignore');
  });

  it('ignores inherited twin scenarios', async () => {
    await run({ TWIN_SCENARIO: 'empty-repo' });
    expect((await manifest()).issues.length).toBeGreaterThan(0);
  });

  it('fails when a twin augmentation fixture is missing', async () => {
    await rm(join(dir, 'twins/github/fixtures/issues.json'));
    await expect(run()).rejects.toMatchObject({
      stderr: expect.stringContaining('augmentation endpoint'),
    });
  });

  it('fails instead of using an unrelated server on the requested port', async () => {
    server = await listen();
    await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining('EADDRINUSE') });
    await expect(readFile(join(dir, 'src/generated/repo-manifest.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
