import type { KBGraph } from '../types';

export function resolveFileNodeAlias(id: string, graph: KBGraph): string {
  if (!id.startsWith('file-') || graph.nodes.some(node => node.id === id)) return id;
  const physicalPath = id.slice('file-'.length);
  const matches = graph.nodes.filter(node =>
    node.id.startsWith('file-') && node.source.type === 'file' && node.source.path === physicalPath,
  );
  return matches.length === 1 ? matches[0].id : id;
}
