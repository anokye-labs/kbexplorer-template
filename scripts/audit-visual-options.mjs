import { join } from 'node:path';

export function parseAuditArgs(argv) {
  const sourceFlags = new Set(argv.filter((arg) =>
    arg === '--fixture-manifest' || arg === '--worktree' || arg === '--live-github'));
  if (sourceFlags.size > 1) throw new Error('conflicting manifest source flags');
  const opts = {
    skipBuild: false,
    baseUrl: null,
    fixtureManifest: true,
    liveGithub: false,
    failOn: new Set(),
    verbose: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--skip-build') opts.skipBuild = true;
    else if (arg === '--base-url' && argv[i + 1]) opts.baseUrl = argv[++i];
    else if (arg === '--fixture-manifest') opts.fixtureManifest = true;
    else if (arg === '--worktree') opts.fixtureManifest = false;
    else if (arg === '--live-github') opts.liveGithub = true;
    else if (arg === '--verbose') opts.verbose = true;
    else if (arg.startsWith('--fail-on=')) {
      for (const id of arg.slice('--fail-on='.length).split(',')) {
        if (id.trim()) opts.failOn.add(id.trim());
      }
    }
  }
  if (sourceFlags.size && (opts.skipBuild || opts.baseUrl)) {
    throw new Error('cannot select a manifest source when reusing an existing build');
  }
  return opts;
}

export function manifestCommand(opts, repoRoot) {
  if (opts.liveGithub) {
    return [
      join(repoRoot, 'node_modules', '@anokye-labs', 'kbx', 'bin', 'kbx.js'),
      'manifest',
      '--augment',
      'anokye-labs/kbexplorer-template',
    ];
  }
  return [
    join(repoRoot, 'scripts', 'vr-manifest.mjs'),
    ...(opts.fixtureManifest ? [] : ['--worktree']),
  ];
}
