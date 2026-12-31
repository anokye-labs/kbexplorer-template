import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { App } from '../src/App';
import { demoGraph } from '../src/demo-graph';
import {
  buildBriefItems,
  filterBriefItems,
  getBriefStats,
  resolvePresentationState,
} from '../src/briefing-model';
import { templateDescriptor } from '../src/template';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { TemplateFixture } from '../../template-contracts/src';
import type { KBGraph, KBNode } from '@anokye-labs/kbexplorer-core';
import {
  findTemplateFixtureMatches,
  loadTemplateFixture,
  resolveTemplateFixtureNeighbors,
  resolveTemplateFixtureProvider,
  validateTemplateFixture,
} from '../../template-contracts/src';

const neutralFixture = JSON.parse(readFileSync(
  fileURLToPath(new URL('../../template-contracts/fixtures/template-fixture.v1.json', import.meta.url)),
  'utf8',
)) as TemplateFixture;

function renderApp(props: Parameters<typeof App>[0]): string {
  return renderToStaticMarkup(createElement(() => App(props)));
}

function fixtureToBriefGraph(fixture: TemplateFixture): KBGraph {
  const nodes: KBNode[] = fixture.nodes.map(node => {
    const source = node.kind === 'repo'
      ? { type: 'repository', owner: fixture.repo.owner, repo: fixture.repo.name } as KBNode['source']
      : node.kind === 'file'
        ? { type: 'file', path: node.path ?? node.id } as KBNode['source']
        : node.kind === 'issue'
          ? { type: 'issue', number: node.number ?? 0, state: node.state ?? 'open' } as KBNode['source']
          : { type: 'pull_request', number: node.number ?? 0, state: node.state ?? 'open' } as KBNode['source'];
    return {
      id: node.id,
      title: node.title,
      cluster: node.kind,
      content: node.searchText ?? '',
      rawContent: node.searchText ?? node.title,
      connections: [],
      source,
    };
  });
  const related: Record<string, string[]> = {};
  for (const node of nodes) related[node.id] = [];
  const edges = fixture.edges.map(edge => ({
    from: edge.from,
    to: edge.to,
    type: edge.type,
    description: edge.type,
    source: 'inferred' as const,
    weight: 1,
  }));
  for (const edge of edges) {
    related[edge.from] = [...new Set([...(related[edge.from] ?? []), edge.to])];
    related[edge.to] = [...new Set([...(related[edge.to] ?? []), edge.from])];
  }
  return {
    nodes,
    edges,
    clusters: [...new Set(nodes.map(node => node.cluster))].map(id => ({
      id,
      name: id,
      color: '#35634f',
    })),
    related,
  };
}

describe('template descriptor', () => {
  it('declares the full descriptor contract', () => {
    expect(templateDescriptor.key).toBe('brief');
    expect(templateDescriptor.route.startsWith('/')).toBe(true);
    expect(templateDescriptor.title.length).toBeGreaterThan(0);
    expect(templateDescriptor.summary).toContain('decision-ready');
  });
});

describe('briefing projection', () => {
  it('shows the snapshot repository identity instead of a hard-coded repository', () => {
    const markup = renderApp({
      graph: demoGraph,
      repository: { owner: 'host-owner', repo: 'host-repo' },
    });
    expect(markup).toContain('host-owner');
    expect(markup).toContain('host-repo');
    expect(markup).not.toContain('class="context-name">anokye-labs');
    expect(renderApp({ graph: demoGraph })).not.toContain('class="context-name"');
  });

  it('loads and searches the shared neutral fixture', () => {
    expect(validateTemplateFixture(neutralFixture).valid).toBe(true);
    const loaded = loadTemplateFixture(neutralFixture);
    expect(loaded.nodesById.size).toBe(neutralFixture.nodes.length);
    expect(resolveTemplateFixtureNeighbors(
      neutralFixture,
      'repo:anokye-labs/kbexplorer-template',
    ).map(node => node.id)).toContain('issue:553');
    expect(resolveTemplateFixtureProvider(neutralFixture, 'ready').status).toBe('ready');
    expect(findTemplateFixtureMatches(neutralFixture, neutralFixture.search.term))
      .toEqual(neutralFixture.search.expectedMatch);

    const items = neutralFixture.nodes.map(node => ({
      id: node.id,
      title: node.title,
      kind: node.kind,
      statusLabel: node.state === 'open' ? 'Open' : node.state === 'closed' ? 'Closed' : 'Evidence',
      statusGroup: node.state === 'open' ? 'open' : node.state === 'closed' ? 'closed' : 'evidence',
      summary: node.searchText ?? '',
      sourceNumber: node.number,
      sourcePath: node.path,
      blockedBy: [],
      blocks: [],
      relatedIds: [],
      searchText: [node.id, node.title, node.path, node.searchText].join(' ').toLocaleLowerCase(),
    })) as Parameters<typeof filterBriefItems>[0];

    expect(filterBriefItems(items, 'all', neutralFixture.search.term).map(item => item.id))
      .toEqual(neutralFixture.search.expectedMatch);

    const graph = fixtureToBriefGraph(neutralFixture);
    expect(renderApp({ graph, status: 'ready' }))
      .toContain('Define multi-template web experience');
    expect(renderApp({ graph: null, status: 'loading' }))
      .toContain('Preparing your readout');
    expect(renderApp({
      graph: null,
      status: 'error',
      errorMessage: 'Twin unavailable',
    })).toContain('Twin unavailable');
    expect(renderApp({
      graph: { ...graph, nodes: [] },
      status: 'ready',
    })).toContain('No work to brief yet');
  });
  const items = buildBriefItems(demoGraph);

  it('surfaces explicit blockers ahead of other work and preserves the source relationship', () => {
    expect(items[0]).toMatchObject({
      id: 'issue:554',
      statusLabel: 'Blocked',
      statusGroup: 'blocked',
      blockedBy: ['issue:553'],
    });
    expect(items.find(item => item.id === 'issue:553')?.blocks).toEqual(['issue:554']);
  });

  it('searches source ids and evidence text without losing the source node', () => {
    expect(filterBriefItems(items, 'all', 'responsive layout').map(item => item.id))
      .toEqual(['file:content/style-system.md']);
    expect(filterBriefItems(items, 'all', '#58').map(item => item.id))
      .toEqual(['issue:58']);
  });

  it('groups signals from source status and explicit graph relationships', () => {
    expect(getBriefStats(items)).toEqual({ open: 2, blocked: 1, evidence: 3, closed: 1 });
    expect(filterBriefItems(items, 'blocked', '')).toHaveLength(1);
    expect(filterBriefItems(items, 'open', '')).toHaveLength(2);
    expect(filterBriefItems(items, 'evidence', '')).toHaveLength(3);
    expect(filterBriefItems(items, 'closed', '')).toHaveLength(1);
  });

  it('resolves loading, recoverable error, empty, and ready presentation states', () => {
    expect(resolvePresentationState(demoGraph, 'loading')).toBe('loading');
    expect(resolvePresentationState(demoGraph, 'error')).toBe('error');
    expect(resolvePresentationState({ ...demoGraph, nodes: [] }, 'ready')).toBe('empty');
    expect(resolvePresentationState(demoGraph, 'ready')).toBe('ready');
    expect(resolvePresentationState(null, 'ready')).toBe('empty');
  });

  it('renders explicit recovery content for loading, empty, and source-error states', () => {
    const loading = renderApp({ graph: null, status: 'loading' });
    const empty = renderApp({ graph: { ...demoGraph, nodes: [] }, onRetry: () => undefined });
    const error = renderApp({
      graph: null,
      status: 'error',
      errorMessage: 'Twin unavailable',
      onRetry: () => undefined,
    });

    expect(loading).toContain('role="status"');
    expect(loading).toContain('Preparing your readout');
    expect(empty).toContain('Try again');
    expect(empty).not.toContain('href="#overview"');
    expect(error).toContain('Twin unavailable');
    expect(error).toContain('Try again');
    expect(error).not.toContain('href="#overview"');
    expect(renderApp({ graph: null, status: 'error' })).not.toContain('href="#overview"');
    expect(renderApp({ graph: null, status: 'ready' })).not.toContain('href="#overview"');
  });
});
