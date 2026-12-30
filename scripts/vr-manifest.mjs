#!/usr/bin/env node
/**
 * Build the visual-regression manifest from the committed GitHub twin
 * fixtures (twins/github/fixtures) instead of live GitHub.
 *
 * Why: a pixel test needs the same input every run. `kbx manifest --augment`
 * reads live issues, PRs and commits, so the graph (and every capture of it)
 * changed whenever the repo did, and committed baselines could never hold.
 *
 * Same shape as `kbx manifest --augment anokye-labs/kbexplorer-template`:
 * local content (FileSystemSource) augmented with GitHub data, except the
 * GitHub data comes from the static twin (twins/github/server.js) on a
 * loopback port. Mirrors e2e/full-loop/global-setup.mts.
 *
 * The repo side outside content/ is pinned too. The engine turns the local
 * file tree into graph nodes, so one added test file used to move the
 * pictures. The file list and every read outside content/ (nodemap and
 * structural files, README, content-model) come from
 * twins/github/fixtures/vr-repo.json, built from the tracked files at a
 * commit. content/ is live: its file list and its text come from disk, so
 * adding, deleting, renaming or editing a page behaves like a real build.
 *
 * FileSystemSource's public tree/read/list hooks route those inputs through
 * the snapshot. checkPin() verifies the resulting manifest against the pin.
 *
 *   node scripts/vr-manifest.mjs
 *   node scripts/vr-manifest.mjs --worktree                    # local checkout + GitHub twin
 *   node scripts/vr-manifest.mjs --refresh-repo-fixture[=<ref>]   # rebuild vr-repo.json (default HEAD)
 *
 * Env: VR_TWIN_PORT (default 3561).
 */

import { execFileSync, spawn } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, FileSystemSource, GitHubApiSource } from '@anokye-labs/kbexplorer-engine/sources';
import { parse as parseYaml } from 'yaml';
import { createGitSnapshot } from './git-snapshot.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.VR_TWIN_PORT ?? 3561);
const base = `http://localhost:${port}`;
const out = resolve(root, 'src', 'generated', 'repo-manifest.json');
const repoFixture = resolve(root, 'twins', 'github', 'fixtures', 'vr-repo.json');
const refreshArg = process.argv.find((a) => a === '--refresh-repo-fixture' || a.startsWith('--refresh-repo-fixture='));
const refresh = Boolean(refreshArg);
const refreshRef = refreshArg?.slice('--refresh-repo-fixture='.length) || 'HEAD';
const worktreeMode = process.argv.includes('--worktree');
if (refresh && worktreeMode) throw new Error('[vr-manifest] --worktree cannot be combined with --refresh-repo-fixture');

const normalize = (p) => {
  const normalized = posix.normalize(p.replaceAll('\\', '/')).replace(/\/$/, '');
  return normalized === '.' ? '' : normalized;
};

// The engine takes content paths relative to the checkout.
function checkoutPath(value) {
  const rel = normalize(relative(root, resolve(root, normalize(value))));
  if (rel === '..' || rel.startsWith('../') || isAbsolute(rel)) {
    throw new Error(`[vr-manifest] VITE_KB_PATH is outside the checkout: ${value}`);
  }
  return rel;
}

function resolveContentPath() {
  if (!worktreeMode) return 'content';
  if (process.env.VITE_KB_PATH) return checkoutPath(process.env.VITE_KB_PATH);
  if (hasSymlinkComponent('.env.kbx')) return 'content';
  let envFile = '';
  try {
    envFile = readFileSync(join(root, '.env.kbx'), 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  let contentPath = '';
  for (const line of envFile.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator < 0 || trimmed.slice(0, separator).trim() !== 'VITE_KB_PATH') continue;
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    contentPath = value;
  }
  return checkoutPath(contentPath || 'content');
}

const contentPath = resolveContentPath();

// content/ is the knowledge base under test; everything else is pinned.
const isLive = (p) => normalize(p) === 'content' || normalize(p).startsWith('content/');
const comparePaths = (a, b) => a.path.localeCompare(b.path, 'en-US');

function hasSymlinkComponent(path) {
  const parts = normalize(path).split('/').filter(Boolean);
  let current = root;
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) return false;
    if (stat.isSymbolicLink()) return true;
    if (index < parts.length - 1 && !stat.isDirectory()) return false;
  }
  return false;
}

// A regular file at or above the content path means there is no content directory.
function isMissingDirectory(path) {
  try {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    return !stat || stat.isFile();
  } catch (error) {
    if (error.code === 'ENOTDIR') return true;
    throw error;
  }
}

function themePath(configRaw) {
  let path;
  try {
    path = parseYaml(configRaw)?.theme?.themesFile;
  } catch {
    return null;
  }
  if (!path || typeof path !== 'string' || isAbsolute(path)) return null;
  const rel = relative(root, resolve(root, normalize(path)));
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  return rel.split('\\').join('/');
}

function contentModelPath(configRaw) {
  const configured = configRaw ? parseYaml(configRaw)?.structuredContent?.path : undefined;
  return typeof configured === 'string' && configured.trim()
    ? normalize(configured.trim())
    : 'content-model';
}

function createFileAccess(pin, useWorktree) {
  const needsSymlinkCheck = (path) => useWorktree || isLive(path);
  const isBlocked = (path) => path === '..' || path.startsWith('../') ||
    (needsSymlinkCheck(path) && hasSymlinkComponent(path));
  async function read(p) {
    const path = normalize(p);
    if (isBlocked(path)) return null;
    if (!useWorktree && !isLive(path)) return pin.readFile(path);
    try {
      return readFileSync(join(root, path), 'utf8');
    } catch (error) {
      if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) return null;
      throw error;
    }
  }
  async function listDir(dir) {
    const path = normalize(dir);
    if (isBlocked(path)) return [];
    let entries;
    if (!useWorktree && !isLive(path)) {
      entries = pin.listDir(path);
    } else {
      let children;
      try {
        children = readdirSync(join(root, path), { withFileTypes: true });
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return [];
        throw error;
      }
      entries = children.filter((entry) => !entry.name.startsWith('.')).flatMap((entry) => {
        const entryPath = path ? `${path}/${entry.name}` : entry.name;
        if (entry.isDirectory()) return [{ path: entryPath, type: 'tree' }];
        if (!entry.isFile()) return [];
        const stat = lstatSync(join(root, entryPath), { throwIfNoEntry: false });
        return [{ path: entryPath, type: 'blob', ...(stat ? { size: stat.size } : {}) }];
      });
    }
    if (!useWorktree && path === '') {
      entries = entries.filter((entry) => normalize(entry.path) !== 'content');
      if (walkContent().length) entries.push({ path: 'content', type: 'tree' });
    }
    return entries
      .map((entry) => ({ ...entry, path: `${dir.replace(/\/$/, '')}/${posix.basename(entry.path)}` }))
      .sort(comparePaths);
  }
  return { read, listDir };
}

async function readConfigRaw(contentPath, read) {
  for (const path of [`${contentPath ? `${contentPath}/` : ''}config.yaml`,
    `${contentPath ? `${contentPath}/` : ''}config.yml`, 'config.yaml']) {
    const text = await read(path);
    if (text !== null) return text;
  }
  return null;
}

function createSource(options, pin, useWorktree, access) {
  return new FileSystemSource(root, {
    ...options,
    ...(!useWorktree ? { tree: [...pin.tree.map((entry) => ({ ...entry })), ...walkContent()].sort(comparePaths) } : {}),
    readFile: access.read,
    listDir: access.listDir,
  });
}

/** Live content/ entries, with FileSystemSource.walk()'s skip rules. */
function walkContent() {
  const contentPath = join(root, 'content');
  if (!lstatSync(contentPath, { throwIfNoEntry: false })?.isDirectory()) return [];
  const out = [{ path: 'content', type: 'tree' }];
  const visit = (rel) => {
    for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
      if (entry.name.startsWith('.') && entry.name !== '.github') continue;
      const path = `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'dist') continue;
        out.push({ path, type: 'tree' });
        visit(path);
      } else if (entry.isFile()) {
        out.push({ path, type: 'blob' });
      }
    }
  };
  visit('content');
  return out;
}

/** Fail loudly if the engine read the repo outside content/ without the pin. */
function checkPin(manifest, pin, selectedModelPath) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const within = (path, dir) => path === dir || path.startsWith(`${dir}/`);
  const tree = manifest.tree.filter((e) => !isLive(e.path)).map(({ path, type }) => ({ path, type }));
  const model = manifest.contentModel;
  const reads = [
    ...Object.entries(manifest.structuralFiles ?? {}),
    ...Object.entries(manifest.nodemapFiles ?? {}),
    ...Object.entries(model?.files ?? {}).map(([p, text]) => [`${model.root}/${p}`, text]),
    ['README.md', manifest.readme],
  ];
  const mapMatches = (name, value) =>
    (pin.readFile(`${name}.yaml`) ?? pin.readFile(`${name}.yml`)) === (value ?? null);
  const theme = themePath(manifest.configRaw);
  const keysMatch = (entries, expected) => {
    if (!expected) return false;
    const keys = (paths) => [...new Set(paths.filter((p) => !isLive(p)).map(normalize))].sort();
    return same(keys(Object.keys(entries ?? {})), keys(expected));
  };
  const listMatches = (dir, list) => {
    const rootList = normalize(dir) === '';
    const pinnedOnly = (entries) => rootList
      ? entries.filter((entry) => normalize(entry.path) !== 'content')
      : entries;
    return same(
      pinnedOnly(list).map((entry) => ({ ...entry, path: normalize(entry.path) })),
      pinnedOnly(pin.listDir(normalize(dir))),
    );
  };
  const emittedStructuralKeys = Object.keys(manifest.structuralFiles ?? {}).map(normalize).sort();
  const emittedContentModelKeys = Object.keys(model?.files ?? {})
    .map((p) => normalize(`${model.root}/${p}`))
    .filter((p) => !isLive(p) && within(p, selectedModelPath))
    .sort();
  const expectedContentModelKeys = [...pin.pinnedKeys?.contentModelFiles ?? []]
    .map(normalize)
    .filter((p) => !isLive(p) && within(p, selectedModelPath))
    .sort();
  const pinnedStructuralMismatch = pin.pinnedKeys &&
    (!same(emittedStructuralKeys.filter((p) => !isLive(p)), [...pin.pinnedKeys.structuralFiles ?? []].map(normalize).filter((p) => !isLive(p)).sort()) ||
      !same(emittedContentModelKeys, expectedContentModelKeys));
  const off = [
    !same(tree, pin.tree) && 'tree',
    (reads.some(([p, text]) => !isLive(p) && pin.readFile(normalize(p)) !== text) ||
      !mapMatches('nodemap', manifest.nodemapRaw) ||
      !mapMatches('structured-node-map', manifest.structuredNodeMapRaw) ||
      (theme && !isLive(theme) && (pin.readFile(theme) || null) !== (manifest.themeFileRaw ?? null))) && 'file reads',
    (pinnedStructuralMismatch && 'structural/content-model keys'),
    ((!refresh && (!keysMatch(manifest.nodemapFiles, pin.nodemapKeys?.files) ||
      !keysMatch(manifest.nodemapDirs, pin.nodemapKeys?.dirs))) ||
      Object.entries(manifest.nodemapDirs ?? {}).some(([d, list]) => !isLive(d) && !listMatches(d, list))) && 'nodemap entries',
  ].filter(Boolean);
  if (off.length) {
    throw new Error(
      `[vr-manifest] the repo pin was bypassed: ${off.join(', ')} differ from ${repoFixture}. ` +
        'The fixture may need --refresh-repo-fixture.',
    );
  }
}

function cleanGitEnv() {
  const env = { ...process.env };
  for (const key of [
    'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_CEILING_DIRECTORIES',
  ]) delete env[key];
  return env;
}

const git = (...args) => execFileSync('git', args, {
  cwd: root, encoding: 'utf-8', maxBuffer: 64 << 20, env: cleanGitEnv(),
});

/** Pin from the tracked files at refreshRef, recording what the manifest reads. */
function pinFromGit() {
  const snapshot = createGitSnapshot(refreshRef, git);
  const entries = snapshot.listTree()
    .split('\0').filter(Boolean).map((line) => {
      const [type, mode, size, ...rest] = line.split(' ');
      return { type, mode, size, path: rest.join(' ') };
    });
  // Same rules as FileSystemSource.walk(): skip dot-names except .github and
  // node_modules/dist directories. A submodule checks out as an empty directory.
  const walked = entries.filter(({ path, type, mode }) => {
    if (mode === '120000') return false;
    const parts = path.split('/');
    if (parts.some((n) => n.startsWith('.') && n !== '.github')) return false;
    const dirs = type === 'blob' ? parts.slice(0, -1) : parts;
    return !dirs.some((n) => n === 'node_modules' || n === 'dist');
  });
  const tree = walked
    .filter(({ path }) => !isLive(path))
    .map(({ path, type }) => ({ path, type: type === 'blob' ? 'blob' : 'tree' }))
    .sort(comparePaths);
  const blobs = new Map(entries.filter((e) => e.type === 'blob' && e.mode !== '120000').map((e) => [e.path, Number(e.size)]));
  const pinnedBlobs = [...blobs.keys()].sort((a, b) => a.localeCompare(b, 'en-US'));
  const files = {};
  const dirs = {};
  return {
    tree,
    files,
    dirs,
    pinnedBlobs,
    commit: snapshot.commit,
    readFile(p) {
      if (!blobs.has(p)) return null;
      return (files[p] = snapshot.readFile(p));
    },
    listDir(dir) {
      const normalizedDir = normalize(dir);
      const prefix = normalizedDir ? `${normalizedDir}/` : '';
      const listed = entries
        .filter((e) => e.mode !== '120000')
        .filter((e) => e.path.startsWith(prefix) && !e.path.slice(prefix.length).includes('/'))
        .filter((e) => {
          const name = e.path.slice(prefix.length);
          return !name.startsWith('.');
        })
        .map((e) => (e.type === 'blob' ? { path: e.path, type: 'blob', size: Number(e.size) } : { path: e.path, type: 'tree' }))
        .sort(comparePaths);
      return (dirs[normalizedDir] = listed);
    },
  };
}

function pinFromFixture() {
  const fx = JSON.parse(readFileSync(repoFixture, 'utf-8'));
  return {
    tree: fx.tree,
    nodemapKeys: fx.nodemapKeys,
    pinnedKeys: fx.pinnedKeys,
    pinnedBlobs: fx.pinnedBlobs ?? fx.tree.filter((entry) => entry.type === 'blob').map((entry) => entry.path),
    readFile: (p) => (Object.hasOwn(fx.files, p) ? fx.files[p] : null),
    listDir: (dir) => (Object.hasOwn(fx.dirs, dir) ? fx.dirs[dir] : []),
  };
}

const twinEnv = { ...process.env, TWIN_PORT: String(port) };
delete twinEnv.TWIN_SCENARIO;
const twin = spawn(process.execPath, [resolve(root, 'twins', 'github', 'server.js')], {
  env: twinEnv,
  stdio: ['ignore', 'pipe', 'inherit'],
});
twin.stdout.pipe(process.stdout);

function waitForTwin() {
  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => finish(new Error(`GitHub twin did not start on ${base}`)), 5000);
    function finish(error) {
      clearTimeout(timeout);
      twin.off('error', onError);
      twin.off('exit', onExit);
      twin.stdout.off('data', onData);
      if (error) reject(error);
      else resolve();
    }
    function onError(error) { finish(error); }
    function onExit(code) { finish(new Error(`GitHub twin exited before listening (code ${code})`)); }
    function onData(chunk) {
      output += chunk;
      if (output.includes(`[twin] Serving on http://localhost:${port}`)) finish();
    }
    twin.on('error', onError);
    twin.on('exit', onExit);
    twin.stdout.on('data', onData);
  });
}

try {
  await waitForTwin();
  for (const endpoint of ['', '/issues', '/pulls', '/commits', '/branches', '/releases', '/languages']) {
    const url = `${base}/repos/anokye-labs/kbexplorer-template${endpoint}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`[vr-manifest] twin endpoint ${endpoint || '/repo'} returned ${response.status}`);
    const data = await response.json();
    if (endpoint === '/languages' || !endpoint) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error(`[vr-manifest] invalid twin response from ${endpoint || '/repo'}`);
      }
    } else if (!Array.isArray(data)) {
      throw new Error(`[vr-manifest] invalid twin response from ${endpoint || '/repo'}`);
    }
  }
  const augmentFrom = new GitHubApiSource(
    { owner: 'anokye-labs', repo: 'kbexplorer-template', path: contentPath, branch: 'main' },
    'full',
    { VITE_GH_API_BASE: base, GITHUB_TOKEN: 'vr-twin' },
  );
  const pin = worktreeMode ? null : refresh ? pinFromGit() : pinFromFixture();
  const sourceContentPath = worktreeMode && isMissingDirectory(resolve(root, contentPath))
    ? ''
    : contentPath;
  const access = createFileAccess(pin, worktreeMode);
  const configRaw = await readConfigRaw(sourceContentPath, access.read);
  const theme = themePath(configRaw);
  if (!worktreeMode && theme && !isLive(theme) &&
      pin.pinnedBlobs?.includes(normalize(theme)) && await access.read(theme) === null) {
    throw new Error(`[vr-manifest] theme ${theme} was not captured; run --refresh-repo-fixture`);
  }
  const selectedModelPath = contentModelPath(configRaw);
  const source = createSource(
    { contentPath: sourceContentPath, contentModelPath: selectedModelPath },
    pin,
    worktreeMode,
    access,
  );
  const manifest = await buildManifest(source, {
    configRaw,
    augmentFrom,
    // Fixed stamp so two runs produce byte-identical manifests.
    generatedAt: '2026-01-01T00:00:00.000Z',
  });
  if (refresh) {
    const rootConfig = pin.readFile('config.yaml');
    let fallbackModelPath = 'content-model';
    try {
      fallbackModelPath = contentModelPath(rootConfig);
    } catch {
      // A shadowed root config that does not parse must not abort the refresh.
    }
    const fallbackTheme = rootConfig ? themePath(rootConfig) : null;
    if (fallbackTheme && !isLive(fallbackTheme)) pin.readFile(fallbackTheme);
    const fallbackModelFiles = [];
    for (const modelPath of new Set([fallbackModelPath, 'content-model'])) {
      if (modelPath === selectedModelPath) continue;
      const fallbackSource = createSource({ contentPath, contentModelPath: modelPath }, pin, false, access);
      const fallbackModel = (await fallbackSource.getRepoData()).contentModel;
      fallbackModelFiles.push(...Object.keys(fallbackModel?.files ?? {})
        .map((path) => normalize(`${fallbackModel.root}/${path}`)));
    }
    pin.pinnedKeys = {
      structuralFiles: Object.keys(manifest.structuralFiles ?? {}).filter((p) => !isLive(p)),
      contentModelFiles: [...new Set([
        ...Object.entries(manifest.contentModel?.files ?? {})
          .map(([p]) => normalize(`${manifest.contentModel.root}/${p}`)),
        ...fallbackModelFiles,
      ])],
    };
  }
  if (!worktreeMode) checkPin(manifest, pin, selectedModelPath);
  if (refresh) {
    const sorted = (o) => Object.fromEntries(
      Object.keys(o).sort((a, b) => a.localeCompare(b, 'en-US')).map((k) => [k, o[k]]),
    );
    const commit = pin.commit;
    writeFileSync(
      repoFixture,
      JSON.stringify({
        commit, tree: pin.tree, files: sorted(pin.files), dirs: sorted(pin.dirs),
        pinnedKeys: pin.pinnedKeys,
        pinnedBlobs: pin.pinnedBlobs,
        nodemapKeys: {
          files: Object.keys(manifest.nodemapFiles ?? {}).filter((p) => !isLive(p)),
          dirs: Object.keys(manifest.nodemapDirs ?? {}).filter((p) => !isLive(p)),
        },
      }, null, 2) + '\n',
      'utf-8',
    );
    console.log(`[vr-manifest] pinned ${pin.tree.length} tree entries, ${Object.keys(pin.files).length} files from ${commit} -> ${repoFixture}`);
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(manifest, null, 2), 'utf-8');
  console.log(`[vr-manifest] ${manifest.issues?.length ?? 0} issues from twin fixtures -> ${out}`);
} finally {
  twin.kill();
}
