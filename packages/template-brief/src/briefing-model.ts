import type { KBGraph, KBNode } from '@anokye-labs/kbexplorer-core';

export interface BriefRepository {
  owner: string;
  repo: string;
}

export type BriefFilter = 'all' | 'blocked' | 'open' | 'evidence' | 'closed';
export type BriefStatusGroup = 'blocked' | 'open' | 'evidence' | 'closed';
export type PresentationState = 'loading' | 'ready' | 'empty' | 'error';

export interface BriefItem {
  id: string;
  title: string;
  kind: string;
  statusLabel: string;
  statusGroup: BriefStatusGroup;
  summary: string;
  sourceNumber?: number;
  sourcePath?: string;
  blockedBy: string[];
  blocks: string[];
  relatedIds: string[];
  searchText: string;
}

function summarize(text: string): string {
  const plainText = text
    .replace(/^#+\s*/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plainText.length > 220 ? `${plainText.slice(0, 217).trimEnd()}…` : plainText;
}

function describeSource(node: KBNode): { kind: string; number?: number; path?: string; state?: string } {
  switch (node.source.type) {
    case 'issue':
      return { kind: 'Issue', number: node.source.number, state: node.source.state };
    case 'pull_request':
      return { kind: 'Pull request', number: node.source.number, state: node.source.state };
    case 'file':
      return { kind: 'Document', path: node.source.path };
    case 'readme':
      return { kind: 'README' };
    case 'repository':
      return { kind: 'Repository' };
    case 'commit':
      return { kind: 'Commit' };
    case 'release':
      return { kind: 'Release' };
    case 'branch':
      return { kind: 'Branch' };
    case 'workflow':
      return { kind: 'Workflow', path: node.source.path };
    case 'person':
      return { kind: 'Person' };
    case 'authored':
      return { kind: 'Authored page', path: node.source.file };
    case 'section':
      return { kind: 'Section' };
    case 'external':
      return { kind: 'External record' };
    case 'derived':
      return { kind: 'Derived record' };
    case 'structured':
      return { kind: node.source.entityType };
  }
}

function statusFor(
  kind: string,
  state: string | undefined,
  isBlocked: boolean,
): { label: string; group: BriefStatusGroup } {
  if (isBlocked && state?.toLowerCase() === 'open') return { label: 'Blocked', group: 'blocked' };
  if ((kind === 'Issue' || kind === 'Pull request') && state?.toLowerCase() === 'open') {
    return { label: 'Open', group: 'open' };
  }
  if ((kind === 'Issue' || kind === 'Pull request') && state) {
    const label = state.charAt(0).toUpperCase() + state.slice(1);
    return { label, group: 'closed' };
  }
  return { label: kind.toLowerCase() === 'decision' ? 'Decision' : 'Evidence', group: 'evidence' };
}

export function buildBriefItems(graph: KBGraph): BriefItem[] {
  const byId = new Map(graph.nodes.map(node => [node.id, node]));
  const items = graph.nodes.map(node => {
    const source = describeSource(node);
    const blockedBy = graph.edges
      .filter(edge => edge.type === 'blocks' && edge.to === node.id)
      .map(edge => edge.from)
      .filter(id => byId.has(id));
    const blocks = graph.edges
      .filter(edge => edge.type === 'blocks' && edge.from === node.id)
      .map(edge => edge.to)
      .filter(id => byId.has(id));
    const relatedIds = [...new Set([
      ...(graph.related[node.id] ?? []),
      ...graph.edges.flatMap(edge => {
        if (edge.from === node.id) return [edge.to];
        if (edge.to === node.id) return [edge.from];
        return [];
      }),
    ])].filter(id => id !== node.id && byId.has(id));
    const summary = summarize(node.rawContent);
    const status = statusFor(source.kind, source.state, blockedBy.length > 0);
    const sourceRef = source.number ? `#${source.number}` : source.path ?? source.kind;

    return {
      id: node.id,
      title: node.title,
      kind: source.kind,
      statusLabel: status.label,
      statusGroup: status.group,
      summary,
      sourceNumber: source.number,
      sourcePath: source.path,
      blockedBy,
      blocks,
      relatedIds,
      searchText: `${node.id} ${sourceRef} ${node.title} ${source.kind} ${summary}`.toLocaleLowerCase(),
    };
  });

  const rank = (item: BriefItem) => item.statusGroup === 'blocked'
    ? 0
    : item.statusGroup === 'open'
      ? 1
      : item.statusGroup === 'evidence'
        ? 2
        : 3;
  return items.sort((left, right) => rank(left) - rank(right));
}

export function filterBriefItems(items: BriefItem[], filter: BriefFilter, query: string): BriefItem[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return items.filter(item => {
    const matchesFilter = filter === 'all'
      || (filter === 'blocked' && item.statusGroup === 'blocked')
      || (filter === 'open' && item.statusGroup === 'open')
      || (filter === 'evidence' && item.statusGroup === 'evidence')
      || (filter === 'closed' && item.statusGroup === 'closed');
    return matchesFilter && (!normalizedQuery || item.searchText.includes(normalizedQuery));
  });
}

export function getBriefStats(items: BriefItem[]) {
  return {
    open: items.filter(item => item.statusGroup === 'open').length,
    blocked: items.filter(item => item.statusGroup === 'blocked').length,
    evidence: items.filter(item => item.statusGroup === 'evidence').length,
    closed: items.filter(item => item.statusGroup === 'closed').length,
  };
}

export function resolvePresentationState(
  graph: KBGraph | null | undefined,
  status: 'loading' | 'ready' | 'error',
): PresentationState {
  if (status === 'loading') return 'loading';
  if (status === 'error') return 'error';
  return graph && graph.nodes.length > 0 ? 'ready' : 'empty';
}
