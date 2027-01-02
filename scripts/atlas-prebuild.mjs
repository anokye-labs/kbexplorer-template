#!/usr/bin/env node
/**
 * atlas-prebuild.mjs — the Atlas workspace's `prebuild` step.
 *
 * Runs the root `prebuild` (`kbx manifest`) so a plain Atlas build starts from
 * a fresh manifest. With `VITE_KB_SKIP_REGEN=1` it does nothing: a host that
 * has already written `src/generated/repo-manifest.json` keeps that file byte
 * for byte. This is the same switch the Atlas Vite plugin honors.
 */
import { execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

if (process.env.VITE_KB_SKIP_REGEN === '1') {
  console.log('[kbexplorer] VITE_KB_SKIP_REGEN=1: keeping the existing manifest.');
} else {
  try {
    execSync('npm run prebuild', { cwd: repoRoot, stdio: 'inherit' });
  } catch (err) {
    process.exit(typeof err.status === 'number' && err.status !== 0 ? err.status : 1);
  }
}
