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
import {
  findTemplateFixtureMatches,
  validateTemplateFixture,
} from '../../template-contracts/src';

const neutralFixture = JSON.parse(readFileSync(
  fileURLToPath(new URL('../../template-contracts/fixtures/template-fixture.v1.json', import.meta.url)),
  'utf8',
)) as TemplateFixture;

function renderApp(props: Parameters<typeof App>[0]): string {
  return renderToStaticMarkup(createElement(() => App(props)));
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
  it('loads and searches the shared neutral fixture', () => {
    expect(validateTemplateFixture(neutralFixture).valid).toBe(true);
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
