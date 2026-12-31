import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_CONFIG, loadKnowledgeBase } from '@anokye-labs/kbexplorer-engine';
import { buildManifest, FileSystemSource, ManifestSource } from '@anokye-labs/kbexplorer-engine/sources';
import { parse as parseYaml } from 'yaml';

export async function buildBriefSnapshot(root, fixtureRoot) {
  const manifestPath = join(root, 'src', 'generated', 'repo-manifest.json');
  const manifest = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, 'utf8'))
    : await buildManifest(new FileSystemSource(root));

  if (fixtureRoot) {
    const fixture = JSON.parse(readFileSync(join(fixtureRoot, 'tests', 'golden', 'fixtures', 'remote-api.json'), 'utf8'));
    manifest.issues = fixture.issues;
    manifest.pullRequests = fixture.pullRequests;
    manifest.commits = fixture.commits;
    manifest.releases = fixture.releases;
    const repository = JSON.parse(readFileSync(join(fixtureRoot, 'twins', 'github', 'fixtures', 'repo.json'), 'utf8'));
    manifest.repoMetadata = {
      ...repository,
      name: 'brief-test-repo',
      homepage: '', stargazers_count: 0, forks_count: 0, topics: [],
      primary_language: '', languages: [],
      owner: { ...repository.owner, login: 'brief-test-owner', avatar_url: '' },
    };
  }

  const configured = manifest.configRaw ? parseYaml(manifest.configRaw) : {};
  const config = {
    ...DEFAULT_CONFIG,
    ...configured,
    source: { ...DEFAULT_CONFIG.source, ...configured?.source },
  };
  const { graph } = await loadKnowledgeBase(new ManifestSource(manifest, config), config);
  if (!graph.nodes.length) throw new Error('Brief snapshot contains no nodes');
  const identity = (owner, repo) =>
    typeof owner === 'string' && owner.trim() && typeof repo === 'string' && repo.trim()
      ? { owner: owner.trim(), repo: repo.trim() }
      : null;
  const repository = identity(manifest.repoMetadata?.owner?.login, manifest.repoMetadata?.name)
    ?? identity(configured?.source?.owner, configured?.source?.repo);
  return { graph, repository };
}
