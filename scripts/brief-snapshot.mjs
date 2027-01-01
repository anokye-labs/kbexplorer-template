import { existsSync, readFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_CONFIG, loadKnowledgeBase, toLogicalPath } from '@anokye-labs/kbexplorer-engine';
import { buildManifest, FileSystemSource, ManifestSource } from '@anokye-labs/kbexplorer-engine/sources';
import { parse as parseYaml } from 'yaml';

function configuredPathMappings(config) {
  if (config.pathMappings !== undefined && !Array.isArray(config.pathMappings)) {
    throw new Error('pathMappings must be an array');
  }
  return (config.pathMappings ?? []).map(mapping => {
    if (!mapping || typeof mapping.from !== 'string' || typeof mapping.to !== 'string') {
      throw new Error('Each pathMappings entry must contain string from and to paths');
    }
    return { from: mapping.from, to: mapping.to };
  });
}

function applicablePathMappings(mappings, tree) {
  const hostHasPublic = tree.some(item => item.path === 'public' || item.path.startsWith('public/'));
  return hostHasPublic ? mappings.filter(mapping => mapping.to !== 'public') : mappings;
}

class MappedFileSystemSource extends FileSystemSource {
  pathMappings = [];

  getRepoData(options) {
    return super.getRepoData(options ?? { pathMappings: this.pathMappings });
  }
}

export async function buildBriefSnapshot(root, fixtureRoot, contentPath = 'content') {
  const manifestPath = [
    join(root, 'src', 'generated', 'repo-manifest.json'),
    join(root, '.kbx', 'src', 'generated', 'repo-manifest.json'),
  ].find(path => existsSync(path));
  let manifest;
  if (manifestPath) {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } else {
    const resolveContentPath = path => {
      const local = relative(resolve(root), resolve(root, path));
      if (local === '..' || local.startsWith(`..${sep}`) || isAbsolute(local)) {
        throw new Error('Content path is outside the host repository');
      }
      return local.split(sep).join('/');
    };
    contentPath = resolveContentPath(contentPath);
    let configRaw = null;
    for (const path of [join(contentPath, 'config.yaml'), join(contentPath, 'config.yml'), 'config.yaml', 'config.yml']) {
      try {
        configRaw = readFileSync(join(root, path), 'utf8');
        break;
      } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'EISDIR') throw error;
      }
    }
    const localConfig = configRaw ? parseYaml(configRaw) ?? {} : {};
    const mappings = configuredPathMappings(localConfig);
    const source = new MappedFileSystemSource(root, {
      contentPath: resolveContentPath(localConfig.source?.path ?? contentPath),
      contentModelPath: localConfig.structuredContent?.path ?? 'content-model',
    });
    if (mappings.length) {
      const { tree } = await source.getRepoData();
      source.pathMappings = applicablePathMappings(mappings, tree);
    }
    manifest = await buildManifest(source, { configRaw });
  }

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

  const configured = manifest.configRaw ? parseYaml(manifest.configRaw) ?? {} : {};
  const config = {
    ...DEFAULT_CONFIG,
    ...configured,
    source: {
      ...DEFAULT_CONFIG.source,
      owner: manifest.repoMetadata?.owner?.login ?? '',
      repo: manifest.repoMetadata?.name ?? basename(root),
      ...configured?.source,
    },
  };
  const pathMappings = applicablePathMappings(configuredPathMappings(configured), manifest.tree);
  const generatedCopy = 'packages/template-atlas/src/generated/repo-manifest.json';
  const generatedRoot = 'src/generated/repo-manifest.json';
  const generatedCopyEntry = manifest.tree.find(item => item.path === generatedCopy);
  const excludeTreeFiles = pathMappings.length &&
    (!generatedCopyEntry || generatedCopyEntry.type === 'blob') &&
    manifest.tree.some(item => item.path === 'packages/template-atlas/src' ||
      item.path.startsWith('packages/template-atlas/src/')) &&
    manifest.tree.some(item => item.type === 'blob' && item.path === generatedRoot) &&
    toLogicalPath(generatedCopy, pathMappings) === generatedRoot
    ? [generatedRoot]
    : [];
  const { graph } = await loadKnowledgeBase(
    new ManifestSource(manifest, config, { excludeTreeFiles }),
    config,
    undefined,
    { pathMappings, importBaseUrl: pathToFileURL(`${resolve(root)}${sep}`) },
  );
  if (!graph.nodes.length) throw new Error('Brief snapshot contains no nodes');
  const identity = (owner, repo) =>
    typeof owner === 'string' && owner.trim() && typeof repo === 'string' && repo.trim()
      ? { owner: owner.trim(), repo: repo.trim() }
      : null;
  const repository = identity(
    configured?.source?.owner ?? manifest.repoMetadata?.owner?.login,
    configured?.source?.repo ?? manifest.repoMetadata?.name,
  );
  return { graph, repository };
}
