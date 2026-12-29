import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

const exec = promisify(execFile);
const root = resolve(import.meta.dirname, '..');
let dir;
let server;

function cleanGitEnv(env = process.env) {
  const clean = { ...env };
  for (const key of [
    'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_CEILING_DIRECTORIES',
  ]) delete clean[key];
  return clean;
}

async function execGit(args, options = {}) {
  return exec('git', args, { ...options, env: cleanGitEnv(options.env) });
}

async function listen(handler = (_req, res) => res.end('OK')) {
  const instance = createServer(handler);
  await new Promise((resolve) => instance.listen(0, resolve));
  return instance;
}

async function run(env = {}, args = []) {
  const available = server ?? await listen();
  const port = available.address().port;
  if (!server) await new Promise((resolve) => available.close(resolve));
  const inherited = cleanGitEnv();
  delete inherited.VITE_KB_PATH;
  return exec(process.execPath, [join(dir, 'scripts/vr-manifest.mjs'), ...args], {
    env: { ...inherited, VR_TWIN_PORT: String(port), ...env },
    timeout: 15000,
  });
}

async function manifest() {
  return JSON.parse(await readFile(join(dir, 'src/generated/repo-manifest.json'), 'utf8'));
}

async function fixture(files = {}) {
  const tree = Object.keys(files).sort((a, b) => a.localeCompare(b, 'en-US')).map((path) => ({ path, type: 'blob' }));
  const nodes = parseYaml(files['nodemap.yaml'] ?? files['nodemap.yml'] ?? '{}')?.nodes ?? [];
  const isPinned = (p) => p && !p.replace(/^\.\//, '').startsWith('content/');
  const nodemapKeys = {
    files: nodes.flatMap((node) => [node.file, ...(node.files ?? [])])
      .filter((p) => isPinned(p) && Object.hasOwn(files, p.replace(/^\.\//, ''))),
    dirs: nodes.map((node) => node.directory).filter(isPinned),
  };
  await writeFile(join(dir, 'twins/github/fixtures/vr-repo.json'), JSON.stringify({ tree, files, dirs: {}, nodemapKeys }));
}

describe('visual regression manifest fixture isolation', () => {
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vr-manifest-'));
    await mkdir(join(dir, 'scripts'), { recursive: true });
    await mkdir(join(dir, 'content/guides'), { recursive: true });
    await mkdir(join(dir, 'twins/github'), { recursive: true });
    await cp(join(root, 'scripts/vr-manifest.mjs'), join(dir, 'scripts/vr-manifest.mjs'));
    await cp(join(root, 'scripts/git-snapshot.mjs'), join(dir, 'scripts/git-snapshot.mjs'));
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

  it('accepts a theme path written with backslashes', async () => {
    await fixture({ 'theme.yaml': 'pinned theme' });
    await writeFile(join(dir, 'content/config.yaml'), 'theme:\n  themesFile: .\\theme.yaml\n');
    await run();
    expect((await manifest()).themeFileRaw).toBe('pinned theme');
  });

  it('does not read through a symlink outside the worktree content directory', async () => {
    const external = join(dir, 'external');
    await mkdir(external);
    await writeFile(join(external, 'theme.yaml'), 'outside theme');
    await symlink(external, join(dir, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    await rm(join(dir, 'content/config.yaml'));
    await writeFile(join(dir, 'config.yaml'), 'theme:\n  themesFile: linked/theme.yaml\n');
    await run({}, ['--worktree']);
    expect((await manifest()).themeFileRaw ?? null).toBeNull();
  });

  // File symlinks need elevated rights on Windows.
  it.skipIf(process.platform === 'win32')('does not read a symlinked root config', async () => {
    await writeFile(join(dir, 'config-target'), 'theme:\n  default: light\n');
    await rm(join(dir, 'content/config.yaml'));
    await symlink(join(dir, 'config-target'), join(dir, 'config.yaml'));
    await run({}, ['--worktree']);
    expect((await manifest()).configRaw).toBeNull();
  });

  it('detects an engine bypass of the pinned theme reader', async () => {
    await fixture({ 'theme.yaml': 'pinned theme' });
    await writeFile(join(dir, 'theme.yaml'), 'disk theme');
    await writeFile(join(dir, 'content/config.yaml'), 'theme:\n  themesFile: theme.yaml\n');
    const script = join(dir, 'scripts/vr-manifest.mjs');
    const source = await readFile(script, 'utf8');
    await writeFile(script, source.replace(
      'if (!useWorktree && !isLive(path)) return pin.readFile(path);',
      'if (!useWorktree && !isLive(path)) return readFileSync(join(root, path), "utf8");',
    ));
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

  it('omits content when the directory is missing or a symlink', async () => {
    await rm(join(dir, 'content'), { recursive: true, force: true });
    await run();
    expect((await manifest()).tree).not.toContainEqual({ path: 'content', type: 'tree' });

    const externalContent = join(dir, 'external-content');
    await mkdir(externalContent);
    await writeFile(join(externalContent, 'outside.md'), 'outside');
    await writeFile(join(externalContent, 'config.yaml'), 'theme:\n  themesFile: external-theme.yaml\n');
    await symlink(externalContent, join(dir, 'content'), process.platform === 'win32' ? 'junction' : 'dir');
    await run();
    const result = await manifest();
    expect(result.tree).not.toContainEqual({ path: 'content', type: 'tree' });
    expect(result.tree).not.toContainEqual({ path: 'content/outside.md', type: 'blob' });
    expect(result.configRaw).toBeNull();
  });

  it('does not read or list content through symlinked paths', async () => {
    await fixture({
      'nodemap.yaml': 'nodes:\n  - id: linked-file\n    file: ./content\\linked\\outside.md\n  - id: linked-dir\n    directory: ./content\\linked\n',
    });
    const externalContent = join(dir, 'external-content');
    await mkdir(externalContent);
    await writeFile(join(externalContent, 'outside.md'), 'outside');
    await symlink(externalContent, join(dir, 'content/linked'), process.platform === 'win32' ? 'junction' : 'dir');

    await run();
    const result = await manifest();
    expect(result.tree).not.toContainEqual({ path: 'content/linked', type: 'tree' });
    expect(result.nodemapFiles).not.toHaveProperty('./content\\linked\\outside.md');
    expect(result.nodemapDirs['./content\\linked']).toEqual([]);
  });

  it('sorts live content nodemap directory entries deterministically', async () => {
    await fixture({ 'nodemap.yaml': 'nodes:\n  - id: guides\n    directory: content/guides\n' });
    await writeFile(join(dir, 'content/guides/zeta.md'), 'z');
    await writeFile(join(dir, 'content/guides/alpha.md'), 'a');
    await run();
    expect((await manifest()).nodemapDirs['content/guides'].map((entry) => entry.path)).toEqual([
      'content/guides/alpha.md',
      'content/guides/zeta.md',
    ]);
  });

  it('keeps nested .github entries in the live content walk', async () => {
    await fixture();
    await mkdir(join(dir, 'content/guides/.github'), { recursive: true });
    await writeFile(join(dir, 'content/guides/.github/CODEOWNERS'), '* @maintainers\n');
    await run();
    const tree = (await manifest()).tree;
    expect(tree).toContainEqual({ path: 'content/guides/.github', type: 'tree' });
    expect(tree).toContainEqual({ path: 'content/guides/.github/CODEOWNERS', type: 'blob' });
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
    await execGit(['init', '-q'], { cwd: dir });
    await execGit(['config', 'commit.gpgsign', 'true'], { cwd: dir });
    await mkdir(join(dir, '.git/hooks'), { recursive: true });
    await writeFile(join(dir, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    if (kind === 'yml') {
      await writeFile(join(dir, 'nodemap.yml'), 'nodes: []');
      await writeFile(join(dir, 'structured-node-map.yml'), 'nodes: []');
      await execGit(['add', 'nodemap.yml', 'structured-node-map.yml'], { cwd: dir });
    }
    await execGit(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, 'empty-hooks')}`,
      'commit', '-q', '--allow-empty', '-m', 'fixture'], { cwd: dir });
    await run({}, ['--refresh-repo-fixture']);
    const result = await manifest();
    expect(result.nodemapRaw ?? null).toBe(kind === 'missing' ? null : 'nodes: []');
    expect(result.structuredNodeMapRaw ?? null).toBe(kind === 'missing' ? null : 'nodes: []');
  });

  it('pins the shadowed root config and its theme and content model for fallback', async () => {
    await execGit(['init', '-q'], { cwd: dir });
    await mkdir(join(dir, 'fallback-model'));
    await writeFile(join(dir, 'config.yaml'), 'theme:\n  themesFile: fallback-theme.yaml\nstructuredContent:\n  path: fallback-model\n');
    await writeFile(join(dir, 'fallback-theme.yaml'), 'fallback theme');
    await writeFile(join(dir, 'fallback-model/item.yaml'), 'id: fallback\n');
    await execGit(['add', 'config.yaml', 'fallback-theme.yaml', 'fallback-model'], { cwd: dir });
    await execGit(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, 'empty-hooks')}`,
      'commit', '-q', '-m', 'fallback'], { cwd: dir });
    await run({}, ['--refresh-repo-fixture']);
    await rm(join(dir, 'content/config.yaml'));
    await run();
    const result = await manifest();
    expect(result.configRaw).toContain('fallback-theme.yaml');
    expect(result.themeFileRaw).toBe('fallback theme');
    expect(result.contentModel.files['item.yaml']).toBe('id: fallback\n');
  });

  it.each([false, true])('pins the default fallback model when root config exists: %s', async (hasRootConfig) => {
    await execGit(['init', '-q'], { cwd: dir });
    await mkdir(join(dir, 'content-model'));
    await mkdir(join(dir, 'content/descriptors'));
    await writeFile(join(dir, 'content/config.yaml'), 'structuredContent:\n  path: content/descriptors\n');
    await writeFile(join(dir, 'content-model/item.yaml'), 'id: fallback\n');
    await writeFile(join(dir, 'content-model/CODEOWNERS'), '* @maintainers\n');
    if (hasRootConfig) await writeFile(join(dir, 'config.yaml'), '{}');
    await execGit(['add', 'content-model', ...(hasRootConfig ? ['config.yaml'] : [])], { cwd: dir });
    await execGit(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, 'empty-hooks')}`,
      'commit', '-q', '-m', 'fallback model'], { cwd: dir });

    await run({}, ['--refresh-repo-fixture']);
    await rm(join(dir, 'content/config.yaml'));
    await run();
    const result = await manifest();
    expect(result.contentModel.files).toEqual({ 'item.yaml': 'id: fallback\n' });
    expect(result.structuralFiles['content-model/CODEOWNERS']).toBe('* @maintainers\n');
  });

  it('pins the default model when both live and root configs select custom models', async () => {
    await execGit(['init', '-q'], { cwd: dir });
    await mkdir(join(dir, 'content-model'));
    await mkdir(join(dir, 'root-model'));
    await writeFile(join(dir, 'content/config.yaml'), 'structuredContent:\n  path: content/custom-model\n');
    await writeFile(join(dir, 'config.yaml'), 'structuredContent:\n  path: root-model\n');
    await writeFile(join(dir, 'content-model/item.yaml'), 'id: default\n');
    await writeFile(join(dir, 'root-model/item.yaml'), 'id: root\n');
    await execGit(['add', 'config.yaml', 'content-model', 'root-model'], { cwd: dir });
    await execGit(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, 'empty-hooks')}`,
      'commit', '-q', '-m', 'custom models'], { cwd: dir });
    await run({}, ['--refresh-repo-fixture']);
    await writeFile(join(dir, 'content/config.yaml'), '{}');
    await run();
    const result = await manifest();
    expect(result.contentModel.root).toBe('content-model');
    expect(result.contentModel.files['item.yaml']).toBe('id: default\n');
  });

  it('refreshes when the shadowed root config is invalid YAML', async () => {
    await execGit(['init', '-q'], { cwd: dir });
    await mkdir(join(dir, 'content-model'));
    await writeFile(join(dir, 'config.yaml'), 'theme: [unclosed\n');
    await writeFile(join(dir, 'content-model/item.yaml'), 'id: default\n');
    await execGit(['add', 'config.yaml', 'content-model'], { cwd: dir });
    await execGit(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, 'empty-hooks')}`,
      'commit', '-q', '-m', 'invalid root config'], { cwd: dir });
    await run({}, ['--refresh-repo-fixture']);
    expect((await manifest()).contentModel.files['item.yaml']).toBe('id: default\n');
  });

  it('preserves equals signs in a fixture refresh ref', async () => {
    await execGit(['init', '-q'], { cwd: dir });
    await writeFile(join(dir, 'README.md'), 'first');
    await execGit(['add', 'README.md'], { cwd: dir });
    const commit = async (message) => execGit(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, 'empty-hooks')}`,
      'commit', '-q', '-m', message], { cwd: dir });
    await commit('first');
    await execGit(['branch', 'release'], { cwd: dir });
    await writeFile(join(dir, 'README.md'), 'second');
    await execGit(['add', 'README.md'], { cwd: dir });
    await commit('second');
    const expected = (await execGit(['rev-parse', 'HEAD'], { cwd: dir })).stdout.trim();
    await execGit(['branch', 'release=2026'], { cwd: dir });

    await run({}, ['--refresh-repo-fixture=release=2026']);
    const pin = JSON.parse(await readFile(join(dir, 'twins/github/fixtures/vr-repo.json'), 'utf8'));
    expect(pin.commit).toBe(expected);
    expect((await manifest()).readme).toBe('second');
  });

  it('ignores inherited twin scenarios', async () => {
    await run({ TWIN_SCENARIO: 'empty-repo' });
    expect((await manifest()).issues.length).toBeGreaterThan(0);
  });

  it('fails instead of using an unrelated server on the requested port', async () => {
    server = await listen();
    await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining('EADDRINUSE') });
    await expect(readFile(join(dir, 'src/generated/repo-manifest.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('uses the same fixture ordering under a different host locale', async () => {
    await fixture({ 'CHANGELOG.md': 'changes', 'cat.md': 'cat' });
    await run({ LANG: 'cs_CZ.UTF-8', LC_ALL: 'cs_CZ.UTF-8' });
  });

  it('refreshes and reuses fixture ordering across locales', async () => {
    await execGit(['init', '-q'], { cwd: dir });
    await mkdir(join(dir, 'docs'));
    await writeFile(join(dir, 'docs/CHANGELOG.md'), 'changes');
    await writeFile(join(dir, 'docs/cat.md'), 'cat');
    await writeFile(join(dir, 'nodemap.yaml'), 'nodes:\n  - id: docs\n    directory: docs\n');
    await execGit(['add', 'docs', 'nodemap.yaml'], { cwd: dir });
    await execGit(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, 'empty-hooks')}`,
      'commit', '-q', '-m', 'fixture'], { cwd: dir });
    await run({ LC_ALL: 'cs_CZ.UTF-8' }, ['--refresh-repo-fixture']);
    const refreshed = await readFile(join(dir, 'twins/github/fixtures/vr-repo.json'), 'utf8');
    await run({ LC_ALL: 'en_US.UTF-8' });
    await run({ LC_ALL: 'en_US.UTF-8' }, ['--refresh-repo-fixture']);
    expect(await readFile(join(dir, 'twins/github/fixtures/vr-repo.json'), 'utf8')).toBe(refreshed);
  });

  it('normalizes nodemap paths while preserving the original keys', async () => {
    await fixture({
      'nodemap.yaml': 'nodes:\n  - id: guide\n    file: ./content/guides/new.md\n  - id: pinned\n    file: ./pinned.txt\n  - id: guides\n    directory: ./content/guides\n',
      'pinned.txt': 'pinned',
    });
    await writeFile(join(dir, 'content/guides/new.md'), 'new guide');
    await run();
    const result = await manifest();
    expect(result.nodemapFiles['./content/guides/new.md']).toBe('new guide');
    expect(result.nodemapFiles['./pinned.txt']).toBe('pinned');
    expect(result.nodemapDirs['./content/guides'][0].path).toBe('./content/guides/new.md');
  });

  it('fails when a tracked external theme has not been captured', async () => {
    await fixture();
    await writeFile(join(dir, 'twins/github/fixtures/vr-repo.json'), JSON.stringify({
      tree: [], pinnedBlobs: ['.theme.yaml'], files: {}, dirs: {}, nodemapKeys: { files: [], dirs: [] },
    }));
    await writeFile(join(dir, 'content/config.yaml'), 'theme:\n  themesFile: .theme.yaml\n');
    await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining('--refresh-repo-fixture') });
  });

  it('pins the direct children of the root nodemap directory', async () => {
    const nodemap = 'nodes:\n  - id: root\n    directory: .\n';
    await fixture({ 'nodemap.yaml': nodemap, 'pinned.txt': 'pinned' });
    const fixturePath = join(dir, 'twins/github/fixtures/vr-repo.json');
    const pin = JSON.parse(await readFile(fixturePath, 'utf8'));
    pin.dirs[''] = [
      { path: 'nodemap.yaml', type: 'blob', size: Buffer.byteLength(nodemap) },
      { path: 'pinned.txt', type: 'blob', size: Buffer.byteLength('pinned') },
    ];
    await writeFile(fixturePath, JSON.stringify(pin));

    await run();
    expect((await manifest()).nodemapDirs['.']).toEqual([
      { path: './content', type: 'tree' },
      { path: './nodemap.yaml', type: 'blob', size: Buffer.byteLength(nodemap) },
      { path: './pinned.txt', type: 'blob', size: Buffer.byteLength('pinned') },
    ]);
    await rm(join(dir, 'content'), { recursive: true, force: true });
    await run();
    expect((await manifest()).nodemapDirs['.'].map((entry) => entry.path)).toEqual([
      './nodemap.yaml', './pinned.txt',
    ]);
  });

  it('excludes live content CODEOWNERS from pinned structural keys', async () => {
    await fixture();
    await writeFile(join(dir, 'content/guides/CODEOWNERS'), '* @maintainers\n');
    const fixturePath = join(dir, 'twins/github/fixtures/vr-repo.json');
    const pin = JSON.parse(await readFile(fixturePath, 'utf8'));
    pin.pinnedKeys = { structuralFiles: [], contentModelFiles: [] };
    await writeFile(fixturePath, JSON.stringify(pin));

    await run();
    expect((await manifest()).structuralFiles['content/guides/CODEOWNERS']).toBe('* @maintainers\n');
  });

  it('checks a README nodemap read independently from the README field', async () => {
    await fixture({
      'README.md': 'pinned README\n',
      'nodemap.yaml': 'nodes:\n  - id: readme\n    file: README.md\n',
    });
    const script = join(dir, 'scripts/vr-manifest.mjs');
    const source = await readFile(script, 'utf8');
    await writeFile(
      script,
      source.replace(
        '  if (!worktreeMode) checkPin(manifest, pin, selectedModelPath);',
        "  manifest.nodemapFiles['README.md'] = 'wrong nodemap content';\n  if (!worktreeMode) checkPin(manifest, pin, selectedModelPath);",
      ),
    );
    await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining('file reads differ') });
  });

  it('uses current checkout files with fixture augmentation in worktree mode', async () => {
    await fixture();
    await writeFile(join(dir, 'local-only.md'), 'current checkout');
    await writeFile(join(dir, 'nodemap.yaml'), 'nodes:\n  - id: local\n    file: local-only.md\n');
    await mkdir(join(dir, 'content/descriptors'), { recursive: true });
    await writeFile(join(dir, 'content/config.yaml'), 'structuredContent:\n  path: content/descriptors\n');
    await writeFile(join(dir, 'content/descriptors/local.yaml'), 'id: local\n');
    await writeFile(join(dir, 'twins/github/fixtures/vr-repo.json'), '{ malformed pin');
    await run({}, ['--worktree']);
    const result = await manifest();
    expect(result.nodemapRaw).toContain('local-only.md');
    expect(result.nodemapFiles['local-only.md']).toBe('current checkout');
    expect(result.contentModel.root).toBe('content/descriptors');
    expect(Object.values(result.contentModel.files)).toContain('id: local\n');
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it('uses .env.kbx content path in worktree mode', async () => {
    await fixture();
    await writeFile(join(dir, '.env.kbx'), 'VITE_KB_PATH=docs\n');
    await mkdir(join(dir, 'docs/descriptors'), { recursive: true });
    await writeFile(join(dir, 'docs/config.yaml'), 'structuredContent:\n  path: docs/descriptors\n');
    await writeFile(join(dir, 'docs/descriptors/local.yaml'), 'id: local\n');

    await run({}, ['--worktree']);
    const result = await manifest();
    expect(result.configRaw).toContain('path: docs/descriptors');
    expect(result.contentModel.root).toBe('docs/descriptors');
    expect(Object.values(result.contentModel.files)).toContain('id: local\n');
  });

  it('ignores a symlinked .env.kbx in worktree mode', async () => {
    const external = join(dir, 'external-env');
    await mkdir(external);
    await symlink(external, join(dir, '.env.kbx'), process.platform === 'win32' ? 'junction' : 'dir');
    await writeFile(join(dir, 'content/page.md'), 'content page');

    await run({}, ['--worktree']);
    expect(Object.keys((await manifest()).authoredContent)).toContain('content/page.md');
  });

  it('does not read or list through symlinks beneath the configured worktree content path', async () => {
    await mkdir(join(dir, 'docs'));
    await writeFile(join(dir, 'docs/config.yaml'), '{}');
    await writeFile(join(dir, 'nodemap.yaml'), 'nodes:\n  - id: linked-file\n    file: docs/linked/outside.md\n  - id: linked-dir\n    directory: docs/linked\n');
    const external = join(dir, 'external-docs');
    await mkdir(external);
    await writeFile(join(external, 'outside.md'), 'outside');
    await symlink(external, join(dir, 'docs/linked'), process.platform === 'win32' ? 'junction' : 'dir');

    await run({ VITE_KB_PATH: 'docs' }, ['--worktree']);
    const result = await manifest();
    expect(result.nodemapFiles).not.toHaveProperty('docs/linked/outside.md');
    expect(result.nodemapDirs['docs/linked']).toEqual([]);
  });

  it('does not read config through a symlinked worktree content root', async () => {
    const external = join(dir, 'external-docs');
    await mkdir(external);
    await writeFile(join(external, 'config.yaml'), 'theme:\n  default: light\n');
    await symlink(external, join(dir, 'docs'), process.platform === 'win32' ? 'junction' : 'dir');

    await run({ VITE_KB_PATH: 'docs' }, ['--worktree']);
    expect((await manifest()).configRaw).toBeNull();
  });

  it.each([
    ['VITE_KB_PATH=content\nVITE_KB_PATH=docs\n', 'docs/page.md'],
    ['VITE_KB_PATH=docs\nVITE_KB_PATH=\n', 'content/page.md'],
  ])('uses the last .env.kbx assignment: %s', async (envFile, expected) => {
    await writeFile(join(dir, '.env.kbx'), envFile);
    await mkdir(join(dir, 'docs'));
    await writeFile(join(dir, 'docs/page.md'), 'docs page');
    await writeFile(join(dir, 'content/page.md'), 'content page');
    await run({}, ['--worktree']);
    expect(Object.keys((await manifest()).authoredContent)).toContain(expected);
  });

  it.each(['./docs', 'docs/', '.\\docs\\'])('normalizes the worktree content path %s', async (path) => {
    await mkdir(join(dir, 'docs'));
    await writeFile(join(dir, 'docs/page.md'), 'docs page');
    await run({ VITE_KB_PATH: path }, ['--worktree']);
    expect((await manifest()).authoredContent['docs/page.md']).toBe('docs page');
  });

  it('scans root Markdown when the configured worktree content directory is absent', async () => {
    await writeFile(join(dir, 'root-page.md'), 'root page');
    await run({ VITE_KB_PATH: 'missing' }, ['--worktree']);
    expect((await manifest()).authoredContent['root-page.md']).toBe('root page');
  });

  it.each(['not-a-dir', 'not-a-dir/child'])('scans root Markdown when the content path is %s', async (path) => {
    await writeFile(join(dir, 'not-a-dir'), 'plain file');
    await writeFile(join(dir, 'root-page.md'), 'root page');
    await run({ VITE_KB_PATH: path }, ['--worktree']);
    expect((await manifest()).authoredContent['root-page.md']).toBe('root page');
  });

  it('uses root config.yml and its model when worktree content falls back to root', async () => {
    await mkdir(join(dir, 'root-model'));
    await writeFile(join(dir, 'config.yml'), 'theme:\n  themesFile: root-theme.yml\nstructuredContent:\n  path: root-model\n');
    await writeFile(join(dir, 'root-theme.yml'), 'root theme');
    await writeFile(join(dir, 'root-model/item.yaml'), 'id: root\n');
    await run({ VITE_KB_PATH: 'missing' }, ['--worktree']);
    const result = await manifest();
    expect(result.configRaw).toContain('path: root-model');
    expect(result.themeFileRaw).toBe('root theme');
    expect(result.contentModel.root).toBe('root-model');
    expect(result.contentModel.files['item.yaml']).toBe('id: root\n');
  });

  it('guards root-scanned worktree paths against symlinks after content fallback', async () => {
    const external = join(dir, 'external-docs');
    await mkdir(external);
    await writeFile(join(external, 'outside.md'), 'outside');
    await symlink(external, join(dir, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    await writeFile(join(dir, 'nodemap.yaml'), 'nodes:\n  - id: linked\n    file: linked/outside.md\n');
    await run({ VITE_KB_PATH: 'missing' }, ['--worktree']);
    expect((await manifest()).nodemapFiles).not.toHaveProperty('linked/outside.md');
  });

  it('does not read or list outside the worktree', async () => {
    const sibling = `${dir}-sibling`;
    const name = `../${basename(sibling)}`;
    try {
      await mkdir(sibling);
      await writeFile(join(sibling, 'secret.md'), 'secret');
      await writeFile(join(dir, 'nodemap.yaml'), `nodes:\n  - id: file\n    file: ${name}/secret.md\n  - id: dir\n    directory: ${name}\n`);
      await run({}, ['--worktree']);
      const result = await manifest();
      expect(result.nodemapFiles).toEqual({});
      expect(result.nodemapDirs[name]).toEqual([]);
    } finally {
      await rm(sibling, { recursive: true, force: true });
    }
  });

  it('makes an absolute VITE_KB_PATH relative to the checkout', async () => {
    await mkdir(join(dir, 'docs'));
    await writeFile(join(dir, 'docs/config.yaml'), 'theme:\n  default: light\n');
    await writeFile(join(dir, 'docs/page.md'), 'docs page');
    await run({ VITE_KB_PATH: join(dir, 'docs') }, ['--worktree']);
    const result = await manifest();
    expect(result.configRaw).toContain('default: light');
    expect(result.authoredContent['docs/page.md']).toBe('docs page');
  });

  it('rejects a VITE_KB_PATH outside the checkout', async () => {
    await expect(run({ VITE_KB_PATH: tmpdir() }, ['--worktree']))
      .rejects.toMatchObject({ stderr: expect.stringContaining('outside the checkout') });
  });

  it('skips a directory named config.yaml and loads config.yml', async () => {
    await rm(join(dir, 'content/config.yaml'));
    await mkdir(join(dir, 'content/config.yaml'));
    await writeFile(join(dir, 'content/config.yml'), 'theme:\n  default: light\n');
    await run();
    expect((await manifest()).configRaw).toContain('default: light');
  });

  it('treats a nodemap path named like an inherited property as absent', async () => {
    await fixture({ 'nodemap.yaml': 'nodes:\n  - id: proto\n    file: constructor\n  - id: protodir\n    directory: toString\n' });
    await run();
    const result = await manifest();
    expect(Object.keys(result.nodemapFiles)).not.toContain('constructor');
    expect(result.nodemapDirs.toString).toEqual([]);
  });

  it('does not inherit VITE_KB_PATH in the test subprocess', async () => {
    const previous = process.env.VITE_KB_PATH;
    process.env.VITE_KB_PATH = 'missing';
    try {
      await writeFile(join(dir, 'content/page.md'), 'content page');
      await run({}, ['--worktree']);
      expect((await manifest()).authoredContent['content/page.md']).toBe('content page');
    } finally {
      if (previous === undefined) delete process.env.VITE_KB_PATH;
      else process.env.VITE_KB_PATH = previous;
    }
  });

  it('prefers VITE_KB_PATH over .env.kbx in worktree mode', async () => {
    await fixture();
    await writeFile(join(dir, '.env.kbx'), 'VITE_KB_PATH=other\n');
    await mkdir(join(dir, 'docs/descriptors'), { recursive: true });
    await writeFile(join(dir, 'docs/config.yaml'), 'structuredContent:\n  path: docs/descriptors\n');
    await writeFile(join(dir, 'docs/descriptors/local.yaml'), 'id: local\n');

    await run({ VITE_KB_PATH: 'docs' }, ['--worktree']);
    const result = await manifest();
    expect(result.configRaw).toContain('path: docs/descriptors');
    expect(result.contentModel.root).toBe('docs/descriptors');
  });

  it('checks pinned content-model keys only for the configured model directory', async () => {
    await fixture({ 'content-model/stale.yaml': 'id: stale\n' });
    await mkdir(join(dir, 'content/descriptors'), { recursive: true });
    await writeFile(join(dir, 'content/config.yaml'), 'structuredContent:\n  path: content/descriptors\n');
    await writeFile(join(dir, 'content/descriptors/current.yaml'), 'id: current\n');
    const pinPath = join(dir, 'twins/github/fixtures/vr-repo.json');
    const pin = JSON.parse(await readFile(pinPath, 'utf8'));
    pin.pinnedKeys = { structuralFiles: [], contentModelFiles: ['content-model/stale.yaml'] };
    await writeFile(pinPath, JSON.stringify(pin));

    await run();
    const result = await manifest();
    expect(result.contentModel.root).toBe('content/descriptors');
    expect(Object.values(result.contentModel.files)).toContain('id: current\n');
  });

  it.each(['nodemapFiles', 'nodemapDirs'])('detects missing pinned %s entries', async (field) => {
    await fixture({
      'nodemap.yaml': 'nodes:\n  - id: file\n    file: pinned.txt\n  - id: dir\n    directory: pinned-dir\n',
      'pinned.txt': 'pinned',
    });
    const script = join(dir, 'scripts/vr-manifest.mjs');
    const source = await readFile(script, 'utf8');
    await writeFile(script, source.replace(
      '  if (!worktreeMode) checkPin(manifest, pin, selectedModelPath);',
      `  delete manifest.${field}[${JSON.stringify(field === 'nodemapFiles' ? 'pinned.txt' : 'pinned-dir')}];\n  if (!worktreeMode) checkPin(manifest, pin, selectedModelPath);`,
    ));
    await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining('nodemap') });
  });

  it('refreshes explicit tracked dotfiles excluded from the walk', async () => {
    await execGit(['init', '-q'], { cwd: dir });
    await writeFile(join(dir, '.gitignore'), 'ignored\n');
    await writeFile(join(dir, 'nodemap.yaml'), 'nodes:\n  - id: ignored\n    file: .gitignore\n');
    await execGit(['add', '-f', '.gitignore', 'nodemap.yaml'], { cwd: dir });
    await execGit(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, 'empty-hooks')}`,
      'commit', '-q', '-m', 'fixture'], { cwd: dir });
    await run({}, ['--refresh-repo-fixture']);
    expect((await manifest()).nodemapFiles['.gitignore']).toBe('ignored\n');
    expect((await manifest()).tree.some((e) => e.path === '.gitignore')).toBe(false);
    const refreshedPin = JSON.parse(await readFile(join(dir, 'twins/github/fixtures/vr-repo.json'), 'utf8'));
    expect(refreshedPin.pinnedBlobs).toContain('.gitignore');
    await run();
    expect((await manifest()).nodemapFiles['.gitignore']).toBe('ignored\n');
  });

  it('keeps .github out of a refreshed root nodemap listing', async () => {
    await execGit(['init', '-q'], { cwd: dir });
    await mkdir(join(dir, '.github'), { recursive: true });
    await writeFile(join(dir, '.github/CODEOWNERS'), '* @maintainers\n');
    await writeFile(join(dir, 'nodemap.yaml'), 'nodes:\n  - id: root\n    directory: .\n');
    await execGit(['add', '.github/CODEOWNERS', 'nodemap.yaml'], { cwd: dir });
    await execGit(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, 'empty-hooks')}`,
      'commit', '-q', '-m', 'root nodemap'], { cwd: dir });

    await run({}, ['--refresh-repo-fixture']);
    const result = await manifest();
    expect(result.tree).toContainEqual({ path: '.github', type: 'tree' });
    expect(result.nodemapDirs['.'].map((entry) => entry.path)).not.toContain('./.github');
  });

  it('excludes tracked symlinks from refreshed tree and directory pins', async () => {
    await execGit(['init', '-q'], { cwd: dir });
    await mkdir(join(dir, 'docs'), { recursive: true });
    await writeFile(join(dir, 'docs/real.md'), 'regular file');
    await writeFile(join(dir, 'nodemap.yaml'), 'nodes:\n  - id: docs\n    directory: docs\n');
    await writeFile(join(dir, 'symlink-target'), 'real.md');
    await execGit(['add', 'docs/real.md', 'nodemap.yaml'], { cwd: dir });
    const targetBlob = (await execGit(['hash-object', '-w', 'symlink-target'], { cwd: dir })).stdout.trim();
    await execGit(['update-index', '--add', '--cacheinfo', `120000,${targetBlob},docs/alias.md`], { cwd: dir });
    await execGit(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, 'empty-hooks')}`,
      'commit', '-q', '-m', 'symlink fixture'], { cwd: dir });

    await run({}, ['--refresh-repo-fixture']);
    const result = await manifest();
    const pin = JSON.parse(await readFile(join(dir, 'twins/github/fixtures/vr-repo.json'), 'utf8'));
    expect(result.tree.some((entry) => entry.path === 'docs/alias.md')).toBe(false);
    expect(result.nodemapDirs.docs.some((entry) => entry.path === 'docs/alias.md')).toBe(false);
    expect(pin.tree.some((entry) => entry.path === 'docs/alias.md')).toBe(false);
  });

  it('loads config.yml when config.yaml is absent', async () => {
    await rm(join(dir, 'content/config.yaml'));
    await writeFile(join(dir, 'content/config.yml'), 'theme:\n  themesFile: content/theme.yml\n');
    await writeFile(join(dir, 'content/theme.yml'), 'live theme');
    await run();
    const result = await manifest();
    expect(result.configRaw).toContain('content/theme.yml');
    expect(result.themeFileRaw).toBe('live theme');
  });

  it.each(['issues', 'pulls', 'commits', 'branches', 'releases', 'repo'])(
    'rejects a missing %s augmentation fixture', async (name) => {
      await rm(join(dir, `twins/github/fixtures/${name}.json`));
      await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining(name) });
      await expect(readFile(join(dir, 'src/generated/repo-manifest.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    },
  );

  it('accepts empty augmentation lists', async () => {
    for (const name of ['issues', 'pulls', 'commits', 'branches', 'releases']) {
      await writeFile(join(dir, `twins/github/fixtures/${name}.json`), '[]');
    }
    await run();
    expect((await manifest()).issues).toEqual([]);
  });
});
