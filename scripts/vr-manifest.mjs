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
 * PinnedSource overrides methods the engine declares private (walk, read,
 * readSafe, listNodemapDir), so checkPin() fails the run if the pin was
 * bypassed. Public hook requested in
 * https://github.com/anokye-labs/kbexplorer-engine/issues/40
 *
 *   node scripts/vr-manifest.mjs
 *   node scripts/vr-manifest.mjs --refresh-repo-fixture[=<ref>]   # rebuild vr-repo.json (default HEAD)
 *
 * Env: VR_TWIN_PORT (default 3561).
 */

import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, FileSystemSource, GitHubApiSource } from '@anokye-labs/kbexplorer-engine/sources';
import { parse as parseYaml } from 'yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.VR_TWIN_PORT ?? 3561);
const base = `http://localhost:${port}`;
const out = resolve(root, 'src', 'generated', 'repo-manifest.json');
const repoFixture = resolve(root, 'twins', 'github', 'fixtures', 'vr-repo.json');
const refreshArg = process.argv.find((a) => a === '--refresh-repo-fixture' || a.startsWith('--refresh-repo-fixture='));
const refresh = Boolean(refreshArg);
const refreshRef = refreshArg?.split('=')[1] || 'HEAD';

function normalizeRepoPath(p) {
  if (typeof p !== 'string' || isAbsolute(p)) return null;
  const parts = p.replace(/\\/g, '/').split('/');
  const normalized = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (normalized.length === 0) return null;
      normalized.pop();
    } else {
      normalized.push(part);
    }
  }
  return normalized.join('/') || null;
}

// content/ is the knowledge base under test; everything else is pinned.
const isLive = (p) => {
  const normalized = normalizeRepoPath(p);
  return normalized === 'content' || normalized?.startsWith('content/');
};

const sortByPath = (a, b) => {
  const left = typeof a === 'string' ? a : a.path;
  const right = typeof b === 'string' ? b : b.path;
  return left.localeCompare(right, 'en-US', { sensitivity: 'variant' });
};

function themePath(configRaw) {
  let path;
  try {
    path = parseYaml(configRaw)?.theme?.themesFile;
  } catch {
    return null;
  }
  if (!path || typeof path !== 'string' || isAbsolute(path)) return null;
  const rel = normalizeRepoPath(relative(root, resolve(root, path)));
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  return rel;
}

/** FileSystemSource whose file list and non-content reads come from a pin. */
class PinnedSource extends FileSystemSource {
  constructor(rootDir, options, pin) {
    super(rootDir, options);
    this.pin = pin;
  }
  async walk() {
    return [...this.pin.tree.map((e) => ({ ...e })), ...walkContent()].sort(sortByPath);
  }
  async read(p) {
    const text = await this.readSafe(p);
    if (text === null) throw new Error(`[vr-manifest] ${normalizeRepoPath(p) ?? p} is not in ${repoFixture}`);
    return text;
  }
  async readSafe(p) {
    const normalized = normalizeRepoPath(p);
    return !normalized ? null : isLive(normalized) ? super.readSafe(normalized) : this.pin.readFile(normalized);
  }
  async listNodemapDir(dir) {
    const normalized = normalizeRepoPath(dir);
    return !normalized ? [] : isLive(normalized) ? super.listNodemapDir(normalized) : this.pin.listDir(normalized);
  }
  async readConfigRaw() {
    for (const candidate of ['content/config.yaml', 'content/config.yml', 'config.yaml']) {
      const content = await this.readSafe(candidate);
      if (content !== null) return content;
    }
    return null;
  }
  async resolveThemeFileRaw() {
    const path = themePath(await this.readConfigRaw());
    return path ? this.readSafe(path) : null;
  }
}

/** Live content/ entries, with FileSystemSource.walk()'s skip rules. */
function walkContent() {
  const out = [{ path: 'content', type: 'tree' }];
  const visit = (rel) => {
    for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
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
function checkPin(manifest, pin, configRaw) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const tree = manifest.tree
    .filter((e) => !isLive(e.path))
    .map(({ path, type }) => ({ path: normalizeRepoPath(path), type }))
    .filter((e) => e.path)
    .sort(sortByPath);
  const model = manifest.contentModel;
  const reads = {
    ...manifest.structuralFiles,
    ...manifest.nodemapFiles,
    ...Object.fromEntries(Object.entries(model?.files ?? {}).map(([p, text]) => [`${model.root}/${p}`, text])),
    'README.md': manifest.readme,
  };
  const mapMatches = (name, value) =>
    (pin.readFile(`${name}.yaml`) ?? pin.readFile(`${name}.yml`)) === (value ?? null);
  const theme = themePath(configRaw);
  const trackedThemeMissingFromFixture =
    theme &&
    !isLive(theme) &&
    pin.tree.some((e) => normalizeRepoPath(e.path) === theme) &&
    pin.readFile(theme) === null &&
    manifest.themeFileRaw == null;
  if (trackedThemeMissingFromFixture) {
    throw new Error(
      `[vr-manifest] theme file ${theme} is in the pinned tree but missing from ${repoFixture}. ` +
      'Refresh the repo fixture with node scripts/vr-manifest.mjs --refresh-repo-fixture.',
    );
  }
  const normalizeReads = (entries) => Object.entries(entries).map(([p, text]) => [normalizeRepoPath(p), text])
    .filter(([p]) => p);
  const missingRead = normalizeReads(reads).some(([p, text]) => !isLive(p) && pin.readFile(p) !== text);
  const emittedNodemapFiles = new Set(
    Object.keys(manifest.nodemapFiles ?? {}).map(normalizeRepoPath).filter(Boolean),
  );
  const emittedNodemapDirs = new Set(
    Object.keys(manifest.nodemapDirs ?? {}).map(normalizeRepoPath).filter(Boolean),
  );
  const missingNodemapFiles = (pin.nodemapKeys ?? []).some((p) =>
    !isLive(p) && !emittedNodemapFiles.has(p));
  const missingNodemapDirs = (pin.nodemapDirs ?? []).some((d) =>
    !isLive(d) && !emittedNodemapDirs.has(d));
  const off = [
    !same(tree, pin.tree) && 'tree',
    (missingRead ||
      !mapMatches('nodemap', manifest.nodemapRaw) ||
      !mapMatches('structured-node-map', manifest.structuredNodeMapRaw) ||
      missingNodemapFiles ||
      missingNodemapDirs ||
      trackedThemeMissingFromFixture ||
      (theme && !isLive(theme) && (pin.readFile(theme) ?? null) !== (manifest.themeFileRaw ?? null))) && 'file reads',
    Object.entries(manifest.nodemapDirs ?? {}).some(([d, list]) => {
      const normalized = normalizeRepoPath(d);
      return normalized && !isLive(normalized) && !same(list, pin.listDir(normalized));
    }) && 'nodemap directories',
  ].filter(Boolean);
  if (off.length) {
    throw new Error(
      `[vr-manifest] the repo pin was bypassed: ${off.join(', ')} differ from ${repoFixture}. ` +
        'The engine may have renamed a FileSystemSource method PinnedSource overrides.',
    );
  }
}

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf-8', maxBuffer: 64 << 20 });

/** Pin from the tracked files at refreshRef, recording what the manifest reads. */
function pinFromGit() {
  const entries = git('ls-tree', '-r', '-t', '-z', '--format=%(objecttype) %(objectsize) %(path)', refreshRef)
    .split('\0').filter(Boolean).map((line) => {
      const [type, size, ...rest] = line.split(' ');
      return { type, size, path: rest.join(' ') };
    });
  // Same rules as FileSystemSource.walk(): skip dot-names except .github and
  // node_modules/dist directories. A submodule checks out as an empty directory.
  const walked = entries.filter(({ path, type }) => {
    const parts = path.split('/');
    if (parts.some((n) => n.startsWith('.') && n !== '.github')) return false;
    const dirs = type === 'blob' ? parts.slice(0, -1) : parts;
    return !dirs.some((n) => n === 'node_modules' || n === 'dist');
  });
  const tree = walked
    .filter(({ path }) => !isLive(path))
    .map(({ path, type }) => ({ path, type: type === 'blob' ? 'blob' : 'tree' }))
    .sort(sortByPath);
  const blobs = new Map(entries.filter((e) => e.type === 'blob').map((e) => [normalizeRepoPath(e.path), Number(e.size)]));
  const files = {};
  const dirs = {};
  return {
    tree,
    files,
    dirs,
    readFile(p) {
      const normalized = normalizeRepoPath(p);
      if (!normalized || !blobs.has(normalized)) return null;
      return (files[normalized] = git('show', `${refreshRef}:${normalized}`));
    },
    listDir(dir) {
      const normalizedDir = normalizeRepoPath(dir);
      if (!normalizedDir) return [];
      const listed = entries
        .filter((e) => {
          const normalized = normalizeRepoPath(e.path);
          return normalized?.startsWith(`${normalizedDir}/`) &&
            !normalized.slice(normalizedDir.length + 1).includes('/');
        })
        .filter((e) => !normalizeRepoPath(e.path).slice(normalizedDir.length + 1).startsWith('.'))
        .map((e) => {
          const normalized = normalizeRepoPath(e.path);
          return e.type === 'blob'
            ? { path: normalized, type: 'blob', size: Number(e.size) }
            : { path: normalized, type: 'tree' };
        })
        .sort(sortByPath);
      return (dirs[normalizedDir] = listed);
    },
  };
}

function pinFromFixture() {
  const fx = JSON.parse(readFileSync(repoFixture, 'utf-8'));
  return {
    tree: fx.tree.map((e) => ({ ...e, path: normalizeRepoPath(e.path) })).filter((e) => e.path).sort(sortByPath),
    readFile: (p) => {
      const normalized = normalizeRepoPath(p);
      return normalized ? fx.files[normalized] ?? null : null;
    },
    listDir: (dir) => {
      const normalized = normalizeRepoPath(dir);
      return normalized ? fx.dirs[normalized] ?? [] : [];
    },
    nodemapKeys: fx.nodemapKeys ?? [],
    nodemapDirs: fx.nodemapDirs ?? [],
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
  const augmentationEndpoints = [
    '/repos/anokye-labs/kbexplorer-template/issues?per_page=100',
    '/repos/anokye-labs/kbexplorer-template/pulls?per_page=100',
    '/repos/anokye-labs/kbexplorer-template/commits?per_page=100',
  ];
  for (const endpoint of augmentationEndpoints) {
    const response = await fetch(`${base}${endpoint}`);
    if (!response.ok) {
      throw new Error(
        `[vr-manifest] GitHub twin augmentation endpoint ${endpoint} is missing or unhealthy (${response.status}). ` +
        `Refresh the twin fixtures (for example, run the fixture refresh workflow) before retrying.`,
      );
    }
    const body = await response.json();
    if (!Array.isArray(body)) throw new Error(`[vr-manifest] ${endpoint} did not return a JSON array`);
  }
  const augmentFrom = new GitHubApiSource(
    { owner: 'anokye-labs', repo: 'kbexplorer-template', path: 'content', branch: 'main' },
    'full',
    { VITE_GH_API_BASE: base, GITHUB_TOKEN: 'vr-twin' },
  );
  const pin = refresh ? pinFromGit() : pinFromFixture();
  const source = new PinnedSource(root, { contentPath: 'content' }, pin);
  const configRaw = await source.readConfigRaw();
  const manifest = await buildManifest(source, {
    configRaw,
    augmentFrom,
    // Fixed stamp so two runs produce byte-identical manifests.
    generatedAt: '2026-01-01T00:00:00.000Z',
  });
  if (refresh) {
    let nodemap;
    try {
      nodemap = parseYaml(manifest.nodemapRaw ?? '');
    } catch {
      nodemap = null;
    }
    const nodemapKeys = new Set();
    const nodemapDirs = new Set();
    const globRegex = (pattern) => new RegExp(
      `^${pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*\*/g, '.*')
        .replace(/\*/g, '[^/]*')
        .replace(/\?/g, '[^/]')}$`,
    );
    for (const entry of nodemap?.nodes ?? []) {
      for (const p of [entry.file, ...(entry.files ?? [])].filter(Boolean)) {
        const normalized = normalizeRepoPath(p);
        if (normalized && !isLive(normalized)) nodemapKeys.add(normalized);
      }
      if (entry.glob && entry.each === 'file') {
        const regex = globRegex(entry.glob);
        for (const e of pin.tree) {
          const normalized = normalizeRepoPath(e.path);
          if (normalized && e.type === 'blob' && !isLive(normalized) && regex.test(normalized)) {
            nodemapKeys.add(normalized);
          }
        }
      }
      if (entry.directory) {
        const normalized = normalizeRepoPath(entry.directory);
        if (normalized && !isLive(normalized)) nodemapDirs.add(normalized);
      }
    }
    pin.nodemapKeys = [...nodemapKeys].sort(sortByPath);
    pin.nodemapDirs = [...nodemapDirs].sort(sortByPath);
  }
  checkPin(manifest, pin, configRaw);
  if (refresh) {
    const sorted = (o) => Object.fromEntries(Object.keys(o).sort(sortByPath).map((k) => [k, o[k]]));
    const commit = git('rev-parse', refreshRef).trim();
    writeFileSync(
      repoFixture,
      JSON.stringify({
        commit,
        tree: pin.tree,
        files: sorted(pin.files),
        dirs: sorted(pin.dirs),
        nodemapKeys: pin.nodemapKeys,
        nodemapDirs: pin.nodemapDirs,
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
