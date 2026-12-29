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
  | { status: 'ready'; graph: KBGraph; chapters: GuideChapter[] };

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
