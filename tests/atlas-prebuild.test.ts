import { afterEach, describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/**
 * A stand-in template checkout: the real Atlas `prebuild` script and the real
 * `scripts/` folder, with a root `prebuild` that marks the manifest instead of
 * running `kbx manifest`.
 */
function checkout() {
  const root = mkdtempSync(join(tmpdir(), 'atlas-prebuild-'));
  directories.push(root);
  const atlas = join(root, 'packages', 'template-atlas');
  const manifest = join(root, 'src', 'generated', 'repo-manifest.json');
  mkdirSync(atlas, { recursive: true });
  mkdirSync(join(root, 'src', 'generated'), { recursive: true });
  const real = JSON.parse(readFileSync(join(repoRoot, 'packages', 'template-atlas', 'package.json'), 'utf8'));
  writeFileSync(join(atlas, 'package.json'), JSON.stringify({ name: 'atlas', private: true, scripts: { prebuild: real.scripts.prebuild } }));
  writeFileSync(join(root, 'regenerate.cjs'), "require('node:fs').writeFileSync('src/generated/repo-manifest.json', 'REGENERATED');");
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'root', private: true, scripts: { prebuild: 'node regenerate.cjs' } }));
  const script = join(repoRoot, 'scripts', 'atlas-prebuild.mjs');
  if (existsSync(script)) {
    mkdirSync(join(root, 'scripts'));
    cpSync(script, join(root, 'scripts', 'atlas-prebuild.mjs'));
  }
  writeFileSync(manifest, 'HOST');
  return { atlas, manifest };
}

function prebuild(cwd: string, skipRegen: string | undefined) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.VITE_KB_SKIP_REGEN;
  if (skipRegen !== undefined) env.VITE_KB_SKIP_REGEN = skipRegen;
  execSync('npm run prebuild', { cwd, env, stdio: 'pipe' });
}

describe('Atlas prebuild', () => {
  it('keeps the manifest it was given when regeneration is off', () => {
    const { atlas, manifest } = checkout();
    prebuild(atlas, '1');
    expect(readFileSync(manifest, 'utf8')).toBe('HOST');
  });

  it('regenerates the manifest when regeneration is not turned off', () => {
    const { atlas, manifest } = checkout();
    prebuild(atlas, undefined);
    expect(readFileSync(manifest, 'utf8')).toBe('REGENERATED');
  });
});
