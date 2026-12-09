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
 *   node scripts/vr-manifest.mjs
 *
 * Env: VR_TWIN_PORT (default 3561).
 */

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, FileSystemSource, GitHubApiSource } from '@anokye-labs/kbexplorer-engine/sources';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.VR_TWIN_PORT ?? 3561);
const base = `http://localhost:${port}`;
const out = resolve(root, 'src', 'generated', 'repo-manifest.json');

const twin = spawn(process.execPath, [resolve(root, 'twins', 'github', 'server.js')], {
  env: { ...process.env, TWIN_PORT: String(port) },
  stdio: ['ignore', 'inherit', 'inherit'],
});

async function waitForTwin() {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${base}/health`)).ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`GitHub twin did not start on ${base}`);
}

try {
  await waitForTwin();
  const augmentFrom = new GitHubApiSource(
    { owner: 'anokye-labs', repo: 'kbexplorer-template', path: 'content', branch: 'main' },
    'full',
    { VITE_GH_API_BASE: base, GITHUB_TOKEN: 'vr-twin' },
  );
  const configRaw = readFileSync(resolve(root, 'content', 'config.yaml'), 'utf-8');
  const manifest = await buildManifest(new FileSystemSource(root, { contentPath: 'content' }), {
    configRaw,
    augmentFrom,
    // Fixed stamp so two runs produce byte-identical manifests.
    generatedAt: '2026-01-01T00:00:00.000Z',
  });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(manifest, null, 2), 'utf-8');
  console.log(`[vr-manifest] ${manifest.issues?.length ?? 0} issues from twin fixtures -> ${out}`);
} finally {
  twin.kill();
}
