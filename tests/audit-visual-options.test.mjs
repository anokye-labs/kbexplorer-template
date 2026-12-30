import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifestCommand, parseAuditArgs } from '../scripts/audit-visual-options.mjs';

const repoRoot = 'repo-root';

describe('visual audit manifest source', () => {
  it('uses the pinned fixture manifest by default', () => {
    const opts = parseAuditArgs([]);
    expect(manifestCommand(opts, repoRoot)).toEqual([
      join(repoRoot, 'scripts', 'vr-manifest.mjs'),
    ]);
  });

  it('uses worktree files only when explicitly selected', () => {
    expect(manifestCommand(parseAuditArgs(['--worktree']), repoRoot)).toEqual([
      join(repoRoot, 'scripts', 'vr-manifest.mjs'),
      '--worktree',
    ]);
  });

  it('uses live GitHub augmentation only when explicitly selected', () => {
    expect(manifestCommand(parseAuditArgs(['--live-github']), repoRoot)).toEqual([
      join(repoRoot, 'node_modules', '@anokye-labs', 'kbx', 'bin', 'kbx.js'),
      'manifest',
      '--augment',
      'anokye-labs/kbexplorer-template',
    ]);
  });

  it.each([
    ['--live-github', '--fixture-manifest'],
    ['--fixture-manifest', '--live-github'],
    ['--worktree', '--live-github'],
    ['--live-github', '--worktree'],
  ])('rejects conflicting manifest sources: %s %s', (...args) => {
    expect(() => parseAuditArgs(args)).toThrow('conflicting manifest source');
  });

  it.each([
    ['--worktree', '--skip-build'],
    ['--fixture-manifest', '--skip-build'],
    ['--live-github', '--skip-build'],
    ['--base-url', 'http://localhost:4173', '--worktree'],
    ['--live-github', '--base-url', 'http://localhost:4173'],
  ])('rejects explicit source selection when reusing an existing build: %j', (...args) => {
    expect(() => parseAuditArgs(args)).toThrow('cannot select a manifest source');
  });

  it('allows reuse of an existing build without an explicit source', () => {
    expect(parseAuditArgs(['--skip-build']).skipBuild).toBe(true);
    expect(parseAuditArgs(['--base-url', 'http://localhost:4173']).baseUrl).toBe('http://localhost:4173');
  });
});
