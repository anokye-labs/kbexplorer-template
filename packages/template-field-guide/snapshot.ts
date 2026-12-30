/**
 * Build-time graph snapshot. The graph is derived from the generated repository
 * manifest while building, so visitors never depend on GitHub's rate limit.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { DEFAULT_CONFIG, loadKnowledgeBase } from '@anokye-labs/kbexplorer-engine';
import { ManifestSource, type RepoManifest } from '@anokye-labs/kbexplorer-engine/sources';
import type { Plugin } from 'vite';
import yaml from 'yaml';

export interface Snapshot {
  fileName: string;
  json: string;
}

export async function buildSnapshot(manifest: RepoManifest, baseUrl?: string): Promise<Snapshot> {
  const config = {
    ...DEFAULT_CONFIG,
    ...(manifest.configRaw ? yaml.parse(manifest.configRaw) : {}),
    source: DEFAULT_CONFIG.source,
  };
  const { graph } = await loadKnowledgeBase(
    new ManifestSource(manifest, config),
    config,
    {},
    baseUrl ? { importBaseUrl: baseUrl } : {},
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
  { required, baseUrl }: { required: boolean; baseUrl?: string },
): Promise<Snapshot | null> {
  if (!existsSync(manifestPath)) {
    if (required) throw new Error(`Field Guide manifest not found: ${manifestPath}. Run \`kbx manifest\` first.`);
    return null;
  }
  return buildSnapshot(JSON.parse(readFileSync(manifestPath, 'utf8')) as RepoManifest, baseUrl);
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
