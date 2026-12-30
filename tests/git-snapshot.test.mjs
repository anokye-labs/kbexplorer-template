import { describe, expect, it } from 'vitest';
import { createGitSnapshot } from '../scripts/git-snapshot.mjs';

describe('git snapshot consistency', () => {
  it('uses the single resolved commit for tree and blob reads', () => {
    const firstCommit = 'a'.repeat(40);
    const calls = [];
    let refTarget = firstCommit;
    const git = (...args) => {
      calls.push(args);
      if (args[0] === 'rev-parse') return `${refTarget}\n`;
      if (args[0] === 'ls-tree') return `tree from ${args.at(-1)}`;
      if (args[0] === 'show') return `blob from ${args[1]}`;
      throw new Error(`Unexpected git command: ${args[0]}`);
    };

    const snapshot = createGitSnapshot('HEAD', git);
    refTarget = 'b'.repeat(40);

    expect(snapshot.commit).toBe(firstCommit);
    expect(snapshot.listTree()).toBe(`tree from ${firstCommit}`);
    expect(snapshot.readFile('README.md')).toBe(`blob from ${firstCommit}:README.md`);
    expect(calls.map((args) => args.at(-1))).toEqual([
      'HEAD^{commit}',
      firstCommit,
      `${firstCommit}:README.md`,
    ]);
  });
});
