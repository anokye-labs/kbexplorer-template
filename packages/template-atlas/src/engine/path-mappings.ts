import type { PathMapping } from '@anokye-labs/kbexplorer-engine';
import type { KBConfig, KBNode } from '../types';

export function pathMappingsForConfig(config: KBConfig): PathMapping[] {
  if (!('pathMappings' in config) || config.pathMappings === undefined) return [];
  if (!Array.isArray(config.pathMappings)) throw new Error('pathMappings must be an array');
  return config.pathMappings.map((mapping: unknown) => {
    if (!mapping || typeof mapping !== 'object' ||
        !('from' in mapping) || typeof mapping.from !== 'string' ||
        !('to' in mapping) || typeof mapping.to !== 'string') {
      throw new Error('Each pathMappings entry must contain string from and to paths');
    }
    return { from: mapping.from, to: mapping.to };
  });
}

/**
 * `public/` is an overlay: a host may own one alongside the Atlas assets. Engine
 * rejects two physical directories with one logical identity, so the host keeps
 * `public` and the Atlas assets keep their physical identities.
 */
export function applicablePathMappings(
  mappings: PathMapping[],
  tree: ReadonlyArray<{ path: string }>,
): PathMapping[] {
  const hostHasPublic = tree.some(item => item.path === 'public' || item.path.startsWith('public/'));
  return hostHasPublic ? mappings.filter(mapping => mapping.to !== 'public') : mappings;
}

/**
 * Resolve a repository path written in content to its file node. The loaded graph
 * records physical paths, so this cannot disagree with the mappings the loader applied.
 */
export function fileNodeIdForPath(path: string, nodes: readonly KBNode[]): string | undefined {
  const physical = nodes.find(node =>
    node.id.startsWith('file-') && node.source.type === 'file' && node.source.path === path);
  return (physical ?? nodes.find(node => node.id === `file-${path}`))?.id;
}
