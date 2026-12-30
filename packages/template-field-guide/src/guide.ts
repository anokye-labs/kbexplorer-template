import type { KBGraph, KBNode } from '@anokye-labs/kbexplorer-core';

export interface GuideChapter {
  id: string;
  title: string;
  description: string;
  nodes: KBNode[];
}

export type GuideState =
  | { status: 'unavailable' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; graph: KBGraph; chapters?: GuideChapter[] };

export function buildGuideChapters(graph: KBGraph): GuideChapter[] {
  const nodesByCluster = new Map<string, KBNode[]>();
  for (const node of graph.nodes) {
    if (node.source.type === 'repository') continue;
    const nodes = nodesByCluster.get(node.cluster) ?? [];
    nodes.push(node);
    nodesByCluster.set(node.cluster, nodes);
  }

  const clusterNames = new Map(graph.clusters.map(cluster => [cluster.id, cluster.name]));
  const clusterIds = [
    ...graph.clusters.map(cluster => cluster.id).filter(id => nodesByCluster.has(id)),
    ...[...nodesByCluster.keys()].filter(id => !clusterNames.has(id)),
  ];

  return clusterIds.map(id => {
    const nodes = nodesByCluster.get(id) ?? [];
    const title = clusterNames.get(id) || id || 'Other topics';
    const countLabel = nodes.length === 1 ? 'topic' : 'topics';
    return {
      id,
      title,
      description: `${nodes.length} ${countLabel} grouped in this chapter.`,
      nodes,
    };
  });
}

export function supportingNodes(graph: KBGraph, nodeId: string): KBNode[] {
  return graph.nodes.filter(node => node.parent === nodeId);
}

export function topicContextNode(graph: KBGraph, node: KBNode): KBNode {
  if (node.nodeType !== 'section' || !node.parent) return node;
  return graph.nodes.find(candidate => candidate.id === node.parent) ?? node;
}

export function findChapter(chapters: GuideChapter[], nodeId: string, fallback: string): string {
  return chapters.find(chapter => chapter.nodes.some(node => node.id === nodeId))?.id ?? fallback;
}

export function relatedNodes(graph: KBGraph, nodeId: string): KBNode[] {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  return (graph.related[nodeId] ?? [])
    .map(id => nodes.get(id))
    .filter((node): node is KBNode => node !== undefined && node.id !== nodeId);
}

export function relatedNodesWithContext(graph: KBGraph, nodeId: string, contextNodeId = nodeId): KBNode[] {
  const evidenceIds = new Set(supportingNodes(graph, nodeId).map(node => node.id));
  const excludedIds = new Set([nodeId, contextNodeId, ...evidenceIds]);
  const seenIds = new Set(excludedIds);
  const candidates = [
    ...relatedNodes(graph, nodeId),
    ...(contextNodeId === nodeId ? [] : relatedNodes(graph, contextNodeId)),
  ];

  return candidates.filter(node => {
    if (seenIds.has(node.id)) return false;
    seenIds.add(node.id);
    return true;
  });
}

export function topicText(node: KBNode): string {
  if (node.rawContent) return node.rawContent;
  if (node.sourceFile?.raw) return node.sourceFile.raw;
  if (node.data && Object.keys(node.data).length > 0) return JSON.stringify(node.data, null, 2);
  if (node.jsonld) return JSON.stringify(node.jsonld, null, 2);
  return 'No text is available for this topic.';
}

export function filterChapters(chapters: GuideChapter[], query: string): GuideChapter[] {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return chapters;
  return chapters
    .map(chapter => ({
      ...chapter,
      nodes: chapter.nodes.filter(node => {
        const reference = node.source.type === 'issue' ? `#${node.source.number}` : '';
        return [node.title, topicText(node), reference].some(value => value.toLocaleLowerCase().includes(term));
      }),
    }))
    .filter(chapter => chapter.nodes.length > 0);
}
