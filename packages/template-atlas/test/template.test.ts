import { describe, expect, it } from 'vitest';
import { templateDescriptor } from '../src/template';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  findTemplateFixtureMatches,
  loadTemplateFixture,
  resolveTemplateFixtureNeighbors,
  resolveTemplateFixtureProvider,
  validateTemplateFixture,
  type TemplateFixture,
} from '../../template-contracts/src';
import { buildSearchIndex, searchIndex } from '../src/search/index';
import type { KBNode } from '@anokye-labs/kbexplorer-core';

const neutralFixture = JSON.parse(readFileSync(
  fileURLToPath(new URL('../../template-contracts/fixtures/template-fixture.v1.json', import.meta.url)),
  'utf8',
)) as TemplateFixture;

describe('Repository Atlas template descriptor', () => {
  it('uses the approved baseline key and route', () => {
    expect(templateDescriptor.key).toBe('atlas');
    expect(templateDescriptor.route).toBe('/atlas');
  });

  it('describes the existing repository explorer', () => {
    expect(templateDescriptor.title).toBe('Repository Atlas');
    expect(templateDescriptor.summary).toContain('baseline KBX repository explorer');
  });

  it('conforms to and searches the shared neutral fixture', () => {
    expect(validateTemplateFixture(neutralFixture).valid).toBe(true);
    expect(loadTemplateFixture(neutralFixture).nodesById.size).toBe(neutralFixture.nodes.length);
    expect(resolveTemplateFixtureNeighbors(
      neutralFixture,
      'repo:anokye-labs/kbexplorer-template',
    ).map(node => node.id)).toContain('issue:553');
    expect(resolveTemplateFixtureProvider(neutralFixture, 'ready').status).toBe('ready');
    expect(findTemplateFixtureMatches(neutralFixture, neutralFixture.search.term))
      .toEqual(neutralFixture.search.expectedMatch);

    const nodes: KBNode[] = neutralFixture.nodes.map(node => ({
      id: node.id,
      title: node.title,
      cluster: node.kind,
      content: node.searchText ?? '',
      rawContent: node.searchText ?? node.title,
      connections: [],
      source: node.kind === 'repo'
        ? { type: 'repository', owner: neutralFixture.repo.owner, repo: neutralFixture.repo.name }
        : node.kind === 'file'
          ? { type: 'file', path: node.path ?? node.id }
          : node.kind === 'issue'
            ? { type: 'issue', number: node.number ?? 0, state: node.state ?? 'open', labels: [] }
            : { type: 'pull_request', number: node.number ?? 0, state: node.state ?? 'open' },
    }));
    const index = buildSearchIndex(nodes);
    expect(searchIndex(index, 'responsive layout').map(result => result.nodeId))
      .toEqual(expect.arrayContaining(['file:content/style-system.md']));
  });
});
