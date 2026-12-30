const treeFormat = '%(objecttype) %(objectmode) %(objectsize) %(path)';

export function createGitSnapshot(ref, git) {
  const commit = git('rev-parse', '--verify', `${ref}^{commit}`).trim();
  return {
    commit,
    listTree: () => git('ls-tree', '-r', '-t', '-z', `--format=${treeFormat}`, commit),
    readFile: (path) => git('show', `${commit}:${path}`),
  };
}
