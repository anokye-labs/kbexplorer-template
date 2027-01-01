/**
 * Build-time graph snapshot. The graph is derived from the generated repository
 * manifest while building, so visitors never depend on GitHub's rate limit.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { DEFAULT_CONFIG, loadKnowledgeBase, toLogicalPath, type PathMapping } from '@anokye-labs/kbexplorer-engine';
import { ManifestSource, type RepoManifest } from '@anokye-labs/kbexplorer-engine/sources';
import type { Plugin } from 'vite';
import yaml from 'yaml';

export interface Snapshot {
  fileName: string;
  json: string;
}

/** The configured mappings; a host-owned `public/` wins over a mapped one, which would collide. */
function applicablePathMappings(configured: unknown, tree: RepoManifest['tree']): PathMapping[] {
  if (configured === undefined) return [];
  if (!Array.isArray(configured)) throw new Error('pathMappings must be an array');
  const hostHasPublic = tree.some(item => item.path === 'public' || item.path.startsWith('public/'));
  return configured.map((mapping: Partial<PathMapping> | null) => {
    if (typeof mapping?.from !== 'string' || typeof mapping.to !== 'string') {
      throw new Error('Each pathMappings entry must contain string from and to paths');
    }
    return { from: mapping.from, to: mapping.to };
  }).filter(mapping => !hostHasPublic || mapping.to !== 'public');
}

/**
 * The root generated manifest must not collide with its mapped Atlas copy before
 * the Atlas build has made that copy. Other root source collisions still fail.
 */
function generatedExclusions({ tree }: RepoManifest, pathMappings: PathMapping[]): string[] {
  const generatedCopy = 'packages/template-atlas/src/generated/repo-manifest.json';
  const generatedRoot = 'src/generated/repo-manifest.json';
  const copyEntry = tree.find(item => item.path === generatedCopy);
  return pathMappings.length &&
    (!copyEntry || copyEntry.type === 'blob') &&
    tree.some(item => item.path === 'packages/template-atlas/src' ||
      item.path.startsWith('packages/template-atlas/src/')) &&
    tree.some(item => item.type === 'blob' && item.path === generatedRoot) &&
    toLogicalPath(generatedCopy, pathMappings) === generatedRoot
    ? [generatedRoot]
    : [];
}

/** Build settings name the repository only when config and manifest metadata do not. */
export interface Repository {
  owner?: string;
  repo?: string;
}

const firstName = (...values: unknown[]) =>
  values.map(value => (typeof value === 'string' ? value.trim() : '')).find(Boolean);

/** `providerRoot` is the directory that relative provider modules are loaded from. */
export async function buildSnapshot(
  manifest: RepoManifest,
  providerRoot?: string,
  repository: Repository = {},
): Promise<Snapshot> {
  const configured = (manifest.configRaw ? yaml.parse(manifest.configRaw) : null) ?? {};
  const config = {
    ...DEFAULT_CONFIG,
    ...configured,
    source: {
      ...DEFAULT_CONFIG.source,
      ...configured.source,
      owner: firstName(configured.source?.owner, manifest.repoMetadata?.owner?.login, repository.owner)
        ?? DEFAULT_CONFIG.source.owner,
      repo: firstName(configured.source?.repo, manifest.repoMetadata?.name, repository.repo)
        ?? DEFAULT_CONFIG.source.repo,
    },
  };
  const pathMappings = applicablePathMappings(config.pathMappings, manifest.tree);
  const excludeTreeFiles = generatedExclusions(manifest, pathMappings);
  const { graph } = await loadKnowledgeBase(
    new ManifestSource(manifest, config, { excludeTreeFiles }),
    config,
    {},
    {
      ...(providerRoot ? { importBaseUrl: providerRoot } : {}),
      ...(pathMappings.length ? { pathMappings } : {}),
    },
  );
  if (!graph.nodes.length) throw new Error('The repository manifest produced an empty graph.');

  // The guide shows source text only, so rendered HTML is not shipped.
  const json = JSON.stringify({ ...graph, nodes: graph.nodes.map(node => ({ ...node, content: '' })) });
  const hash = createHash('sha256').update(json).digest('hex').slice(0, 10);
  return { fileName: `assets/field-guide-snapshot-${hash}.json`, json };
}

/** Reads the manifest if there is one; `required` turns its absence into a build failure. */
export async function loadSnapshot(
  manifestPath: string,
  { required, providerRoot, repository }: { required: boolean; providerRoot?: string; repository?: Repository },
): Promise<Snapshot | null> {
  if (!existsSync(manifestPath)) {
    if (required) throw new Error(`Field Guide manifest not found: ${manifestPath}. Run \`kbx manifest\` first.`);
    return null;
  }
  return buildSnapshot(JSON.parse(readFileSync(manifestPath, 'utf8')) as RepoManifest, providerRoot, repository);
}

export function snapshotPlugin({ fileName, json }: Snapshot): Plugin {
  return {
    name: 'field-guide-snapshot',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (!request.url?.split('?')[0].endsWith(`/${fileName}`)) return next();
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        response.end(json);
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName, source: json });
    },
  };
}
