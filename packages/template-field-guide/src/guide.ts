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

export function findChapter(chapters: GuideChapter[], nodeId: string, fallback: string): string {
  return chapters.find(chapter => chapter.nodes.some(node => node.id === nodeId))?.id ?? fallback;
}

export function filterChapters(chapters: GuideChapter[], query: string): GuideChapter[] {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return chapters;
  return chapters
    .map(chapter => ({
      ...chapter,
      nodes: chapter.nodes.filter(node => node.title.toLocaleLowerCase().includes(term)),
    }))
    .filter(chapter => chapter.nodes.length > 0);
}
